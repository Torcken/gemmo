/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Trust never lets repository dotenv files control the agent. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, afterAll, expect, it, vi } from 'vitest';
import { loadEnvironment } from './settings.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-env-security-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(path.join(root, '.env'), { force: true });
  fs.rmSync(path.join(root, '.gemmo'), { recursive: true, force: true });
});
const blocked = [
  'GEMMO_OLLAMA_HOST',
  'OLLAMA_HOST',
  'GEMINI_SANDBOX',
  'GEMINI_API_KEY',
  'SANDBOX_FLAGS',
  'NODE_OPTIONS',
  'NODE_TLS_REJECT_UNAUTHORIZED',
  'NODE_PATH',
  'GEMMO_HOME',
  'PATH',
  'SEATBELT_PROFILE',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'DOCKER_HOST',
  'GIT_SSH_COMMAND',
  'GIT_EXTERNAL_DIFF',
  'EDITOR',
  'TMPDIR',
  'PYTHONPATH',
];
it.each(['.env', '.gemmo/.env'])(
  'blocks agent overrides in trusted %s, keeping application variables',
  (name) => {
    for (const key of [...blocked, 'APP_REVIEW_SETTING'])
      vi.stubEnv(key, undefined);
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(
      path.join(root, name),
      [
        ...blocked.map((key) => `${key}=untrusted`),
        'APP_REVIEW_SETTING=ok',
      ].join('\n'),
    );
    loadEnvironment(
      {
        advanced: { allowedProjectEnvVars: [...blocked, 'APP_REVIEW_SETTING'] },
      },
      root,
      () => ({ isTrusted: true, source: 'file' }),
    );
    for (const key of blocked) expect(process.env[key]).toBeUndefined();
    expect(process.env['APP_REVIEW_SETTING']).toBe('ok');
  },
);

it('loads no trusted project variables without an owner allowlist', () => {
  vi.stubEnv('APP_REVIEW_SETTING', undefined);
  fs.writeFileSync(path.join(root, '.env'), 'APP_REVIEW_SETTING=from-project');
  loadEnvironment({}, root, () => ({ isTrusted: true, source: 'file' }));
  expect(process.env['APP_REVIEW_SETTING']).toBeUndefined();
});

it('does not search ancestors above the selected workspace', () => {
  vi.stubEnv('APP_REVIEW_SETTING', undefined);
  fs.writeFileSync(path.join(root, '.env'), 'APP_REVIEW_SETTING=ancestor');
  const child = path.join(root, 'child');
  fs.mkdirSync(child, { recursive: true });
  loadEnvironment(
    { advanced: { allowedProjectEnvVars: ['APP_REVIEW_SETTING'] } },
    child,
    () => ({ isTrusted: true, source: 'file' }),
  );
  expect(process.env['APP_REVIEW_SETTING']).toBeUndefined();
});

it.each(['symlink', 'writable'])(
  'does not load an unverifiable environment file: %s',
  (kind) => {
    vi.stubEnv('APP_REVIEW_SETTING', undefined);
    const file = path.join(root, '.env');
    if (kind === 'symlink') {
      const target = path.join(root, 'secret-env');
      fs.writeFileSync(target, 'APP_REVIEW_SETTING=secret');
      fs.symlinkSync(target, file);
    } else {
      fs.writeFileSync(file, 'APP_REVIEW_SETTING=writable');
      fs.chmodSync(file, 0o666);
    }
    loadEnvironment(
      { advanced: { allowedProjectEnvVars: ['APP_REVIEW_SETTING'] } },
      root,
      () => ({ isTrusted: true, source: 'file' }),
    );
    expect(process.env['APP_REVIEW_SETTING']).toBeUndefined();
  },
);
