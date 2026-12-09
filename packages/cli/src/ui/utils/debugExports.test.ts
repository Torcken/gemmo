/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Real filesystem regressions for private debug exports and Ink worker writes. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Config } from '@gemmo/core';
import { reserveDebugExport } from './debugExports.js';

describe('private debug exports', () => {
  let root: string;
  let config: Pick<Config, 'storage' | 'getSessionId'>;
  let originalUmask: number;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-debug-export-'));
    originalUmask = process.umask(0o022);
    config = {
      storage: {
        getProjectTempDir: () => path.join(root, 'runtime'),
      } as Config['storage'],
      getSessionId: () => 'test-session',
    };
  });
  afterEach(() => {
    process.umask(originalUmask);
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it.each(['snapshot', 'recording'] as const)(
    'reserves %s files outside the workspace with private modes retained by worker overwrite',
    (kind) => {
      const file = reserveDebugExport(config, kind);
      const files = kind === 'snapshot' ? [file, `${file}.dump.txt`] : [file];
      expect(file).toContain(
        path.join('runtime', 'debug', 'session-test-session'),
      );
      for (const destination of files) {
        expect(fs.readFileSync(destination, 'utf8')).toBe('');
        // Same write mode used by Ink's saveReplay and frame text dumper.
        fs.writeFileSync(destination, 'private screen content');
        if (process.platform !== 'win32')
          expect(fs.statSync(destination).mode & 0o777).toBe(0o600);
      }
      if (process.platform !== 'win32')
        expect(fs.statSync(path.dirname(file)).mode & 0o777).toBe(0o700);
      expect(fs.readdirSync(root)).toEqual(['runtime']);
      expect(reserveDebugExport(config, kind)).not.toBe(file);
    },
  );

  it('confines a path-like session ID to a single directory component', () => {
    config.getSessionId = () => '../../escape';
    const file = reserveDebugExport(config, 'recording');
    expect(
      path.relative(path.join(root, 'runtime', 'debug'), file),
    ).not.toMatch(/^\.\./);
    expect(path.basename(path.dirname(file))).toBe('session-..%2F..%2Fescape');
  });

  it.skipIf(process.platform === 'win32')(
    'refuses a linked debug directory without touching its target',
    () => {
      fs.mkdirSync(path.join(root, 'runtime'));
      const target = path.join(root, 'other');
      fs.mkdirSync(target);
      fs.symlinkSync(target, path.join(root, 'runtime', 'debug'));
      expect(() => reserveDebugExport(config, 'snapshot')).toThrow(
        /owned by the current user/,
      );
      expect(fs.readdirSync(target)).toEqual([]);
    },
  );

  it('removes a reservation if its companion cannot be created', () => {
    const write = fs.writeFileSync;
    vi.spyOn(fs, 'writeFileSync').mockImplementation((file, data, options) => {
      if (String(file).endsWith('.dump.txt'))
        throw new Error('test companion failure');
      return write(file, data, options);
    });
    expect(() => reserveDebugExport(config, 'snapshot')).toThrow(
      'test companion failure',
    );
    expect(
      fs.readdirSync(
        path.join(root, 'runtime', 'debug', 'session-test-session'),
      ),
    ).toEqual([]);
  });
});
