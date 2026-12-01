/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Versioned errors, option-aware aliases and private startup state. */
import { afterEach, beforeEach, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createEnv, type E2EEnv } from './harness.js';
import {
  textFrame,
  doneFrame,
} from '../packages/core/dist/src/providers/ollama/testing/mockOllamaServer.js';
let env: E2EEnv;
beforeEach(async () => {
  env = await createEnv();
});
afterEach(async () => {
  await env.cleanup();
});

it('runs an option-first alias with the requested model and original task', async () => {
  env.mock.enqueueChat({ frames: [textFrame('completed'), doneFrame()] });
  const result = await env.run([
    '--skip-trust',
    'run',
    '--model',
    'gemma4:12b',
    'Explain math.js.',
  ]);
  expect(result.code, result.stderr).toBe(0);
  expect(JSON.stringify(env.mock.chatRequests()[0].body)).toContain(
    'Explain math.js.',
  );
});

it.each(['json', 'stream-json'])(
  'returns versioned %s for untrusted, missing-model and usage failures',
  async (format) => {
    for (const [args, code] of [
      [['-p', 'hello'], 55],
      [['--skip-trust', '--model', 'gemma4:missing', '-p', 'hello'], 1],
      [['--skip-trust', '--approval-mode', 'invalid', '-p', 'hello'], 2],
    ] as const) {
      const result = await env.run(['--output-format', format, ...args]);
      expect(result.code, result.stderr).toBe(code);
      const lines =
        format === 'json'
          ? [JSON.parse(result.stdout)]
          : result.stdout
              .trim()
              .split('\n')
              .map((line) => JSON.parse(line));
      expect(lines.at(-1)).toMatchObject({
        schema_version: 1,
        ...(format === 'stream-json'
          ? { type: 'result', status: 'error' }
          : {}),
      });
      expect(lines.at(-1).error).toBeDefined();
    }
  },
);

it('returns a failed process status when a stream ends before its terminal frame', async () => {
  // Upstream retries truncated streams; exhaust each attempt without a done frame.
  for (let index = 0; index < 20; index++)
    env.mock.enqueueChat({
      frames: [textFrame('partial')],
      truncateAfterFrames: 1,
    });
  const result = await env.run([
    '--skip-trust',
    '--output-format',
    'stream-json',
    '-p',
    'hello',
  ]);
  expect(result.code, result.stderr).toBe(1);
  const events = result.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  expect(events.at(-1)).toMatchObject({
    schema_version: 1,
    type: 'result',
    status: 'error',
  });
});

it('ignores a warning planted in the shared temporary-file location', async () => {
  const temporary = path.join(env.home, 'tmp');
  fs.mkdirSync(temporary);
  const planted = path.join(temporary, 'gemini-cli-warnings.txt');
  fs.writeFileSync(planted, 'PLANTED_WARNING_SENTINEL');
  const result = await env.run(['--skip-trust', '-p', 'hello'], {
    env: { TMPDIR: temporary },
  });
  expect(result.code, result.stderr).toBe(0);
  expect(result.stdout + result.stderr).not.toContain(
    'PLANTED_WARNING_SENTINEL',
  );
  expect(fs.readFileSync(planted, 'utf8')).toBe('PLANTED_WARNING_SENTINEL');
});
