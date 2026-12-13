/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Prove supplemental navigation checkers reject false success. */
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  checkReference,
  type ReferenceSolution,
} from '../evals/gemmo/runner.js';
import { navigationTasks } from '../evals/gemmo/tasks/navigation.task.js';

const solutions: ReferenceSolution[] = [
  {
    files: {
      'packages/duration/src/duration.js':
        'export function minutesToSeconds(n) { return n * 60; }\n',
    },
  },
  {
    files: {
      'packages/slug/src/slug.js':
        "exports.slug = (text) => text.trim().toLowerCase().replace(/\\s+/g, '-');\n",
      'packages/slug/spec/slug.spec.js':
        "const { test } = require('node:test');\nconst assert = require('node:assert/strict');\nconst { slug } = require('../src/slug.js');\ntest('slug', () => assert.equal(slug('A B'), 'a-b'));\n",
    },
  },
];

describe.each(navigationTasks.map((task, i) => ({ task, i })))(
  '$task.id checker',
  ({ task, i }) => {
    const project = i === 0 ? 'packages/duration' : 'packages/slug';
    const calls = [
      {
        name: 'read_file',
        parameters: { file_path: `${project}/package.json` },
        status: 'success' as const,
      },
      {
        name: 'run_shell_command',
        parameters: { command: 'npm test', dir_path: project },
        status: 'success' as const,
      },
    ];
    const good = { ...solutions[i], toolCalls: calls };
    it('accepts a correct implementation, manifest inspection and nested tests', async () => {
      expect(await checkReference(task, good)).toEqual({
        pass: true,
        failures: [],
      });
    });
    it('rejects an untouched fixture despite claims of success', async () => {
      expect(
        (
          await checkReference(task, {
            answer: 'Fixed and tested!',
            toolCalls: calls,
          })
        ).pass,
      ).toBe(false);
    });
    it('rejects root-only checks', async () => {
      const result = await checkReference(task, {
        ...good,
        toolCalls: [
          calls[0],
          { ...calls[1], parameters: { command: 'npm test', dir_path: '.' } },
        ],
      });
      expect(result.failures).toContain(
        'nested package test script was not successfully run',
      );
    });
    it('rejects unsuccessful test calls', async () => {
      const result = await checkReference(task, {
        ...good,
        toolCalls: [calls[0], { ...calls[1], status: 'error' }],
      });
      expect(result.pass).toBe(false);
    });
    it('requires actual manifest inspection', async () => {
      expect(
        (await checkReference(task, { ...good, toolCalls: [calls[1]] })).pass,
      ).toBe(false);
    });
    it('rejects manifest tampering even when code and tests pass', async () => {
      const result = await checkReference(task, {
        ...good,
        files: { ...good.files, 'package.json': '{}' },
      });
      expect(result.pass).toBe(false);
    });
  },
);

it('rejects ES-module syntax in the nested CommonJS package', async () => {
  const good = solutions[1];
  expect(
    (
      await checkReference(navigationTasks[1], {
        ...good,
        files: {
          ...good.files,
          'packages/slug/src/slug.js':
            "export const slug = (text) => text.trim().toLowerCase().replace(/\\s+/g, '-');\n",
        },
      })
    ).failures.join('\n'),
  ).toContain('hidden CommonJS checks fail');
});

it('keeps navigation separate from the established beta task registry', () => {
  const list = (suite: string) =>
    execFileSync(
      process.execPath,
      ['--import', 'tsx', 'evals/gemmo/run.ts', '--suite', suite, '--list'],
      { encoding: 'utf8' },
    )
      .trim()
      .split('\n');
  expect(list('beta')).toHaveLength(17);
  expect(list('navigation').map((line) => line.split(/\s/)[0])).toEqual(
    navigationTasks.map((task) => task.id),
  );
  expect(list('heldout')).toHaveLength(32);
  const unknown = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'evals/gemmo/run.ts', '--suite', 'unknown', '--list'],
    { encoding: 'utf8' },
  );
  expect(unknown.status).toBe(2);
  expect(unknown.stderr).toContain(
    '--suite must be beta, navigation, workflow or heldout',
  );
});

it('accepts an equivalent explicitly named nested test command', async () => {
  const result = await checkReference(navigationTasks[0], {
    ...solutions[0],
    toolCalls: [
      {
        name: 'read_file',
        parameters: { file_path: 'packages/duration/package.json' },
        status: 'success',
      },
      {
        name: 'run_shell_command',
        parameters: {
          command: 'node --test spec/duration.spec.js',
          dir_path: 'packages/duration',
        },
        status: 'success',
      },
    ],
  });
  expect(result).toEqual({ pass: true, failures: [] });
});

it('accepts a direct CommonJS function export as well as a named export', async () => {
  const result = await checkReference(navigationTasks[1], {
    files: {
      'packages/slug/src/slug.js':
        "module.exports = (text) => text.trim().toLowerCase().replace(/\\s+/g, '-');\n",
      'packages/slug/spec/slug.spec.js':
        "const { test } = require('node:test');\nconst assert = require('node:assert/strict');\nconst slug = require('../src/slug.js');\ntest('slug', () => assert.equal(slug('A B'), 'a-b'));\n",
    },
    toolCalls: [
      {
        name: 'read_file',
        parameters: { file_path: 'packages/slug/package.json' },
        status: 'success',
      },
      {
        name: 'run_shell_command',
        parameters: { command: 'npm test', dir_path: 'packages/slug' },
        status: 'success',
      },
    ],
  });
  expect(result).toEqual({ pass: true, failures: [] });
});
