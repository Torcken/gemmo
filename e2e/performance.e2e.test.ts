/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Protect latency denominators, privacy and budget reporting. */
import { describe, expect, it } from 'vitest';
import { measure, summarizePerformance } from '../evals/gemmo/performance.js';

const model = 'gemma4:12b';
const meta = {
  gitCommit: 'abc123456',
  numCtx: 8192,
  models: { [model]: { digest: '123' } },
};
function run(context: boolean, totalRequests = 2) {
  return {
    model,
    category: context ? 'context' : 'edit',
    pass: true,
    outcome: {
      answer: 'PRIVATE ANSWER',
      exitCode: 0,
      timedOut: false,
      durationMs: context ? 7000 : 500,
      stats: {
        ollama: {
          totalRequests,
          recentRequests: [
            {
              role: 'main',
              firstTokenMs: 250,
              durationMs: 400,
              fixedOverheadEstimate: 2048,
            },
            {
              role: 'utility_compressor',
              durationMs: 8000,
              firstTokenMs: 7500,
              fixedOverheadEstimate: 128,
            },
          ],
        },
      },
    },
  };
}

function runWithCold(context: boolean) {
  return {
    model,
    category: context ? 'context' : 'edit',
    pass: true,
    outcome: {
      answer: 'PRIVATE ANSWER',
      exitCode: 0,
      timedOut: false,
      durationMs: context ? 7000 : 500,
      stats: {
        ollama: {
          totalRequests: 3,
          recentRequests: [
            {
              role: 'main',
              firstTokenMs: 50_000,
              durationMs: 51_000,
              fixedOverheadEstimate: 2048,
            },
            {
              role: 'main',
              firstTokenMs: 250,
              durationMs: 400,
              fixedOverheadEstimate: 2048,
            },
            {
              role: 'utility_compressor',
              durationMs: 8000,
              firstTokenMs: 7500,
              fixedOverheadEstimate: 128,
            },
          ],
        },
      },
    },
  };
}

describe('M4 development budgets', () => {
  it('uses nearest-rank p95, preserving outliers and refusing undersized samples', () => {
    expect(measure([], 5)).toMatchObject({ n: 0, status: 'insufficient' });
    expect(measure([1, 2, 3], 5).status).toBe('insufficient');
    expect(measure([8, 1], 5).status).toBe('over');
    const times = Array.from({ length: 20 }, (_, i) => 20 - i);
    expect(measure(times, 19)).toMatchObject({
      p50: 10.5,
      p95: 19,
      max: 20,
      status: 'within',
    });
  });

  it('separates utilities, main turns and task classes, and omits content', () => {
    const results = Array.from({ length: 20 }, (_, i) => run(i % 2 === 0));
    const summary = summarizePerformance({ meta, results });
    expect(summary.withinBudgets).toBe(true);
    expect(summary.models[0]).toMatchObject({
      mainRequests: 20,
      firstTokenMs: { p95: 250 },
      fixedOverheadPercent: { p95: 25 },
      compressionMs: { p95: 8000 },
      taskMs: { n: 10, p95: 500 },
      contextTaskMs: { n: 10, p95: 7000 },
    });
    expect(JSON.stringify(summary)).not.toContain('PRIVATE');
  });

  it('retains timeouts and missing or evicted timings without pooling models', () => {
    const report = summarizePerformance({
      meta,
      results: [
        run(false, 8),
        { ...run(false), model: 'gemma4:e4b' },
        {
          ...run(true),
          pass: false,
          outcome: { timedOut: true, durationMs: 480000, exitCode: null },
        },
      ],
    });
    expect(report.models).toHaveLength(2);
    expect(report.models[0]).toMatchObject({
      attempts: 2,
      failed: 1,
      missingStats: 1,
      droppedRequests: 6,
      timeouts: 1,
      contextTaskMs: { status: 'insufficient' },
      complete: false,
      withinBudgets: false,
    });
    expect(report.models[1]).toMatchObject({ attempts: 1, timeouts: 0 });
  });

  it('rejects malformed timings and impossible request counts', () => {
    expect(() =>
      summarizePerformance({ meta, results: [run(false, 1)] }),
    ).toThrow();
    const bad = run(true);
    bad.outcome.durationMs = -1;
    expect(() => summarizePerformance({ meta, results: [bad] })).toThrow();
  });

  it('marks an empty context category N/A instead of false-failing held-out suites', () => {
    const results = Array.from({ length: 20 }, () => run(false));
    const summary = summarizePerformance({ meta, results });
    expect(summary.models[0].contextTaskMs).toBeNull();
    expect(summary.withinBudgets).toBe(true);
  });

  it('separates cold first-load TTFT from steady-state TTFT', () => {
    const results = Array.from({ length: 20 }, (_, i) =>
      runWithCold(i % 2 === 0),
    );
    const summary = summarizePerformance({ meta, results });
    expect(summary.models[0]).toMatchObject({
      firstTokenMs: { p95: 250, status: 'within' },
      coldFirstTokenMs: { p95: 50_000, budget: 60_000, status: 'within' },
    });
    expect(summary.withinBudgets).toBe(true);
  });
});
