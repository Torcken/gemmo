/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Real filesystem safety for per-command bwrap arguments without launching bwrap. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { LinuxSandboxManager } from './LinuxSandboxManager.js';

// Argument generation is covered by manager tests. Here isolate the private
// transport writer so filesystem failures cannot be hidden behind bwrap setup.
type ArgsWriter = { writeArgsToTempFile(args: string[]): string };

describe('bwrap argument storage', () => {
  let root: string;
  let manager: ArgsWriter;
  let originalUmask: number;
  const mkdtemp = fs.mkdtempSync;
  beforeEach(() => {
    root = fs.realpathSync(
      mkdtemp(path.join(os.tmpdir(), 'gemmo-bwrap-test-')),
    );
    originalUmask = process.umask(0o022);
    vi.spyOn(os, 'tmpdir').mockReturnValue(root);
    manager = new LinuxSandboxManager({
      workspace: root,
    }) as unknown as ArgsWriter;
  });
  afterEach(() => {
    process.umask(originalUmask);
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('creates distinct private files and round-trips NUL-delimited Unicode arguments', () => {
    const args = ['--ro-bind', '/path with spaces/한😀', '/target', '--'];
    const first = manager.writeArgsToTempFile(args);
    const second = manager.writeArgsToTempFile(['second']);
    expect(first).not.toBe(second);
    expect(path.dirname(first)).not.toBe(path.dirname(second));
    expect(fs.readFileSync(first)).toEqual(Buffer.from(args.join('\0') + '\0'));
    if (process.platform !== 'win32') {
      expect(fs.statSync(first).mode & 0o777).toBe(0o600);
      expect(fs.statSync(path.dirname(first)).mode & 0o777).toBe(0o700);
    }
  });

  it.skipIf(process.platform === 'win32')(
    'refuses a planted symlink and removes failed staging without touching its target',
    () => {
      const target = path.join(root, 'keep');
      fs.writeFileSync(target, 'untouched');
      let staging = '';
      vi.spyOn(fs, 'mkdtempSync').mockImplementation((prefix) => {
        staging = mkdtemp(prefix);
        fs.symlinkSync(target, path.join(staging, 'args'));
        return staging;
      });
      expect(() => manager.writeArgsToTempFile(['secret'])).toThrow(/EEXIST/);
      expect(fs.readFileSync(target, 'utf8')).toBe('untouched');
      expect(fs.existsSync(staging)).toBe(false);
    },
  );

  it('removes partial staging when writing fails', () => {
    vi.spyOn(fs, 'writeFileSync').mockImplementation(() => {
      throw new Error('test disk failure');
    });
    expect(() => manager.writeArgsToTempFile(['secret'])).toThrow(
      'test disk failure',
    );
    expect(fs.readdirSync(root)).toEqual([]);
  });
});
