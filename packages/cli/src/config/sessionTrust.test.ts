/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Launch grants must be established before settings and remain confined to a canonical workspace. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  checkPathTrust,
  hasSessionTrust,
  setSessionTrustRoot,
  resetTrustedFoldersForTesting,
} from '@gemmo/core';
import { initializeSessionTrust, withSessionTrust } from './sessionTrust.js';
import { loadSettings, resetSettingsCacheForTesting } from './settings.js';
import { requestedSessionTrust } from '../gemmo/argAliases.js';

describe('scoped launch trust', () => {
  let root: string;
  let workspace: string;
  beforeEach(() => {
    root = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-launch-trust-')),
    );
    workspace = path.join(root, 'workspace');
    fs.mkdirSync(workspace);
    vi.stubEnv('GEMMO_HOME', path.join(root, 'owner'));
    vi.stubEnv('GEMINI_CLI_TRUST_WORKSPACE', '');
    vi.stubEnv('GEMINI_RESTRICTED_MODE', '');
    setSessionTrustRoot(undefined);
    resetTrustedFoldersForTesting();
    resetSettingsCacheForTesting();
  });
  afterEach(() => {
    setSessionTrustRoot(undefined);
    resetTrustedFoldersForTesting();
    resetSettingsCacheForTesting();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it.each([
    [['--skip-trust', '-p', 'hello'], true],
    [['-p', 'hello', '--skip-trust'], true],
    [['--skip-trust=false'], false],
    [['--skip-trust', 'false'], false],
    [['--skip-trust', '--no-skip-trust'], false],
    [['run', '--skip-trust', 'hello'], true],
    [['-dphello', '--skip-trust'], true],
    [['-p', '--skip-trust'], undefined],
    [['--model', '--skip-trust'], undefined],
    [['--prompt=--skip-trust'], undefined],
    [['-p--skip-trust'], undefined],
    [['-dp--skip-trust'], undefined],
    [['--', '--skip-trust'], undefined],
    [['config', 'get', '--skip-trust'], undefined],
    [['--unknown', '--skip-trust'], undefined],
  ] as const)(
    'recognizes trust without interpreting values: %j',
    (args, expected) => {
      expect(requestedSessionTrust(args)).toBe(expected);
    },
  );

  it('loads project settings on the first snapshot', () => {
    fs.mkdirSync(path.join(workspace, '.gemmo'));
    fs.writeFileSync(
      path.join(workspace, '.gemmo', 'settings.json'),
      JSON.stringify({ model: { name: 'gemma4:e4b' } }),
    );
    initializeSessionTrust(['--skip-trust'], workspace);
    const settings = loadSettings(workspace);
    expect(settings.isTrusted).toBe(true);
    expect(settings.merged.model.name).toBe('gemma4:e4b');
    expect(process.env['GEMINI_CLI_TRUST_WORKSPACE']).not.toBe('true');
  });

  it.each(['flag', 'legacy'] as const)(
    'does not trust sibling or nested ACP roots with %s opt-in',
    (source) => {
      if (source === 'legacy') vi.stubEnv('GEMINI_CLI_TRUST_WORKSPACE', 'true');
      initializeSessionTrust(
        source === 'flag' ? ['--skip-trust'] : [],
        workspace,
      );
      const sibling = path.join(root, 'other');
      const nested = path.join(workspace, 'nested');
      fs.mkdirSync(sibling);
      fs.mkdirSync(nested);
      expect(hasSessionTrust(workspace)).toBe(true);
      for (const cwd of [sibling, nested]) {
        expect(
          checkPathTrust({ path: cwd, isFolderTrustEnabled: true }).isTrusted,
        ).not.toBe(true);
        expect(loadSettings(cwd).isTrusted).toBe(false);
      }
      expect(process.env['GEMINI_CLI_TRUST_WORKSPACE']).not.toBe('true');
      vi.spyOn(process, 'cwd').mockReturnValue(workspace);
      expect(withSessionTrust(['-p', '--skip-trust'])).toEqual([
        '--skip-trust',
        '-p',
        '--skip-trust',
      ]);
      vi.mocked(process.cwd).mockReturnValue(sibling);
      expect(withSessionTrust(['-p', 'hello'])).toEqual(['-p', 'hello']);
    },
  );

  it.each(['GEMINI_RESTRICTED_MODE', 'GEMINI_CLI_TRUST_WORKSPACE'])(
    'keeps %s denial stronger than a launch flag',
    (key) => {
      vi.stubEnv(key, key === 'GEMINI_RESTRICTED_MODE' ? 'true' : 'false');
      initializeSessionTrust(['--skip-trust'], workspace);
      expect(
        checkPathTrust({ path: workspace, isFolderTrustEnabled: true })
          .isTrusted,
      ).toBe(false);
    },
  );

  it.skipIf(process.platform === 'win32')(
    'accepts a canonical alias but not a retargeted symlink',
    () => {
      const alias = path.join(root, 'alias');
      const other = path.join(root, 'other');
      fs.mkdirSync(other);
      fs.symlinkSync(workspace, alias);
      initializeSessionTrust(['--skip-trust'], alias);
      expect(hasSessionTrust(workspace)).toBe(true);
      fs.unlinkSync(alias);
      fs.symlinkSync(other, alias);
      expect(hasSessionTrust(alias)).toBe(false);
    },
  );
});
