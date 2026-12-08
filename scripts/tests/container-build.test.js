/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Run the real sandbox launcher with fake runtimes to catch host packing, shell interpretation and destructive cleanup. */
import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';

const root = fileURLToPath(new URL('../../', import.meta.url));
describe.skipIf(process.platform === 'win32')('sandbox image builder', () => {
  let temporary;
  let env;
  let calls;
  const run = (...args) =>
    spawnSync(
      process.execPath,
      [path.join(root, 'scripts/build_sandbox.js'), ...args],
      { cwd: temporary, encoding: 'utf8', env },
    );
  beforeEach(() => {
    temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-image-build-'));
    calls = path.join(temporary, 'calls.jsonl');
    for (const runtime of ['docker', 'podman'])
      fs.writeFileSync(
        path.join(temporary, runtime),
        `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const record = { args, cwd: process.cwd() };
const authIndex = args.indexOf('--authfile');
if (authIndex !== -1) { record.authFile = args[authIndex + 1]; record.auth = fs.readFileSync(record.authFile, 'utf8'); record.mode = fs.statSync(record.authFile).mode & 0o777; }
fs.appendFileSync(process.env.GEMMO_TEST_CALLS, JSON.stringify(record) + '\\n');
if (args[0] === 'build' && process.env.GEMMO_TEST_BUILD_FAIL) process.exit(2);
`,
        { mode: 0o755 },
      );
    // Any attempt to reinstall/repack on the host fails the test.
    fs.writeFileSync(path.join(temporary, 'npm'), '#!/bin/sh\nexit 99\n', {
      mode: 0o755,
    });
    env = {
      ...process.env,
      PATH: `${temporary}${path.delimiter}${process.env.PATH}`,
      GEMINI_SANDBOX: 'docker',
      GEMMO_TEST_CALLS: calls,
      GEMINI_SANDBOX_IMAGE_TAG: '',
      BUILD_SANDBOX_FLAGS: '',
    };
  });
  afterEach(() => fs.rmSync(temporary, { recursive: true, force: true }));
  const records = () =>
    fs
      .readFileSync(calls, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));

  it('shows help without contacting a runtime or building', () => {
    const result = run('--help');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('--dockerfile');
    expect(fs.existsSync(calls)).toBe(false);
  });

  it('builds the source checkout from another directory without host packing or image pruning', () => {
    const output = path.join(temporary, 'image.txt');
    const result = run('-s', '--output-file', output);
    expect(result.status, result.stderr).toBe(0);
    expect(fs.readFileSync(output, 'utf8')).toBe('gemmo-sandbox:local');
    expect(records().map((record) => record.args[0])).toEqual([
      'version',
      'build',
    ]);
    const build = records()[1];
    expect(build.cwd).toBe(root.replace(/\/$/, ''));
    expect(build.args).toContain(
      `CLI_VERSION_ARG=${JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version}`,
    );
    expect(build.args.at(-1)).toBe('.');
  });

  it('passes paths and build flags literally without evaluating shell substitutions', () => {
    const canary = path.join(temporary, 'should-not-exist');
    const dockerfile = path.join(temporary, 'Docker file');
    const label = `example=$(touch ${canary})`;
    env.BUILD_SANDBOX_FLAGS = `--label '${label}'`;
    const result = run('-f', dockerfile, '-i', 'localhost:5000/gemmo:test');
    expect(result.status, result.stderr).toBe(0);
    expect(records()[1].args).toContain(dockerfile);
    expect(records()[1].args).toContain(label);
    expect(records()[1].args).toContain('localhost:5000/gemmo:test');
    expect(fs.existsSync(canary)).toBe(false);
  });

  it('keeps registry ports when overriding the image tag', () => {
    env.GEMINI_SANDBOX_IMAGE_TAG = 'review';
    expect(run('-i', 'localhost:5000/gemmo:test').status).toBe(0);
    expect(records()[1].args).toContain('localhost:5000/gemmo:review');
  });

  it.each([false, true])(
    'uses a private temporary Podman auth file and removes it after failure=%s',
    (failure) => {
      env.GEMINI_SANDBOX = 'podman';
      if (failure) env.GEMMO_TEST_BUILD_FAIL = '1';
      expect(run().status).toBe(failure ? 1 : 0);
      const build = records()[1];
      expect(build.auth).toBe('{}');
      expect(build.mode).toBe(0o600);
      expect(fs.existsSync(build.authFile)).toBe(false);
    },
  );

  it('refuses shell operators and does not run a build', () => {
    env.BUILD_SANDBOX_FLAGS = '--no-cache ; touch bad';
    expect(run().status).toBe(1);
    expect(records().map((record) => record.args[0])).toEqual(['version']);
  });

  it('refuses to overwrite a previously recorded image before building', () => {
    const output = path.join(temporary, 'image.txt');
    fs.writeFileSync(output, 'keep');
    expect(run('--output-file', output).status).toBe(1);
    expect(fs.readFileSync(output, 'utf8')).toBe('keep');
    expect(records().map((record) => record.args[0])).toEqual(['version']);
  });
});

it('requires container build, image smoke and explicit sandbox integration in CI', () => {
  const ci = load(
    fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'),
  );
  const job = ci.jobs.container;
  expect(job.if).toBeUndefined();
  expect(job['continue-on-error']).toBeUndefined();
  expect(job.steps).toContainEqual(
    expect.objectContaining({
      run: 'npm run build:sandbox',
      env: { GEMINI_SANDBOX: 'docker' },
    }),
  );
  expect(job.steps).toContainEqual(
    expect.objectContaining({ run: 'node scripts/gemmo/container-smoke.js' }),
  );
  expect(job.steps).toContainEqual(
    expect.objectContaining({
      run: 'node scripts/gemmo/container-context-check.js',
    }),
  );
  expect(job.steps).toContainEqual(
    expect.objectContaining({
      run: 'npm run test:e2e:sandbox',
      env: { GEMMO_SANDBOX_E2E: 'docker' },
    }),
  );
  const dependabot = load(
    fs.readFileSync(path.join(root, '.github/dependabot.yml'), 'utf8'),
  );
  expect(dependabot.updates).toContainEqual(
    expect.objectContaining({ 'package-ecosystem': 'docker', directory: '/' }),
  );
});
