/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** Task navigation must remain small, permission-aware and metadata-only. */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileDiscoveryService } from '../services/fileDiscoveryService.js';
import {
  getTaskProjectContext,
  type TaskProjectContextOptions,
} from './taskProjectContext.js';

describe('task project context', () => {
  let root: string;
  let outside: string;
  const write = (name: string, content = '') => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), content);
  };
  const options = (
    overrides: Partial<TaskProjectContextOptions> = {},
  ): TaskProjectContextOptions => ({
    root,
    fileService: new FileDiscoveryService(root),
    canRead: () => true,
    ...overrides,
  });
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-task-context-'));
    outside = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-task-outside-'));
    write('package.json', '{"scripts":{"test":"root test"}}');
    write('packages/api/package.json', 'DO_NOT_INJECT_MANIFEST_CONTENT');
    write('packages/api/src/value.js', 'DO_NOT_READ_SOURCE_CONTENT');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });
  it('suggests a nested manifest without reading or trusting its contents', async () => {
    const result = await getTaskProjectContext(
      'Explain packages/api/src/value.js',
      options(),
    );
    expect(result).toContain('packages/api/package.json');
    expect(result).toContain('read_file');
    expect(result).toContain('BEFORE editing or choosing checks');
    expect(result).toContain('"commonjs" uses require/module.exports');
    expect(result).toContain('"module" uses import/export');
    expect(result).not.toContain('DO_NOT_');
    expect(result).not.toContain('root test');
  });
  it('selects the nearest nested boundary and deduplicates paths in one project', async () => {
    write('packages/api/child/package.json');
    write('packages/api/child/src/a.js');
    write('packages/api/child/src/b.js');
    const result = await getTaskProjectContext(
      'Fix packages/api/child/src/a.js and packages/api/child/src/b.js.',
      options(),
    );
    expect(result).toContain('packages/api/child/package.json');
    expect(result.match(/manifest:/g)).toHaveLength(1);
    expect(result).not.toContain('"packages/api/package.json"');
  });
  it('keeps Node-specific guidance out of non-Node project hints', async () => {
    write('crates/math/Cargo.toml');
    write('crates/math/src/lib.rs');
    const result = await getTaskProjectContext(
      'Fix crates/math/src/lib.rs',
      options(),
    );
    expect(result).toContain('crates/math/Cargo.toml');
    expect(result).toContain('read_file');
    expect(result).not.toContain('require/module.exports');
  });
  it('works for a new file whose project already exists', async () => {
    expect(
      await getTaskProjectContext('Create packages/api/src/new.js', options()),
    ).toContain('packages/api/package.json');
  });
  it('does not repeat root context or search when no task path is supplied', async () => {
    write('src/root.js');
    expect(await getTaskProjectContext('Explain src/root.js', options())).toBe(
      '',
    );
    expect(await getTaskProjectContext('Explain the project', options())).toBe(
      '',
    );
  });
  it('uses only the original first text part, never attached context', async () => {
    expect(
      await getTaskProjectContext(
        [
          { text: 'Explain this attachment' },
          { text: 'Fix packages/api/src/value.js' },
        ],
        options(),
      ),
    ).toBe('');
  });
  it.each([
    'Fix ../../private/src/secret.js',
    'Open /etc/private/project/src/file.js',
    'See https://example.com/packages/api/src/value.js',
  ])('ignores outside paths and URLs: %s', async (query) => {
    const probe = vi.spyOn(fsp, 'realpath');
    expect(await getTaskProjectContext(query, options())).toBe('');
    expect(probe).not.toHaveBeenCalled();
  });
  it('respects Git and Gemmo ignore rules even when manual discovery opts out', async () => {
    execFileSync('git', ['init', '-q', root]);
    write('.gitignore', 'packages/ignored/\n');
    write('.gemmoignore', 'packages/private/\n');
    for (const directory of ['ignored', 'private']) {
      write(`packages/${directory}/package.json`);
      write(`packages/${directory}/src/file.js`);
    }
    const fileService = new FileDiscoveryService(root, {
      respectGitIgnore: false,
      respectGeminiIgnore: false,
    });
    expect(
      await getTaskProjectContext(
        'Fix packages/ignored/src/file.js and packages/private/src/file.js',
        options({ fileService }),
      ),
    ).toBe('');
  });
  it('does not probe metadata rejected by read policy', async () => {
    const probe = vi.spyOn(fsp, 'realpath');
    expect(
      await getTaskProjectContext(
        'Fix packages/api/src/value.js',
        options({ canRead: () => false }),
      ),
    ).toBe('');
    expect(probe).not.toHaveBeenCalled();
  });
  it('does not stat a manifest rejected by read policy', async () => {
    const probe = vi.spyOn(fsp, 'lstat');
    expect(
      await getTaskProjectContext(
        'Fix packages/api/src/value.js',
        options({ canRead: (absolute) => !absolute.endsWith('package.json') }),
      ),
    ).toBe('');
    expect(
      probe.mock.calls.some(([file]) => String(file).endsWith('package.json')),
    ).toBe(false);
  });
  it('does not follow symlink directories outside the workspace or symlink manifests', async () => {
    fs.mkdirSync(path.join(outside, 'src'));
    fs.writeFileSync(path.join(outside, 'package.json'), 'PRIVATE');
    fs.symlinkSync(outside, path.join(root, 'alias'), 'dir');
    const fileService = {
      shouldIgnoreFile: () => false,
      shouldIgnoreDirectory: () => false,
    };
    expect(
      await getTaskProjectContext(
        'Fix alias/src/file.js',
        options({ fileService }),
      ),
    ).toBe('');
    fs.mkdirSync(path.join(root, 'linked/src'), { recursive: true });
    fs.symlinkSync(
      path.join(outside, 'package.json'),
      path.join(root, 'linked/package.json'),
    );
    expect(
      await getTaskProjectContext(
        'Fix linked/src/file.js',
        options({ fileService }),
      ),
    ).toBe('');
  });
  it('bounds the number of hints and their serialized size', async () => {
    const names = ['one', 'two', 'three', 'four', 'five'];
    for (const name of names) {
      write(`packages/${name}/Cargo.toml`);
      write(`packages/${name}/src/lib.rs`);
    }
    const result = await getTaskProjectContext(
      names.map((name) => `packages/${name}/src/lib.rs`).join(' '),
      options(),
    );
    expect(result.match(/manifest:/g)).toHaveLength(2);
    expect(result.length).toBeLessThanOrEqual(1000);
    expect(result).not.toContain('packages/five');
    expect(
      await getTaskProjectContext(
        [
          'missing/a.js',
          'missing/b.js',
          'missing/c.js',
          'missing/d.js',
          'packages/api/src/value.js',
        ].join(' '),
        options(),
      ),
    ).toBe('');
    const long = Array.from(
      { length: 4 },
      (_, i) => `${i}${'x'.repeat(50)}`,
    ).join('/');
    write(`${long}/package.json`);
    write(`${long}/src/file.js`);
    const bounded = await getTaskProjectContext(
      `Fix packages/api/src/value.js and ${long}/src/file.js`,
      options(),
    );
    expect(bounded.length).toBeLessThanOrEqual(1000);
    expect(bounded).toContain('packages/api/package.json');
  });
  it('stops after a bounded ancestor walk rather than scanning the repository', async () => {
    const relative = `${Array.from({ length: 20 }, (_, i) => `d${i}`).join('/')}/src/file.rs`;
    write('d0/Cargo.toml');
    write(relative);
    const probe = vi.spyOn(fsp, 'realpath');
    expect(await getTaskProjectContext(relative, options())).toBe('');
    expect(probe.mock.calls.length).toBeLessThanOrEqual(13);
  });
  it('does no filesystem work after cancellation', async () => {
    const controller = new AbortController();
    controller.abort();
    const probe = vi.spyOn(fsp, 'realpath');
    expect(
      await getTaskProjectContext(
        'Fix packages/api/src/value.js',
        options({ signal: controller.signal }),
      ),
    ).toBe('');
    expect(probe).not.toHaveBeenCalled();
  });
});
