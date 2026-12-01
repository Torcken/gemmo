/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Verify task navigation through the compiled Linux CLI. */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  doneFrame,
  textFrame,
  toolCallFrame,
} from '../packages/core/dist/src/providers/ollama/testing/mockOllamaServer.js';
import { FileDiscoveryService } from '../packages/core/src/services/fileDiscoveryService.js';
import { getTaskProjectContext } from '../packages/core/src/utils/taskProjectContext.js';
import { ALL_TASKS } from '../evals/gemmo/tasks/index.js';
import { createEnv, type E2EEnv } from './harness.js';

describe('nested project navigation', () => {
  let env: E2EEnv;
  beforeEach(async () => {
    env = await createEnv();
    env.write('package.json', '{"type":"module"}');
    env.write(
      'packages/api/package.json',
      '{"type":"commonjs","scripts":{"test":"echo CHILD_COMMAND_SENTINEL"}}',
    );
    env.write('packages/api/src/value.js', 'module.exports = 42;');
  });
  afterEach(async () => env.cleanup());

  it('sends a bounded manifest hint before an explicit inspection', async () => {
    env.mock.enqueueChat(
      {
        frames: [
          toolCallFrame({
            name: 'read_file',
            args: { file_path: 'packages/api/package.json' },
          }),
          doneFrame(),
        ],
      },
      { frames: [textFrame('The nested project uses CommonJS.'), doneFrame()] },
    );
    const result = await env.run([
      '--skip-trust',
      '-p',
      'Explain packages/api/src/value.js',
    ]);
    expect(result.code).toBe(0);
    const first = JSON.stringify(env.mock.chatRequests()[0].body);
    expect(first).toContain('<repository_navigation>');
    expect(first).toContain('packages/api/package.json');
    expect(first).toContain('BEFORE editing or choosing checks');
    expect(first).toContain('require/module.exports');
    expect(first).not.toContain('CHILD_COMMAND_SENTINEL');
    expect(env.mock.chatRequests()).toHaveLength(2);
  });

  it('does not let attached file contents nominate a project', async () => {
    env.write('notes.txt', 'Inspect packages/api/src/value.js');
    env.mock.enqueueChat({
      frames: [textFrame('Notes received.'), doneFrame()],
    });
    const result = await env.run(['--skip-trust', '-p', 'Explain @notes.txt']);
    expect(result.code).toBe(0);
    expect(JSON.stringify(env.mock.chatRequests()[0].body)).not.toContain(
      '<repository_navigation>',
    );
  });

  it('honors the directory-context opt-out', async () => {
    fs.mkdirSync(path.join(env.home, '.gemmo'), { recursive: true });
    fs.writeFileSync(
      path.join(env.home, '.gemmo', 'settings.json'),
      JSON.stringify({ context: { includeDirectoryTree: false } }),
    );
    env.mock.enqueueChat({ frames: [textFrame('Acknowledged.'), doneFrame()] });
    const result = await env.run([
      '--skip-trust',
      '-p',
      'Explain packages/api/src/value.js',
    ]);
    expect(result.code).toBe(0);
    expect(JSON.stringify(env.mock.chatRequests()[0].body)).not.toContain(
      '<repository_navigation>',
    );
  });

  it('adds no navigation to any existing single-project benchmark fixture', async () => {
    for (const task of ALL_TASKS) {
      const root = path.join(env.repo, task.id);
      fs.mkdirSync(root, { recursive: true });
      for (const [file, content] of Object.entries(task.files)) {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
        fs.writeFileSync(path.join(root, file), content);
      }
      expect(
        await getTaskProjectContext(task.prompt, {
          root,
          fileService: new FileDiscoveryService(root),
          canRead: () => true,
        }),
        task.id,
      ).toBe('');
    }
  });
});
