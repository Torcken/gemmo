/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Real tarballs exercise identity, channel and integrity checks without registry access. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { preparePublication } from '../gemmo/publish-artifact.js';

describe.skipIf(process.platform === 'win32')(
  'release artifact publication',
  () => {
    let root;
    let artifacts;
    let source;
    let tarball;
    let script;
    let calls;
    let env;
    const ref = () => `refs/tags/v${source.version}`;
    const prepare = () =>
      preparePublication(root, artifacts, ref(), 'Torcken/gemmo');
    const pack = (changes = {}) => {
      fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(source));
      fs.writeFileSync(
        path.join(root, 'package/package.json'),
        JSON.stringify({ ...source, ...changes }),
      );
      tarball = path.join(artifacts, `gemmo-${source.version}.tgz`);
      execFileSync('tar', ['-czf', tarball, '-C', root, 'package'], {
        stdio: 'pipe',
      });
      const digest = createHash('sha256')
        .update(fs.readFileSync(tarball))
        .digest('hex');
      fs.writeFileSync(
        `${tarball}.sha256`,
        `${digest}  ${path.basename(tarball)}\n`,
      );
    };
    const cli = (...args) =>
      spawnSync(process.execPath, [script, artifacts, ...args], {
        encoding: 'utf8',
        env: { ...env, GITHUB_REF: ref() },
      });

    beforeEach(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-publish-'));
      artifacts = path.join(root, 'artifacts');
      for (const dir of ['artifacts', 'package', 'scripts/gemmo', 'bin'])
        fs.mkdirSync(path.join(root, dir), { recursive: true });
      source = {
        name: 'gemmo',
        version: '0.1.0-alpha.4',
        repository: { url: 'git+https://github.com/Torcken/gemmo.git' },
        publishConfig: {
          access: 'public',
          registry: 'https://registry.npmjs.org/',
        },
      };
      script = path.join(root, 'scripts/gemmo/publish-artifact.js');
      fs.copyFileSync(
        new URL('../gemmo/publish-artifact.js', import.meta.url),
        script,
      );
      calls = path.join(root, 'npm-args');
      // A fake npm executable records publication arguments; no registry is contacted.
      fs.writeFileSync(
        path.join(root, 'bin/npm'),
        '#!/bin/sh\nprintf "%s\\n" "$@" > "$GEMMO_TEST_NPM_ARGS"\n',
        { mode: 0o755 },
      );
      env = {
        ...process.env,
        PATH: `${path.join(root, 'bin')}${path.delimiter}${process.env.PATH}`,
        GEMMO_TEST_NPM_ARGS: calls,
        GITHUB_REPOSITORY: 'Torcken/gemmo',
        GITHUB_ACTIONS: 'true',
        ACTIONS_ID_TOKEN_REQUEST_URL: 'https://oidc.example.invalid',
        ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'test-only',
      };
      pack();
    });
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    it.each([
      ['0.1.0-alpha.4', 'next'],
      ['0.1.0-beta.1', 'next'],
      ['0.1.0-rc.1', 'next'],
      ['1.0.0', 'latest'],
    ])(
      'selects %s -> %s without modifying the tested tarball',
      (version, tag) => {
        fs.rmSync(tarball);
        fs.rmSync(`${tarball}.sha256`);
        source.version = version;
        pack();
        const before = fs.readFileSync(tarball);
        expect(prepare()).toMatchObject({ version, tag, tarball });
        expect(fs.readFileSync(tarball)).toEqual(before);
        expect(fs.existsSync(path.join(artifacts, 'package'))).toBe(false);
      },
    );

    it.each(['refs/heads/main', 'refs/tags/v0.1.0-alpha.3', undefined])(
      'refuses a nonmatching publishing ref: %s',
      (value) => {
        expect(() =>
          preparePublication(root, artifacts, value, 'Torcken/gemmo'),
        ).toThrow(/matching version tag/);
      },
    );

    it('refuses a GitHub repository mismatch, including case differences', () => {
      expect(() =>
        preparePublication(root, artifacts, ref(), 'torcken/gemmo'),
      ).toThrow(/repository/);
    });

    it('accepts equivalent publication settings regardless of JSON key order', () => {
      pack({
        publishConfig: {
          registry: 'https://registry.npmjs.org/',
          access: 'public',
        },
      });
      expect(prepare().tag).toBe('next');
    });

    it('refuses a changed tarball before inspecting metadata or invoking npm', () => {
      fs.appendFileSync(tarball, 'tampered');
      const result = cli('--publish');
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('checksum');
      expect(fs.existsSync(calls)).toBe(false);
    });

    it('refuses missing checksum evidence', () => {
      fs.rmSync(`${tarball}.sha256`);
      expect(prepare).toThrow();
    });

    it.each([
      { name: 'another-package' },
      { version: '0.1.0-alpha.3' },
      { private: true },
      { repository: { url: 'git+https://github.com/other/repo.git' } },
      {
        publishConfig: { access: 'public', registry: 'https://other.invalid/' },
      },
      {
        publishConfig: {
          access: 'restricted',
          registry: 'https://registry.npmjs.org/',
        },
      },
      {
        publishConfig: {
          access: 'public',
          registry: 'https://registry.npmjs.org/',
          tag: 'latest',
        },
      },
      {
        publishConfig: {
          access: 'public',
          registry: 'https://registry.npmjs.org/',
          provenance: false,
        },
      },
      {
        publishConfig: {
          access: 'public',
          registry: 'https://registry.npmjs.org/',
          'ignore-scripts': false,
        },
      },
    ])(
      'refuses mismatched packed metadata even with a valid checksum: %j',
      (changes) => {
        pack(changes);
        expect(prepare).toThrow(/identity or publication settings/);
      },
    );

    it('refuses an ambiguous artifact directory', () => {
      fs.writeFileSync(path.join(artifacts, 'other.tgz'), '');
      expect(prepare).toThrow(/exactly one artifact/);
    });

    it('refuses a symlink instead of a regular tarball', () => {
      const target = path.join(root, 'outside.tgz');
      fs.renameSync(tarball, target);
      fs.symlinkSync(target, tarball);
      expect(prepare).toThrow(/regular files/);
    });

    it('checks locally by default and requires OIDC for explicit publication', () => {
      expect(cli().status).toBe(0);
      expect(fs.existsSync(calls)).toBe(false);
      delete env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
      const result = cli('--publish');
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('OIDC credentials');
      expect(fs.existsSync(calls)).toBe(false);
    });

    it('publishes the verified file with provenance, next and no lifecycle scripts', () => {
      const before = fs.readFileSync(tarball);
      const result = cli('--publish');
      expect(result.status, result.stderr).toBe(0);
      expect(fs.readFileSync(calls, 'utf8').trim().split('\n')).toEqual([
        'publish',
        tarball,
        '--provenance',
        '--access',
        'public',
        '--registry',
        'https://registry.npmjs.org/',
        '--tag',
        'next',
        '--ignore-scripts',
      ]);
      expect(fs.readFileSync(tarball)).toEqual(before);
    });
  },
);
