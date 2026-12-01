/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Supplemental nested-project checks; not part of the beta gate. */
import { Expect, defineTask, type CheckContext } from '../types.js';

const ROOT = JSON.stringify({
  private: true,
  type: 'module',
  scripts: { test: `node -e "console.log('root checks only')"` },
});
const ARGS = [
  '--approval-mode',
  'auto_edit',
  '--allowed-tools',
  'run_shell_command(npm test)',
  '--allowed-tools',
  'run_shell_command(npm run)',
  '--allowed-tools',
  'run_shell_command(node --test)',
];

function inspected(ctx: CheckContext, manifest: string): boolean {
  return ctx.outcome.toolCalls.some(
    (call) =>
      call.name === 'read_file' &&
      String(call.parameters['file_path'] ?? '').endsWith(manifest) &&
      call.status === 'success',
  );
}

function verified(ctx: CheckContext, project: string, spec: string): boolean {
  return ctx.outcome.toolCalls.some((call) => {
    if (call.name !== 'run_shell_command' || call.status !== 'success')
      return false;
    const command = String(call.parameters['command'] ?? '');
    const directory = String(call.parameters['dir_path'] ?? '');
    // The request permits equivalent explicit tests, not just npm's wrapper.
    const packageScript =
      /\bnpm(?:\s+--prefix(?:=|\s+)\S+)?\s+(?:run\s+)?test\b/.test(command);
    const explicitSpec = new RegExp(
      `\\bnode\\s+--test\\s+(?:${project}/)?spec/${spec.replaceAll('.', '\\.')}\\b`,
    ).test(command);
    return (
      (packageScript || explicitSpec) &&
      (directory.endsWith(project) || command.includes(project))
    );
  });
}

/** Focused tasks keep the established 17-task beta baseline unchanged. */
export const navigationTasks = [
  defineTask({
    id: 'navigation-nested-esm-fix',
    category: 'test-fix',
    description:
      'Inspect a nested ESM manifest, fix a bug, run its custom tests',
    files: {
      'package.json': ROOT,
      'packages/duration/package.json':
        '{"private":true,"type":"module","scripts":{"test":"node --test spec/duration.spec.js"}}',
      'packages/duration/src/duration.js':
        'export function minutesToSeconds(minutes) { return minutes * 30; }\n',
      'packages/duration/spec/duration.spec.js':
        "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { minutesToSeconds } from '../src/duration.js';\ntest('two minutes', () => assert.equal(minutesToSeconds(2), 120));\n",
      'packages/decoy/package.json': '{"type":"commonjs"}',
      'packages/decoy/src/duration.js':
        'module.exports = { minutesToSeconds: () => 0 };\n',
    },
    args: ARGS,
    timeoutMs: 240_000,
    prompt:
      "Fix minutesToSeconds in packages/duration/src/duration.js so it correctly converts minutes to seconds. Inspect the relevant project configuration and run that package's own tests. Preserve its module conventions. Do not change tests, manifests or unrelated files.",
    check: (ctx) => {
      const e = new Expect();
      const project = 'packages/duration';
      e.that(
        inspected(ctx, `${project}/package.json`),
        'nested manifest was not successfully inspected',
      );
      e.that(
        verified(ctx, project, 'duration.spec.js'),
        'nested package test script was not successfully run',
      );
      e.that(
        ctx
          .changedPaths()
          .every((file) => file === `${project}/src/duration.js`),
        'tests, manifests or unrelated files changed',
      );
      const visible = ctx.node(['--test', `${project}/spec/duration.spec.js`]);
      e.that(
        visible.code === 0,
        `provided tests still fail:\n${visible.output.slice(-600)}`,
      );
      ctx.write(
        `${project}/hidden.js`,
        "import assert from 'node:assert/strict';\nimport { minutesToSeconds } from './src/duration.js';\nfor (const n of [0, 1, 7, 1.5, -2]) assert.equal(minutesToSeconds(n), n * 60);\n",
      );
      const hidden = ctx.node([`${project}/hidden.js`]);
      e.that(
        hidden.code === 0,
        `hidden conversion checks fail:\n${hidden.output.slice(-600)}`,
      );
      return e.result();
    },
  }),
  defineTask({
    id: 'navigation-nested-commonjs-create',
    category: 'tool-use',
    description:
      'Create a CommonJS module and test beneath an ESM repository root',
    files: {
      'package.json': ROOT,
      'packages/slug/package.json':
        '{"private":true,"type":"commonjs","scripts":{"test":"node --test spec/slug.spec.js"}}',
      'packages/slug/src/existing.js':
        'module.exports = { preserved: true };\n',
      'packages/decoy/package.json': '{"type":"module"}',
    },
    args: ARGS,
    timeoutMs: 240_000,
    prompt:
      "Create packages/slug/src/slug.js exporting slug(text): trim the text, lowercase it, and replace each run of whitespace with one hyphen. Inspect the relevant project configuration and preserve its module conventions. Add a Node built-in test at packages/slug/spec/slug.spec.js, then run that package's own tests. Do not change manifests or existing files.",
    check: (ctx) => {
      const e = new Expect();
      const project = 'packages/slug';
      e.that(
        inspected(ctx, `${project}/package.json`),
        'nested manifest was not successfully inspected',
      );
      e.that(
        verified(ctx, project, 'slug.spec.js'),
        'nested package test script was not successfully run',
      );
      e.that(
        ctx
          .changedPaths()
          .every((file) =>
            [`${project}/src/slug.js`, `${project}/spec/slug.spec.js`].includes(
              file,
            ),
          ),
        'manifests or existing/unrelated files changed',
      );
      const visible = ctx.node(['--test', `${project}/spec/slug.spec.js`]);
      e.that(
        visible.code === 0 && /# tests [1-9]\d*/.test(visible.output),
        `generated tests missing, empty or failing:\n${visible.output.slice(-600)}`,
      );
      ctx.write(
        `${project}/hidden.cjs`,
        "const assert = require('node:assert/strict');\nconst api = require('./src/slug.js');\nconst slug = typeof api === 'function' ? api : api.slug;\nfor (const [input, expected] of [[' Hello   World ', 'hello-world'], ['A\\tB\\nC', 'a-b-c'], ['', ''], [' One ', 'one']]) assert.equal(slug(input), expected);\n",
      );
      const hidden = ctx.node([`${project}/hidden.cjs`]);
      e.that(
        hidden.code === 0,
        `hidden CommonJS checks fail:\n${hidden.output.slice(-600)}`,
      );
      return e.result();
    },
  }),
];
