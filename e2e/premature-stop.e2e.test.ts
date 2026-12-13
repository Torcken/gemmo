/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Regression: reading then promising an edit must not end the task. */
import { afterEach, beforeEach, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createEnv, type E2EEnv } from './harness.js';
import {
  doneFrame,
  textFrame,
  toolCallFrame,
} from '../packages/core/dist/src/providers/ollama/testing/mockOllamaServer.js';
import type { OllamaChatRequest } from '../packages/core/dist/src/providers/ollama/wireTypes.js';

let env: E2EEnv;
beforeEach(async () => {
  env = await createEnv();
});
afterEach(async () => {
  await env.cleanup();
});
const read = () => ({
  frames: [
    toolCallFrame({ name: 'read_file', args: { file_path: 'math.js' } }),
    doneFrame(),
  ],
});
const promise = () => ({
  frames: [
    textFrame('I will edit math.js to fix the subtraction bug.'),
    doneFrame(),
  ],
});
const write = () => ({
  frames: [
    toolCallFrame({
      name: 'write_file',
      args: {
        file_path: 'math.js',
        content: 'export function add(a, b) { return a + b; }\n',
      },
    }),
    doneFrame(),
  ],
});
const prompt = 'Fix the subtraction bug in math.js.';
const list = () => ({
  frames: [
    toolCallFrame({ name: 'list_directory', args: { dir_path: '.' } }),
    doneFrame(),
  ],
});
const inspectTarget = () => ({
  frames: [
    textFrame('Now I will read `math.js` to locate the calculation.'),
    doneFrame(),
  ],
});

it('continues after navigation and a promise to inspect the unopened edit target', async () => {
  env.write('guide.txt', 'Addition should add both operands.');
  env.mock.enqueueChat(
    list(),
    {
      frames: [
        toolCallFrame({ name: 'read_file', args: { file_path: 'guide.txt' } }),
        doneFrame(),
      ],
    },
    inspectTarget(),
    read(),
    write(),
    { frames: [textFrame('Fixed.'), doneFrame()] },
  );
  const result = await env.run([
    '--skip-trust',
    '--approval-mode',
    'auto_edit',
    '-p',
    'Goal: Fix math.js. Read the guide first.',
  ]);
  expect(result.code, result.stderr).toBe(0);
  expect(env.mock.chatRequests()).toHaveLength(6);
  expect(env.read('math.js')).toContain('a + b');
});

it('does not revive a pending edit after a failed directory listing and a later successful read', async () => {
  env.mock.enqueueChat(
    {
      frames: [
        toolCallFrame({
          name: 'list_directory',
          args: { dir_path: 'missing-directory' },
        }),
        doneFrame(),
      ],
    },
    read(),
    promise(),
  );
  await env.run([
    '--skip-trust',
    '--approval-mode',
    'auto_edit',
    '-p',
    'Fix math.js.',
  ]);
  expect(env.mock.chatRequests()).toHaveLength(3);
  expect(env.read('math.js')).toContain('a - b');
});

it('spends the edit reminder on a persistent read loop without scheduling a second follow-up', async () => {
  const files = Array.from({ length: 7 }, (_, i) => `guide-${i}.txt`);
  files.forEach((file) => env.write(file, `reference: ${file}`));
  const reads = [...files, ...files, ...files];
  env.mock.enqueueChat(
    list(),
    ...reads.map((file, i) => ({
      frames: [
        toolCallFrame({
          id: `guide-${i}`,
          name: 'read_file',
          args: { file_path: file },
        }),
        doneFrame({ prompt: 4800 }),
      ],
    })),
    inspectTarget(),
  );
  const result = await env.run([
    '--skip-trust',
    '--approval-mode',
    'auto_edit',
    '--output-format',
    'json',
    '-p',
    'Task: Fix math.js. Inspect the reference files first.',
  ]);
  expect(result.code, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout).stats.ollama.fileProgressHints).toBe(2);
  const requests = env.mock
    .chatRequests()
    .map((r) => r.body as OllamaChatRequest);
  // Listing, 21 reads and the final answer; no recursive turn after the
  // inline recovery. Both hints follow the actual result, which is intact.
  expect(requests).toHaveLength(reads.length + 2);
  const lastMessages = requests.map((r) => r.messages.at(-1));
  expect(lastMessages[14]?.content).toContain('Repeated reads');
  expect(lastMessages[20]?.content).toContain('requested change to `math.js`');
  expect(requests[20].messages.at(-2)).toMatchObject({
    role: 'tool',
    content: 'reference: guide-4.txt',
    tool_call_id: expect.stringContaining('guide-18'),
  });
  expect(env.read('math.js')).toContain('a - b');
});

