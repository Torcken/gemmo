/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OllamaClient } from './client.js';
import { OllamaErrorKind } from './errors.js';
import {
  doneFrame,
  closedLoopbackUrl,
  startMockOllama,
  textFrame,
  toolCallFrame,
  type MockOllama,
} from './testing/mockOllamaServer.js';
import type { OllamaChatResponse } from './wireTypes.js';
import http from 'node:http';
import { getGlobalDispatcher, setGlobalDispatcher, MockAgent } from 'undici';
import type { AddressInfo } from 'node:net';

let mock: MockOllama;
let client: OllamaClient;

beforeEach(async () => {
  mock = await startMockOllama();
  client = new OllamaClient({ endpoint: mock.url, streamIdleTimeoutMs: 300 });
});

afterEach(async () => {
  await mock.close();
});

async function drain(gen: AsyncIterable<OllamaChatResponse>) {
  const frames: OllamaChatResponse[] = [];
  for await (const f of gen) frames.push(f);
  return frames;
}

const req = {
  model: 'gemma4:12b',
  messages: [{ role: 'user' as const, content: 'hi' }],
  stream: true,
};

describe('OllamaClient metadata', () => {
  it('bypasses a global dispatcher that would proxy or block inference', async () => {
    const original = getGlobalDispatcher();
    const globalProxy = new MockAgent();
    globalProxy.disableNetConnect();
    setGlobalDispatcher(globalProxy);
    try {
      expect(await client.version()).toBe('0.30.11');
    } finally {
      setGlobalDispatcher(original);
      await globalProxy.close();
    }
  });

  it('does not redirect a prompt-bearing POST to another local service', async () => {
    const redirector = http.createServer((_request, response) => {
      response.writeHead(307, { location: `${mock.url}/api/chat` });
      response.end();
    });
    await new Promise<void>((resolve) =>
      redirector.listen(0, '127.0.0.1', resolve),
    );
    try {
      const port = (redirector.address() as AddressInfo).port;
      const redirected = new OllamaClient({
        endpoint: `http://127.0.0.1:${port}`,
      });
      await expect(redirected.chat(req)).rejects.toThrow();
      expect(mock.chatRequests()).toHaveLength(0);
    } finally {
      await new Promise<void>((resolve) => redirector.close(() => resolve()));
    }
  });
  it('reads version, tags and show', async () => {
    expect(await client.version()).toBe('0.30.11');
    expect((await client.listModels()).map((m) => m.name)).toContain(
      'gemma4:12b',
    );
    const show = await client.showModel('gemma4:12b');
    expect(show.model_info?.['general.architecture']).toBe('gemma4');
  });

  it('maps a 404 from /api/show to MODEL_NOT_FOUND', async () => {
    await expect(client.showModel('nope:1b')).rejects.toMatchObject({
      kind: OllamaErrorKind.MODEL_NOT_FOUND,
    });
  });

  it('reports connection refused when no daemon is listening', async () => {
    const dead = new OllamaClient({ endpoint: await closedLoopbackUrl() });
    await expect(dead.version()).rejects.toMatchObject({
      kind: OllamaErrorKind.CONNECTION_REFUSED,
    });
  });

  it('rejects a responder that is not Ollama', async () => {
    const fake = new OllamaClient({
      fetch: async () => new Response('<html>hi</html>', { status: 200 }),
    });
    await expect(fake.version()).rejects.toMatchObject({
      kind: OllamaErrorKind.INVALID_RESPONSE,
    });
  });
});

