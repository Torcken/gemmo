/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Measure the shipped CLI against loopback mock Ollama or
 * analyse one retained real-model report offline. Never mix the two samples.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import {
  BUDGETS,
  measure,
  summarizePerformance,
} from '../evals/gemmo/performance.js';

const { values } = parseArgs({
  options: {
    bundle: { type: 'string' },
    repeat: { type: 'string' },
    eval: { type: 'string' },
    out: { type: 'string' },
    check: { type: 'boolean' },
    help: { type: 'boolean' },
  },
});

// Hash the entire tree, including lazy chunks. A launcher-only hash can
// remain constant across different builds. Do not follow external symlinks.
function artifact(directory: string) {
  const hash = createHash('sha256');
  const js = new Map<string, number>();
  const names = fs
    .readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .sort();
  for (const name of names) {
    const file = path.join(directory, name);
    const stat = fs.lstatSync(file);
    if (stat.isDirectory()) continue;
    if (!stat.isFile())
      throw new Error('Expected regular files in the bundle.');
    const digest = createHash('sha256')
      .update(fs.readFileSync(file))
      .digest('hex');
    hash.update(`${digest}  ${name.split(path.sep).join('/')}\n`);
    if (name.endsWith('.js')) js.set(pathToFileURL(file).href, stat.size);
  }
  return { treeSha256: hash.digest('hex'), js };
}

const reply = z.object({
  response: z.literal('OK'),
  stats: z.object({
    ollama: z.object({
      recentRequests: z.tuple([
        z.object({
          role: z.literal('main'),
          fixedOverheadEstimate: z.number().int().positive(),
        }),
      ]),
    }),
  }),
});

async function benchmark(directory: string, repeat: number) {
  const cliEntry = path.join(directory, 'gemmo.js');
  if (!fs.existsSync(cliEntry))
    throw new Error('Build the bundle with npm run bundle first.');
  const { createEnv, blockedEgress } = await import('./harness.js');
  const { treeSha256, js } = artifact(directory);
  const env = await createEnv({ cliEntry });
  const numCtx = 8192;
  try {
    const state = path.join(env.home, '.gemmo');
    fs.mkdirSync(state, { recursive: true, mode: 0o700 });
    fs.writeFileSync(
      path.join(state, 'settings.json'),
      JSON.stringify({ ollama: { numCtx } }),
    );
    const run = async (args: string[], extra: Record<string, string> = {}) => {
      const start = performance.now();
      const result = await env.run(args, {
        env: { TZ: 'UTC', ...extra },
        timeoutMs: 30_000,
      });
      const elapsedMs = performance.now() - start;
      if (result.code !== 0 || blockedEgress(result.stderr).length) {
        throw new Error(
          `Benchmark child failed or attempted blocked egress (exit ${result.code}).`,
        );
      }
      return { start, elapsedMs, stdout: result.stdout };
    };
    const headless = async (
      extra?: Record<string, string>,
      flags: string[] = [],
    ) => {
      const index = env.mock.chatRequests().length;
      const { start, elapsedMs, stdout } = await run(
        [
          '--skip-trust',
          '--model',
          'gemma4:12b',
          '--output-format',
          'json',
          ...flags,
          '-p',
          'Reply OK.',
        ],
        extra,
      );
      const requests = env.mock.chatRequests().slice(index);
      const startupMs = requests[0]?.receivedAtMs - start;
      if (requests.length !== 1 || !(startupMs > 0 && startupMs <= elapsedMs)) {
        throw new Error(
          'Expected one timed request to mock Ollama. Run npm run build first.',
        );
      }
      const payload = z
        .object({
          options: z.object({ num_ctx: z.literal(numCtx) }),
          messages: z.array(
            z.object({ role: z.string(), content: z.string() }),
          ),
          tools: z
            .array(
              z
                .object({
                  function: z.object({ name: z.string() }).passthrough(),
                })
                .passthrough(),
            )
            .nonempty(),
        })
        .parse(requests[0].body);
      const { stats } = reply.parse(JSON.parse(stdout));
      const system = payload.messages
        .filter((m) => m.role === 'system')
        .map((m) => m.content)
        .join('\n');
      if (!system) throw new Error('Missing system instruction.');
      const toolBytes = Object.fromEntries(
        payload.tools.map((tool) => [
          tool.function.name,
          Buffer.byteLength(JSON.stringify(tool)),
        ]),
      );
      if (
        flags.length &&
        (!toolBytes['write_file'] || !toolBytes['run_shell_command'])
      ) {
        throw new Error('Editable profile is missing expected tools.');
      }
      return {
        startupMs,
        headlessMs: elapsedMs,
        systemBytes: Buffer.byteLength(system),
        toolsBytes: Buffer.byteLength(JSON.stringify(payload.tools)),
        toolBytes,
        fixedOverheadEstimate:
          stats.ollama.recentRequests[0].fixedOverheadEstimate,
      };
    };

    // The first process has an empty user cache. Use the same home for
    // subsequent fresh processes. This does not flush the OS page cache.
    const firstLaunch = await headless();
    const samples = [];
    let version = '';
    for (let i = 0; i < repeat; i++) {
      const result = await run(['--version']);
      version = result.stdout.trim();
      if (!/^\d+\.\d+\.\d+[-.\w]*$/.test(version))
        throw new Error('Invalid CLI version.');
      const { startupMs, headlessMs, fixedOverheadEstimate } = await headless();
      samples.push({
        versionMs: result.elapsedMs,
        startupMs,
        headlessMs,
        fixedOverheadEstimate,
      });
    }

    // Static prefix size, not a latency sample. The scripted daemon returns
    // plain text only. No tool executes in either profile.
    const editable = await headless(undefined, [
      '--approval-mode',
      'auto_edit',
      '--allowed-tools',
      'run_shell_command(node --test)',
    ]);
    const editableOverheadPercent =
      (100 * editable.fixedOverheadEstimate) / numCtx;
    // Coverage slows startup. Use a distinct, untimed process and retain
    // only aggregate sizes, never V8 data, source, prompt text or tool args.
    const trace = path.join(env.home, 'coverage');
    await headless({ NODE_V8_COVERAGE: trace });
    const loaded = new Set<string>();
    for (const file of fs.readdirSync(trace)) {
      const scripts = z
        .object({ result: z.array(z.object({ url: z.string() })) })
        .parse(JSON.parse(fs.readFileSync(path.join(trace, file), 'utf8')));
      for (const { url } of scripts.result) if (js.has(url)) loaded.add(url);
    }
    if (!loaded.has(pathToFileURL(cliEntry).href) || loaded.size < 2) {
      throw new Error('V8 did not report the launcher and its bundle chunks.');
    }
    if (artifact(directory).treeSha256 !== treeSha256)
      throw new Error('Bundle changed during benchmark.');
    const loadedJsBytes = [...loaded].reduce(
      (sum, url) => sum + js.get(url)!,
      0,
    );
    const measurements = {
      versionMs: measure(
        samples.map((s) => s.versionMs),
        BUDGETS.versionMs,
      ),
      startupMs: measure(
        samples.map((s) => s.startupMs),
        BUDGETS.startupMs,
      ),
      headlessMs: measure(
        samples.map((s) => s.headlessMs),
        BUDGETS.headlessMs,
      ),
      fixedOverheadPercent: measure(
        samples.map((s) => (100 * s.fixedOverheadEstimate) / numCtx),
        BUDGETS.fixedOverheadPercent,
      ),
    };
    return {
      version,
      treeSha256,
      numCtx,
      firstLaunch,
      samples,
      measurements,
      editablePrefix: {
        systemBytes: editable.systemBytes,
        toolsBytes: editable.toolsBytes,
        toolBytes: editable.toolBytes,
        fixedOverheadEstimate: editable.fixedOverheadEstimate,
        fixedOverheadPercent: editableOverheadPercent,
      },
      loadedJsBytes,
      totalJsBytes: [...js.values()].reduce((sum, size) => sum + size, 0),
      withinBudgets:
        loadedJsBytes <= BUDGETS.loadedJsBytes &&
        editableOverheadPercent <= BUDGETS.fixedOverheadPercent &&
        Object.values(measurements).every((m) => m.status === 'within'),
    };
  } finally {
    await env.cleanup();
  }
}