it('continues once after a successful read and an unfulfilled edit announcement', async () => {
  env.mock.enqueueChat(read(), promise(), write(), {
    frames: [textFrame('Fixed.'), doneFrame()],
  });
  const result = await env.run([
    '--skip-trust',
    '--approval-mode',
    'auto_edit',
    '-p',
    prompt,
  ]);
  expect(result.code, result.stderr).toBe(0);
  expect(env.read('math.js')).toContain('a + b');
  expect(env.mock.chatRequests()).toHaveLength(4);
});

it('continues after an unfulfilled announcement using add/extend verbs', async () => {
  env.mock.enqueueChat(
    read(),
    {
      frames: [
        textFrame('I will extend math.js with the missing parameter.'),
        doneFrame(),
      ],
    },
    write(),
    { frames: [textFrame('Fixed.'), doneFrame()] },
  );
  const result = await env.run([
    '--skip-trust',
    '--approval-mode',
    'auto_edit',
    '-p',
    'Extend math.js to support an optional parameter.',
  ]);
  expect(result.code, result.stderr).toBe(0);
  expect(env.read('math.js')).toContain('a + b');
  expect(env.mock.chatRequests()).toHaveLength(4);
});

it('continues after a plan-only answer when the request names no file', async () => {
  env.mock.enqueueChat(
    read(),
    {
      frames: [
        textFrame(
          'I will first examine the spec, then fix the bug in math.js.',
        ),
        doneFrame(),
      ],
    },
    write(),
    { frames: [textFrame('Fixed.'), doneFrame()] },
  );
  const result = await env.run([
    '--skip-trust',
    '--approval-mode',
    'auto_edit',
    '-p',
    'The tests are failing. Find the bug and fix it.',
  ]);
  expect(result.code, result.stderr).toBe(0);
  expect(env.read('math.js')).toContain('a + b');
  expect(env.mock.chatRequests()).toHaveLength(4);
});

it('sends at most one reminder', async () => {
  env.mock.enqueueChat(read(), promise(), promise());
  await env.run(['--skip-trust', '--approval-mode', 'auto_edit', '-p', prompt]);
  expect(env.mock.chatRequests()).toHaveLength(3);
  expect(env.read('math.js')).toContain('a - b');
});

it('also recovers when the successful read was project configuration', async () => {
  env.write('package.json', '{"type":"module"}');
  env.mock.enqueueChat(
    {
      frames: [
        toolCallFrame({
          name: 'read_file',
          args: { file_path: 'package.json' },
        }),
        doneFrame(),
      ],
    },
    promise(),
    write(),
    { frames: [textFrame('Fixed.'), doneFrame()] },
  );
  await env.run([
    '--skip-trust',
    '--approval-mode',
    'auto_edit',
    '-p',
    `${prompt} Do not change tests.`,
  ]);
  expect(env.read('math.js')).toContain('a + b');
  expect(env.mock.chatRequests()).toHaveLength(4);
});

it.each([[], ['--approval-mode', 'plan']])(
  'preserves read-only/plan mode: %j',
  async (...args) => {
    env.mock.enqueueChat(read(), promise());
    await env.run(['--skip-trust', ...args, '-p', prompt]);
    expect(env.mock.chatRequests()).toHaveLength(2);
    expect(env.read('math.js')).toContain('a - b');
  },
);

