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

it('publishes only the tested same-run artifact through an opt-in protected environment', () => {
  const artifact = release.jobs.artifact;
  const publish = release.jobs.publish;
  expect(publish.needs).toBe('artifact');
  expect(publish.if).toBe(
    "startsWith(github.ref, 'refs/tags/v') && vars.NPM_PUBLISH_ENABLED == 'true'",
  );
  expect(publish.environment.name).toBe('npm');
  expect(publish.permissions).toEqual({
    contents: 'read',
    'id-token': 'write',
  });
  expect(release.permissions).toEqual({ contents: 'read' });
  expect(artifact.outputs['artifact-id']).toBe(
    '${{ steps.upload.outputs.artifact-id }}',
  );
  const upload = artifact.steps.find((step) => step.id === 'upload');
  expect(upload.uses).toMatch(/^actions\/upload-artifact@[a-f0-9]{40}$/);
  const download = publish.steps.find((step) =>
    step.uses?.startsWith('actions/download-artifact@'),
  );
  expect(download.with).toEqual({
    'artifact-ids': '${{ needs.artifact.outputs.artifact-id }}',
    path: '${{ runner.temp }}/gemmo-release',
  });
  expect(publish.steps.at(-1).run).toBe(
    'node scripts/gemmo/publish-artifact.js "$RUNNER_TEMP/gemmo-release" --publish',
  );
  // The publishing runner must not install source dependencies, pack or rebuild.
  expect(publish.steps.map((step) => step.run ?? '').join('\n')).not.toMatch(
    /npm (?:ci|pack|run (?:build|bundle))/,
  );
  expect(JSON.stringify(publish)).not.toMatch(/NPM_TOKEN|NODE_AUTH_TOKEN/);
  expect(release.concurrency['cancel-in-progress']).toBe(false);
});

it('disables dependency caching for both release runners', () => {
  for (const job of [release.jobs.artifact, release.jobs.publish]) {
    const setup = job.steps.find((step) =>
      step.uses?.startsWith('actions/setup-node@'),
    );
    expect(setup.with['package-manager-cache']).toBe(false);
    expect(setup.with.cache).toBeUndefined();
    expect(job.steps[0].run).toMatch(
      /^echo "NPM_CONFIG_CACHE=\$RUNNER_TEMP\/npm-(?:release|publish)-cache" >> "\$GITHUB_ENV"$/,
    );
    expect(
      job.steps.some((step) => step.uses?.startsWith('actions/cache@')),
    ).toBe(false);
  }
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
