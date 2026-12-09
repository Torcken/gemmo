/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Real Git/filesystem regressions for immutable container control paths and linked-worktree metadata. */
import { beforeEach, afterEach, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  prepareWorkspaceMounts,
  workspaceMountArgs,
  type WorkspaceMountPlan,
} from './sandboxWorkspaceMounts.js';

let root: string;
let repo: string;
let plan: WorkspaceMountPlan | undefined;
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
beforeEach(() => {
  root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-mounts-')),
  );
  repo = path.join(root, 'repo with spaces');
  fs.mkdirSync(repo);
  git(repo, 'init', '-q');
  git(repo, 'config', 'user.name', 'Mount Probe');
  git(repo, 'config', 'user.email', 'probe@example.invalid');
  fs.writeFileSync(path.join(repo, 'source.txt'), 'original');
  git(repo, 'add', 'source.txt');
  git(repo, '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'initial');
});
afterEach(() => {
  plan?.cleanup();
  plan = undefined;
  fs.rmSync(root, { recursive: true, force: true });
});
const bind = (source = repo, target = source, readOnly = false) => ({
  source,
  target,
  readOnly,
});

it('protects settings, config and hooks through checkout, metadata and file aliases', () => {
  const config = path.join(repo, '.git', 'config');
  plan = prepareWorkspaceMounts([
    bind(),
    bind(repo, '/alias'),
    bind(path.join(repo, '.git'), '/metadata'),
    bind(config, '/config-alias'),
  ]);
  for (const target of [
    path.join(repo, '.gemmo'),
    path.join(repo, '.git/config'),
    path.join(repo, '.git/hooks'),
    '/alias/.gemmo',
    '/alias/.git/config',
    '/metadata/config',
    '/metadata/hooks',
    '/config-alias',
  ])
    expect(plan.mounts.find((mount) => mount.target === target)).toMatchObject({
      target,
      readOnly: true,
    });
  expect(
    plan.mounts.find((mount) => mount.target === path.join(repo, '.git'))
      ?.readOnly,
  ).toBe(false);
  expect(
    plan.mounts.find((mount) => mount.target === '/metadata')?.readOnly,
  ).toBe(false);
  // Reserving valid default pointer files must not change Git's effective root.
  expect(git(repo, 'rev-parse', '--show-toplevel')).toBe(repo);
  expect(git(repo, 'status', '--porcelain')).toBe('');
});

it('reserves absent controls, removes only unchanged reservations and is idempotent', () => {
  const before = fs.readFileSync(path.join(repo, '.git/config'), 'utf8');
  plan = prepareWorkspaceMounts([bind()]);
  expect(fs.existsSync(path.join(repo, '.gemmo'))).toBe(true);
  expect(fs.existsSync(path.join(repo, '.git/config.worktree'))).toBe(true);
  plan.cleanup();
  plan.cleanup();
  expect(fs.existsSync(path.join(repo, '.gemmo'))).toBe(false);
  expect(fs.existsSync(path.join(repo, '.git/config.worktree'))).toBe(false);
  expect(fs.existsSync(path.join(repo, '.git/commondir'))).toBe(false);
  expect(fs.readFileSync(path.join(repo, '.git/config'), 'utf8')).toBe(before);
});

it('keeps state created concurrently on the host instead of deleting it', () => {
  plan = prepareWorkspaceMounts([bind()]);
  fs.writeFileSync(path.join(repo, '.gemmo', 'settings.json'), '{"host":true}');
  fs.writeFileSync(
    path.join(repo, '.git/config.worktree'),
    '[host]\n changed=true\n',
  );
  plan.cleanup();
  expect(
    fs.readFileSync(path.join(repo, '.gemmo/settings.json'), 'utf8'),
  ).toContain('host');
  expect(
    fs.readFileSync(path.join(repo, '.git/config.worktree'), 'utf8'),
  ).toContain('changed');
});

