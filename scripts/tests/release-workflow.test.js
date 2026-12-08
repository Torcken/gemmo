/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Release gates must include macOS even when the caller is a tag push. */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { load } from 'js-yaml';
import { expect, it } from 'vitest';

const ci = load(
  readFileSync(
    new URL('../../.github/workflows/ci.yml', import.meta.url),
    'utf8',
  ),
);
const release = load(
  readFileSync(
    new URL('../../.github/workflows/release.yml', import.meta.url),
    'utf8',
  ),
);

it('requires full CI verification before producing a release artifact', () => {
  expect(ci.on.workflow_call.inputs.full).toMatchObject({
    type: 'boolean',
    default: false,
  });
  expect(release.jobs.verification).toMatchObject({
    uses: './.github/workflows/ci.yml',
    with: { full: true },
  });
  expect([release.jobs.artifact.needs].flat()).toContain('verification');
  expect(ci.jobs.platforms.strategy.matrix.os).toContain('macos-latest');
  expect(ci.jobs.platforms.steps).toContainEqual(
    expect.objectContaining({ run: 'npm run test:e2e:gemmo' }),
  );
});

// The gate uses the boolean/comparison subset common to GitHub expressions and
// JavaScript. Evaluate the actual YAML condition with each trigger context.
it.each([
  ['push', true, true],
  ['push', false, false],
  ['pull_request', false, true],
  ['workflow_dispatch', false, true],
  ['schedule', false, true],
])('macOS gate for %s with full=%s is %s', (event, full, expected) => {
  expect(
    runInNewContext(
      ci.jobs.platforms.if,
      { inputs: { full }, github: { event_name: event } },
      { timeout: 100 },
    ),
  ).toBe(expected);
});
