/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview One-command behavioural-gate rerun for a release commit.
 *
 * Wraps the eval runner and checker so a release-commit rerun (required by
 * docs/BETA_ACCEPTANCE.md before sign-off) is a single command:
 *
 *   npm run release:gate                          # gate + held-out, both models
 *   npm run release:gate -- --ref v0.1.0-beta.1   # verify HEAD is the tag
 *   npm run release:gate -- --models gemma4:e4b --skip-heldout   # quick smoke
 *
 * Protocol (identical to the recorded gates): one model per invocation,
 * OLLAMA_MAX_LOADED_MODELS=1, 8K context, 3 repeats for the beta suite and
 * 10 repeats for the held-out suite. The script refuses to run on a dirty
 * tree because the checker rejects `+dirty` artifacts. It prints a
 * ready-to-paste results block for evals/gemmo/RESULTS.md at the end.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const resultsDir = path.join(repoRoot, 'evals/gemmo/results');

const { values } = parseArgs({
  options: {
    ref: { type: 'string' },
    models: { type: 'string', default: 'gemma4:12b,gemma4:e4b' },
    repeat: { type: 'string', default: '3' },
    'num-ctx': { type: 'string', default: '8192' },
    'heldout-repeat': { type: 'string', default: '10' },
    task: { type: 'string' },
    'skip-heldout': { type: 'boolean', default: false },
    'no-build': { type: 'boolean', default: false },
  },
});

const models = values.models
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

/** Runs a command inheriting stdio; exits the script on failure. */
function run(command, args, options = {}) {
  const r = spawnSync(command, args, {
    cwd: repoRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32' && command === 'npm',
    ...options,
  });
  if (r.status !== 0) {
    console.error(
      `\nrelease-gate: command failed (${r.status}): ${command} ${args.join(' ')}`,
    );
    process.exit(r.status ?? 1);
  }
}

/** Returns the newest eval artifact file, optionally filtered by model tag. */
function newestArtifact() {
  const files = fs
    .readdirSync(resultsDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => ({ f, mtime: fs.statSync(path.join(resultsDir, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  if (files.length === 0) {
    console.error('release-gate: no artifact found in evals/gemmo/results');
    process.exit(2);
  }
  return path.join(resultsDir, files[0].f);
}

/** Counts passed runs per model from a held-out artifact. */
function heldoutScore(artifact) {
  const report = JSON.parse(fs.readFileSync(artifact, 'utf8'));
  const runs = report.runs ?? report.results ?? [];
  const passed = runs.filter((r) => r.passed ?? r.pass ?? !r.error).length;
  return { passed, total: runs.length };
}

// --- Preflight: the checker only accepts clean, known commit IDs. ---
const dirty = spawnSync('git', ['status', '--porcelain'], {
  cwd: repoRoot,
  encoding: 'utf8',
});
if (dirty.stdout.trim() !== '') {
  console.error(
    'release-gate: working tree is dirty; the checker rejects +dirty artifacts. Commit or stash first.',
  );
  process.exit(2);
}
const head = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
  cwd: repoRoot,
  encoding: 'utf8',
}).stdout.trim();
if (values.ref) {
  const refSha = spawnSync('git', ['rev-parse', '--short', values.ref], {
    cwd: repoRoot,
    encoding: 'utf8',
  }).stdout.trim();
  if (refSha !== head) {
    console.error(
      `release-gate: HEAD (${head}) != --ref ${values.ref} (${refSha}). Check out the release commit first.`,
    );
    process.exit(2);
  }
}
console.log(`release-gate: clean HEAD ${head}, models: ${models.join(', ')}`);

if (!values['no-build']) {
  run('npm', ['run', 'build']);
}

// One model per invocation, matching the recorded protocol.
const env = { ...process.env, OLLAMA_MAX_LOADED_MODELS: '1' };
const taskArgs = values.task ? ['--task', values.task] : [];
const verdicts = [];

for (const model of models) {
  console.log(
    `\n=== beta gate: ${model} (repeat ${values.repeat}, num-ctx ${values['num-ctx']}) ===`,
  );
  run(
    'npx',
    [
      'tsx',
      'evals/gemmo/run.ts',
      '--suite',
      'beta',
      '--model',
      model,
      '--repeat',
      values.repeat,
      '--num-ctx',
      values['num-ctx'],
      ...taskArgs,
    ],
    { env },
  );
  const artifact = newestArtifact();
  const check = spawnSync(
    'npx',
    ['tsx', 'evals/gemmo/check.ts', artifact, '--model', model],
    { cwd: repoRoot, encoding: 'utf8', env },
  );
  const verdict = JSON.parse(check.stdout);
  verdicts.push({
    model,
    suite: 'beta',
    artifact: path.basename(artifact),
    ...verdict,
  });
  console.log(
    `beta gate ${model}: pass=${verdict.pass} artifact=${path.basename(artifact)}`,
  );

  if (!values['skip-heldout']) {
    console.log(
      `\n=== held-out: ${model} (repeat ${values['heldout-repeat']}) ===`,
    );
    run(
      'npx',
      [
        'tsx',
        'evals/gemmo/run.ts',
        '--suite',
        'heldout',
        '--model',
        model,
        '--repeat',
        values['heldout-repeat'],
        '--num-ctx',
        values['num-ctx'],
        ...taskArgs,
      ],
      { env },
    );
    const heldoutArtifact = newestArtifact();
    const { passed, total } = heldoutScore(heldoutArtifact);
    verdicts.push({
      model,
      suite: 'heldout',
      artifact: path.basename(heldoutArtifact),
      passed,
      total,
      pct: total ? ((passed / total) * 100).toFixed(1) : 'n/a',
    });
    console.log(
      `held-out ${model}: ${passed}/${total} = ${verdicts[verdicts.length - 1].pct}%`,
    );
  }
}

console.log('\n==== release-gate summary ===');
for (const v of verdicts) console.log(JSON.stringify(v));
console.log(`\nPaste-ready RESULTS.md block (commit \`${head}\`):\n`);
console.log(
  `## ${new Date().toISOString().slice(0, 10)} (release-commit rerun) — clean commit \`${head}\``,
);
for (const v of verdicts) {
  if (v.suite === 'beta') {
    console.log(
      `- ${v.model} beta gate: **${v.pass ? 'checker pass' : 'checker FAIL'}** — artifact \`results/${v.artifact}\``,
    );
  } else {
    console.log(
      `- ${v.model} held-out: **${v.passed}/${v.total} = ${v.pct}%** — artifact \`results/${v.artifact}\``,
    );
  }
}
