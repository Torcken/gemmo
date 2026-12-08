/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/**
 * @fileoverview Verify an already-tested release artifact before OIDC publication.
 * No dependency installation, package extraction or rebuilding occurs here.
 * The checksum detects transfer damage; trust comes from the same-run artifact
 * dependency and the protected publishing environment, not from the checksum.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';

const registry = 'https://registry.npmjs.org/';

/**
 * Check the tarball against the checked-out release identity without network I/O.
 * GNU/BSD tar reads only package/package.json to stdout; nothing is extracted.
 * This helper targets the Linux publishing runner (which provides tar).
 */
export function preparePublication(root, directory, ref, repository) {
  const source = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const version = source.version;
  if (
    !/^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/.test(version ?? '') ||
    ref !== `refs/tags/v${version}`
  )
    throw new Error('Publication requires the matching version tag ref.');
  if (
    source.name !== 'gemmo' ||
    !repository ||
    source.repository?.url !== `git+https://github.com/${repository}.git`
  )
    throw new Error(
      'Package repository must exactly match the GitHub repository.',
    );
  const filename = `gemmo-${version}.tgz`;
  const entries = fs
    .readdirSync(directory)
    .filter((name) => name.endsWith('.tgz'));
  if (entries.length !== 1 || entries[0] !== filename)
    throw new Error(`Expected exactly one artifact: ${filename}.`);
  const tarball = path.resolve(directory, filename);
  const checksum = `${tarball}.sha256`;
  for (const file of [tarball, checksum])
    if (!fs.lstatSync(file).isFile())
      throw new Error('Release artifacts must be regular files.');
  const digest = createHash('sha256')
    .update(fs.readFileSync(tarball))
    .digest('hex');
  if (fs.readFileSync(checksum, 'utf8') !== `${digest}  ${filename}\n`)
    throw new Error('Release artifact checksum does not match.');
  const packed = JSON.parse(
    execFileSync('tar', ['-xOf', tarball, 'package/package.json'], {
      encoding: 'utf8',
      maxBuffer: 1024 * 1024,
      timeout: 10_000,
    }),
  );
  if (
    packed.name !== source.name ||
    packed.version !== version ||
    packed.private === true ||
    packed.repository?.url !== source.repository.url ||
    !isDeepStrictEqual(packed.publishConfig, source.publishConfig) ||
    packed.publishConfig?.access !== 'public' ||
    packed.publishConfig?.registry !== registry ||
    packed.publishConfig?.tag !== undefined ||
    packed.publishConfig?.provenance === false
  )
    throw new Error('Packed package identity or publication settings differ.');
  const tag = version.includes('-') ? 'next' : 'latest';
  return {
    version,
    tag,
    tarball,
    args: [
      'publish',
      tarball,
      '--provenance',
      '--access',
      'public',
      '--registry',
      registry,
      '--tag',
      tag,
      // Publishing an existing tarball must never rerun source lifecycle hooks.
      '--ignore-scripts',
    ],
  };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const { values, positionals } = parseArgs({
      options: { publish: { type: 'boolean', default: false } },
      allowPositionals: true,
    });
    if (positionals.length !== 1)
      throw new Error(
        'Usage: publish-artifact.js <artifact-directory> [--publish]',
      );
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const plan = preparePublication(
      root,
      positionals[0],
      process.env.GITHUB_REF,
      process.env.GITHUB_REPOSITORY,
    );
    console.log(`Verified gemmo@${plan.version}; npm dist-tag: ${plan.tag}.`);
    if (values.publish) {
      if (
        process.env.GITHUB_ACTIONS !== 'true' ||
        !process.env.ACTIONS_ID_TOKEN_REQUEST_URL ||
        !process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN
      )
        throw new Error(
          'Publication requires GitHub Actions OIDC credentials.',
        );
      execFileSync('npm', plan.args, {
        cwd: path.resolve(positionals[0]),
        stdio: 'inherit',
      });
    }
  } catch (error) {
    console.error(`Publication refused: ${error.message}`);
    process.exitCode = 1;
  }
}