it('keeps shared bind sources until the last overlapping session releases them', () => {
  plan = prepareWorkspaceMounts([bind()]);
  const second = prepareWorkspaceMounts([bind()]);
  try {
    plan.cleanup();
    expect(fs.existsSync(path.join(repo, '.gemmo'))).toBe(true);
    expect(fs.existsSync(path.join(repo, '.git/commondir'))).toBe(true);
    expect(git(repo, 'rev-parse', '--show-toplevel')).toBe(repo);
  } finally {
    second.cleanup();
  }
  expect(fs.existsSync(path.join(repo, '.gemmo'))).toBe(false);
  expect(fs.existsSync(path.join(repo, '.git/commondir'))).toBe(false);
});

it('honours the conventional disabled-hooks path without exposing host files', () => {
  git(repo, 'config', 'core.hooksPath', '/dev/null');
  plan = prepareWorkspaceMounts([bind()]);
  expect(plan.mounts.some((mount) => mount.source === '/dev/null')).toBe(false);
});

it('follows inactive/nested Git includes and protects all configured hook paths', () => {
  fs.mkdirSync(path.join(repo, 'configuration'));
  fs.writeFileSync(
    path.join(repo, 'configuration/included.conf'),
    '[include]\n path = nested.conf\n[core]\n hooksPath = custom-hooks\n',
  );
  fs.writeFileSync(
    path.join(repo, 'configuration/nested.conf'),
    '[core]\n hooksPath = other-hooks\n',
  );
  git(
    repo,
    'config',
    'includeIf.onbranch:never-active.path',
    '../configuration/included.conf',
  );
  plan = prepareWorkspaceMounts([bind()]);
  for (const name of [
    'configuration/included.conf',
    'configuration/nested.conf',
    'custom-hooks',
    'other-hooks',
  ])
    expect(
      plan.mounts.find((mount) => mount.target === path.join(repo, name)),
    ).toMatchObject({ target: path.join(repo, name), readOnly: true });
  // The directory itself is a mountpoint, preventing an ancestor-rename bypass.
  expect(
    plan.mounts.find(
      (mount) => mount.target === path.join(repo, 'configuration'),
    ),
  ).toMatchObject({ readOnly: false });
});

it('does not reopen writable directories under protected settings for Git includes', () => {
  fs.mkdirSync(path.join(repo, '.gemmo/policies'), { recursive: true });
  fs.writeFileSync(
    path.join(repo, '.gemmo/policies/git.conf'),
    '[core]\n hooksPath=.gemmo/hooks\n',
  );
  git(repo, 'config', 'include.path', '../.gemmo/policies/git.conf');
  plan = prepareWorkspaceMounts([bind()]);
  expect(
    plan.mounts.some(
      (mount) =>
        mount.target === path.join(repo, '.gemmo/policies') && !mount.readOnly,
    ),
  ).toBe(false);
});

it('mounts verified worktree indexes writable while protecting common and private controls', () => {
  const worktree = path.join(root, 'linked worktree');
  git(repo, 'worktree', 'add', '-qb', 'probe', worktree);
  const privateDir = git(worktree, 'rev-parse', '--absolute-git-dir');
  const common = path.join(repo, '.git');
  plan = prepareWorkspaceMounts([bind(worktree)]);
  expect(plan.mounts.find((mount) => mount.target === common)?.readOnly).toBe(
    false,
  );
  expect(
    plan.mounts.find((mount) => mount.target === privateDir)?.readOnly,
  ).toBe(false);
  for (const target of [
    path.join(worktree, '.git'),
    path.join(common, 'config'),
    path.join(common, 'hooks'),
    path.join(common, 'worktrees'),
    path.join(privateDir, 'config.worktree'),
    path.join(privateDir, 'commondir'),
    path.join(privateDir, 'gitdir'),
  ])
    expect(plan.mounts.find((mount) => mount.target === target)).toMatchObject({
      target,
      readOnly: true,
    });
  fs.writeFileSync(path.join(worktree, 'source.txt'), 'updated');
  git(worktree, 'add', 'source.txt');
  git(
    worktree,
    '-c',
    'core.hooksPath=/dev/null',
    'commit',
    '-qm',
    'worktree change',
  );
  expect(git(worktree, 'show', 'HEAD:source.txt')).toBe('updated');
});

