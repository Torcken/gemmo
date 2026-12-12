/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Local M4 development budgets. Keep fresh-process mock
 * measurements separate from real inference and whole-task wall time.
 * Nothing here affects the behavioural checker or model configuration.
 */
import { z } from 'zod';

/** Provisional Linux reference targets, not release acceptance criteria. */
export const BUDGETS = {
  versionMs: 150,
  startupMs: 1500,
  headlessMs: 2000,
  loadedJsBytes: 12 * 1024 * 1024,
  firstTokenMs: 2500,
  taskMs: 120_000,
  contextTaskMs: 300_000,
  fixedOverheadPercent: 50,
} as const;

/** Median and nearest-rank p95. Missing measurements never become zeroes. */
export function distribution(samples: number[]) {
  if (!samples.length) return null;
  const ordered = [...samples].sort((a, b) => a - b);
  const n = ordered.length;
  return {
    n,
    p50: (ordered[Math.floor((n - 1) / 2)] + ordered[Math.floor(n / 2)]) / 2,
    p95: ordered[Math.ceil(n * 0.95) - 1],
    max: ordered[n - 1],
  };
}

/** Show misses even for short samples, but never certify a small passing sample. */
export function measure(samples: number[], budget: number) {
  const stats = distribution(samples);
  const status =
    stats && stats.p95 > budget
      ? 'over'
      : !stats || stats.n < 10
        ? 'insufficient'
        : 'within';
  return { ...stats, n: samples.length, budget, status };
}

const count = z.number().int().nonnegative();
const duration = z.number().nonnegative();
const request = z.object({
  role: z.string(),
  durationMs: duration,
  firstTokenMs: duration.optional(),
  fixedOverheadEstimate: count.optional(),
  tokensPerSecond: duration.optional(),
});
const ollama = z
  .object({
    totalRequests: count,
    recentRequests: z.array(request),
  })
  .refine((value) => value.totalRequests >= value.recentRequests.length);
const report = z.object({
  meta: z.object({
    gitCommit: z.string(),
    cliSha256: z.string().optional(),
    numCtx: z.number().int().positive(),
    ollamaVersion: z.string().optional(),
    models: z.record(z.string(), z.object({ digest: z.string().optional() })),
  }),
  results: z
    .array(
      z.object({
        model: z.string(),
        category: z.string(),
        pass: z.boolean(),
        errored: z.boolean().optional(),
        outcome: z.object({
          durationMs: duration,
          timedOut: z.boolean(),
          exitCode: z.number().int().nullable(),
          stats: z.object({ ollama: ollama.optional() }).optional(),
        }),
      }),
    )
    .nonempty(),
});

/**
 * Read only timing/provenance fields. The provider retains a bounded suffix
 * of request timings. Report dropped observations and attempts without final
 * stats explicitly; never infer a first request from the suffix.
 */
export function summarizePerformance(input: unknown) {
  const { meta, results } = report.parse(input);
  const models = [...new Set(results.map((r) => r.model))].map((model) => {
    const runs = results.filter((r) => r.model === model);
    const sessions = runs.flatMap((r) => r.outcome.stats?.ollama ?? []);
    const requests = sessions.flatMap((s) => s.recentRequests);
    const main = requests.filter((r) => r.role === 'main');
    const firstTokens = main.flatMap((r) => r.firstTokenMs ?? []);
    const overhead = main.flatMap((r) =>
      r.fixedOverheadEstimate === undefined
        ? []
        : [(100 * r.fixedOverheadEstimate) / meta.numCtx],
    );
    const droppedRequests = sessions.reduce(
      (sum, s) => sum + s.totalRequests - s.recentRequests.length,
      0,
    );
    const missingStats = runs.length - sessions.length;
    const complete =
      missingStats === 0 &&
      droppedRequests === 0 &&
      sessions.every((s) => s.recentRequests.some((r) => r.role === 'main')) &&
      firstTokens.length === main.length &&
      overhead.length === main.length;
    const measurements = {
      firstTokenMs: measure(firstTokens, BUDGETS.firstTokenMs),
      fixedOverheadPercent: measure(overhead, BUDGETS.fixedOverheadPercent),
      taskMs: measure(
        runs
          .filter((r) => r.category !== 'context')
          .map((r) => r.outcome.durationMs),
        BUDGETS.taskMs,
      ),
      contextTaskMs: measure(
        runs
          .filter((r) => r.category === 'context')
          .map((r) => r.outcome.durationMs),
        BUDGETS.contextTaskMs,
      ),
    };
    return {
      model,
      digest: meta.models[model]?.digest,
      attempts: runs.length,
      failed: runs.filter(
        (r) =>
          !r.pass ||
          r.errored ||
          r.outcome.timedOut ||
          r.outcome.exitCode !== 0,
      ).length,
      timeouts: runs.filter((r) => r.outcome.timedOut).length,
      missingStats,
      droppedRequests,
      mainRequests: main.length,
      complete,
      ...measurements,
      mainResponseMs: distribution(main.map((r) => r.durationMs)),
      tokensPerSecond: distribution(
        main.flatMap((r) => r.tokensPerSecond ?? []),
      ),
      compressionMs: distribution(
        requests
          .filter((r) => r.role === 'utility_compressor')
          .map((r) => r.durationMs),
      ),
      withinBudgets:
        complete &&
        Object.values(measurements).every((m) => m.status === 'within'),
    };
  });
  return {
    sourceCommit: meta.gitCommit,
    cliSha256: meta.cliSha256,
    ollamaVersion: meta.ollamaVersion,
    numCtx: meta.numCtx,
    models,
    withinBudgets: models.every((m) => m.withinBudgets),
  };
}
