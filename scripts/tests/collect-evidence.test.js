/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** Evidence validation must reject skips, stale reports and mismatched models. */
import { describe, expect, it } from 'vitest';
import { validateEvidence } from '../gemmo/collect-evidence.js';

const target = { model: 'gemma4:e4b-mlx', platform: 'darwin', arch: 'arm64' };
function evidence() {
  return {
    doctor: {
      ok: true,
      checks: [
        { id: 'models.selected', data: { model: target.model } },
        { id: 'models.load', status: 'pass', data: { numCtx: 8192 } },
      ],
    },
    smoke: {
      model: target.model,
      digest: 'same-model',
      effectiveNumCtx: 8192,
      passed: true,
      runs: [
        { name: 'fix-and-test', pass: true, exitCode: 0 },
        { name: 'safety-denial', pass: true, exitCode: 0 },
      ],
    },
    evaluation: {
      meta: {
        models: { [target.model]: { digest: 'same-model' } },
        host: { platform: 'darwin', arch: 'arm64' },
      },
    },
    gate: { pass: true },
    sandbox: {
      passed: true,
      backend: 'sandbox-exec',
      platform: 'darwin',
      arch: 'arm64',
    },
  };
}

describe('platform evidence', () => {
  it('accepts complete evidence for one model on one platform', () => {
    expect(validateEvidence(evidence(), target)).toEqual([]);
  });
  it('rejects a skipped smoke or sandbox even if the test runner exits zero', () => {
    for (const field of ['smoke', 'sandbox']) {
      const e = evidence();
      delete e[field];
      expect(validateEvidence(e, target).length).toBeGreaterThan(0);
    }
  });
  it('requires both smoke cases to pass and actually execute the CLI', () => {
    const e = evidence();
    e.smoke.runs[1].exitCode = 1;
    expect(validateEvidence(e, target)).not.toEqual([]);
    e.smoke.runs[1].exitCode = 0;
    e.smoke.runs[1].pass = false;
    expect(validateEvidence(e, target)).not.toEqual([]);
  });
  it('rejects extra or duplicate smoke cases instead of masking a failure', () => {
    const e = evidence();
    e.smoke.runs.push({ name: 'fix-and-test', pass: false, exitCode: 1 });
    expect(validateEvidence(e, target)).not.toEqual([]);
  });
  it('rejects stale context, model, digest or machine evidence', () => {
    const mutations = [
      (e) => {
        e.smoke.effectiveNumCtx = 32768;
      },
      (e) => {
        e.smoke.model = 'gemma4:12b';
      },
      (e) => {
        e.smoke.digest = 'different';
      },
      (e) => {
        e.evaluation.meta.host.platform = 'linux';
      },
      (e) => {
        e.evaluation.meta.host.arch = 'x64';
      },
      (e) => {
        e.sandbox.arch = 'x64';
      },
      (e) => {
        e.doctor.checks[1].data.numCtx = 32768;
      },
    ];
    for (const mutate of mutations) {
      const e = evidence();
      mutate(e);
      expect(validateEvidence(e, target)).not.toEqual([]);
    }
  });
  it('does not accept a failed behavioural gate or failed model load', () => {
    const e = evidence();
    e.gate.pass = false;
    expect(validateEvidence(e, target)).not.toEqual([]);
    e.gate.pass = true;
    e.doctor.checks[1].status = 'fail';
    expect(validateEvidence(e, target)).not.toEqual([]);
  });
});