it('does not continue an explanation request', async () => {
  env.mock.enqueueChat(read(), promise());
  await env.run([
    '--skip-trust',
    '--approval-mode',
    'auto_edit',
    '-p',
    'Explain math.js.',
  ]);
  expect(env.mock.chatRequests()).toHaveLength(2);
});

it('does not take an edit target from attached file contents', async () => {
  env.write('notes.txt', 'The bug is in math.js.');
  env.mock.enqueueChat(read(), promise());
  await env.run([
    '--skip-trust',
    '--approval-mode',
    'auto_edit',
    '-p',
    'Fix the bug described in @notes.txt.',
  ]);
  expect(env.mock.chatRequests()).toHaveLength(2);
  expect(env.read('math.js')).toContain('a - b');
});

it('respects an explicit no-edit constraint', async () => {
  env.mock.enqueueChat(read(), promise());
  await env.run([
    '--skip-trust',
    '--approval-mode',
    'auto_edit',
    '-p',
    'Fix math.js. Do not edit; just explain the change.',
  ]);
  expect(env.mock.chatRequests()).toHaveLength(2);
});

it('respects a no-edit constraint naming the target', async () => {
  env.mock.enqueueChat(read(), promise());
  await env.run([
    '--skip-trust',
    '--approval-mode',
    'auto_edit',
    '-p',
    'Fix math.js. Do not edit math.js.',
  ]);
  expect(env.mock.chatRequests()).toHaveLength(2);
});

it('does not continue after a failed read', async () => {
  env.mock.enqueueChat(
    {
      frames: [
        toolCallFrame({ name: 'read_file', args: { file_path: 'missing.js' } }),
        doneFrame(),
      ],
    },
    { frames: [textFrame('I will fix missing.js.'), doneFrame()] },
  );
  await env.run([
    '--skip-trust',
    '--approval-mode',
    'auto_edit',
    '-p',
    'Fix missing.js.',
  ]);
  expect(env.mock.chatRequests()).toHaveLength(2);
});

it('does not bypass approval or retry after a recovery tool is denied', async () => {
  env.mock.enqueueChat(
    read(),
    promise(),
    {
      frames: [
        toolCallFrame({
          name: 'run_shell_command',
          args: {
            command: "node -e \"require('fs').writeFileSync('side.txt', 'x')\"",
          },
        }),
        doneFrame(),
      ],
    },
    promise(),
  );
  await env.run(['--skip-trust', '--approval-mode', 'auto_edit', '-p', prompt]);
  expect(env.exists('side.txt')).toBe(false);
  expect(env.mock.chatRequests()).toHaveLength(4);
  expect(JSON.stringify(env.mock.chatRequests().at(-1)?.body)).toContain(
    'denied',
  );
});

it('does not continue after an existing mutation attempt', async () => {
  env.mock.enqueueChat(read(), write(), promise());
  await env.run(['--skip-trust', '--approval-mode', 'auto_edit', '-p', prompt]);
  expect(env.mock.chatRequests()).toHaveLength(3);
});

function settings(value: object) {
  fs.mkdirSync(path.join(env.home, '.gemmo'), { recursive: true });
  fs.writeFileSync(
    path.join(env.home, '.gemmo/settings.json'),
    JSON.stringify(value),
  );
}

it('preserves session turn limits', async () => {
  settings({ model: { maxSessionTurns: 2 } });
  env.mock.enqueueChat(read(), promise(), write());
  await env.run(['--skip-trust', '--approval-mode', 'auto_edit', '-p', prompt]);
  expect(env.mock.chatRequests()).toHaveLength(2);
  expect(env.read('math.js')).toContain('a - b');
});

it('preserves the wall-clock run limit', async () => {
  settings({ model: { maxRunMinutes: 0.001 } });
  env.mock.enqueueChat({ ...read(), headerDelayMs: 200 }, promise(), write());
  const result = await env.run([
    '--skip-trust',
    '--approval-mode',
    'auto_edit',
    '-p',
    prompt,
  ]);
  expect(env.mock.chatRequests().length).toBeLessThanOrEqual(1);
  expect(env.read('math.js')).toContain('a - b');
  expect(result.stdout + result.stderr).toMatch(/time budget/);
});