it('refuses Git files pointing at another repository without a verified backlink', () => {
  const fake = path.join(root, 'fake');
  fs.mkdirSync(fake);
  fs.writeFileSync(
    path.join(fake, '.git'),
    `gitdir: ${path.join(repo, '.git')}\n`,
  );
  expect(() => prepareWorkspaceMounts([bind(fake)])).toThrow(/backlink/);
  expect(fs.existsSync(path.join(fake, '.gemmo'))).toBe(false);
});

it('retains explicit checkout writes under the main project worktree directory', () => {
  const worktree = path.join(repo, '.gemmo/worktrees/active');
  git(repo, 'worktree', 'add', '-qb', 'nested', worktree);
  plan = prepareWorkspaceMounts([bind(), bind(worktree)]);
  expect(
    plan.mounts.find((mount) => mount.target === path.join(repo, '.gemmo'))
      ?.readOnly,
  ).toBe(true);
  expect(plan.mounts.find((mount) => mount.target === worktree)?.readOnly).toBe(
    false,
  );
  expect(
    plan.mounts.find((mount) => mount.target === path.join(worktree, '.gemmo'))
      ?.readOnly,
  ).toBe(true);
});

it.each([
  'settings directory',
  'hook entry',
  'include ancestor',
  'hardlinked config',
])('refuses a %s alias without modifying its target', (kind) => {
  const target = path.join(root, 'untouched');
  fs.mkdirSync(target);
  if (kind === 'settings directory')
    fs.symlinkSync(target, path.join(repo, '.gemmo'));
  else if (kind === 'hook entry')
    fs.symlinkSync(target, path.join(repo, '.git/hooks/unsafe'));
  else if (kind === 'include ancestor') {
    fs.symlinkSync(target, path.join(repo, 'linked'));
    git(repo, 'config', 'include.path', '../linked/missing.conf');
  } else
    fs.linkSync(path.join(repo, '.git/config'), path.join(target, 'alias'));
  const before = fs.readdirSync(target);
  expect(() => prepareWorkspaceMounts([bind()])).toThrow(/linked|symbolic/);
  expect(fs.readdirSync(target)).toEqual(before);
});

it('keeps submodule metadata read-only through alternate writable mounts', () => {
  const metadata = path.join(repo, '.git/modules/example');
  fs.mkdirSync(path.join(metadata, 'hooks'), { recursive: true });
  fs.writeFileSync(path.join(metadata, 'config'), '[core]\n bare=false\n');
  fs.writeFileSync(path.join(metadata, 'HEAD'), 'ref: refs/heads/main\n');
  plan = prepareWorkspaceMounts([
    bind(),
    bind(metadata, '/submodule-metadata'),
  ]);
  expect(
    plan.mounts.find(
      (mount) => mount.target === path.join(repo, '.git/modules'),
    )?.readOnly,
  ).toBe(true);
  expect(
    plan.mounts.find((mount) => mount.target === '/submodule-metadata')
      ?.readOnly,
  ).toBe(true);
});

it('preserves CSV paths and mount label options when serializing protection', () => {
  const args = workspaceMountArgs([
    { source: '/path,comma', target: '/target', readOnly: true },
    { source: '/source', target: '/target2', readOnly: true, options: 'rw,z' },
  ]);
  expect(args).toEqual([
    '--mount',
    'type=bind,"source=/path,comma",target=/target,readonly',
    '--volume',
    '/source:/target2:ro,z',
  ]);
});
