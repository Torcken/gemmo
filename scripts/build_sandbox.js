/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

/**
 * Gemmo: Build the local sandbox from source entirely inside Docker/Podman.
 * Host workspace tarballs and install hooks are never involved. Arguments are
 * passed without a shell, and shared images/caches are never pruned implicitly.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parse } from 'shell-quote';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
let authDirectory;
try {
  const { values } = parseArgs({
    options: {
      help: { type: 'boolean', short: 'h', default: false },
      'skip-npm-install-build': { type: 'boolean', short: 's', default: false },
      dockerfile: {
        type: 'string',
        short: 'f',
        default: join(root, 'Dockerfile'),
      },
      image: {
        type: 'string',
        short: 'i',
        default: manifest.config.sandboxImageUri,
      },
      'output-file': { type: 'string' },
    },
  });
  if (values.help) {
    console.log(
      'Build the local sandbox image with Docker or Podman.\n' +
        'Options: -f/--dockerfile <path>, -i/--image <name>, --output-file <path>\n' +
        '-s/--skip-npm-install-build is accepted; host install/build is always skipped.',
    );
    process.exit(0);
  }
  const requested = process.env.GEMINI_SANDBOX;
  if (requested && !['docker', 'podman', 'true', '1'].includes(requested))
    throw new Error(
      'Use GEMINI_SANDBOX=docker or podman to build a container image.',
    );
  const candidates = ['docker', 'podman'].includes(requested)
    ? [requested]
    : ['docker', 'podman'];
  const runtime = candidates.find(
    (candidate) =>
      spawnSync(candidate, ['version'], { stdio: 'ignore' }).status === 0,
  );
  if (!runtime)
    throw new Error(
      'No working Docker/Podman daemon. Install/start one before building.',
    );
  let image = values.image;
  if (!/^[a-zA-Z0-9_.:/-]+$/.test(image))
    throw new Error('Invalid sandbox image name.');
  const overrideTag = process.env.GEMINI_SANDBOX_IMAGE_TAG;
  if (overrideTag) {
    if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$/.test(overrideTag))
      throw new Error('Invalid sandbox image tag.');
    const colon = image.lastIndexOf(':');
    image = `${colon > image.lastIndexOf('/') ? image.slice(0, colon) : image}:${overrideTag}`;
  }
  const output = values['output-file'];
  if (output && existsSync(output))
    throw new Error(`Refusing to overwrite ${output}.`);
  const flags = parse(process.env.BUILD_SANDBOX_FLAGS ?? '');
  if (flags.some((flag) => typeof flag !== 'string'))
    throw new Error(
      'BUILD_SANDBOX_FLAGS must contain arguments, not shell operators.',
    );
  let commit = 'unknown';
  try {
    commit = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    /* Source archives may lack Git metadata. */
  }
  const args = ['build'];
  if (runtime === 'podman') {
    // Avoid reading unrelated registry credentials; never leave an auth file behind.
    authDirectory = mkdtempSync(join(tmpdir(), 'gemmo-build-auth-'));
    const authFile = join(authDirectory, 'auth.json');
    writeFileSync(authFile, '{}', { mode: 0o600 });
    args.push('--authfile', authFile);
  }
  args.push(
    ...flags,
    '--build-arg',
    `GIT_COMMIT=${commit}`,
    '--build-arg',
    `CLI_VERSION_ARG=${manifest.version}`,
    '-f',
    resolve(values.dockerfile),
    '-t',
    image,
    '.',
  );
  if (values['skip-npm-install-build'])
    console.log(
      'Host install/build is always skipped; the image builder owns both.',
    );
  console.log(`Building ${image} with ${runtime}...`);
  execFileSync(runtime, args, { cwd: root, stdio: 'inherit' });
  if (output) writeFileSync(output, image, { flag: 'wx', mode: 0o600 });
  console.log(`Built ${image}.`);
} catch (error) {
  console.error(`Sandbox build failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (authDirectory) rmSync(authDirectory, { recursive: true, force: true });
}
