/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {
  TrustLevel,
  loadTrustedFolders,
  resetTrustedFoldersForTesting,
  checkPathTrust,
} from './trust.js';
import { Storage } from '../config/storage.js';
import { lock } from 'proper-lockfile';
import * as headless from './headless.js';
import { coreEvents } from './events.js';

vi.mock('proper-lockfile');
vi.mock('./headless.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('./headless.js')>();
  return {
    ...original,
    isHeadlessMode: vi.fn(),
  };
});

describe('Trust Utility (Core)', () => {
  const tempDir = path.join(
    os.tmpdir(),
    'gemini-trust-test-' + Math.random().toString(36).slice(2),
  );
  const trustedFoldersPath = path.join(tempDir, 'trustedFolders.json');

  beforeEach(() => {
    fs.mkdirSync(tempDir, { recursive: true });
    vi.spyOn(Storage, 'getTrustedFoldersPath').mockReturnValue(
      trustedFoldersPath,
    );
    vi.mocked(lock).mockResolvedValue(vi.fn().mockResolvedValue(undefined));
    vi.mocked(headless.isHeadlessMode).mockReturnValue(false);
    resetTrustedFoldersForTesting();
    delete process.env['GEMINI_CLI_TRUST_WORKSPACE'];
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(tempDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('should load empty config if file does not exist', () => {
    const folders = loadTrustedFolders();
    expect(folders.user.config).toEqual({});
    expect(folders.errors).toEqual([]);
  });

  it('should load config from file', () => {
    const config = {
      [path.resolve('/trusted/path')]: TrustLevel.TRUST_FOLDER,
    };
    fs.writeFileSync(trustedFoldersPath, JSON.stringify(config));

    const folders = loadTrustedFolders();
    // Use path.resolve for platform consistency in tests
    const normalizedKey = path.resolve('/trusted/path').replace(/\\/g, '/');
    const isWindows = process.platform === 'win32';
    const finalKey = isWindows ? normalizedKey.toLowerCase() : normalizedKey;

    expect(folders.user.config[finalKey]).toBe(TrustLevel.TRUST_FOLDER);
  });

  it('should handle isPathTrusted with longest match', () => {
    const config = {
      [path.resolve('/a')]: TrustLevel.TRUST_FOLDER,
      [path.resolve('/a/b')]: TrustLevel.DO_NOT_TRUST,
      [path.resolve('/a/b/c')]: TrustLevel.TRUST_FOLDER,
    };
    fs.writeFileSync(trustedFoldersPath, JSON.stringify(config));

    const folders = loadTrustedFolders();

    expect(folders.isPathTrusted(path.resolve('/a/file.txt'))).toBe(true);
    expect(folders.isPathTrusted(path.resolve('/a/b/file.txt'))).toBe(false);
    expect(folders.isPathTrusted(path.resolve('/a/b/c/file.txt'))).toBe(true);
    expect(folders.isPathTrusted(path.resolve('/other'))).toBeUndefined();
  });

  it('should handle TRUST_PARENT', () => {
    const config = {
      [path.resolve('/project/.gemini')]: TrustLevel.TRUST_PARENT,
    };
    fs.writeFileSync(trustedFoldersPath, JSON.stringify(config));

    const folders = loadTrustedFolders();

    expect(folders.isPathTrusted(path.resolve('/project/file.txt'))).toBe(true);
    expect(
      folders.isPathTrusted(path.resolve('/project/.gemini/config.yaml')),
    ).toBe(true);
  });

  // Gemmo: a parent grant must not override an explicit, more specific denial.
  it('compares effective paths when a TRUST_PARENT grant overlaps a denial', () => {
    const folders = loadTrustedFolders();
    expect(
      folders.isPathTrusted(path.resolve('/w/evil/file'), {
        [path.resolve('/w/long-project-name')]: TrustLevel.TRUST_PARENT,
        [path.resolve('/w/evil')]: TrustLevel.DO_NOT_TRUST,
      }),
    ).toBe(false);
  });

  it.each([false, true])(
    'denies equal effective paths in either order (%s)',
    (reverse) => {
      const rules: Array<[string, TrustLevel]> = [
        [path.resolve('/w/project/child'), TrustLevel.TRUST_PARENT],
        [path.resolve('/w/project'), TrustLevel.DO_NOT_TRUST],
      ];
      const folders = loadTrustedFolders();
      expect(
        folders.isPathTrusted(
          path.resolve('/w/project/file'),
          Object.fromEntries(reverse ? rules.reverse() : rules),
        ),
      ).toBe(false);
    },
  );

  it('should save config correctly', async () => {
    const folders = loadTrustedFolders();
    const testPath = path.resolve('/new/trusted/path');
    await folders.setValue(testPath, TrustLevel.TRUST_FOLDER);

    const savedContent = JSON.parse(
      fs.readFileSync(trustedFoldersPath, 'utf-8'),
    );
    const normalizedKey = testPath.replace(/\\/g, '/');
    const isWindows = process.platform === 'win32';
    const finalKey = isWindows ? normalizedKey.toLowerCase() : normalizedKey;

    expect(savedContent[finalKey]).toBe(TrustLevel.TRUST_FOLDER);
  });

  it('should handle comments in JSON', () => {
    const content = `
    {
      // This is a comment
      "path": "TRUST_FOLDER"
    }
    `;
    fs.writeFileSync(trustedFoldersPath, content);

    const folders = loadTrustedFolders();
    expect(folders.errors).toHaveLength(0);
  });

  describe('checkPathTrust', () => {
    it('should NOT return trusted if headless mode is on by default', () => {
      const result = checkPathTrust({
        path: '/any',
        isFolderTrustEnabled: true,
        isHeadless: true,
      });
      expect(result).toEqual({ isTrusted: undefined, source: undefined });
    });

    it('should return trusted if folder trust is disabled', () => {
      const result = checkPathTrust({
        path: '/any',
        isFolderTrustEnabled: false,
      });
      expect(result).toEqual({ isTrusted: true, source: undefined });
    });

    it('should return untrusted from environment when GEMINI_RESTRICTED_MODE is true', () => {
      vi.stubEnv('GEMINI_RESTRICTED_MODE', 'true');
      const result = checkPathTrust({
        path: '/any',
        isFolderTrustEnabled: false,
      });
      expect(result).toEqual({ isTrusted: false, source: 'env' });
    });

    it('should return trusted from environment when GEMINI_CLI_TRUST_WORKSPACE is true', () => {
      vi.stubEnv('GEMINI_CLI_TRUST_WORKSPACE', 'true');
      const result = checkPathTrust({
        path: '/any',
        isFolderTrustEnabled: false,
      });
      expect(result).toEqual({ isTrusted: true, source: 'env' });
    });

    it('should fall back to file trust', () => {
      const config = {
        [path.resolve('/trusted')]: TrustLevel.TRUST_FOLDER,
      };
      fs.writeFileSync(trustedFoldersPath, JSON.stringify(config));

      const result = checkPathTrust({
        path: path.resolve('/trusted/file.txt'),
        isFolderTrustEnabled: true,
      });
      expect(result).toEqual({ isTrusted: true, source: 'file' });
    });

    it('should return undefined trust if no rule matches', () => {
      const result = checkPathTrust({
        path: '/any',
        isFolderTrustEnabled: true,
      });
      expect(result).toEqual({ isTrusted: undefined, source: undefined });
    });
  });

  describe('coreEvents.emitFeedback', () => {
    it('should report corrupted config via coreEvents.emitFeedback in setValue', async () => {
      const folders = loadTrustedFolders();
      const testPath = path.resolve('/new/path');

      // Initialize with valid JSON
      fs.writeFileSync(trustedFoldersPath, '{}', 'utf-8');

      // Corrupt the file after initial load
      fs.writeFileSync(trustedFoldersPath, 'invalid json', 'utf-8');

      const spy = vi.spyOn(coreEvents, 'emitFeedback');
      await folders.setValue(testPath, TrustLevel.TRUST_FOLDER);

      expect(spy).toHaveBeenCalledWith(
        'error',
        expect.stringContaining('may be corrupted'),
        expect.any(Error),
      );
    });
  });
});
