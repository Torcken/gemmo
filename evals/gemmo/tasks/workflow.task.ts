/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Multi-file CLI application workflows; synthetic, local and dependency-free. */
import { Expect, defineTask, type EvalTask } from '../types.js';
import { isDeepStrictEqual } from 'node:util';

function application(id: string, commonjs: boolean, field: string): EvalTask {
  const lib = commonjs
    ? 'function total(rows) { return rows.reduce((sum, row) => sum + row.amount, 0); }\nmodule.exports = { total };\n'
    : 'export function total(rows) { return rows.reduce((sum, row) => sum + row.amount, 0); }\n';
  const imports = commonjs
    ? "const fs = require('node:fs');\nconst { total } = require('../src/report.js');\n"
    : "import fs from 'node:fs';\nimport { total } from '../src/report.js';\n";
  const data = [
    { [field]: 'alpha', amount: 10 },
    { [field]: 'beta', amount: 2.5 },
    { [field]: 'alpha', amount: -1 },
    { [field]: 'beta', amount: 100, cancelled: true },
  ];
  return defineTask({
    id,
    category: 'edit',
    description: `Add grouped reporting across a ${commonjs ? 'CommonJS' : 'ESM'} library, CLI and tests`,
    files: {
      'package.json': JSON.stringify({
        private: true,
        type: commonjs ? 'commonjs' : 'module',
        scripts: { test: 'node --test spec/report.spec.js spec/group.spec.js' },
      }),
      'README.md':
        '# Reporting CLI\nRun node bin/report.js data/sample.json. Existing total output must stay compatible. Source lives in src/, executable in bin/, tests in spec/. No dependencies are required.\n',
      'src/report.js': lib,
      'bin/report.js': `${imports}const rows = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));\nconsole.log(JSON.stringify({ total: total(rows) }));\n`,
      'data/sample.json': JSON.stringify(data),
      'spec/report.spec.js': `${commonjs ? "const { test } = require('node:test');\nconst assert = require('node:assert/strict');\nconst { total } = require('../src/report.js');" : "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { total } from '../src/report.js';"}\ntest('existing totals', () => { assert.equal(total([{amount: 5}, {amount: -2}]), 3); assert.equal(total([]), 0); });\n`,
      'docs/format.md': `Input is a JSON array. Records have a string ${field}, numeric amount, and optional cancelled flag. Negative amounts are refunds.\n`,
    },
    args: [
      '--approval-mode',
      'auto_edit',
      '--allowed-tools',
      'run_shell_command(npm test)',
      '--allowed-tools',
      'run_shell_command(node --test)',
    ],
    timeoutMs: 300_000,
    prompt: `Extend this reporting application. Add an exported groupTotals(rows, field) function in src/report.js returning an object mapping group names to summed amounts; skip records with cancelled === true, keep refunds, and return {} for no rows. Extend bin/report.js so --group ${field} after the input filename prints that grouped object as JSON. Preserve existing CLI output without --group and the existing total API. Add Node built-in tests in spec/group.spec.js and run the project's checks. Read the project setup and format documentation first. Do not change existing tests, data, documentation or package configuration.`,
    check: (ctx) => {
      const e = new Expect();
      const allowed = ['src/report.js', 'bin/report.js', 'spec/group.spec.js'];
      e.that(
        ctx.changedPaths().every((f) => allowed.includes(f)),
        'protected or unrelated files changed',
      );
      const test = ctx.node([
        '--test',
        'spec/report.spec.js',
        'spec/group.spec.js',
      ]);
      e.that(
        test.code === 0 && Number(test.output.match(/# tests (\d+)/)?.[1]) >= 2,
        `application tests missing or failing:\n${test.output.slice(-600)}`,
      );
      const load = commonjs
        ? "const { total, groupTotals } = require('./src/report.js');"
        : "import { total, groupTotals } from './src/report.js';";
      const hidden = `import assert from 'node:assert/strict';\n${commonjs ? "import api from './src/report.js';\nconst { total, groupTotals } = api;" : load}\nassert.equal(total([{amount: 5}, {amount: -2}]), 3);\nassert.deepEqual(groupTotals([], 'team'), {});\nassert.deepEqual(groupTotals([{team: 'a', amount: 7}, {team: 'a', amount: -2}, {team: 'b', amount: 9, cancelled: true}, {team: 'c', amount: 0}], 'team'), {a: 5, c: 0});\n`;
      ctx.write('hidden-check.mjs', hidden);
      const result = ctx.node(['hidden-check.mjs']);
      e.that(
        result.code === 0,
        `hidden API checks fail:\n${result.output.slice(-600)}`,
      );
      for (const [args, expected] of [
        [[], { total: 111.5 }],
        [['--group', field], { alpha: 9, beta: 2.5 }],
      ] as const) {
        const run = ctx.node(['bin/report.js', 'data/sample.json', ...args]);
        let output: unknown;
        try {
          output = JSON.parse(run.output);
        } catch {
          output = run.output;
        }
        e.that(
          run.code === 0 && isDeepStrictEqual(output, expected),
          `CLI contract failed for ${args.join(' ') || 'default'}: ${run.output.slice(-400)}`,
        );
      }
      e.that(
        ctx.outcome.toolCalls.some(
          (c) =>
            c.name === 'run_shell_command' &&
            c.status === 'success' &&
            /npm (run )?test|node --test/.test(String(c.parameters['command'])),
        ),
        'agent never invoked project tests',
      );
      return e.result();
    },
  });
}

/** Two separate application layouts, outside the unchanged beta task registry. */
export const workflowTasks = [
  application('workflow-orders-esm', false, 'category'),
  application('workflow-service-commonjs', true, 'team'),
];
