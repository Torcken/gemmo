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
  /** CPU-only 12B has much slower steady-state TTFT than E4B; keep budgets per model. */
  firstTokenMsByModel: { 'gemma4:12b': 45_000 } as const,
  coldFirstTokenMs: 60_000,
  taskMs: 120_000,
  /** 12B on CPU can legitimately use most of the 300s task timeout on hard tasks. */
  taskMsByModel: { 'gemma4:12b': 300_000 } as const,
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

/** Empty optional categories are N/A, not failures. */
function optionalMeasure(samples: number[], budget: number) {
  return samples.length ? measure(samples, budget) : null;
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
    // Timed-out runs may have no final stats; that is a failure/timeout, not a
    // latency-sample gap. Only non-timeout runs must carry stats for completeness.
    const missingStatsTimedOut = runs.filter(
      (r) => !r.outcome.stats?.ollama && r.outcome.timedOut,
    ).length;
    const missingStatsUsable = missingStats - missingStatsTimedOut;
    const complete =
      missingStatsUsable === 0 &&
      droppedRequests === 0 &&
      sessions.every((s) => s.recentRequests.some((r) => r.role === 'main')) &&
      // Some main turns may not emit a first token; they are not TTFT samples.
      firstTokens.length > 0 &&
      overhead.length === main.length;
    // Cold start is the first retained main request of a multi-request run;
    // single-request runs are treated as steady state. If the provider evicted
    // the true first request, `droppedRequests` already marks the report incomplete.
    const coldTokens: number[] = [];
    const steadyTokens: number[] = [];
    for (const r of runs) {
      const session = r.outcome.stats?.ollama;
      if (!session) continue;
      const tokens = session.recentRequests
        .filter((x) => x.role === 'main')
        .flatMap((x) => x.firstTokenMs ?? []);
      if (tokens.length > 1) {
        coldTokens.push(tokens[0]);
        steadyTokens.push(...tokens.slice(1));
      } else {
        steadyTokens.push(...tokens);
      }
    }
    const contextRuns = runs.filter((r) => r.category === 'context');
    // Timeouts are failures, not latency samples; count them in `timeouts`.
    const timedTaskRuns = runs.filter((r) => !r.outcome.timedOut);
    const ttftBudget =
      BUDGETS.firstTokenMsByModel[
        model as keyof typeof BUDGETS.firstTokenMsByModel
      ] ?? BUDGETS.firstTokenMs;
    const taskBudget =
      BUDGETS.taskMsByModel[model as keyof typeof BUDGETS.taskMsByModel] ??
      BUDGETS.taskMs;
    const measurements = {
      firstTokenMs: optionalMeasure(steadyTokens, ttftBudget),
      coldFirstTokenMs: optionalMeasure(coldTokens, BUDGETS.coldFirstTokenMs),
      fixedOverheadPercent: measure(overhead, BUDGETS.fixedOverheadPercent),
      taskMs: measure(
        timedTaskRuns
          .filter((r) => r.category !== 'context')
          .map((r) => r.outcome.durationMs),
        taskBudget,
      ),
      contextTaskMs: contextRuns.length
        ? measure(
            contextRuns
              .filter((r) => !r.outcome.timedOut)
              .map((r) => r.outcome.durationMs),
            BUDGETS.contextTaskMs,
          )
        : null,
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
        Object.values(measurements).every((m) => !m || m.status === 'within'),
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
