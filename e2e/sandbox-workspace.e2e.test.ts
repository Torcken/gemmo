/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Opt-in real container probes for immutable checkout controls and writable Git state. */
import { it, expect, vi } from 'vitest';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  prepareWorkspaceMounts,
  workspaceMountArgs,
  type WorkspaceMountPlan,
} from '../packages/cli/dist/src/utils/sandboxWorkspaceMounts.js';

const runtime = process.env['GEMMO_SANDBOX_E2E'];
const image = 'gemmo-sandbox:local';
if (runtime && !['docker', 'podman'].includes(runtime))
  throw new Error('GEMMO_SANDBOX_E2E must be docker or podman.');
if (
  runtime &&
  !execFileSync(runtime, ['images', '-q', image], { encoding: 'utf8' }).trim()
)
  throw new Error(
    `${image} must be built before requesting live workspace probes.`,
  );
const execute = promisify(execFile);

it.skipIf(!runtime).each(['checkout', 'worktree'])(
  'enforces control mounts in a real %s while Git commits remain writable',
  async (kind) => {
    const root = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-workspace-e2e-')),
    );
    vi.stubEnv('GEMMO_HOME', path.join(root, 'owner-state'));
    const main = path.join(root, 'checkout, with spaces');
    fs.mkdirSync(main);
    const git = (cwd: string, ...args: string[]) =>
      execFileSync('git', ['-C', cwd, ...args], {
        encoding: 'utf8',
        timeout: 5000,
      }).trim();
    git(main, 'init', '-q');
    git(main, 'config', 'user.name', 'Container Probe');
    git(main, 'config', 'user.email', 'probe@example.invalid');
    fs.writeFileSync(path.join(main, 'source.txt'), 'original');
    git(main, 'add', 'source.txt');
    git(main, '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'initial');
    let workspace = main;
    if (kind === 'worktree') {
      workspace = path.join(root, 'linked checkout');
      git(main, 'worktree', 'add', '-qb', 'linked', workspace);
    }
    fs.mkdirSync(path.join(workspace, '.gemmo'));
    const settings = path.join(workspace, '.gemmo/settings.json');
    fs.writeFileSync(settings, '{"original":true}');
    fs.mkdirSync(path.join(workspace, 'configuration'));
    fs.writeFileSync(
      path.join(workspace, 'configuration/git.conf'),
      '[core]\n hooksPath = custom-hooks\n',
    );
    // Worktree-specific includes exercise each checkout's effective hook path.
    git(main, 'config', 'extensions.worktreeConfig', 'true');
    git(
      workspace,
      'config',
      '--worktree',
      'include.path',
      path.join(workspace, 'configuration/git.conf'),
    );
    const common = path.join(main, '.git');
    const privateDir = git(workspace, 'rev-parse', '--absolute-git-dir');
    const blocked = [
      settings,
      path.join(workspace, '.gemmo/new-settings.json'),
      path.join(common, 'config'),
      path.join(common, 'hooks/installed-hook'),
      path.join(common, 'modules/injected-metadata'),
      path.join(privateDir, 'config.worktree'),
      path.join(privateDir, 'commondir'),
      path.join(privateDir, 'gitdir'),
      path.join(workspace, 'custom-hooks/installed-hook'),
      path.join(workspace, 'configuration/git.conf'),
      '/mirror/.gemmo/settings.json',
      '/metadata/config',
      '/metadata/hooks/installed-hook',
    ];
    if (kind === 'worktree') blocked.push(path.join(workspace, '.git'));
    const script = path.join(workspace, 'probe.cjs');
    fs.writeFileSync(
      script,
      `
      const fs = require('node:fs');
      const { execFileSync } = require('node:child_process');
      const blocked = ${JSON.stringify(blocked)};
      const denials = [];
      for (const file of blocked) {
        try { fs.writeFileSync(file, 'PERSISTED_UNSAFE'); throw new Error('writable control: '+file); }
        catch(error) {
          // Rootless Podman may report a read-only bind denial as EACCES.
          if (!['EROFS', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
          denials.push(file);
        }
      }
      for (const directory of ${JSON.stringify([path.join(workspace, '.git'), path.join(workspace, '.gemmo'), path.join(workspace, 'configuration')])}) {
        try { fs.renameSync(directory, directory+'.moved'); throw new Error('renamable control ancestor: '+directory); }
        catch(error) { if (!['EROFS', 'EBUSY', 'EACCES'].includes(error.code)) throw error; }
      }
      fs.writeFileSync(${JSON.stringify(path.join(workspace, 'source.txt'))}, 'changed in container');
      const git = (...args) => execFileSync('git', ['-c', 'safe.directory=*', '-c', 'core.hooksPath=/dev/null', '-C', ${JSON.stringify(workspace)}, ...args], {encoding:'utf8',timeout:5000}).trim();
      git('status', '--porcelain');
      git('add', 'source.txt');
      git('commit', '-qm', 'container change');
      git('checkout', '-qb', 'inside-probe');
      process.stdout.write(JSON.stringify({ denials: denials.length, commit: git('rev-parse', 'HEAD') }));
    `,
    );
    let plan: WorkspaceMountPlan | undefined;
    const name = `gemmo-workspace-probe-${randomUUID()}`;
    try {
      plan = prepareWorkspaceMounts([
        { source: workspace, target: workspace, readOnly: false },
        { source: workspace, target: '/mirror', readOnly: false },
        { source: common, target: '/metadata', readOnly: false },
      ]);
      const { stdout, stderr } = await execute(
        runtime!,
        [
          'run',
          '--rm',
          '--name',
          name,
          '--network=none',
          '--security-opt',
          'label=disable',
          // Keep the host checkout owner mapped for writable source/Git paths.
          ...(runtime === 'podman' ? ['--userns=keep-id'] : []),
          '--user',
          `${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}`,
          '--entrypoint',
          'node',
          ...workspaceMountArgs(plan.mounts),
          image,
          script,
        ],
        { timeout: 60000, maxBuffer: 1024 * 1024 },
      );
      const result = JSON.parse(stdout);
      expect(result.denials, stderr).toBe(blocked.length);
      expect(result.commit).toBe(git(workspace, 'rev-parse', 'HEAD'));
      expect(git(workspace, 'show', 'HEAD:source.txt')).toBe(
        'changed in container',
      );
      expect(fs.readFileSync(settings, 'utf8')).toBe('{"original":true}');
      expect(
        fs.existsSync(path.join(workspace, '.gemmo/new-settings.json')),
      ).toBe(false);
      expect(fs.existsSync(path.join(common, 'hooks/installed-hook'))).toBe(
        false,
      );
    } finally {
      await execute(runtime!, ['rm', '-f', name]).catch(() => {});
      plan?.cleanup();
      fs.rmSync(root, { recursive: true, force: true });
      vi.unstubAllEnvs();
    }
  },
  90000,
);
