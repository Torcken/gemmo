/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Real-filesystem regressions for umasks, old permissions and interrupted writes. */
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ensurePrivateDirectory, writePrivateFile } from './privateFiles.js';
import { saveTruncatedToolOutput } from './fileUtils.js';
import { Storage } from '../config/storage.js';

vi.unmock('../config/storage.js');
vi.unmock('../config/projectRegistry.js');
vi.unmock('../config/storageMigration.js');

let root: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'gemmo-private-'));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

it.skipIf(process.platform === 'win32')(
  'creates private spills and tightens legacy directories/files under umask 022',
  async () => {
    const mask = process.umask(0o022);
    try {
      const directory = path.join(root, 'tool-outputs');
      await fs.mkdir(directory, { mode: 0o755 });
      const legacy = path.join(directory, 'shell_1.txt');
      await fs.writeFile(legacy, 'old', { mode: 0o644 });
      const { outputFile } = await saveTruncatedToolOutput(
        'API_KEY=original-live-data',
        'shell',
        '1',
        root,
      );
      expect(outputFile).toBe(legacy);
      expect((await fs.stat(directory)).mode & 0o777).toBe(0o700);
      expect((await fs.stat(outputFile)).mode & 0o777).toBe(0o600);
      expect(await fs.readFile(outputFile, 'utf8')).toBe(
        'API_KEY=original-live-data',
      );
    } finally {
      process.umask(mask);
    }
  },
);

it('preserves the complete old file and removes temporary data when atomic replacement fails', async () => {
  const file = path.join(root, 'logs.json');
  await fs.writeFile(file, '["old"]');
  vi.spyOn(fs, 'rename').mockRejectedValueOnce(new Error('rename failed'));
  await expect(writePrivateFile(file, '["new"]')).rejects.toThrow(
    'rename failed',
  );
  expect(await fs.readFile(file, 'utf8')).toBe('["old"]');
  expect(await fs.readdir(root)).toEqual(['logs.json']);
});

it('refuses symlink state directories and files without writing through them', async () => {
  const target = path.join(root, 'target');
  await fs.mkdir(target);
  const linked = path.join(root, 'linked');
  await fs.symlink(target, linked, 'dir');
  await expect(ensurePrivateDirectory(linked)).rejects.toThrow();
  const original = path.join(target, 'original');
  await fs.writeFile(original, 'untouched');
  const file = path.join(root, 'logs.json');
  await fs.symlink(original, file);
  await expect(writePrivateFile(file, 'changed')).rejects.toThrow();
  expect(await fs.readFile(original, 'utf8')).toBe('untouched');
});

it.skipIf(process.platform === 'win32')(
  'makes storage and registry state private during initialization',
  async () => {
    vi.stubEnv('GEMMO_HOME', root);
    const mask = process.umask(0o022);
    try {
      const storage = new Storage(path.join(root, 'workspace'));
      await storage.initialize();
      expect((await fs.stat(storage.getProjectTempDir())).mode & 0o777).toBe(
        0o700,
      );
      expect((await fs.stat(Storage.getGlobalTempDir())).mode & 0o777).toBe(
        0o700,
      );
      const registry = path.join(
        Storage.getGlobalRuntimeDir(),
        'projects.json',
      );
      expect((await fs.stat(registry)).mode & 0o777).toBe(0o600);
    } finally {
      process.umask(mask);
    }
  },
);
