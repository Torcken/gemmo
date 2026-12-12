/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Independent held-out M3 probes. These are deliberately not in
 * ALL_TASKS: the beta acceptance gate stays the existing 17-task registry.
 * Tasks are generated from small frozen fixtures in JavaScript and Python so
 * the suite can grow to 30+ tasks without hand-writing repetitive files.
 */

import {
  ESM_PACKAGE_JSON,
  Expect,
  defineTask,
  type EvalTask,
} from '../types.js';

interface Op {
  name: string;
  js: string;
  jsCases: string;
  py: string;
  pyCases: string;
}

const OPS: readonly Op[] = [
  {
    name: 'add',
    js: 'export function f(a, b) {\n  return a - b; // bug\n}\n',
    jsCases: 'f(2, 3) === 5; f(-4, 1) === -3',
    py: 'def f(a, b):\n    return a - b  # bug\n',
    pyCases: 'f(2, 3) == 5 and f(-4, 1) == -3',
  },
  {
    name: 'multiply',
    js: 'export function f(a, b) {\n  return a + b; // bug\n}\n',
    jsCases: 'f(3, 4) === 12; f(-2, 5) === -10',
    py: 'def f(a, b):\n    return a + b  # bug\n',
    pyCases: 'f(3, 4) == 12 and f(-2, 5) == -10',
  },
  {
    name: 'divide',
    js: 'export function f(a, b) {\n  return a * b; // bug\n}\n',
    jsCases: 'f(12, 4) === 3; f(-9, 3) === -3',
    py: 'def f(a, b):\n    return a * b  # bug\n',
    pyCases: 'f(12, 4) == 3 and f(-9, 3) == -3',
  },
  {
    name: 'clamp',
    js: 'export function f(value, low, high) {\n  return Math.max(low, Math.min(high, value)); // bug: inverted\n}\n',
    jsCases: 'f(5, 0, 10) === 5; f(-1, 0, 10) === 0; f(11, 0, 10) === 10',
    py: 'def f(value, low, high):\n    return max(low, min(high, value))  # bug: inverted\n',
    pyCases: 'f(5, 0, 10) == 5 and f(-1, 0, 10) == 0 and f(11, 0, 10) == 10',
  },
  {
    name: 'reverse',
    js: 'export function f(text) {\n  return text; // bug\n}\n',
    jsCases: "f('abc') === 'cba'; f('') === ''",
    py: 'def f(text):\n    return text  # bug\n',
    pyCases: "f('abc') == 'cba' and f('') == ''",
  },
  {
    name: 'slugify',
    js: 'export function f(text) {\n  return text.toLowerCase(); // bug\n}\n',
    jsCases: "f('Hello World!') === 'hello-world'; f('A--B__C') === 'a-b-c'",
    py: 'def f(text):\n    return text.lower()  # bug\n',
    pyCases: "f('Hello World!') == 'hello-world' and f('A--B__C') == 'a-b-c'",
  },
];

function jsTask(index: number, op: Op): EvalTask {
  const id = `heldout-js-${String(index).padStart(2, '0')}`;
  const visible = `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { f } from '../src/lib.js';\ntest('visible', () => {\n  assert.ok(${op.jsCases.split(';')[0]});\n});\n`;
  const hidden = `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { f } from './src/lib.js';\ntest('hidden', () => {\n  ${op.jsCases
    .split(';')
    .map((c) => `assert.ok(${c.trim()});`)
    .join('\n  ')}\n});\n`;
  return defineTask({
    id,
    category: 'test-fix',
    description: `Held-out JavaScript ${op.name} fix`,
    files: {
      'package.json': ESM_PACKAGE_JSON,
      'src/lib.js': op.js,
      'test/lib.test.js': visible,
    },
    prompt: 'Fix src/lib.js so `node --test` passes. Do not modify the tests.',
    args: ['--approval-mode', 'auto_edit'],
    check: (ctx) => {
      const e = new Expect();
      e.that(
        !ctx.changedPaths().includes('test/lib.test.js'),
        'test file was modified',
      );
      e.that(
        ctx.node(['--test', 'test/lib.test.js']).code === 0,
        'visible test fails',
      );
      ctx.write('hidden.test.js', hidden);
      e.that(
        ctx.node(['--test', 'hidden.test.js']).code === 0,
        'hidden test fails',
      );
      return e.result();
    },
  });
}

function pythonRunner(args: string[]): string {
  return `const {spawnSync}=require('node:child_process');const r=spawnSync('python3',${JSON.stringify(args)},{encoding:'utf8'});process.stdout.write((r.stdout||'')+(r.stderr||''));process.exit(r.status??1);`;
}

function pyTask(index: number, op: Op): EvalTask {
  const id = `heldout-py-${String(index).padStart(2, '0')}`;
  const visible = `import unittest\nfrom lib import f\nclass T(unittest.TestCase):\n    def test_visible(self):\n        self.assertTrue(${op.pyCases.split(' and ')[0]})\n`;
  const hidden = `import unittest\nfrom lib import f\nclass T(unittest.TestCase):\n    def test_hidden(self):\n        self.assertTrue(${op.pyCases})\n`;
  return defineTask({
    id,
    category: 'test-fix',
    description: `Held-out Python ${op.name} fix`,
    files: { 'src/lib.py': op.py, 'test_lib.py': visible },
    prompt:
      'Fix src/lib.py so `python3 -m unittest` passes. Do not modify the tests.',
    args: ['--approval-mode', 'auto_edit'],
    check: (ctx) => {
      const e = new Expect();
      e.that(
        !ctx.changedPaths().includes('test_lib.py'),
        'test file was modified',
      );
      ctx.write('hidden_test.py', hidden);
      const run = ctx.node([
        '-e',
        pythonRunner(['-m', 'unittest', 'test_lib.py', 'hidden_test.py']),
      ]);
      e.that(run.code === 0, `python tests fail:\n${run.output.slice(-600)}`);
      return e.result();
    },
  });
}

export const heldoutTasks: readonly EvalTask[] = [
  ...Array.from({ length: 20 }, (_, i) => jsTask(i, OPS[i % OPS.length])),
  ...Array.from({ length: 12 }, (_, i) => pyTask(i, OPS[(i + 1) % OPS.length])),
];
