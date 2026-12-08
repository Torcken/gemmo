/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Real child-process regressions for private, large UTF-8 sandbox input replay. */
import { describe, it, expect } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { spawnSandboxProcess } from './sandboxProcess.js';

describe('sandbox stdin transport', () => {
  it('replays large UTF-8 input through a pipe without putting it in argv or environment', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'gemmo-stdin-'));
    // Exceeds per-argument OS limits and pipe capacity; exercises backpressure.
    const input = 'private pipeline 한😀\n'.repeat(100000);
    const digest = createHash('sha256').update(input).digest('hex');
    const script = `
      import fs from 'node:fs';
      import { createHash } from 'node:crypto';
      const chunks = [];
      for await (const chunk of process.stdin) chunks.push(chunk);
      const input = Buffer.concat(chunks);
      fs.writeFileSync(process.argv[1], JSON.stringify({
        digest: createHash('sha256').update(input).digest('hex'),
        bytes: input.length, argv: process.argv, env: process.env,
      }), { mode: 0o600 });
    `;
    try {
      // The same input must survive both the first launch and a restart.
      for (let attempt = 0; attempt < 2; attempt++) {
        const output = path.join(root, `result-${attempt}.json`);
        const child = spawnSandboxProcess(
          process.execPath,
          ['--input-type=module', '--eval', script, output],
          { env: {} },
          input,
        );
        const [code] = await once(child, 'close');
        expect(code).toBe(0);
        const result = JSON.parse(await fs.readFile(output, 'utf8')) as {
          digest: string;
          bytes: number;
          argv: string[];
          env: Record<string, string>;
        };
        expect(result.digest).toBe(digest);
        expect(result.bytes).toBe(Buffer.byteLength(input));
        expect(JSON.stringify([result.argv, result.env])).not.toContain(
          'private pipeline',
        );
      }
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('tolerates a child that exits without consuming its piped input', async () => {
    const child = spawnSandboxProcess(
      process.execPath,
      ['--eval', 'process.exit(0)'],
      { env: {} },
      'x'.repeat(8 * 1024 * 1024),
    );
    const [code] = await once(child, 'close');
    expect(code).toBe(0);
  });
});
