/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Real-filesystem regressions for private Podman auth and shell-free source builds; no container daemon is used. */
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { spawn, execFile, execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { start_sandbox } from './sandbox.js';

const { owner } = vi.hoisted(() => ({ owner: { home: '' } }));
vi.mock('@gemmo/core', async (original) => ({
  ...(await original<typeof import('@gemmo/core')>()),
  homedir: () => owner.home,
}));
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: vi.fn(),
  execFileSync: vi.fn(),
  execSync: vi.fn(),
}));
vi.mock('node:util', async (original) => {
  const actual = await original<typeof import('node:util')>();
  return {
    ...actual,
    promisify: (fn: (...args: unknown[]) => unknown) =>
      fn === execFile
        ? async () => ({ stdout: 'false false', stderr: '' })
        : actual.promisify(fn),
  };
});
vi.mock('./sandboxUtils.js', async (original) => ({
  ...(await original<typeof import('./sandboxUtils.js')>()),
  shouldUseCurrentUserInSandbox: async () => false,
}));
vi.mock('../ui/utils/ConsolePatcher.js', () => ({
  ConsolePatcher: class {
    patch() {}
    cleanup() {}
  },
}));

describe.skipIf(process.platform === 'win32')(
  'sandbox local-input safety',
  () => {
    let root: string;
    let workspace: string;
    let originalArgv: string[];
    let originalUmask: number;
    let outcome: 'success' | 'failure' | 'error';
    let authFiles: Array<{
      file: string;
      content: string;
      mode: number;
      directoryMode: number;
    }>;
    const realMkdtemp = fs.mkdtempSync;
    const realExists = fs.existsSync;
    beforeEach(() => {
      vi.clearAllMocks();
      // macOS temporary roots may be symlink aliases; compare canonical paths.
      root = fs.realpathSync(
        realMkdtemp(path.join(os.tmpdir(), 'gemmo-sandbox-security-')),
      );
      workspace = path.join(root, 'workspace ; $(printf expanded)');
      owner.home = path.join(root, 'owner');
      fs.mkdirSync(workspace);
      fs.mkdirSync(owner.home);
      originalArgv = process.argv;
      originalUmask = process.umask(0o022);
      vi.spyOn(process, 'cwd').mockReturnValue(workspace);
      // Keep relative filesystem probes consistent with the isolated cwd fixture.
      vi.spyOn(fs, 'existsSync').mockImplementation((p) =>
        realExists(
          path.isAbsolute(String(p)) ? p : path.join(workspace, String(p)),
        ),
      );
      vi.spyOn(os, 'tmpdir').mockReturnValue(root);
      for (const key of [
        'BUILD_SANDBOX',
        'SANDBOX_FLAGS',
        'SANDBOX_ENV',
        'SANDBOX_MOUNTS',
        'VIRTUAL_ENV',
        'GEMINI_SANDBOX_PROXY_COMMAND',
        'GEMINI_CLI_INTEGRATION_TEST',
      ])
        vi.stubEnv(key, '');
      outcome = 'success';
      authFiles = [];
      vi.mocked(spawn).mockImplementation((_command, args) => {
        const child = Object.assign(new EventEmitter(), {
          stdout: new EventEmitter(),
          stderr: new EventEmitter(),
        });
        if (args?.[0] === 'images') {
          setImmediate(() => {
            child.stdout.emit('data', 'image-id');
            child.emit('close', 0);
          });
        } else {
          const authIndex = args?.indexOf('--authfile') ?? -1;
          if (authIndex !== -1 && args) {
            const file = args[authIndex + 1];
            authFiles.push({
              file,
              content: fs.readFileSync(file, 'utf8'),
              mode: fs.statSync(file).mode & 0o777,
              directoryMode: fs.statSync(path.dirname(file)).mode & 0o777,
            });
          }
          setImmediate(() => {
            if (outcome === 'error')
              child.emit('error', new Error('test spawn failure'));
            else child.emit('close', outcome === 'failure' ? 2 : 0);
          });
        }
        return child as unknown as ReturnType<typeof spawn>;
      });
    });
    afterEach(() => {
      process.argv = originalArgv;
      process.umask(originalUmask);
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      fs.rmSync(root, { recursive: true, force: true });
    });

    it.each(['success', 'failure', 'error'] as const)(
      'does not follow a shared auth-file symlink and cleans private auth after %s',
      async (result) => {
        const target = path.join(root, 'keep-private.txt');
        fs.writeFileSync(target, 'untouched');
        const planted = path.join(root, 'empty_auth.json');
        fs.symlinkSync(target, planted);
        outcome = result;
        const run = start_sandbox({
          enabled: true,
          command: 'podman',
          image: 'gemmo-sandbox:local',
        });
        if (result === 'error')
          await expect(run).rejects.toThrow('test spawn failure');
        else await expect(run).resolves.toBe(result === 'failure' ? 2 : 0);
        expect(fs.readFileSync(target, 'utf8')).toBe('untouched');
        expect(fs.lstatSync(planted).isSymbolicLink()).toBe(true);
        expect(authFiles).toHaveLength(1);
        expect(authFiles[0]).toMatchObject({
          content: '{}',
          mode: 0o600,
          directoryMode: 0o700,
        });
        expect(authFiles[0].file).not.toBe(planted);
        expect(fs.existsSync(path.dirname(authFiles[0].file))).toBe(false);
      },
    );

    it('refuses an existing symlink inside the private directory before running a container', async () => {
      const target = path.join(root, 'keep.txt');
      fs.writeFileSync(target, 'untouched');
      let temporary = '';
      vi.spyOn(fs, 'mkdtempSync').mockImplementation((prefix) => {
        temporary = realMkdtemp(prefix);
        fs.symlinkSync(target, path.join(temporary, 'podman-auth.json'));
        return temporary;
      });
      await expect(
        start_sandbox({
          enabled: true,
          command: 'podman',
          image: 'gemmo-sandbox:local',
        }),
      ).rejects.toThrow(/EEXIST/);
      expect(fs.readFileSync(target, 'utf8')).toBe('untouched');
      expect(fs.existsSync(temporary)).toBe(false);
      expect(authFiles).toHaveLength(0);
      expect(
        vi.mocked(spawn).mock.calls.some(([, args]) => args?.[0] === 'run'),
      ).toBe(false);
    });

    it('uses separate auth files for concurrent sessions', async () => {
      await Promise.all(
        [0, 1].map(() =>
          start_sandbox({
            enabled: true,
            command: 'podman',
            image: 'gemmo-sandbox:local',
          }),
        ),
      );
      expect(authFiles).toHaveLength(2);
      expect(new Set(authFiles.map(({ file }) => file)).size).toBe(2);
      for (const { file } of authFiles)
        expect(fs.existsSync(path.dirname(file))).toBe(false);
    });

    it('passes protected control mounts to the runtime after collecting writable aliases', async () => {
      const actual =
        await vi.importActual<typeof import('node:child_process')>(
          'node:child_process',
        );
      actual.execFileSync('git', ['init', '-q', workspace]);
      vi.mocked(execFileSync).mockImplementation(actual.execFileSync);
      fs.mkdirSync(path.join(workspace, '.gemmo'));
      fs.writeFileSync(
        path.join(workspace, '.gemmo/settings.json'),
        '{"original":true}',
      );
      vi.stubEnv('SANDBOX_MOUNTS', `${workspace}:/alias:rw`);
      await expect(
        start_sandbox({
          enabled: true,
          command: 'docker',
          image: 'gemmo-sandbox:local',
        }),
      ).resolves.toBe(0);
      const args = vi
        .mocked(spawn)
        .mock.calls.find(([, argv]) => argv?.[0] === 'run')?.[1];
      expect(args).toEqual(
        expect.arrayContaining([
          '--mount',
          `type=bind,source=${workspace}/.gemmo,target=/alias/.gemmo,readonly`,
          '--mount',
          `type=bind,source=${workspace}/.git/config,target=/alias/.git/config,readonly`,
          '--mount',
          `type=bind,source=${workspace}/.git/hooks,target=/alias/.git/hooks,readonly`,
        ]),
      );
      expect(
        fs.readFileSync(path.join(workspace, '.gemmo/settings.json'), 'utf8'),
      ).toBe('{"original":true}');
      expect(fs.existsSync(path.join(workspace, '.git/commondir'))).toBe(false);
    });

    it.each([false, true])(
      'builds a source checkout with literal paths (custom Dockerfile=%s)',
      async (custom) => {
        const checkout = path.join(
          root,
          'Gemmo checkout $(printf interpreted) & spaces',
        );
        const entry = path.join(
          checkout,
          'packages',
          'cli',
          'dist',
          'index.js',
        );
        fs.mkdirSync(path.dirname(entry), { recursive: true });
        fs.writeFileSync(entry, '');
        fs.writeFileSync(
          path.join(checkout, 'package.json'),
          '{"name":"gemmo"}',
        );
        fs.mkdirSync(path.join(checkout, 'scripts'));
        const report = path.join(root, 'build-report.json');
        fs.writeFileSync(
          path.join(checkout, 'scripts', 'build_sandbox.js'),
          `
      const fs = require('node:fs');
      fs.writeFileSync(${JSON.stringify(report)}, JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2), runtime: process.env.GEMINI_SANDBOX }));
    `,
        );
        if (custom) {
          fs.mkdirSync(path.join(workspace, '.gemmo'));
          fs.writeFileSync(
            path.join(workspace, '.gemmo', 'sandbox.Dockerfile'),
            'FROM scratch',
          );
        }
        process.argv = [process.execPath, entry];
        vi.stubEnv('BUILD_SANDBOX', '1');
        const actual =
          await vi.importActual<typeof import('node:child_process')>(
            'node:child_process',
          );
        vi.mocked(execFileSync).mockImplementation(actual.execFileSync);
        await expect(
          start_sandbox({
            enabled: true,
            command: 'docker',
            image: 'gemmo-sandbox:local',
          }),
        ).resolves.toBe(0);
        expect(JSON.parse(fs.readFileSync(report, 'utf8'))).toEqual({
          cwd: checkout,
          runtime: 'docker',
          args: [
            '-s',
            ...(custom
              ? ['-f', path.join(workspace, '.gemmo', 'sandbox.Dockerfile')]
              : []),
            '-i',
            'gemmo-sandbox:local',
          ],
        });
      },
    );

    it('refuses source builds from an installed package even inside a checkout', async () => {
      const entry = path.join(
        workspace,
        'node_modules',
        'gemmo',
        'bundle',
        'gemmo.js',
      );
      fs.mkdirSync(path.dirname(entry), { recursive: true });
      fs.writeFileSync(entry, '');
      fs.writeFileSync(
        path.join(workspace, 'node_modules', 'gemmo', 'package.json'),
        '{"name":"gemmo"}',
      );
      fs.writeFileSync(
        path.join(workspace, 'package.json'),
        '{"name":"gemmo"}',
      );
      fs.mkdirSync(path.join(workspace, 'scripts'));
      fs.writeFileSync(path.join(workspace, 'scripts', 'build_sandbox.js'), '');
      process.argv = [process.execPath, entry];
      vi.stubEnv('BUILD_SANDBOX', '1');
      await expect(
        start_sandbox({
          enabled: true,
          command: 'docker',
          image: 'gemmo-sandbox:local',
        }),
      ).rejects.toThrow(/installed gemmo binary/);
      expect(execFileSync).not.toHaveBeenCalled();
    });
  },
);
