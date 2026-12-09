/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Compiled downloader wire/cleanup checks through a test-only loopback HTTP adapter. */
import { it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

it.each(['redirect', 'denied redirect', 'truncated body', 'idle timeout'])(
  'runs the compiled archive downloader against a real %s response',
  async (scenario) => {
    const root = await fs.mkdtemp(
      path.join(os.tmpdir(), 'gemmo-download-e2e-'),
    );
    const dest = path.join(root, 'archive');
    await fs.writeFile(dest, 'previous');
    const requests: Array<{ path: string; headers: http.IncomingHttpHeaders }> =
      [];
    const server = http.createServer((req, res) => {
      requests.push({ path: req.url ?? '', headers: req.headers });
      if (scenario === 'redirect' || scenario === 'denied redirect') {
        if (req.url === '/start') {
          res.writeHead(302, {
            Location: `https://${scenario === 'redirect' ? 'cdn.example' : 'denied.example'}/final`,
          });
          res.end('discard this redirect body');
        } else res.end('complete archive');
      } else if (scenario === 'truncated body') {
        res.writeHead(200, { 'Content-Length': 10000 });
        res.write('partial');
        setTimeout(() => res.destroy(), 100);
      } else {
        res.writeHead(200);
        res.write('stalled');
      }
    });
    try {
      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      );
      const address = server.address();
      if (!address || typeof address === 'string')
        throw new Error('No server port');
      const coreUrl = new URL('../packages/core/dist/index.js', import.meta.url)
        .href;
      const downloaderUrl = new URL(
        '../packages/cli/dist/src/config/extensions/github_download.js',
        import.meta.url,
      ).href;
      // The adapter and synthetic public DNS live only in this test child. They
      // route approved HTTPS names to an isolated HTTP server without real DNS,
      // certificates or internet access. Production validation still runs;
      // connection-time private-address rejection has separate unit coverage.
      const script = `
        import https from 'node:https';
        import http from 'node:http';
        import dns from 'node:dns/promises';
        import { syncBuiltinESMExports } from 'node:module';
        dns.lookup = async () => [{ address: '8.8.8.8', family: 4 }];
        https.get = (url, options, callback) => {
          const target = new URL(url);
          if (options.timeout !== 30000) throw new Error('Missing idle timeout');
          return http.get({
            hostname: '127.0.0.1', port: ${address.port}, path: target.pathname,
            headers: options.headers, signal: options.signal,
            timeout: ${scenario === 'idle timeout' ? 100 : 30000},
          }, callback);
        };
        syncBuiltinESMExports();
        const { installEgressGuard } = await import(${JSON.stringify(coreUrl)});
        installEgressGuard({ allowHosts: ['api.github.com', 'cdn.example'] });
        const { downloadFile } = await import(${JSON.stringify(downloaderUrl)});
        try {
          await downloadFile('https://api.github.com/start', ${JSON.stringify(dest)}, {
            headers: { Cookie: 'custom-cookie', 'X-Api-Key': 'custom-key' },
          });
          process.stdout.write('completed');
        } catch { process.stdout.write('failed'); }
      `;
      const { stdout, stderr } = await promisify(execFile)(
        process.execPath,
        ['--input-type=module', '--eval', script],
        {
          env: { ...process.env, GITHUB_TOKEN: 'wire-token-canary' },
          timeout: 15_000,
        },
      );
      expect(stderr).toBe('');
      expect(requests[0].headers.authorization).toBe('token wire-token-canary');
      if (scenario === 'redirect') {
        expect(stdout).toBe('completed');
        expect(requests).toHaveLength(2);
        expect(requests[1].headers.authorization).toBeUndefined();
        expect(requests[1].headers.cookie).toBeUndefined();
        expect(requests[1].headers['x-api-key']).toBeUndefined();
        expect(await fs.readFile(dest, 'utf8')).toBe('complete archive');
        if (process.platform !== 'win32')
          expect((await fs.stat(dest)).mode & 0o777).toBe(0o600);
      } else {
        expect(stdout).toBe('failed');
        expect(requests).toHaveLength(1);
        expect(await fs.readFile(dest, 'utf8')).toBe('previous');
      }
      expect(await fs.readdir(root)).toEqual(['archive']);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await fs.rm(root, { recursive: true, force: true });
    }
  },
);
