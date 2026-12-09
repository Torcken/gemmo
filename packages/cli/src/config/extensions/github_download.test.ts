/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Real-stream and filesystem regressions for credential boundaries and failed archive transfers. */
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import * as https from 'node:https';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isAllowed, validateUrlDestination, PrivateIpError } from '@gemmo/core';
import { downloadFile } from './github_download.js';

vi.mock('node:https');
vi.mock('@gemmo/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gemmo/core')>()),
  isAllowed: vi.fn(() => true),
  validateUrlDestination: vi.fn(async () => true),
}));

let root: string;
let dest: string;
let originalUmask: number;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-download-test-'));
  dest = path.join(root, 'extension.tar.gz');
  originalUmask = process.umask(0o022);
  vi.stubEnv('GITHUB_TOKEN', 'credential-canary');
});
afterEach(() => {
  process.umask(originalUmask);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.mocked(https.get).mockReset();
  vi.mocked(isAllowed).mockReset().mockReturnValue(true);
  vi.mocked(validateUrlDestination).mockReset().mockResolvedValue(true);
  fs.rmSync(root, { recursive: true, force: true });
});

interface Reply {
  status?: number;
  location?: string;
  body?: string;
  complete?: boolean;
  stall?: boolean;
}

function serve(...replies: Reply[]) {
  const responses: IncomingMessage[] = [];
  const requests: ClientRequest[] = [];
  vi.mocked(https.get).mockImplementation((_url, options, callback) => {
    if (typeof options === 'function' || !callback)
      throw new Error('Expected request options and callback');
    const reply = replies.shift();
    if (!reply) throw new Error('Unexpected extra request');
    const stream = new PassThrough();
    const response = Object.assign(stream, {
      statusCode: reply.status ?? 200,
      headers: reply.location ? { location: reply.location } : {},
      complete: reply.complete ?? true,
    }) as unknown as IncomingMessage;
    const req = Object.assign(new EventEmitter(), {
      destroy: vi.fn((error?: Error) => {
        if (error) req.emit('error', error);
        response.destroy(error);
        return req;
      }),
    }) as unknown as ClientRequest;
    // Node's real request applies the supplied signal to both request and body.
    options.signal?.addEventListener(
      'abort',
      () => req.destroy(new Error('aborted')),
      { once: true },
    );
    requests.push(req);
    responses.push(response);
    queueMicrotask(() => {
      callback(response);
      if (!reply.stall) stream.end(reply.body ?? 'archive');
    });
    return req;
  });
  return { responses, requests };
}

async function stagingFile(): Promise<string> {
  let directory = '';
  await vi.waitFor(() => {
    directory =
      fs
        .readdirSync(root)
        .find((name) => name.startsWith('.gemmo-download-')) ?? '';
    expect(directory).not.toBe('');
    expect(fs.existsSync(path.join(root, directory, 'archive'))).toBe(true);
  });
  return path.join(root, directory, 'archive');
}

it.each([
  ['https://github.com/archive', true],
  ['https://api.github.com/archive', true],
  ['https://api.github.com:443/archive', true],
  ['https://codeload.github.com/archive', false],
  ['https://attacker.github.com/archive', false],
  ['https://github.com.evil.example/archive', false],
  ['https://api.github.com:8443/archive', false],
  ['https://cdn.example/archive', false],
])(
  'scopes GitHub credentials for %s (authenticated=%s)',
  async (url, authenticated) => {
    serve({ body: 'complete archive' });
    await downloadFile(url, dest);
    expect(https.get).toHaveBeenCalledWith(
      url.replace(':443', ''),
      expect.objectContaining({
        headers: authenticated
          ? expect.objectContaining({
              Authorization: 'token credential-canary',
            })
          : expect.not.objectContaining({ Authorization: expect.anything() }),
      }),
      expect.any(Function),
    );
    expect(fs.readFileSync(dest, 'utf8')).toBe('complete archive');
    expect(fs.readdirSync(root)).toEqual(['extension.tar.gz']);
    if (process.platform !== 'win32')
      expect(fs.statSync(dest).mode & 0o777).toBe(0o600);
  },
);

