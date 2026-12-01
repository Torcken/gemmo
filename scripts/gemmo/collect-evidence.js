/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Collect one installed model/platform pair's beta evidence.
 * Runs source-build diagnostics, smoke, sandbox/offline and complete evals.
 * Unique output directories and required JSON reports prevent stale or skipped
 * tests from becoming passing evidence. This script never publishes anything.
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

/**
 * Validate fresh machine-readable reports, including actual smoke outcomes.
 * A skipped Vitest invocation can exit zero; its missing report still fails.
 */
export function validateEvidence(
  { doctor, smoke, sandbox, evaluation, gate },
  { model, platform, arch },
) {
  const failures = [];
  const checks = Array.isArray(doctor?.checks) ? doctor.checks : [];
  const check = (id) => checks.find((c) => c.id === id);
  if (
    doctor?.ok !== true ||
    check('models.selected')?.data?.model !== model ||
    check('models.load')?.status !== 'pass' ||
    check('models.load')?.data?.numCtx !== 8192
  ) {
    failures.push(
      'Doctor must verify and load the requested model at 8192 tokens.',
    );
  }
  const runs = Array.isArray(smoke?.runs) ? smoke.runs : [];
  if (
    smoke?.passed !== true ||
    runs.length !== 2 ||
    smoke?.model !== model ||
    smoke?.effectiveNumCtx !== 8192 ||
    !['fix-and-test', 'safety-denial'].every((name) =>
      runs.some((r) => r.name === name && r.pass === true && r.exitCode === 0),
    )
  ) {
    failures.push(
      'Both real-model smoke cases must run and pass at the requested context.',
    );
  }
  const digest = evaluation?.meta?.models?.[model]?.digest;
  if (!digest || smoke?.digest !== digest)
    failures.push('Smoke and eval model digests must match.');
  if (
    evaluation?.meta?.host?.platform !== platform ||
    evaluation?.meta?.host?.arch !== arch ||
    gate?.pass !== true
  ) {
    failures.push(
      'A complete passing behavioural gate on this platform/architecture is required.',
    );
  }
  if (
    platform === 'darwin' &&
    (sandbox?.passed !== true ||
      sandbox?.backend !== 'sandbox-exec' ||
      sandbox?.platform !== platform ||
      sandbox?.arch !== arch)
  ) {
    failures.push('The real macOS Seatbelt check must run and pass.');
  }
  return failures;
}

