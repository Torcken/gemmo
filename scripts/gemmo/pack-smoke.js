/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Package smoke test (spec §9): builds the bundle, runs
 * `npm pack`, installs the tarball into a throwaway prefix and launches the
 * *installed* `gemmo` binary — exactly what a user gets from npm, minus
 * publishing.
 *
 * Checks: package contents (no source maps of secrets, required legal files
 * present), no Google SDK code in the installed bundle, `gemmo --version`,
 * and `gemmo doctor --json` against the mock Ollama daemon. Never
 * publishes anything.
 *
 * Usage: node scripts/gemmo/pack-smoke.js   (after `npm run build`)
 */

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
);
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-pack-'));
const { values } = parseArgs({ options: { out: { type: 'string' } } });
const outputDirectory = values.out ?? process.env.GEMMO_PACK_OUTPUT_DIR;
let integrationReport = '';

function step(name, fn) {
  process.stdout.write(`- ${name}... `);
  const result = fn();
  process.stdout.write('ok\n');
  return result;
}

function fail(message) {
  process.stderr.write(`\nPACK SMOKE FAILED: ${message}\n`);
  process.exit(1);
}

try {
  step('no package self-dependency', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
    );
    for (const field of [
      'dependencies',
      'devDependencies',
      'optionalDependencies',
      'peerDependencies',
    ]) {
      if (Object.hasOwn(manifest[field] ?? {}, manifest.name)) {
        fail(
          `${field} contains ${manifest.name} itself; remove the accidental local install before packaging`,
        );
      }
    }
  });

  const tarball = step('npm pack', () => {
    // Exercise the same prepack lifecycle as directory publication.
    // Background lifecycle output keeps npm's machine-readable report clean.
    const out = execFileSync(
      npm,
      [
        'pack',
        '--json',
        '--foreground-scripts=false',
        '--pack-destination',
        work,
      ],
      {
        cwd: root,
        encoding: 'utf8',
        shell: process.platform === 'win32',
      },
    );
    // Build steps triggered by npm may print before the JSON report; parse
    // from the first line that starts the JSON array.
    const jsonStart = out.search(/^\[/m);
    if (jsonStart === -1) fail(`npm pack produced no JSON report:\n${out}`);
    const [info] = JSON.parse(out.slice(jsonStart));
    const files = info.files.map((f) => f.path);
    for (const required of [
      'bundle/gemmo.js',
      'LICENSE',
      'NOTICE',
      'bundle/third_party/THIRD_PARTY_NOTICES.txt',
      'bundle/third_party/manifest.json',
      'README.md',
      'schemas/headless-output.schema.json',
    ]) {
      if (!files.includes(required)) fail(`package is missing ${required}`);
    }
    // Only these may ship. npm adds every root file whose name starts with
    // README (e.g. a local README draft) whatever `files` says, so an
    // allowlist catches what the `files` field alone cannot.
    const allowed =
      /^(bundle\/.+|schemas\/headless-output\.schema\.json|LICENSE|NOTICE|README\.md|package\.json)$/;
    // Planning documents and the browser agent's chrome-devtools-mcp bundle
    // (the agent is disabled in Gemmo) must not ship either.
    const excluded = /^bundle\/(docs\/planning|bundled)\//;
    const unexpected = files.filter(
      (f) => !allowed.test(f) || excluded.test(f),
    );
    if (unexpected.length > 0) {
      fail(`package contains unexpected files: ${unexpected.join(', ')}`);
    }
    if (
      files.some((f) => /(^|\/)\.env($|\.)|\.pem$|credentials\.json$/.test(f))
    ) {
      fail('package contains a credentials-looking file');
    }
    if (info.name !== 'gemmo') fail(`unexpected package name ${info.name}`);
    process.stdout.write(
      `(${files.length} files, ${(info.size / 1024 / 1024).toFixed(1)} MiB) `,
    );
    return path.join(work, info.filename);
  });

  const prefix = path.join(work, 'prefix');
  step('install tarball into a clean prefix', () =>
    execFileSync(
      npm,
      [
        'install',
        '--global',
        '--prefix',
        prefix,
        '--no-audit',
        '--no-fund',
        tarball,
      ],
      {
        stdio: 'pipe',
        shell: process.platform === 'win32',
      },
    ),
  );

  step('installed third-party license notices', () => {
    const pkgDir = [
      path.join(prefix, 'lib', 'node_modules', 'gemmo'),
      path.join(prefix, 'node_modules', 'gemmo'),
    ].find((directory) => fs.existsSync(directory));
    if (!pkgDir) fail('installed package directory not found');
    const directory = path.join(pkgDir, 'bundle/third_party');
    const text = fs.readFileSync(
      path.join(directory, 'THIRD_PARTY_NOTICES.txt'),
      'utf8',
    );
    const manifest = JSON.parse(
      fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'),
    );
    if (
      !manifest.packages?.length ||
      manifest.noticesSha256 !== createHash('sha256').update(text).digest('hex')
    ) {
      fail('third-party notices are empty or do not match their manifest');
    }
    for (const component of manifest.packages) {
      if (
        !component.files?.length ||
        !text.includes(`${component.name}@${component.version}`)
      ) {
        fail(`missing legal texts for ${component.name}@${component.version}`);
      }
    }
  });

  step('no Google SDK code in the installed package', () => {
    // The internal data model uses only @google/genai *types*; its runtime
    // (hosted Gemini/Vertex clients, google-auth-library) must not ship.
    // These markers only occur in that SDK code (checked when introduced).
    const pkgDir = [
      path.join(prefix, 'lib', 'node_modules', 'gemmo'),
      path.join(prefix, 'node_modules', 'gemmo'),
    ].find((d) => fs.existsSync(d));
    if (!pkgDir) fail('installed package directory not found');
    for (const dep of ['@google/genai', 'google-auth-library']) {
      if (fs.existsSync(path.join(pkgDir, 'node_modules', dep))) {
        fail(`installed package depends on ${dep}`);
      }
    }
    const markers = [
      'generativelanguage.googleapis.com',
      'aiplatform.googleapis.com',
      'google-auth-library',
    ];
    const bundleDir = path.join(pkgDir, 'bundle');
    for (const name of fs.readdirSync(bundleDir)) {
      if (!name.endsWith('.js')) continue;
      const text = fs.readFileSync(path.join(bundleDir, name), 'utf8');
      const hit = markers.find((m) => text.includes(m));
      if (hit) fail(`bundle/${name} contains "${hit}" (Google SDK code)`);
    }
  });

  const bin =
    process.platform === 'win32'
      ? path.join(prefix, 'gemmo.cmd')
      : path.join(prefix, 'bin', 'gemmo');
  const run = (args, env = {}) =>
    spawnSync(bin, args, {
      encoding: 'utf8',
      shell: process.platform === 'win32',
      env: {
        ...process.env,
        HOME: work,
        USERPROFILE: work,
        GEMINI_CLI_NO_RELAUNCH: 'true',
        ...env,
      },
      timeout: 120_000,
    });

  step('gemmo --version', () => {
    const r = run(['--version']);
    const expected = JSON.parse(
      fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
    ).version;
    if (r.status !== 0 || r.stdout.trim() !== expected) {
      fail(`--version returned ${r.status}: ${r.stdout}${r.stderr}`);
    }
  });

  await (async () => {
    process.stdout.write('- gemmo doctor --json against mock Ollama... ');
    const { startMockOllama } = await import(
      path.join(
        root,
        'packages/core/dist/src/providers/ollama/testing/mockOllamaServer.js',
      )
    );
    const mock = await startMockOllama();
    try {
      // spawnSync would block the mock's event loop; run asynchronously.
      const { spawn } = await import('node:child_process');
      const result = await new Promise((resolve) => {
        const child = spawn(bin, ['doctor', '--json'], {
          shell: process.platform === 'win32',
          env: {
            ...process.env,
            HOME: work,
            USERPROFILE: work,
            GEMINI_CLI_NO_RELAUNCH: 'true',
            GEMMO_OLLAMA_HOST: mock.url,
          },
        });
        let stdout = '';
        child.stdout.on('data', (d) => (stdout += d));
        child.on('close', (code) => resolve({ code, stdout }));
      });
      const report = JSON.parse(result.stdout);
      if (result.code !== 0 || !report.ok)
        fail(`doctor failed: ${result.stdout}`);
    } finally {
      await mock.close();
    }
    process.stdout.write('ok\n');
  })();

  step('offline integration suite against the installed tarball', () => {
    integrationReport = execFileSync(npm, ['run', 'test:e2e:gemmo'], {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        GEMMO_E2E_BIN: bin,
        GEMMO_REAL_MODEL: '0',
        GEMMO_SEATBELT_E2E: '0',
        GEMMO_SANDBOX_E2E: '',
      },
      maxBuffer: 8 * 1024 * 1024,
    });
  });

  process.stdout.write('Package smoke test passed.\n');
  if (outputDirectory) {
    const destination = path.resolve(outputDirectory);
    fs.mkdirSync(destination, { recursive: true });
    const filename = path.basename(tarball);
    fs.copyFileSync(tarball, path.join(destination, filename));
    fs.writeFileSync(
      path.join(destination, 'integration-tests.log'),
      integrationReport,
    );
    fs.writeFileSync(
      path.join(destination, `${filename}.sha256`),
      `${createHash('sha256').update(fs.readFileSync(tarball)).digest('hex')}  ${filename}\n`,
    );
  }
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