it.each([301, 302, 303, 307, 308])(
  'validates a %s relative redirect and retains same-origin custom headers',
  async (status) => {
    const { responses } = serve({ status, location: '../final' }, {});
    await downloadFile('https://api.github.com/releases/start', dest, {
      headers: { 'X-Custom': 'same-origin' },
    });
    expect(validateUrlDestination).toHaveBeenNthCalledWith(
      2,
      'https://api.github.com/final',
    );
    expect(https.get).toHaveBeenLastCalledWith(
      'https://api.github.com/final',
      expect.objectContaining({
        headers: expect.objectContaining({ 'X-Custom': 'same-origin' }),
      }),
      expect.any(Function),
    );
    expect(responses[0].destroyed).toBe(true);
  },
);

it('drops all caller headers and GitHub credentials across origins, including a return redirect', async () => {
  serve(
    { status: 302, location: 'https://cdn.example/archive' },
    { status: 302, location: 'https://api.github.com/final' },
    {},
  );
  await downloadFile('https://api.github.com/archive', dest, {
    headers: {
      authorization: 'caller-secret',
      Cookie: 'cookie-secret',
      'X-Api-Key': 'custom-secret',
    },
  });
  const options = vi.mocked(https.get).mock.calls.map((call) => call[1]);
  expect(options[1]).toMatchObject({
    headers: { Accept: 'application/octet-stream' },
  });
  expect(JSON.stringify(options[1])).not.toMatch(
    /credential-canary|caller-secret|cookie-secret|custom-secret/,
  );
  expect(options[2]).toMatchObject({
    headers: { Authorization: 'token credential-canary' },
  });
  expect(JSON.stringify(options[2])).not.toMatch(
    /caller-secret|cookie-secret|custom-secret/,
  );
});

it.each([
  'http://cdn.example/archive',
  'https://user:secret@cdn.example/archive',
  'not a URL',
])('rejects unsafe initial URLs: %s', async (url) => {
  await expect(downloadFile(url, dest)).rejects.toThrow();
  expect(https.get).not.toHaveBeenCalled();
  expect(fs.readdirSync(root)).toEqual([]);
});

it.each([
  'policy',
  'private address',
  'HTTP downgrade',
  'embedded credentials',
])(
  'refuses a redirect blocked by %s before issuing its request',
  async (reason) => {
    const target =
      reason === 'HTTP downgrade'
        ? 'http://cdn.example/archive'
        : reason === 'embedded credentials'
          ? 'https://user:secret@cdn.example/archive'
          : 'https://cdn.example/archive';
    serve({ status: 302, location: target });
    if (reason === 'policy')
      vi.mocked(isAllowed).mockReturnValueOnce(true).mockReturnValueOnce(false);
    if (reason === 'private address')
      vi.mocked(validateUrlDestination)
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false);
    await expect(
      downloadFile('https://api.github.com/start', dest),
    ).rejects.toThrow(/approved public HTTPS/);
    expect(https.get).toHaveBeenCalledTimes(1);
    expect(fs.readdirSync(root)).toEqual([]);
  },
);

it('uses a connection-time lookup that refuses DNS rebinding to private addresses', async () => {
  serve({});
  await downloadFile('https://cdn.example/archive', dest);
  const options = vi.mocked(https.get).mock.calls[0][1];
  if (typeof options === 'function' || !options?.lookup)
    throw new Error('Missing safe lookup');
  const lookup = promisify(options.lookup);
  await expect(lookup('10.0.0.5', {})).rejects.toThrow(PrivateIpError);
  await expect(lookup('8.8.8.8', {})).resolves.toBe('8.8.8.8');
});