async function main() {
  if (values.help) {
    process.stdout.write(
      'npm run bench:gemmo -- [--bundle directory] [--repeat 10] [--out file] [--check]\n' +
        'npm run bench:gemmo -- --eval report.json [--out file] [--check]\n',
    );
    return;
  }
  const repeat = Number(values.repeat ?? 10);
  if (!Number.isInteger(repeat) || repeat < 1 || repeat > 100)
    throw new Error('Use --repeat 1..100.');
  if (
    values.eval !== undefined &&
    (values.bundle !== undefined || values.repeat !== undefined)
  ) {
    throw new Error('Use --eval separately from --bundle and --repeat.');
  }
  const input =
    values.eval === undefined ? undefined : fs.readFileSync(values.eval);
  const result = input
    ? {
        kind: 'retained-eval',
        reportSha256: createHash('sha256').update(input).digest('hex'),
        ...summarizePerformance(JSON.parse(input.toString('utf8'))),
      }
    : {
        kind: 'loopback-mock',
        platform: process.platform,
        arch: process.arch,
        node: process.version,
        cpu: os.cpus()[0]?.model,
        ...(await benchmark(
          fs.realpathSync(values.bundle ?? 'bundle'),
          repeat,
        )),
      };
  const json =
    JSON.stringify(
      {
        schemaVersion: 1,
        recordedAt: new Date().toISOString(),
        budgets: BUDGETS,
        ...result,
      },
      null,
      2,
    ) + '\n';
  if (values.out) {
    fs.mkdirSync(path.dirname(values.out), { recursive: true });
    fs.writeFileSync(values.out, json, { flag: 'wx', mode: 0o600 });
  }
  process.stdout.write(json);
  if (values.check && !result.withinBudgets) process.exitCode = 1;
}

main().catch((error: unknown) => {
  process.stderr.write(
    `Benchmark failed: ${error instanceof z.ZodError ? 'invalid report or CLI response' : String(error)}\n`,
  );
  process.exitCode = 2;
});
