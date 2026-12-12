/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Keep the full prompt budget across a real CLI compression restart. */
import { afterEach, beforeEach, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { blockedEgress, createEnv, type E2EEnv } from './harness.js';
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

it('bounds a pending file result on the wire after compression and retains the complete output locally', async () => {
  const context = 8192;
  const prompt =
    'Read primer.txt and then large.txt. Do not edit any files. ' +
    'Preserve the exact constraint KEEP-EXACT-BOUNDARY-17 and report completion.';
  const primer = 'Primer content.\n'.repeat(400);
  // Below the normal 40K tool-output cap, but too large for the space left
  // after system/tools and the compressed history. The middle must be offloaded.
  const large =
    'LARGE-START\n' +
    'large source line\n'.repeat(600) +
    'LARGE-MIDDLE-MARKER\n' +
    'large source line\n'.repeat(600) +
    'LARGE-END\n';
  env.write('primer.txt', primer);
  env.write('large.txt', large);
  fs.mkdirSync(path.join(env.home, '.gemmo'), { recursive: true });
  fs.writeFileSync(
    path.join(env.home, '.gemmo/settings.json'),
    JSON.stringify({
      ollama: { numCtx: context },
      model: { maxSessionTurns: 4, maxRunMinutes: 1 },
    }),
  );

  env.mock.enqueueChat(
    {
      frames: [
        toolCallFrame({
          id: 'read-primer',
          name: 'read_file',
          args: { file_path: 'primer.txt' },
        }),
        doneFrame({ prompt: 5200 }),
      ],
    },
    {
      frames: [
        toolCallFrame({
          id: 'read-large',
          name: 'read_file',
          args: { file_path: 'large.txt' },
        }),
        // A plausible full prompt after the primer read, above the default
        // compression trigger. No history injection or threshold override.
        doneFrame({ prompt: 7200 }),
      ],
    },
    {
      frames: [
        textFrame(
          '<state_snapshot>Read primer.txt. Next process large.txt.</state_snapshot>',
        ),
        doneFrame({ prompt: 2200 }),
      ],
    },
    { frames: [textFrame('Read complete.'), doneFrame({ prompt: 7000 })] },
  );

  const result = await env.run([
    '--skip-trust',
    '--output-format',
    'json',
    '-p',
    prompt,
  ]);
  expect(result.code, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout).response).toBe('Read complete.');
  const compression = JSON.parse(result.stdout).stats.ollama.compression;
  expect(compression).toMatchObject({
    summaries: 1,
    consecutiveSummaries: 0,
    failedSummaries: 0,
  });
  // Savings are bounded by the removed primer exchange, not the fixed
  // system/tool prefix (which the next request still has to send).
  expect(compression.estimatedTokensSaved).toBeGreaterThan(0);
  expect(compression.estimatedTokensSaved).toBeLessThan(2000);
  const requests = env.mock
    .chatRequests()
    .map((request) => request.body as OllamaChatRequest);
  expect(requests).toHaveLength(4);
  for (const request of requests)
    expect(request.options?.num_ctx).toBe(context);

  const [initial, afterPrimer, summarizer, outgoing] = requests;
  expect(
    initial.tools?.some((tool) => tool.function.name === 'read_file'),
  ).toBe(true);
  expect(afterPrimer.messages).toContainEqual(
    expect.objectContaining({
      role: 'tool',
      tool_name: 'read_file',
      tool_call_id: expect.stringContaining('read-primer'),
      content: primer,
    }),
  );
  expect(summarizer.tools).toBeUndefined();
  expect(
    summarizer.messages.some((message) =>
      message.content.includes('Write the <state_snapshot> now'),
    ),
  ).toBe(true);
  expect(outgoing.tools?.length).toBeGreaterThan(0);
  expect(
    outgoing.messages.some(
      (message) => message.role === 'system' && message.content.length > 0,
    ),
  ).toBe(true);
  expect(
    outgoing.messages.some((message) =>
      message.content.includes(
        '[Earlier turns of this conversation were compressed',
      ),
    ),
  ).toBe(true);
  // The deliberately incomplete mock summary omits this request and marker.
  expect(
    outgoing.messages.some(
      (message) => message.role === 'user' && message.content.includes(prompt),
    ),
  ).toBe(true);

  const response = outgoing.messages.find(
    (message) =>
      message.role === 'tool' && message.tool_call_id?.includes('read-large'),
  )!;
  expect(response).toBeDefined();
  expect(response.tool_name).toBe('read_file');
  const call = outgoing.messages
    .flatMap((message) => message.tool_calls ?? [])
    .find((item) => item.id === response.tool_call_id);
  expect(call?.function).toEqual({
    name: 'read_file',
    arguments: { file_path: 'large.txt' },
  });
  expect(response.content).toContain('Output too large.');
  expect(response.content).toContain('LARGE-START');
  expect(response.content).toContain('LARGE-END');
  expect(response.content).not.toContain('LARGE-MIDDLE-MARKER');
  expect(response.content.length).toBeLessThan(large.length);

  const savedPath = response.content.match(
    /For full output see: ([^\r\n]+)/,
  )?.[1];
  expect(savedPath).toBeDefined();
  const relative = path.relative(env.home, savedPath!);
  expect(path.isAbsolute(relative) || relative.startsWith('..')).toBe(false);
  expect(relative.split(path.sep)).toContain('tool-outputs');
  expect(fs.readFileSync(savedPath!, 'utf8')).toBe(large);

  // This ASCII fixture bounds the entire serialized request, including system
  // and tool definitions. Sending the original result must exceed that bound.
  const unbounded = {
    ...outgoing,
    messages: outgoing.messages.map((message) =>
      message === response ? { ...message, content: large } : message,
    ),
  };
  expect(Buffer.byteLength(JSON.stringify(unbounded))).toBeGreaterThan(
    context * 4,
  );
  expect(Buffer.byteLength(JSON.stringify(outgoing))).toBeLessThan(context * 4);
  expect(result.stderr).not.toMatch(/context window|does not fit/);
  expect(blockedEgress(result.stderr)).toEqual([]);
  expect(env.read('primer.txt')).toBe(primer);
  expect(env.read('large.txt')).toBe(large);
  expect(env.read('math.js')).toContain('a - b');
});

