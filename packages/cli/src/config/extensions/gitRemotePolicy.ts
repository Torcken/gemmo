/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Enforces network policy for Git subprocesses outside the TCP guard. */
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { simpleGit } from 'simple-git';
import { getSafeGitEnv, isAllowed, sanitizeEnvironment } from '@gemmo/core';

/** Refuses alternate transports, embedded credentials and hosts without user opt-in. */
export function assertAllowedGitRemote(remote: string): URL {
  let url: URL;
  try {
    url = new URL(remote);
  } catch {
    throw new Error('Remote Git operations require an allowlisted HTTPS URL.');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    !isAllowed(url.hostname)
  ) {
    throw new Error(
      'Remote Git operations require an HTTPS host in security.network.allowedHosts (user settings).',
    );
  }
  return url;
}

/** Builds a non-interactive environment without proxy, credential or URL-rewrite config. */
export function remoteGitEnvironment(
  remote: string,
  cwd: string,
): NodeJS.ProcessEnv {
  const url = assertAllowedGitRemote(remote);
  const env = getSafeGitEnv(
    sanitizeEnvironment(process.env, {
      enableEnvironmentVariableRedaction: true,
      allowedEnvironmentVariables: [],
      blockedEnvironmentVariables: [],
    }),
  );
  for (const key of Object.keys(env)) {
    if (
      (key.startsWith('GIT_') && !key.startsWith('GIT_CONFIG_')) ||
      /^(?:https?|all|no)_proxy$/i.test(key)
    )
      delete env[key];
  }
  const nullFile = process.platform === 'win32' ? 'NUL' : '/dev/null';
  Object.assign(env, {
    GIT_ALLOW_PROTOCOL: 'https',
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_GLOBAL: nullFile,
    GIT_CONFIG_SYSTEM: nullFile,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CEILING_DIRECTORIES: path.dirname(cwd),
    GIT_ASKPASS: '',
    SSH_ASKPASS: '',
  });
  const settings: Array<[string, string]> = [
    ['http.followRedirects', 'false'],
    ['http.proxy', ''],
  ];
  // Credentials are scoped to this request environment, never a clone URL or
  // .git/config. Only the exact GitHub host receives this optional credential.
  const token = process.env['GITHUB_TOKEN'];
  if (url.hostname === 'github.com' && token)
    settings.push([
      'http.https://github.com/.extraHeader',
      `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`,
    ]);
  let count = Number(env['GIT_CONFIG_COUNT'] ?? 0);
  for (const [key, value] of settings) {
    env[`GIT_CONFIG_KEY_${count}`] = key;
    env[`GIT_CONFIG_VALUE_${count++}`] = value;
  }
  env['GIT_CONFIG_COUNT'] = String(count);
  return env;
}

/** Queries an approved remote outside any extension-local Git configuration. */
export async function listRemoteSafely(
  remote: string,
  ref: string,
): Promise<string | null> {
  assertAllowedGitRemote(remote);
  if (ref.startsWith('-') || /[\0\r\n]/.test(ref))
    throw new Error('Invalid Git ref.');
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'gemmo-git-probe-'));
  try {
    return await simpleGit(cwd)
      .env(remoteGitEnvironment(remote, cwd))
      .listRemote([remote, ref]);
  } finally {
    await fs.rm(cwd, { recursive: true, force: true });
  }
}
