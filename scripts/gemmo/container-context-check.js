/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Exercise Docker/Podman's actual ignore rules with harmless env/transcript canaries, exporting to a temporary tar only. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const runtime = process.env.GEMINI_SANDBOX ?? 'docker';
if (!['docker', 'podman'].includes(runtime))
  throw new Error('Context check requires docker or podman.');
const work = fs.mkdtempSync(join(tmpdir(), 'gemmo-context-'));
const id = basename(work);
const canaries = [
  `.env.${id}`,
  `${id}.transcript.json`,
  `packages/core/.env.${id}`,
];
const written = [];
try {
  for (const relative of canaries) {
    const file = join(root, relative);
    fs.writeFileSync(file, 'harmless-build-context-canary', { flag: 'wx' });
    written.push(file);
  }
  const dockerfile = join(work, 'Dockerfile');
  const archive = join(work, 'context.tar');
  fs.writeFileSync(dockerfile, 'FROM scratch\nCOPY . /\n');
  execFileSync(
    runtime,
    [
      'build',
      '--quiet',
      '-f',
      dockerfile,
      '--output',
      `type=tar,dest=${archive}`,
      root,
    ],
    { stdio: 'pipe', timeout: 180_000 },
  );
  const entries = execFileSync('tar', ['-tf', archive], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  })
    .split('\n')
    .map((name) => name.replace(/^\.\//, ''));
  for (const required of [
    'package.json',
    'package-lock.json',
    'scripts/build_sandbox.js',
    'third_party/licenses.json',
    'LICENSE',
    'NOTICE',
  ])
    assert(entries.includes(required), `missing build input ${required}`);
  for (const canary of canaries)
    assert(
      !entries.includes(canary),
      `local canary reached build context: ${canary}`,
    );
  for (const entry of entries)
    assert(
      !/(^|\/)(?:node_modules|dist|bundle|coverage|\.git|\.gemmo|\.codex|\.agents|\.aws)(?:\/|$)/.test(
        entry,
      ),
      `local state reached build context: ${entry}`,
    );
  console.log(
    'Build context includes source/legal inputs and excludes local state, env and transcript canaries.',
  );
} finally {
  for (const file of written) fs.rmSync(file);
  fs.rmSync(work, { recursive: true, force: true });
}
