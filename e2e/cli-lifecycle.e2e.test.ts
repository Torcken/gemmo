/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Compiled CLI regressions for delayed pipelines, fatal exits and bounded termination. */
import { it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { createEnv } from './harness.js';
import {
  doneFrame,
  textFrame,
} from '../packages/core/dist/src/providers/ollama/testing/mockOllamaServer.js';

it('preserves delayed piped input in the outgoing prompt', async () => {
  const env = await createEnv();
  try {
    env.mock.enqueueChat({ frames: [textFrame('received'), doneFrame()] });
    const result = await env.run(
      ['--skip-trust', '-p', 'summarize the input'],
      {
        input: 'delayed private pipeline 한😀',
        inputDelayMs: 2500,
      },
    );
    expect(result.code, result.stderr).toBe(0);
    const requests = JSON.stringify(env.mock.chatRequests());
    expect(requests).toContain('delayed private pipeline 한😀');
    expect(requests).toContain('summarize the input');
  } finally {
    await env.cleanup();
  }
});

it.each([false, true])(
  'handles an injected headless rejection (cancellation=%s)',
  async (cancelled) => {
    const env = await createEnv();
    try {
      // Fault injection stays in the test preload, with no production test flags.
      // Inject only once the CLI's actual handler has been installed.
      const preload = path.join(env.home, 'inject-rejection.mjs');
      fs.writeFileSync(
        preload,
        `
        const on = process.on;
        process.on = function(event, listener) {
          const result = Reflect.apply(on, this, [event, listener]);
          if (event === 'unhandledRejection' && listener.geminiListener === true) {
            setTimeout(() => Promise.reject(${
              cancelled
                ? "new DOMException('expected cancellation', 'AbortError')"
                : "new Error('injected headless failure')"
            }), 0);
          }
          return result;
        };
      `,
      );
      env.mock.enqueueChat({ frames: [textFrame('completed'), doneFrame()] });
      const result = await env.run(['--skip-trust', '-p', 'hello'], {
        env: { NODE_OPTIONS: `--import=${pathToFileURL(preload).href}` },
      });
      expect(result.code, result.stderr).toBe(cancelled ? 0 : 1);
      if (!cancelled) {
        expect(result.stderr).toContain(
          'CRITICAL: Unhandled Promise Rejection',
        );
        expect(result.stderr).toContain('injected headless failure');
        expect(result.stderr).not.toContain('/bug');
      }
    } finally {
      await env.cleanup();
    }
  },
);

// POSIX signal semantics (null signal, exit code 143) do not exist on Windows.
it.skipIf(process.platform === 'win32')(
  'terminates the compiled shutdown helper on SIGTERM even when cleanup was already hung',
  async () => {
    const cleanupModule = new URL(
      '../packages/cli/dist/src/utils/cleanup.js',
      import.meta.url,
    ).href;
    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `
    import { registerCleanup, runExitCleanup, setupSignalHandlers } from ${JSON.stringify(cleanupModule)};
    registerCleanup(() => new Promise(() => {}));
    setupSignalHandlers();
    void runExitCleanup();
    setInterval(() => {}, 1000);
    process.send('ready');
  `,
      ],
      { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] },
    );
    let stderr = '';
    child.stderr?.on('data', (data) => {
      stderr += String(data);
    });
    const closed = once(child, 'close');
    const deadline = setTimeout(() => child.kill('SIGKILL'), 15000);
    try {
      await Promise.race([
        once(child, 'message'),
        closed.then(() => {
          throw new Error(`Shutdown helper exited before readiness: ${stderr}`);
        }),
      ]);
      child.kill('SIGTERM');
      const [code, signal] = await closed;
      expect(signal, stderr).toBeNull();
      expect(code, stderr).toBe(143);
      expect(stderr).toContain('Cleanup timed out, forcing exit');
    } finally {
      clearTimeout(deadline);
      child.kill('SIGKILL');
      await closed;
    }
  },
);