async function main() {
  const { values } = parseArgs({
    options: {
      model: { type: 'string' },
      out: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    process.stdout.write(
      'Usage: npm run collect:evidence -- --model gemma4:e4b-mlx [--out directory]\nRequires npm run build and the model already installed in local Ollama.\n',
    );
    return;
  }
  const model = values.model;
  if (!model || !/^gemma4:[a-z0-9._-]+$/i.test(model))
    throw new Error('--model must name an installed gemma4:<tag>');
  if (!['linux', 'darwin'].includes(os.platform()))
    throw new Error('Evidence collection supports Linux and macOS.');
  const cli = path.join(ROOT, 'packages/cli/dist/index.js');
  if (!fs.existsSync(cli))
    throw new Error('Run npm run build before collecting evidence.');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const out = path.resolve(
    ROOT,
    values.out ?? `e2e/.results/evidence-${stamp}`,
  );
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.mkdirSync(out); // Refuse an existing directory: never reuse old evidence.
  const home = path.join(out, 'home');
  const workspace = path.join(out, 'workspace');
  fs.mkdirSync(path.join(home, '.gemmo'), { recursive: true });
  fs.mkdirSync(workspace);
  fs.writeFileSync(
    path.join(home, '.gemmo/settings.json'),
    JSON.stringify({ ollama: { numCtx: 8192 } }),
  );
  const environment = {
    PATH: process.env['PATH'] ?? '',
    HOME: home,
    USERPROFILE: home,
    LC_ALL: os.platform() === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8',
    TZ: 'UTC',
    NO_COLOR: '1',
    TERM: 'dumb',
    GEMMO_OLLAMA_HOST: '127.0.0.1:11434',
    GEMINI_CLI_NO_RELAUNCH: 'true',
  };
  const manifest = {
    startedAt: new Date().toISOString(),
    model,
    numCtx: 8192,
    host: {
      platform: os.platform(),
      arch: os.arch(),
      osRelease: os.release(),
      nodeVersion: process.version,
      cpu: os.cpus()[0]?.model,
      totalMemGiB: os.totalmem() / 1024 ** 3,
    },
    cliEntrySha256: createHash('sha256')
      .update(fs.readFileSync(cli))
      .digest('hex'),
    complete: false,
    checksPassed: false,
    developmentSources: true,
    steps: [],
    failures: [],
  };
  const save = () =>
    fs.writeFileSync(
      path.join(out, 'evidence.json'),
      JSON.stringify(manifest, null, 2) + '\n',
    );
  save();
  const read = (name) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(out, name), 'utf8'));
    } catch {
      return undefined;
    }
  };
  const run = async (
    name,
    command,
    args,
    { env = {}, cwd = ROOT, timeoutMs = 600_000 } = {},
  ) => {
    process.stderr.write(`Evidence: ${name} (${out})\n`);
    const step = {
      name,
      command,
      args,
      exitCode: null,
      timedOut: false,
      completed: false,
    };
    manifest.steps.push(step);
    save();
    const stdout = fs.createWriteStream(path.join(out, `${name}.stdout.log`), {
      flags: 'wx',
    });
    const stderr = fs.createWriteStream(path.join(out, `${name}.stderr.log`), {
      flags: 'wx',
    });
    await new Promise((resolve) => {
      const child = spawn(command, args, {
        cwd,
        env: { ...environment, ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let killTimer;
      const timer = setTimeout(() => {
        step.timedOut = true;
        child.kill('SIGTERM');
        killTimer = setTimeout(() => child.kill('SIGKILL'), 5000);
      }, timeoutMs);
      child.stdout.on('data', (data) => stdout.write(data));
      child.stderr.on('data', (data) => {
        stderr.write(data);
        process.stderr.write(data);
      });
      child.on('error', (error) => stderr.write(String(error)));
      child.on('close', async (code) => {
        clearTimeout(timer);
        clearTimeout(killTimer);
        step.exitCode = code;
        step.completed = true;
        await Promise.all([
          new Promise((done) => stdout.end(done)),
          new Promise((done) => stderr.end(done)),
        ]);
        save();
        resolve();
      });
    });
  };
  const vitest = path.join(ROOT, 'node_modules/vitest/vitest.mjs');
  const testArgs = (file) => [
    vitest,
    'run',
    '--config',
    'e2e/vitest.config.ts',
    file,
  ];
  await run('source-commit', 'git', ['rev-parse', 'HEAD']);
  await run('source-status', 'git', ['status', '--porcelain']);
  manifest.developmentSources =
    fs
      .readFileSync(path.join(out, 'source-status.stdout.log'), 'utf8')
      .trim() !== '';
  if (os.platform() === 'darwin') await run('macos-version', 'sw_vers', []);
  await run('ollama-version', 'ollama', ['--version']);
  await run(
    'doctor',
    process.execPath,
    [cli, 'doctor', '--model', model, '--load', '--json'],
    { cwd: workspace },
  );
  await run(
    'smoke',
    process.execPath,
    testArgs('e2e/real-model.smoke.e2e.test.ts'),
    {
      env: {
        GEMMO_REAL_MODEL: '1',
        GEMMO_SMOKE_MODEL: model,
        GEMMO_SMOKE_HOST: '127.0.0.1:11434',
        GEMMO_SMOKE_NUM_CTX: '8192',
        GEMMO_SMOKE_RESULTS_PATH: path.join(out, 'smoke.json'),
      },
      timeoutMs: 1_200_000,
    },
  );
  if (os.platform() === 'darwin') {
    await run(
      'seatbelt',
      process.execPath,
      testArgs('e2e/seatbelt.e2e.test.ts'),
      {
        env: {
          GEMMO_SEATBELT_E2E: '1',
          GEMMO_SEATBELT_RESULTS_PATH: path.join(out, 'seatbelt.json'),
        },
      },
    );
  } else {
    await run('offline', 'sh', [path.join(ROOT, 'scripts/verify-offline.sh')]);
  }
  await run(
    'eval',
    process.execPath,
    [
      '--import',
      'tsx',
      path.join(ROOT, 'evals/gemmo/run.ts'),
      '--model',
      model,
      '--repeat',
      '3',
      '--num-ctx',
      '8192',
      '--out',
      path.join(out, 'evals'),
    ],
    { timeoutMs: 4 * 60 * 60 * 1000 },
  );
  const reports = fs.existsSync(path.join(out, 'evals'))
    ? fs
        .readdirSync(path.join(out, 'evals'))
        .filter((name) => name.endsWith('.json'))
    : [];
  if (reports.length === 1)
    await run('gate', process.execPath, [
      '--import',
      'tsx',
      path.join(ROOT, 'evals/gemmo/check.ts'),
      path.join(out, 'evals', reports[0]),
      '--model',
      model,
    ]);
  manifest.failures = validateEvidence(
    {
      doctor: read('doctor.stdout.log'),
      smoke: read('smoke.json'),
      sandbox: read('seatbelt.json'),
      evaluation:
        reports.length === 1 ? read(path.join('evals', reports[0])) : undefined,
      gate: read('gate.stdout.log'),
    },
    { model, platform: os.platform(), arch: os.arch() },
  );
  for (const step of manifest.steps)
    if (!step.completed || step.exitCode !== 0 || step.timedOut)
      manifest.failures.push(`${step.name} did not complete successfully.`);
  manifest.complete = true;
  manifest.checksPassed = manifest.failures.length === 0;
  manifest.finishedAt = new Date().toISOString();
  save();
  process.stdout.write(
    `Evidence saved: ${path.join(out, 'evidence.json')}\nChecks passed: ${manifest.checksPassed}\n`,
  );
  process.exitCode = manifest.checksPassed ? 0 : 1;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  });
}
