/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Cross-process reservation lifetimes prevent one container launch from deleting another launch's bind sources. */
import { it, expect } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Sandbox workspace reservations use bind mounts, which are POSIX-only.
it.skipIf(process.platform === 'win32').each([false, true])(
  'keeps reserved sources alive across processes (first holder crashes=%s)',
  async (crash) => {
    const root = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-reservation-e2e-')),
    );
    const repo = path.join(root, 'repo');
    fs.mkdirSync(repo);
    execFileSync('git', ['init', '-q', repo]);
    const planner = new URL(
      '../packages/cli/dist/src/utils/sandboxWorkspaceMounts.js',
      import.meta.url,
    ).href;
    const workers: Array<{
      child: ReturnType<typeof spawn>;
      closed: Promise<unknown[]>;
      stderr: () => string;
    }> = [];
    const launch = async () => {
      const child = spawn(
        process.execPath,
        [
          '--input-type=module',
          '--eval',
          `
      import { prepareWorkspaceMounts } from ${JSON.stringify(planner)};
      const plan = prepareWorkspaceMounts([{ source:${JSON.stringify(repo)}, target:${JSON.stringify(repo)}, readOnly:false }]);
      process.send('ready');
      await new Promise(resolve => process.once('message', resolve));
      plan.cleanup();
      process.disconnect();
    `,
        ],
        {
          env: {
            ...process.env,
            GEMMO_HOME: path.join(root, 'home'),
            SANDBOX: '',
          },
          stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
        },
      );
      let stderr = '';
      child.stderr?.on('data', (data) => {
        stderr += String(data);
      });
      const closed = once(child, 'close');
      const worker = { child, closed, stderr: () => stderr };
      workers.push(worker);
      await Promise.race([
        once(child, 'message'),
        closed.then(() => {
          throw new Error(`Reservation child exited early: ${stderr}`);
        }),
      ]);
      return worker;
    };
    const stop = async (worker: Awaited<ReturnType<typeof launch>>) => {
      worker.child.send('release');
      expect(await worker.closed, worker.stderr()).toEqual([0, null]);
    };
    const deadline = setTimeout(() => {
      for (const { child } of workers) child.kill('SIGKILL');
    }, 30000);
    try {
      const first = await launch();
      let second: Awaited<ReturnType<typeof launch>>;
      if (crash) {
        first.child.kill('SIGKILL');
        await first.closed;
        second = await launch(); // Prune the dead owner and reserve safely again.
      } else {
        second = await launch();
        await stop(first);
      }
      expect(fs.existsSync(path.join(repo, '.gemmo'))).toBe(true);
      expect(fs.existsSync(path.join(repo, '.git/commondir'))).toBe(true);
      const third = await launch();
      await stop(second);
      expect(fs.existsSync(path.join(repo, '.git/config.worktree'))).toBe(true);
      await stop(third);
      expect(fs.existsSync(path.join(repo, '.gemmo'))).toBe(false);
      expect(fs.existsSync(path.join(repo, '.git/commondir'))).toBe(false);
      const ledger = path.join(
        root,
        'home/.gemmo/sandbox-mounts/reservations.json',
      );
      expect(JSON.parse(fs.readFileSync(ledger, 'utf8'))).toEqual({
        leases: {},
        records: [],
      });
      if (process.platform !== 'win32') {
        expect(fs.statSync(ledger).mode & 0o777).toBe(0o600);
        expect(fs.statSync(path.dirname(ledger)).mode & 0o777).toBe(0o700);
      }
    } finally {
      clearTimeout(deadline);
      for (const { child } of workers) child.kill('SIGKILL');
      await Promise.allSettled(workers.map(({ closed }) => closed));
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);