it.each(['status', 'missing location', 'redirect loop'])(
  'releases responses after %s errors',
  async (reason) => {
    const { responses } = serve(
      ...Array.from({ length: 11 }, () =>
        reason === 'status'
          ? { status: 404 }
          : {
              status: 302,
              ...(reason === 'redirect loop' ? { location: '/again' } : {}),
            },
      ),
    );
    await expect(
      downloadFile('https://cdn.example/archive', dest),
    ).rejects.toThrow(
      reason === 'status'
        ? /404/
        : reason === 'missing location'
          ? /Location/
          : /Too many redirects/,
    );
    expect(responses.every((response) => response.destroyed)).toBe(true);
    expect(fs.readdirSync(root)).toEqual([]);
  },
);

it.each([
  'truncated',
  'response error',
  'premature close',
  'disk error',
  'rename error',
  'idle timeout',
])(
  'preserves existing archives and removes private staging after %s',
  async (failure) => {
    fs.writeFileSync(dest, 'previous archive');
    const { responses, requests } = serve({
      stall: failure !== 'truncated' && failure !== 'rename error',
      complete: failure !== 'truncated',
    });
    let output: fs.WriteStream | undefined;
    if (failure === 'disk error') {
      const create = fs.createWriteStream;
      vi.spyOn(fs, 'createWriteStream').mockImplementation((file, options) => {
        output = create(file, options);
        return output;
      });
    }
    if (failure === 'rename error')
      vi.spyOn(fs.promises, 'rename').mockRejectedValueOnce(
        new Error('rename failed'),
      );
    const download = downloadFile('https://cdn.example/archive', dest);
    // Handle rejection immediately while the test injects the failure.
    const outcome = download.catch((error: unknown) => error);
    if (failure !== 'truncated' && failure !== 'rename error') {
      const partial = await stagingFile();
      if (process.platform !== 'win32') {
        expect(fs.statSync(path.dirname(partial)).mode & 0o777).toBe(0o700);
        expect(fs.statSync(partial).mode & 0o777).toBe(0o600);
      }
      if (failure === 'response error')
        responses[0].destroy(new Error('read failed'));
      else if (failure === 'premature close') responses[0].destroy();
      else if (failure === 'idle timeout') requests[0].emit('timeout');
      else {
        // Inject a writer failure through the real stream used by pipeline.
        expect(output).toBeDefined();
        output?.destroy(new Error('test disk failure'));
      }
    }
    expect(await outcome).toBeInstanceOf(Error);
    expect(responses[0].destroyed).toBe(true);
    expect(fs.readFileSync(dest, 'utf8')).toBe('previous archive');
    expect(fs.readdirSync(root)).toEqual(['extension.tar.gz']);
  },
);

it('bounds validation that never resolves by the total deadline', async () => {
  vi.useFakeTimers();
  vi.mocked(validateUrlDestination).mockReturnValue(new Promise(() => {}));
  const outcome = downloadFile('https://cdn.example/archive', dest).catch(
    (error: unknown) => error,
  );
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(await outcome).toMatchObject({
    message: expect.stringMatching(/deadline/),
  });
  expect(https.get).not.toHaveBeenCalled();
  expect(fs.readdirSync(root)).toEqual([]);
});

it.each(['request error', 'pre-header idle timeout'])(
  'releases a failed connection after %s without creating staging',
  async (failure) => {
    const req = Object.assign(new EventEmitter(), {
      destroy: vi.fn((error?: Error) => {
        req.emit('error', error);
        return req;
      }),
    }) as unknown as ClientRequest;
    vi.mocked(https.get).mockReturnValue(req);
    const outcome = downloadFile('https://cdn.example/archive', dest).catch(
      (error: unknown) => error,
    );
    await vi.waitFor(() => expect(https.get).toHaveBeenCalledOnce());
    if (failure === 'request error')
      req.emit('error', new Error('connect failed'));
    else req.emit('timeout');
    expect(await outcome).toBeInstanceOf(Error);
    expect(fs.readdirSync(root)).toEqual([]);
  },
);

it('bounds a live response by the same total deadline and removes staging', async () => {
  vi.useFakeTimers();
  serve({ stall: true });
  const outcome = downloadFile('https://cdn.example/archive', dest).catch(
    (error: unknown) => error,
  );
  await stagingFile();
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(await outcome).toBeInstanceOf(Error);
  expect(fs.readdirSync(root)).toEqual([]);
});
