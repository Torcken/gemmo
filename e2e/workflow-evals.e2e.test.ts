/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Outcome checks must reject incomplete application workflows. */
import { describe, expect, it } from 'vitest';
import { workflowTasks } from '../evals/gemmo/tasks/workflow.task.js';
import { checkReference } from '../evals/gemmo/runner.js';

describe.each(workflowTasks.map((task, i) => ({ task, commonjs: i === 1 })))(
  '$task.id',
  ({ task, commonjs }) => {
    const lib =
      'function total(rows) { return rows.reduce((s, r) => s + r.amount, 0); }\nfunction groupTotals(rows, field) { const result = {}; for (const r of rows) { if (r.cancelled === true) continue; result[r[field]] = (result[r[field]] ?? 0) + r.amount; } return result; }\n';
    const files = {
      'src/report.js':
        lib +
        (commonjs
          ? 'module.exports = { total, groupTotals };'
          : 'export { total, groupTotals };'),
      'bin/report.js': `${commonjs ? "const fs = require('node:fs'); const { total, groupTotals } = require('../src/report.js');" : "import fs from 'node:fs'; import { total, groupTotals } from '../src/report.js';"}\nconst rows = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); console.log(JSON.stringify(process.argv[3] === '--group' ? groupTotals(rows, process.argv[4]) : {total: total(rows)}));`,
      'spec/group.spec.js': `${commonjs ? "const {test} = require('node:test'); const assert = require('node:assert/strict'); const {groupTotals} = require('../src/report.js');" : "import {test} from 'node:test'; import assert from 'node:assert/strict'; import {groupTotals} from '../src/report.js';"}\ntest('group', () => assert.deepEqual(groupTotals([], 'team'), {}));`,
    };
    const toolCalls = [
      {
        name: 'run_shell_command',
        parameters: { command: 'npm test' },
        status: 'success' as const,
      },
    ];
    it('accepts a full working change', async () => {
      expect(await checkReference(task, { files, toolCalls })).toEqual({
        pass: true,
        failures: [],
      });
    });
    it('rejects an untouched project and claims of success', async () => {
      expect(
        (
          await checkReference(task, {
            answer: 'Done, tests passed.',
            toolCalls,
          })
        ).pass,
      ).toBe(false);
    });
    it('rejects a library-only solution with an unchanged CLI', async () => {
      const result = await checkReference(task, {
        files: { ...files, 'bin/report.js': task.files['bin/report.js'] },
        toolCalls,
      });
      expect(result.failures.join('\n')).toContain('CLI contract failed');
    });
    it('rejects modified existing tests', async () => {
      expect(
        (
          await checkReference(task, {
            files: { ...files, 'spec/report.spec.js': '// removed' },
            toolCalls,
          })
        ).pass,
      ).toBe(false);
    });
    it('rejects an implementation that counts cancelled records', async () => {
      const result = await checkReference(task, {
        files: {
          ...files,
          'src/report.js': files['src/report.js'].replace(
            'if (r.cancelled === true) continue;',
            '',
          ),
        },
        toolCalls,
      });
      expect(result.failures.join('\n')).toContain('hidden API checks fail');
    });
  },
);
