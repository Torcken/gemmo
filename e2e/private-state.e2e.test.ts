/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Cross-process regression for compiled policy-integrity cache updates. */
import { it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

it('preserves simultaneous policy approvals from separate processes in private storage', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-integrity-e2e-'));
  const moduleUrl = new URL(
    '../packages/core/dist/src/policy/integrity.js',
    import.meta.url,
  ).href;
  const workers = Array.from({ length: 8 }, (_, index) => {
    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `
          import { PolicyIntegrityManager } from ${JSON.stringify(moduleUrl)};
          process.umask(0o022);
          const go = new Promise(resolve => process.once('message', resolve));
          process.send('ready');
          await go;
          await new PolicyIntegrityManager().acceptIntegrity('workspace', 'worker-${index}', 'hash-${index}');
          process.disconnect();
        `,
      ],
      {
        env: { ...process.env, GEMMO_HOME: home, SANDBOX: '' },
        stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      },
    );
    let stderr = '';
    child.stderr?.on('data', (data) => {
      stderr += String(data);
    });
    const done = once(child, 'close');
    const ready = Promise.race([
      once(child, 'message'),
      done.then(() => {
        throw new Error(`Integrity writer exited before readiness: ${stderr}`);
      }),
    ]);
    return { child, ready, done, stderr: () => stderr };
  });
  const deadline = setTimeout(() => {
    for (const { child } of workers) child.kill('SIGKILL');
  }, 20_000);
  try {
    // All workers must reach the same barrier before any writer is released.
    await Promise.all(workers.map(({ ready }) => ready));
    for (const { child } of workers) child.send('go');
    const results = await Promise.all(workers.map(({ done }) => done));
    for (const [index, [code, signal]] of results.entries()) {
      expect(signal, workers[index].stderr()).toBeNull();
      expect(code, workers[index].stderr()).toBe(0);
    }
    const directory = path.join(home, '.gemmo');
    const file = path.join(directory, 'policy_integrity.json');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual(
      Object.fromEntries(
        workers.map((_, index) => [
          `workspace:worker-${index}`,
          `hash-${index}`,
        ]),
      ),
    );
    expect(fs.readdirSync(directory)).toEqual(['policy_integrity.json']);
    if (process.platform !== 'win32') {
      expect(fs.statSync(directory).mode & 0o777).toBe(0o700);
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    }
  } finally {
    clearTimeout(deadline);
    for (const { child } of workers) child.kill('SIGKILL');
    await Promise.allSettled(workers.map(({ done }) => done));
    fs.rmSync(home, { recursive: true, force: true });
  }
});
