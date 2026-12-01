/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Refuse publication unless source, versions and release tag agree. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Validate a checkout locally; no registry access or Git mutation. */
export function checkRelease(root) {
  const failures = [];
  const read = (relative) =>
    JSON.parse(fs.readFileSync(path.join(root, relative), 'utf8'));
  const manifest = read('package.json');
  const lock = read('package-lock.json');
  const version = manifest.version;
  if (!/^\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?$/.test(version ?? ''))
    failures.push('Invalid release version.');
  for (const entry of fs.readdirSync(path.join(root, 'packages'), {
    withFileTypes: true,
  })) {
    if (
      !entry.isDirectory() ||
      !fs.existsSync(path.join(root, 'packages', entry.name, 'package.json'))
    )
      continue;
    if (read(`packages/${entry.name}/package.json`).version !== version)
      failures.push(`Workspace ${entry.name} version differs from ${version}.`);
    if (lock.packages?.[`packages/${entry.name}`]?.version !== version)
      failures.push(
        `Workspace ${entry.name} lockfile version differs from ${version}.`,
      );
  }
  if (lock.version !== version || lock.packages?.['']?.version !== version)
    failures.push('Lockfile version differs from package version.');
  const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  if (!changelog.includes(`## [${version}] - `))
    failures.push(`Changelog needs a dated ${version} release entry.`);
  const git = (args) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  if (git(['status', '--porcelain', '--untracked-files=all']))
    failures.push(
      'Release requires a clean working tree, including untracked source.',
    );
  try {
    if (git(['describe', '--tags', '--exact-match', 'HEAD']) !== `v${version}`)
      failures.push(`HEAD must have the exact tag v${version}.`);
  } catch {
    failures.push(`HEAD must have the exact tag v${version}.`);
  }
  return failures;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const root = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../..',
    );
    const failures = checkRelease(root);
    if (failures.length) throw new Error(failures.join('\n'));
    process.stdout.write(
      'Release checkout, versions, changelog and tag agree.\n',
    );
  } catch (error) {
    process.stderr.write(`Release refused: ${error.message}\n`);
    process.exitCode = 1;
  }
}
