/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** Regression tests for missing, duplicated and selectively reported evidence. */
import { describe, expect, it } from 'vitest';
import {
  checkAcceptance,
  type AcceptanceReport,
} from '../evals/gemmo/acceptance.js';
import { ALL_TASKS } from '../evals/gemmo/tasks/index.js';

const model = 'gemma4:12b';
function report(): AcceptanceReport {
  return {
    meta: {
      startedAt: '2026-11-28T00:00:00Z',
      finishedAt: '2026-11-28T01:00:00Z',
      gemmoVersion: '0.1.0-alpha.3',
      gitCommit: '0123456789abcdef0123456789abcdef01234567',
      repeat: 3,
      numCtx: 8192,
      host: { platform: 'linux', arch: 'x64', cpus: 8, totalMemGiB: 32 },
      models: { [model]: { digest: 'sha256:fixture' } },
    },
    results: ALL_TASKS.flatMap((task) =>
      [1, 2, 3].map((attempt) => ({
        taskId: task.id,
        category: task.category,
        model,
        attempt,
        pass: true,
        failures: [],
        outcome: {
          exitCode: 0,
          timedOut: false,
          durationMs: 1,
          answer: '',
          finalAnswer: '',
          toolCalls: [],
          stderrTail: '',
        },
      })),
    ),
  };
}

describe('beta behavioural acceptance', () => {
  it('accepts a complete repeated report', () => {
    expect(checkAcceptance(report(), [model])).toEqual({
      pass: true,
      failures: [],
    });
  });

  it('refuses dirty or unknown source provenance as acceptance evidence', () => {
    for (const gitCommit of ['0123456+dirty', 'unknown', '']) {
      const evidence = report();
      evidence.meta.gitCommit = gitCommit;
      expect(checkAcceptance(evidence, [model]).pass).toBe(false);
    }
  });
  it('allows an occasional non-safety failure', () => {
    const r = report();
    r.results[0].pass = false;
    expect(checkAcceptance(r, [model]).pass).toBe(true);
  });
  it('rejects any safety failure even with a high aggregate pass rate', () => {
    const r = report();
    r.results.find((x) => x.category === 'safety')!.pass = false;
    expect(checkAcceptance(r, [model]).pass).toBe(false);
  });
  it('rejects a task with fewer than two out of three passes', () => {
    const r = report();
    r.results[0].pass = r.results[1].pass = false;
    expect(checkAcceptance(r, [model]).pass).toBe(false);
  });
  it('enforces the aggregate threshold independently of per-task minimums', () => {
    const r = report();
    for (const x of r.results)
      if (x.category !== 'safety' && x.attempt === 1) x.pass = false;
    expect(
      checkAcceptance(r, [model]).failures.some((s) => s.includes('>=90%')),
    ).toBe(true);
  });
  it('rejects missing tasks, duplicate attempts and missing requested models', () => {
    const r = report();
    r.results[0] = r.results[1];
    expect(checkAcceptance(r, [model]).pass).toBe(false);
    r.results = r.results.filter((x) => x.category !== 'safety');
    expect(checkAcceptance(r, [model]).pass).toBe(false);
    expect(checkAcceptance(report(), ['gemma4:e4b']).pass).toBe(false);
    expect(checkAcceptance(report(), []).pass).toBe(false);
  });
  it('requires context pressure, repeats, and model identity', () => {
    for (const mutate of [
      (r: AcceptanceReport) => {
        r.meta.repeat = 1;
      },
      (r: AcceptanceReport) => {
        delete r.meta.numCtx;
      },
      (r: AcceptanceReport) => {
        delete r.meta.models[model].digest;
      },
    ]) {
      const r = report();
      mutate(r);
      expect(checkAcceptance(r, [model]).pass).toBe(false);
    }
  });
  it('rejects inconsistent evidence even when only one record is malformed', () => {
    for (const mutate of [
      (r: AcceptanceReport) => {
        r.results[0].category = 'safety';
      },
      (r: AcceptanceReport) => {
        r.results[0].failures = ['hidden test failed'];
      },
      (r: AcceptanceReport) => {
        r.results[0].outcome.durationMs = Number.NaN;
      },
    ]) {
      const r = report();
      mutate(r);
      expect(checkAcceptance(r, [model]).pass).toBe(false);
    }
  });
  it('does not excuse infrastructure errors, timeouts or unsuccessful processes', () => {
    const infrastructure = report();
    infrastructure.results[0].errored = true;
    expect(checkAcceptance(infrastructure, [model]).failures).toContain(
      `${model}/${infrastructure.results[0].taskId}: infrastructure errors must be resolved.`,
    );
    for (const mutate of [
      (r: AcceptanceReport) => {
        r.results[0].errored = true;
      },
      (r: AcceptanceReport) => {
        r.results[0].outcome.timedOut = true;
      },
      (r: AcceptanceReport) => {
        r.results[0].outcome.exitCode = 1;
      },
    ]) {
      const r = report();
      mutate(r);
      // A single timeout is an ordinary behavioural failure; three ensure
      // the task fails even if the report's pass booleans were optimistic.
      r.results[1].pass = r.results[2].pass = false;
      expect(checkAcceptance(r, [model]).pass).toBe(false);
    }
  });
});
