/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Container bind planning that protects checkout control paths while retaining writable Git state. */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { FatalSandboxError } from '@gemmo/core';
import { getContainerPath } from './sandboxUtils.js';
import {
  beginMountReservations,
  type MountReservation,
} from './sandboxMountReservations.js';

/** A host bind and its container destination; options preserve owner mount labels. */
export interface ContainerBindMount {
  source: string;
  target: string;
  readOnly: boolean;
  options?: string;
}

/** Complete bind plan and idempotent cleanup for empty, exclusively reserved paths. */
export interface WorkspaceMountPlan {
  mounts: ContainerBindMount[];
  cleanup(): void;
}

function inside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return (
    relative === '' ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== '..' &&
      !path.isAbsolute(relative))
  );
}

function stat(file: string): fs.Stats | undefined {
  try {
    return fs.lstatSync(file);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
      return undefined;
    throw error;
  }
}

/**
 * Plans read-only control-path binds after all user workspace binds are known.
 * Git configuration discovery is local and never runs repository hooks. Linked
 * worktrees must have a matching backlink before external metadata is exposed.
 * Missing paths are reserved with safe empty/default contents and removed only
 * when their inode and contents remain unchanged. No recursive cleanup is used.
 */
export function prepareWorkspaceMounts(
  input: readonly ContainerBindMount[],
): WorkspaceMountPlan {
  const binds = input.map((mount) => ({
    ...mount,
    source: fs.realpathSync(mount.source),
  }));
  const protectedPaths = new Set<string>();
  const transaction = beginMountReservations();
  const gitDirectories = new Set<string>();
  const checkoutRoots = new Set<string>();
  const writableWorktreeDirs = new Set<string>();
  const moduleTrees = new Set<string>();
  const reservations: MountReservation[] = [];
  const rollbackReservations = () => {
    for (const saved of [...reservations].reverse()) {
      try {
        const current = fs.lstatSync(saved.file);
        if (
          current.ino !== saved.ino ||
          current.dev !== saved.dev ||
          current.isSymbolicLink()
        )
          continue;
        if (saved.content === undefined) fs.rmdirSync(saved.file);
        else if (
          current.isFile() &&
          current.nlink === 1 &&
          fs.readFileSync(saved.file, 'utf8') === saved.content
        )
          fs.unlinkSync(saved.file);
      } catch {
        /* Missing, changed or nonempty: never remove somebody else's state. */
      }
    }
    reservations.length = 0;
  };
  const fail = (message: string): never => {
    throw new FatalSandboxError(`Cannot protect sandbox workspace: ${message}`);
  };
  const withinBinds = (file: string) =>
    binds.some((mount) => inside(mount.source, file));
  const reserve = (file: string, directory: boolean, content = '') => {
    if (!withinBinds(file))
      fail(`control path is outside mounted directories: ${file}`);
    for (
      let ancestor = path.dirname(file);
      withinBinds(ancestor);
      ancestor = path.dirname(ancestor)
    ) {
      transaction.claim(ancestor);
      if (stat(ancestor)?.isSymbolicLink())
        fail(`symbolic control ancestor: ${ancestor}`);
      if (path.dirname(ancestor) === ancestor) break;
    }
    const existing = stat(file);
    if (!existing) {
      const parent = path.dirname(file);
      if (!stat(parent)) reserve(parent, true);
      try {
        if (directory) fs.mkdirSync(file, { mode: 0o700 });
        else fs.writeFileSync(file, content, { flag: 'wx', mode: 0o600 });
        const created = fs.lstatSync(file);
        const reservation = {
          file,
          ino: created.ino,
          dev: created.dev,
          ...(directory
            ? {}
            : { content, mtimeMs: created.mtimeMs, ctimeMs: created.ctimeMs }),
        };
        reservations.push(reservation);
        transaction.remember(reservation);
      } catch (error) {
        if (
          !(
            error instanceof Error &&
            'code' in error &&
            error.code === 'EEXIST'
          )
        )
          throw error;
      }
    }
    const current = fs.lstatSync(file);
    transaction.claim(file);
    if (
      current.isSymbolicLink() ||
      (directory
        ? !current.isDirectory()
        : !current.isFile() || current.nlink !== 1)
    )
      fail(`linked or unexpected control path: ${file}`);
    // Refuse ancestor symlinks too: protecting one alias leaves another writable.
    if (fs.realpathSync(file) !== path.resolve(file))
      fail(`control path contains a symbolic link: ${file}`);
  };
  const protect = (file: string, directory: boolean, content = '') => {
    reserve(file, directory, content);
    protectedPaths.add(file);
  };
  const env = { ...process.env };
  for (const key of Object.keys(env))
    if (key.startsWith('GIT_')) delete env[key];
  Object.assign(env, {
    GIT_CONFIG_GLOBAL: os.platform() === 'win32' ? 'NUL' : '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_OPTIONAL_LOCKS: '0',
  });
  const git = (root: string, args: string[]) =>
    execFileSync('git', ['-C', root, ...args], {
      env,
      encoding: 'utf8',
      timeout: 5000,
      maxBuffer: 1024 * 1024,
    });
  const configs = new Set<string>();
  const readConfig = (file: string, root: string) => {
    const configKey = `${root}\0${file}`;
    if (configs.has(configKey)) return;
    if (configs.size >= 64) fail('too many Git configuration includes');
    configs.add(configKey);
    protect(file, false);
    for (const entry of git(root, [
      'config',
      '--no-includes',
      '--null',
      '--file',
      file,
      '--list',
    ]).split('\0')) {
      if (!entry) continue;
      const separator = entry.indexOf('\n');
      const key = entry.slice(0, separator).toLowerCase();
      const value = entry.slice(separator + 1);
      if (key === 'include.path' || /^includeif\..*\.path$/.test(key)) {
        if (value.startsWith('%('))
          fail('interpolated Git include paths are unsupported');
        const target = value.startsWith('~/')
          ? path.join(process.env['HOME'] || os.homedir(), value.slice(2))
          : path.resolve(path.dirname(file), value);
        readConfig(target, root);
      } else if (key === 'core.hookspath' && value) {
        if (
          value === '/dev/null' ||
          (process.platform === 'win32' && value.toLowerCase() === 'nul')
        )
          continue;
        const target = value.startsWith('~/')
          ? path.join(process.env['HOME'] || os.homedir(), value.slice(2))
          : path.resolve(root, value);
        protect(target, true);
      }
    }
  };
  try {
    if (withinBinds(transaction.directory))
      protect(transaction.directory, true);
    // Inspect writable checkout mounts only; read-only owner includes already
    // cannot persist changes. Aliases are handled below for every bind.
    for (const mount of [...binds]) {
      if (mount.readOnly || !fs.statSync(mount.source).isDirectory()) continue;
      const root = mount.source;
      if (
        gitDirectories.has(root) ||
        [...protectedPaths].some(
          (control) =>
            inside(control, root) &&
            !(
              path.basename(control) === '.gemmo' &&
              inside(path.join(control, 'worktrees'), root) &&
              stat(path.join(root, '.git'))
            ),
        )
      )
        continue;
      protect(path.join(root, '.gemmo'), true);
      const dotGit = path.join(root, '.git');
      const entry = stat(dotGit);
      if (
        !entry ||
        (entry.isDirectory() && fs.readdirSync(dotGit).length === 0)
      ) {
        protect(dotGit, true); // Creating a repository/control directory is a host operation.
        continue;
      }
      if (entry.isSymbolicLink()) fail(`symbolic Git directory: ${dotGit}`);
      const fields = git(root, [
        'rev-parse',
        '--path-format=absolute',
        '--show-toplevel',
        '--absolute-git-dir',
        '--git-common-dir',
      ])
        .trim()
        .split('\n');
      if (fields.length !== 3 || fs.realpathSync(fields[0]) !== root)
        fail(`invalid Git root: ${root}`);
      const gitDir = fs.realpathSync(fields[1]);
      const common = fs.realpathSync(fields[2]);
      checkoutRoots.add(root);
      if (entry.isFile()) {
        const backlink = stat(path.join(gitDir, 'gitdir'));
        if (
          !backlink?.isFile() ||
          fs.realpathSync(
            fs.readFileSync(path.join(gitDir, 'gitdir'), 'utf8').trim(),
          ) !== dotGit ||
          !inside(path.join(common, 'worktrees'), gitDir)
        )
          fail(`Git worktree backlink does not match ${dotGit}`);
        protect(dotGit, false);
      }
      for (const directory of new Set([common, gitDir])) {
        gitDirectories.add(directory);
        // A verified linked worktree needs its shared objects/refs and private
        // index at their original absolute locations, without exposing the
        // rest of the main checkout.
        if (
          entry.isFile() &&
          !binds.some((bind) => bind.target === getContainerPath(directory))
        )
          binds.push({
            source: directory,
            target: getContainerPath(directory),
            readOnly: false,
          });
        protect(path.join(directory, 'config'), false);
        protect(path.join(directory, 'config.worktree'), false);
        protect(path.join(directory, 'hooks'), true);
        // Valid defaults reserve otherwise-absent pointer names without changing
        // Git's effective layout; empty pointer files would break repositories.
        protect(
          path.join(directory, 'commondir'),
          false,
          directory === common
            ? '.\n'
            : `${path.relative(directory, common)}\n`,
        );
        protect(
          path.join(directory, 'gitdir'),
          false,
          `${directory === common ? common : dotGit}\n`,
        );
        readConfig(path.join(directory, 'config'), root);
        readConfig(path.join(directory, 'config.worktree'), root);
      }
      protect(path.join(common, 'worktrees'), true);
      // Submodule metadata must not become an alternate writable hook/config
      // route. Submodule administration stays on the host.
      const modules = path.join(common, 'modules');
      protect(modules, true);
      moduleTrees.add(modules);
      // Pin the .git directory itself so its parent cannot rename it and create
      // an unprotected replacement, while indexes/objects/refs stay writable.
      if (gitDir !== common) writableWorktreeDirs.add(gitDir);
    }
    // Read-only trees must not contain aliases writable through another mount.
    let inspected = 0;
    const checkTree = (file: string) => {
      if (++inspected > 10000) fail('too many control-path entries');
      const current = fs.lstatSync(file);
      if (
        (!current.isFile() && !current.isDirectory()) ||
        (current.isFile() && current.nlink !== 1)
      )
        fail(`linked control entry: ${file}`);
      if (current.isDirectory())
        for (const name of fs.readdirSync(file)) {
          if (path.basename(file) === '.gemmo' && name === 'worktrees')
            continue;
          // Git object databases can contain millions of immutable data files.
          // Inspect metadata/hook entries, not the object payloads below them.
          if (
            name === 'objects' &&
            [...moduleTrees].some((modules) => inside(modules, file)) &&
            stat(path.join(file, 'HEAD'))?.isFile() &&
            stat(path.join(file, 'config'))?.isFile()
          )
            continue;
          checkTree(path.join(file, name));
        }
    };
    for (const file of protectedPaths)
      if (fs.statSync(file).isDirectory()) checkTree(file);
    const planned = new Map(binds.map((mount) => [mount.target, { ...mount }]));
    const carveOut = (control: string, candidate: string) =>
      (path.basename(control) === 'worktrees' &&
        [...writableWorktreeDirs].some(
          (directory) =>
            inside(control, directory) && inside(directory, candidate),
        )) ||
      (path.basename(control) === '.gemmo' &&
        [...checkoutRoots].some(
          (directory) =>
            inside(control, directory) &&
            directory !== control &&
            inside(directory, candidate),
        ));
    const add = (source: string, target: string, readOnly: boolean) => {
      const previous = planned.get(target);
      if (previous && previous.source !== source)
        fail(`conflicting mount at ${target}`);
      planned.set(target, {
        ...previous,
        source,
        target,
        readOnly: readOnly || (previous?.readOnly ?? false),
      });
    };
    for (const bind of binds)
      for (const control of protectedPaths) {
        if (inside(control, bind.source)) {
          if (!carveOut(control, bind.source))
            add(bind.source, bind.target, true);
        } else if (inside(bind.source, control)) {
          const relative = path.relative(bind.source, control);
          // Ancestor mountpoints prevent renaming a directory containing a
          // protected file and recreating an unprotected directory at the old name.
          let parent = path.dirname(control);
          while (parent !== bind.source && inside(bind.source, parent)) {
            if (
              ![...protectedPaths].some(
                (ancestor) =>
                  inside(ancestor, parent) && !carveOut(ancestor, parent),
              )
            )
              add(
                parent,
                path.posix.join(
                  bind.target,
                  path.relative(bind.source, parent).split(path.sep).join('/'),
                ),
                false,
              );
            parent = path.dirname(parent);
          }
          add(
            control,
            path.posix.join(bind.target, relative.split(path.sep).join('/')),
            true,
          );
        }
      }
    return { mounts: [...planned.values()], cleanup: transaction.commit() };
  } catch (error) {
    rollbackReservations();
    transaction.rollback();
    throw error;
  }
}

/** Serializes binds as literal arguments, quoting Docker's CSV fields if needed. */
export function workspaceMountArgs(
  mounts: readonly ContainerBindMount[],
): string[] {
  const quoteCsv = (value: string) =>
    /[,"\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  return mounts.flatMap((mount) => {
    if (mount.options !== undefined) {
      const options = mount.options
        .split(',')
        .filter((option) => option !== 'ro' && option !== 'rw');
      options.unshift(mount.readOnly ? 'ro' : 'rw');
      return [
        '--volume',
        `${mount.source}:${mount.target}:${options.join(',')}`,
      ];
    }
    return [
      '--mount',
      [
        'type=bind',
        `source=${mount.source}`,
        `target=${mount.target}`,
        ...(mount.readOnly ? ['readonly'] : []),
      ]
        .map(quoteCsv)
        .join(','),
    ];
  });
}
