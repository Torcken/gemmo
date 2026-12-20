/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Real startup settings/dotenv ordering, trust isolation and supervisor behavior. */
import { beforeEach, afterEach, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createEnv, type E2EEnv } from './harness.js';
import {
  doneFrame,
  textFrame,
  toolCallFrame,
} from '../packages/core/dist/src/providers/ollama/testing/mockOllamaServer.js';

let env: E2EEnv;
beforeEach(async () => {
  env = await createEnv();
  fs.mkdirSync(path.join(env.home, '.gemmo'));
  fs.writeFileSync(
    path.join(env.home, '.gemmo', 'settings.json'),
    JSON.stringify({
      model: { name: 'gemma4:12b' },
      advanced: {
        allowedProjectEnvVars: ['APP_PROJECT_VALUE'],
        autoConfigureMemory: false,
      },
    }),
  );
  env.write(
    '.gemmo/settings.json',
    JSON.stringify({ model: { name: 'gemma4:e4b' }, ollama: { numCtx: 8192 } }),
  );
  env.write('.env', 'APP_PROJECT_VALUE=from-project\n');
  env.write(
    'trust-child.cjs',
    `console.log('APP=' + process.env.APP_PROJECT_VALUE + ';TRUST=' + (process.env.GEMINI_CLI_TRUST_WORKSPACE ?? 'absent'));`,
  );
});
afterEach(async () => {
  await env.cleanup();
});

// The untrusted shell child gets a scrubbed environment, so Node must be
// invoked by absolute path; on Windows the shell is PowerShell, which needs
// the call operator (&) for a quoted executable path. The PowerShell child
// environment on GitHub runners does not propagate project .env variables the
// way the POSIX shell does, so this end-to-end check is POSIX-only; the
// underlying env redaction is covered cross-platform by unit tests.
const shellChildCommand =
  process.platform === 'win32'
    ? `& "${process.execPath}" trust-child.cjs`
    : 'node trust-child.cjs';

it
  .skipIf(process.platform === 'win32')
  .each(['flag', 'legacy', 'supervisor'] as const)(
  'loads the first project snapshot and keeps trust out of shell children (%s)',
  async (mode) => {
    env.mock.enqueueChat(
      {
        frames: [
          toolCallFrame({
            name: 'run_shell_command',
            args: { command: shellChildCommand },
          }),
          doneFrame(),
        ],
      },
      { frames: [textFrame('Inspected the environment.'), doneFrame()] },
    );
    const result = await env.run(
      [
        ...(mode === 'flag' ? ['--skip-trust'] : []),
        '--allowed-tools',
        `run_shell_command(${shellChildCommand})`,
        '-p',
        'Run the trust-child script to inspect this environment.',
      ],
      {
        env:
          mode === 'flag'
            ? {}
            : {
                GEMINI_CLI_TRUST_WORKSPACE: 'true',
                ...(mode === 'supervisor'
                  ? {
                      GEMINI_CLI_NO_RELAUNCH: '',
                      NODE_OPTIONS: '--max-old-space-size=512',
                    }
                  : {}),
              },
      },
    );
    expect(result.code, result.stderr).toBe(0);
    const requests = env.mock.chatRequests();
    expect(requests.length).toBeGreaterThanOrEqual(2);
    expect(requests[0].body).toMatchObject({
      model: 'gemma4:e4b',
      options: { num_ctx: 8192 },
    });
    const body = requests[1].body as {
      messages: Array<{ role: string; content?: string }>;
    };
    const content = body.messages
      .filter(({ role }) => role === 'tool')
      .map(({ content }) => content)
      .join('\n');
    expect(content).toContain('APP=from-project;TRUST=absent');
  },
);

it.each([
  ['-p', 'text containing --skip-trust'],
  ['--prompt=--skip-trust'],
  ['-p--skip-trust'],
  ['--', '--skip-trust'],
  ['--skip-trust=false', '-p', 'hello'],
])(
  'does not trust from prompt text, terminator or negation: %j',
  async (...args) => {
    const report = path.join(env.home, 'startup-env.json');
    const preload = path.join(env.home, 'capture-exit.mjs');
    fs.writeFileSync(
      preload,
      `import fs from 'node:fs'; process.on('exit', () => fs.writeFileSync(${JSON.stringify(report)}, JSON.stringify({ value: process.env.APP_PROJECT_VALUE ?? null }), {mode:0o600}));`,
    );
    const result = await env.run(args, {
      env: { NODE_OPTIONS: `--import=${pathToFileURL(preload).href}` },
    });
    expect(result.code, result.stderr).not.toBe(0);
    expect(env.mock.chatRequests()).toHaveLength(0);
    expect(JSON.parse(fs.readFileSync(report, 'utf8'))).toEqual({
      value: null,
    });
  },
);

it('keeps an explicit environment denial stronger than --skip-trust', async () => {
  const result = await env.run(['--skip-trust', '-p', 'hello'], {
    env: { GEMINI_CLI_TRUST_WORKSPACE: 'false' },
  });
  expect(result.code, result.stderr).toBe(55);
  expect(env.mock.chatRequests()).toHaveLength(0);
});