it('sends both real reads but only summarizes identical contents once', async () => {
  const source = 'A distinct source line.\n'.repeat(240);
  env.write('source.txt', source);
  env.write('other.txt', 'second source');
  fs.mkdirSync(path.join(env.home, '.gemmo'), { recursive: true });
  fs.writeFileSync(
    path.join(env.home, '.gemmo/settings.json'),
    JSON.stringify({ ollama: { numCtx: 8192 } }),
  );
  const read = (id: string, file: string, prompt: number) => ({
    frames: [
      toolCallFrame({ id, name: 'read_file', args: { file_path: file } }),
      doneFrame({ prompt }),
    ],
  });
  env.mock.enqueueChat(
    read('first', 'source.txt', 5100),
    read('repeat', 'source.txt', 7350),
    {
      frames: [
        textFrame('<state_snapshot>Continue inspection.</state_snapshot>'),
        doneFrame(),
      ],
    },
    read('other', 'other.txt', 7250),
    { frames: [textFrame('Done.'), doneFrame()] },
  );
  const result = await env.run([
    '--skip-trust',
    '--output-format',
    'json',
    '-p',
    'Inspect the reference material. Keep the original constraint.',
  ]);
  expect(result.code, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout).stats.ollama.compression).toMatchObject({
    summaries: 1,
    compactedReads: 1,
    failedSummaries: 0,
  });
  const requests = env.mock
    .chatRequests()
    .map((r) => r.body as OllamaChatRequest);
  expect(requests).toHaveLength(5);
  for (const [index, id] of [
    [1, 'first'],
    [3, 'repeat'],
  ] as const) {
    expect(requests[index].messages.at(-1)).toMatchObject({
      role: 'tool',
      tool_call_id: expect.stringContaining(id),
      content: source,
    });
  }
  const outgoing = requests[4].messages;
  expect(outgoing).toContainEqual(
    expect.objectContaining({
      role: 'assistant',
      content: expect.stringMatching(
        /Earlier successful read_file.*source\.txt/,
      ),
    }),
  );
  expect(outgoing).toContainEqual(
    expect.objectContaining({
      role: 'tool',
      tool_call_id: expect.stringContaining('repeat'),
      content: expect.stringContaining('Repeated output omitted'),
    }),
  );
  expect(outgoing.at(-1)).toMatchObject({
    role: 'tool',
    tool_call_id: expect.stringContaining('other'),
    content: 'second source',
  });
  expect(
    outgoing.some((m) => m.content.includes('Keep the original constraint.')),
  ).toBe(true);
  expect(env.read('source.txt')).toBe(source);
});

it('delivers one reminder alongside the real result when reads repeat across a long cycle', async () => {
  const files = Array.from({ length: 7 }, (_, i) => `item-${i}.txt`);
  files.forEach((file) => env.write(file, `data: ${file}`));
  const reads = [...files, ...files, ...files];
  env.mock.enqueueChat(
    ...reads.map((file, i) => ({
      frames: [
        toolCallFrame({
          id: `read-${i}`,
          name: 'read_file',
          args: { file_path: file },
        }),
        doneFrame({ prompt: 4800 }),
      ],
    })),
    { frames: [textFrame('Inspection finished.'), doneFrame()] },
  );
  const result = await env.run([
    '--skip-trust',
    '--output-format',
    'json',
    '-p',
    'Inspect these text files.',
  ]);
  expect(result.code, result.stderr).toBe(0);
  const output = JSON.parse(result.stdout);
  expect(output.response).toBe('Inspection finished.');
  expect(output.stats.ollama.fileProgressHints).toBe(1);
  const requests = env.mock
    .chatRequests()
    .map((r) => r.body as OllamaChatRequest);
  expect(requests).toHaveLength(reads.length + 1);
  const reminders = requests.filter((r) =>
    r.messages.at(-1)?.content.startsWith('Repeated reads'),
  );
  expect(reminders).toHaveLength(1);
  expect(reminders[0].messages.at(-2)).toMatchObject({
    role: 'tool',
    tool_name: 'read_file',
    tool_call_id: expect.stringContaining('read-'),
    content: expect.stringContaining('data: item-'),
  });
  expect(reminders[0].messages.at(-1)?.content).not.toContain('item-');
});
