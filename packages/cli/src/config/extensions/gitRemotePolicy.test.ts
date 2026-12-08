/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Remote subprocess policy, isolation and credential regressions. */
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { simpleGit, type SimpleGit } from 'simple-git';
import { installEgressGuard, uninstallEgressGuard } from '@gemmo/core';
import {
  assertAllowedGitRemote,
  listRemoteSafely,
  remoteGitEnvironment,
} from './gitRemotePolicy.js';

vi.mock('simple-git');
beforeEach(() => {
  vi.clearAllMocks();
  uninstallEgressGuard();
});
afterEach(() => {
  uninstallEgressGuard();
  vi.unstubAllEnvs();
});

it('blocks an unapproved remote before constructing or spawning Git', async () => {
  await expect(
    listRemoteSafely('https://github.com/owner/repo', 'HEAD'),
  ).rejects.toThrow(/allowed|allowlisted/);
  expect(simpleGit).not.toHaveBeenCalled();
});

it.each([
  'git@github.com:owner/repo',
  'ssh://github.com/repo',
  'http://github.com/repo',
  'file:///tmp/repo',
  'https://token@github.com/repo',
])('refuses alternate transports or URL credentials: %s', (remote) => {
  installEgressGuard({ allowHosts: ['github.com'] });
  expect(() => assertAllowedGitRemote(remote)).toThrow();
});

it('uses an isolated directory and ignores inherited rewrites/proxies for an approved probe', async () => {
  installEgressGuard({ allowHosts: ['github.com'] });
  vi.stubEnv('GIT_DIR', '/untrusted/.git');
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/untrusted/config');
  vi.stubEnv('HTTPS_PROXY', 'http://127.0.0.1:8000');
  const git = {
    env: vi.fn().mockReturnThis(),
    listRemote: vi.fn().mockResolvedValue('hash\tHEAD'),
  };
  vi.mocked(simpleGit).mockReturnValue(git as unknown as SimpleGit);
  expect(await listRemoteSafely('https://github.com/owner/repo', 'HEAD')).toBe(
    'hash\tHEAD',
  );
  const cwd = String(vi.mocked(simpleGit).mock.calls[0][0]);
  expect(path.basename(cwd)).toMatch(/^gemmo-git-probe-/);
  expect(git.env).toHaveBeenCalledWith(
    expect.objectContaining({
      GIT_ALLOW_PROTOCOL: 'https',
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
    }),
  );
  const env = git.env.mock.calls[0][0];
  expect(env['GIT_DIR']).toBeUndefined();
  expect(env['HTTPS_PROXY']).toBeUndefined();
  expect(Object.values(env)).toContain('http.followRedirects');
  await expect(fs.stat(cwd)).rejects.toMatchObject({ code: 'ENOENT' });
});

it('keeps GitHub credentials in transient host-scoped config rather than remote URLs', () => {
  installEgressGuard({ allowHosts: ['github.com', 'other.example'] });
  vi.stubEnv('GITHUB_TOKEN', 'dummy-private-token');
  const github = remoteGitEnvironment(
    'https://github.com/owner/repo',
    '/tmp/staging',
  );
  const other = remoteGitEnvironment(
    'https://other.example/repo',
    '/tmp/staging',
  );
  expect(Object.values(github)).toContain(
    'http.https://github.com/.extraHeader',
  );
  expect(Object.values(other)).not.toContain(
    'http.https://github.com/.extraHeader',
  );
  expect(github['GITHUB_TOKEN']).toBeUndefined();
});
