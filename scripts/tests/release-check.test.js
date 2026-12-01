/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Release checks exercise real clean, dirty and mismatched tags. */
import { it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkRelease } from '../gemmo/release-check.js';

it('requires a clean, correctly tagged checkout with matching workspace versions', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-release-check-'));
  const git = (args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=release-test',
        '-c',
        'user.email=release@example.invalid',
        ...args,
      ],
      { cwd: root, stdio: 'pipe' },
    );
  const write = (name, value) =>
    fs.writeFileSync(
      path.join(root, name),
      typeof value === 'string' ? value : JSON.stringify(value),
    );
  try {
    fs.mkdirSync(path.join(root, 'packages/core'), { recursive: true });
    write('package.json', { version: '0.1.0-alpha.4' });
    write('packages/core/package.json', { version: '0.1.0-alpha.4' });
    write('package-lock.json', {
      version: '0.1.0-alpha.4',
      packages: {
        '': { version: '0.1.0-alpha.4' },
        'packages/core': { version: '0.1.0-alpha.4' },
      },
    });
    write('CHANGELOG.md', '## [0.1.0-alpha.4] - 2026-12-01\n');
    git(['init', '-q']);
    git(['add', '.']);
    git(['commit', '-qm', 'release']);
    expect(checkRelease(root).join(' ')).toContain('exact tag');
    git(['tag', 'v0.1.0-alpha.4']);
    expect(checkRelease(root)).toEqual([]);
    write('untracked-source.ts', 'export const changed = true;');
    expect(checkRelease(root).join(' ')).toContain('clean working tree');
    write('packages/core/package.json', { version: '0.1.0-alpha.3' });
    expect(checkRelease(root).join(' ')).toContain(
      'Workspace core version differs',
    );
    write('CHANGELOG.md', '## [Unreleased]\n');
    expect(checkRelease(root).join(' ')).toContain('dated 0.1.0-alpha.4');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