describe('OllamaClient.chatStream', () => {
  it('yields frames assembled across 3-byte chunks', async () => {
    mock.enqueueChat({
      frames: [textFrame('Hel'), textFrame('lo é'), doneFrame()],
      chunkBytes: 3,
    });
    const frames = await drain(client.chatStream(req));
    expect(frames.map((f) => f.message?.content).join('')).toBe('Hello é');
    expect(frames.at(-1)?.done).toBe(true);
  });

  it('passes complete tool calls through', async () => {
    mock.enqueueChat({
      frames: [
        toolCallFrame({
          id: 'c1',
          name: 'read_file',
          args: { file_path: 'a' },
        }),
        doneFrame(),
      ],
    });
    const frames = await drain(client.chatStream(req));
    expect(frames[0].message?.tool_calls?.[0].function.name).toBe('read_file');
  });

  // Regression guard: a connection closed mid-answer must never look complete.
  it('throws STREAM_TRUNCATED when the stream ends without done', async () => {
    mock.enqueueChat({
      frames: [textFrame('partial'), textFrame('more'), doneFrame()],
      truncateAfterFrames: 1,
    });
    await expect(drain(client.chatStream(req))).rejects.toMatchObject({
      kind: OllamaErrorKind.STREAM_TRUNCATED,
    });
  });

  it('surfaces an in-band error frame as a classified error', async () => {
    mock.enqueueChat({
      frames: [
        textFrame('a'),
        {
          error: 'model requires more system memory (12 GiB) than is available',
        },
      ],
    });
    await expect(drain(client.chatStream(req))).rejects.toMatchObject({
      kind: OllamaErrorKind.RESOURCE_EXHAUSTED,
    });
  });

  // Ollama 0.40.16 wording, seen on an 8 GiB MacBook Air M1.
  it('maps the Ollama 0.40 "requires … but only … available" error to RESOURCE_EXHAUSTED', async () => {
    mock.enqueueChat({
      frames: [],
      status: 500,
      errorBody: {
        error:
          'model requires 6.9 GiB but only 4.8 GiB are available (after 512.0 MiB overhead)',
      },
    });
    await expect(drain(client.chatStream(req))).rejects.toMatchObject({
      kind: OllamaErrorKind.RESOURCE_EXHAUSTED,
    });
  });

  it('maps HTTP 500 out-of-memory bodies to RESOURCE_EXHAUSTED', async () => {
    mock.enqueueChat({
      frames: [],
      status: 500,
      errorBody: { error: 'cudaMalloc failed: out of memory' },
    });
    await expect(drain(client.chatStream(req))).rejects.toMatchObject({
      kind: OllamaErrorKind.RESOURCE_EXHAUSTED,
      status: 500,
    });
  });

  it('reports MODEL_NOT_FOUND for an uninstalled model', async () => {
    await expect(
      drain(client.chatStream({ ...req, model: 'gemma4:31b' })),
    ).rejects.toMatchObject({
      kind: OllamaErrorKind.MODEL_NOT_FOUND,
    });
  });

  it('times out a stalled stream via the idle watchdog', async () => {
    mock.enqueueChat({
      frames: [textFrame('a'), textFrame('b'), doneFrame()],
      delayMs: 1000,
    });
    await expect(drain(client.chatStream(req))).rejects.toMatchObject({
      kind: OllamaErrorKind.TIMEOUT,
    });
  });

  it('does not count a suspended consumer as daemon silence', async () => {
    mock.enqueueChat({
      frames: [textFrame('first'), doneFrame()],
      delayMs: 500,
    });
    const paced = new OllamaClient({
      endpoint: mock.url,
      streamIdleTimeoutMs: 200,
    });
    const stream = paced.chatStream(req);
    expect((await stream.next()).value?.message?.content).toBe('first');
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect((await stream.next()).value?.done).toBe(true);
    await stream.return();
  });

  it('reports user cancellation as CANCELLED, not TIMEOUT', async () => {
    mock.enqueueChat({
      frames: [textFrame('a'), textFrame('b'), doneFrame()],
      delayMs: 100,
    });
    const ac = new AbortController();
    const gen = client.chatStream(req, ac.signal);
    const first = await gen.next();
    expect(first.value?.message?.content).toBe('a');
    ac.abort();
    await expect(gen.next()).rejects.toMatchObject({
      kind: OllamaErrorKind.CANCELLED,
    });
  });

  it('forces stream:true and sends the request body verbatim otherwise', async () => {
    mock.enqueueChat({ frames: [doneFrame()] });
    await drain(
      client.chatStream({ ...req, stream: false, options: { num_ctx: 9000 } }),
    );
    expect(mock.chatRequests()[0].body).toMatchObject({
      stream: true,
      options: { num_ctx: 9000 },
    });
  });
});

describe('OllamaClient.chat (non-streamed)', () => {
  it('returns a single merged reply', async () => {
    mock.enqueueChat({
      frames: [textFrame('one '), textFrame('two'), doneFrame()],
    });
    const r = await client.chat(req);
    expect(r.message?.content).toBe('one two');
    expect(r.done).toBe(true);
  });
});

describe('OllamaClient.pullModel', () => {
  it('times out a pull that stops producing progress and releases the request', async () => {
    let aborted = false;
    const stalled = new OllamaClient({
      streamIdleTimeoutMs: 20,
      fetch: async (_url, init) =>
        new Response(
          new ReadableStream({
            start(controller) {
              init.signal?.addEventListener(
                'abort',
                () => {
                  aborted = true;
                  controller.error(new DOMException('Aborted', 'AbortError'));
                },
                { once: true },
              );
            },
          }),
        ),
    });
    await expect(async () => {
      for await (const _frame of stalled.pullModel('gemma4:e4b')) {
        // No frames arrive.
      }
    }).rejects.toMatchObject({ kind: OllamaErrorKind.TIMEOUT });
    expect(aborted).toBe(true);
  });

  it('bounds HTTP error reads and cancels the remaining body', async () => {
    let reads = 0;
    let cancelled = false;
    const hostile = new OllamaClient({
      fetch: async () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              reads++;
              controller.enqueue(
                new TextEncoder().encode('x'.repeat(32 * 1024)),
              );
            },
            cancel() {
              cancelled = true;
            },
          }),
          { status: 500 },
        ),
    });
    await expect(hostile.version()).rejects.toMatchObject({ status: 500 });
    expect(cancelled).toBe(true);
    expect(reads).toBeLessThanOrEqual(3);
  });
  it('streams progress frames', async () => {
    const statuses: string[] = [];
    for await (const p of client.pullModel('gemma4:e2b'))
      statuses.push(p.status ?? '');
    expect(statuses.at(-1)).toBe('success');
  });
});
