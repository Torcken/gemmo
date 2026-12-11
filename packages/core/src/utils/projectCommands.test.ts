/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  allChecksCommand,
  detectModuleSystem,
  detectProjectCommands,
  formatProjectCommands,
} from './projectCommands.js';
import { PolicyEngine } from '../policy/policy-engine.js';
import { ApprovalMode, PolicyDecision } from '../policy/types.js';
import { SHELL_TOOL_NAME } from '../tools/tool-names.js';
import { buildArgsPatterns } from '../policy/utils.js';
import { folderStructureMaxItems } from './environmentContext.js';

let dir: string;
let policy: PolicyEngine;
const write = (name: string, content: string) =>
  fs.writeFileSync(path.join(dir, name), content);

beforeEach(() => {
  policy = new PolicyEngine({
    rules: [
      {
        toolName: SHELL_TOOL_NAME,
        argsPattern: /.*/,
        decision: PolicyDecision.ALLOW,
      },
    ],
  });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-cmds-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('detectProjectCommands', () => {
  it('finds nothing in an empty directory', async () => {
    expect(detectProjectCommands(dir)).toEqual([]);
    expect(await formatProjectCommands([dir], policy)).toBe('');
  });

  it('reads package.json scripts with the right package manager', () => {
    write(
      'package.json',
      JSON.stringify({
        scripts: { test: 'node --test', build: 'tsc', lint: 'eslint .' },
      }),
    );
    write('pnpm-lock.yaml', '');
    expect(detectProjectCommands(dir)).toEqual([
      { purpose: 'test', command: 'pnpm test', source: 'package.json' },
      { purpose: 'build', command: 'pnpm run build', source: 'package.json' },
      { purpose: 'lint', command: 'pnpm run lint', source: 'package.json' },
    ]);
  });

  it("ignores npm's placeholder test script and broken JSON", () => {
    write(
      'package.json',
      JSON.stringify({
        scripts: { test: 'echo "Error: no test specified" && exit 1' },
      }),
    );
    expect(detectProjectCommands(dir)).toEqual([]);
    write('package.json', '{ not json');
    expect(detectProjectCommands(dir)).toEqual([]);
  });

  it('detects pytest, Go, Cargo and Makefile targets', () => {
    write('pyproject.toml', '[tool.pytest.ini_options]\naddopts = "-q"\n');
    expect(detectProjectCommands(dir)).toEqual([
      {
        purpose: 'test',
        command: 'python -m pytest',
        source: 'pyproject.toml',
      },
    ]);
    fs.rmSync(path.join(dir, 'pyproject.toml'));
    write('go.mod', 'module example.com/x\n');
    expect(detectProjectCommands(dir).map((c) => c.command)).toEqual([
      'go test ./...',
      'go build ./...',
    ]);
    fs.rmSync(path.join(dir, 'go.mod'));
    write('Makefile', 'lint:\n\techo lint\ntest: build\n\techo test\n');
    expect(detectProjectCommands(dir).map((c) => c.command)).toEqual([
      'make test',
      'make lint',
    ]);
  });

  it('keeps one command per purpose, preferring the ecosystem manifest', () => {
    write('package.json', JSON.stringify({ scripts: { test: 'vitest' } }));
    write('Makefile', 'test:\n\tnpm test\n');
    const commands = detectProjectCommands(dir);
    expect(commands.filter((c) => c.purpose === 'test')).toEqual([
      { purpose: 'test', command: 'npm test', source: 'package.json' },
    ]);
  });

  it('formats a hint to verify, naming directories only in multi-root', async () => {
    write('package.json', JSON.stringify({ scripts: { test: 'vitest' } }));
    expect(await formatProjectCommands([dir], policy)).toBe(
      '- **Project commands** (detected from project files; check them before relying on them):\n  - test: `npm test` (package.json)',
    );
    expect(await formatProjectCommands([dir, os.tmpdir()], policy)).toContain(
      `Project commands in ${dir}`,
    );
  });
});

describe('allChecksCommand', () => {
  it('joins lint, typecheck and test, fastest first, without build', async () => {
    write(
      'package.json',
      JSON.stringify({
        scripts: { test: 'vitest', build: 'tsc', lint: 'eslint .' },
      }),
    );
    expect(allChecksCommand(detectProjectCommands(dir))).toBe(
      'npm run lint && npm test',
    );
    const hint = await formatProjectCommands([dir], policy);
    expect(hint).toContain(
      '  - all checks (run this when asked for all checks): `npm run lint && npm test`',
    );
    expect(hint.indexOf('all checks')).toBeLessThan(hint.indexOf('test:'));
  });

  it('is omitted with a single check', async () => {
    write('package.json', JSON.stringify({ scripts: { test: 'vitest' } }));
    expect(allChecksCommand(detectProjectCommands(dir))).toBeUndefined();
    expect(await formatProjectCommands([dir], policy)).not.toContain(
      'all checks',
    );
  });
});

describe('policy-aware command hints', () => {
  beforeEach(() => {
    write(
      'package.json',
      JSON.stringify({
        type: 'commonjs',
        scripts: { test: 'node --test', lint: 'eslint .' },
      }),
    );
  });

  it('shows the combined check first when project scripts are pre-approved', async () => {
    const prefixes = [
      'npm test',
      'npm run',
      'node --test',
      'node scripts/lint.js',
    ];
    policy = new PolicyEngine({
      rules: prefixes.flatMap((command) =>
        buildArgsPatterns(undefined, command)
          .filter((pattern): pattern is string => pattern !== undefined)
          .map((pattern) => ({
            toolName: SHELL_TOOL_NAME,
            argsPattern: new RegExp(pattern),
            decision: PolicyDecision.ALLOW,
          })),
      ),
    });

    const hint = await formatProjectCommands([dir], policy);
    expect(hint).toContain(
      'all checks (run this when asked for all checks): `npm run lint && npm test`',
    );
    expect(hint.indexOf('all checks')).toBeLessThan(hint.indexOf('test:'));
  });

  it.each([PolicyDecision.ASK_USER, PolicyDecision.DENY])(
    'omits commands with decision %s without losing module metadata',
    async (decision) => {
      policy = new PolicyEngine({
        rules: [{ toolName: SHELL_TOOL_NAME, decision }],
      });
      const rules = policy.getRules();
      const text = await formatProjectCommands([dir], policy);
      expect(text).not.toContain('npm ');
      expect(text).not.toContain('all checks');
      expect(text).toContain('CommonJS');
      expect(policy.getRules()).toBe(rules);
      expect(
        (
          await policy.check(
            {
              name: SHELL_TOOL_NAME,
              args: { command: 'npm test', dir_path: dir },
            },
            undefined,
          )
        ).decision,
      ).toBe(decision);
    },
  );

  it('omits a denied component before composing combined checks', async () => {
    policy.addRule({
      toolName: SHELL_TOOL_NAME,
      argsPattern: new RegExp(buildArgsPatterns(undefined, 'npm test')[0]!),
      decision: PolicyDecision.DENY,
      priority: 10,
    });
    const text = await formatProjectCommands([dir], policy);
    expect(text).toContain('npm run lint');
    expect(text).not.toContain('npm test');
    expect(text).not.toContain('all checks');
  });

  it('checks a combined command separately even when its components are allowed', async () => {
    policy.addRule({
      toolName: SHELL_TOOL_NAME,
      argsPattern: /&&/,
      decision: PolicyDecision.DENY,
      priority: 10,
    });
    const text = await formatProjectCommands([dir], policy);
    expect(text).toContain('npm run lint');
    expect(text).toContain('npm test');
    expect(text).not.toContain('all checks');
  });

  it('uses the current approval mode on each render', async () => {
    policy = new PolicyEngine({
      nonInteractive: true,
      approvalMode: ApprovalMode.AUTO_EDIT,
      rules: [
        {
          toolName: SHELL_TOOL_NAME,
          decision: PolicyDecision.ALLOW,
          argsPattern: /.*/,
          modes: [ApprovalMode.AUTO_EDIT],
        },
      ],
    });
    expect(await formatProjectCommands([dir], policy)).toContain('npm test');
    policy.setApprovalMode(ApprovalMode.PLAN);
    const text = await formatProjectCommands([dir], policy);
    expect(text).not.toContain('npm ');
    expect(text).toContain('CommonJS');
  });

  it('evaluates the working directory for each workspace', async () => {
    const other = path.join(dir, 'other');
    fs.mkdirSync(other);
    fs.copyFileSync(
      path.join(dir, 'package.json'),
      path.join(other, 'package.json'),
    );
    const preview: Pick<PolicyEngine, 'checkForHint'> = {
      async checkForHint(call) {
        return {
          decision:
            call.args?.['dir_path'] === dir
              ? PolicyDecision.ALLOW
              : PolicyDecision.DENY,
        };
      },
    };
    const text = await formatProjectCommands([dir, other], preview);
    expect(text).toContain(`Project commands in ${dir}`);
    expect(text).not.toContain(`Project commands in ${other}`);
    expect(text).toContain(`Module system in ${other}`);
  });

  it('omits hints if preview fails while retaining module metadata', async () => {
    const preview = {
      checkForHint: vi.fn(async () => {
        throw new Error('Unavailable');
      }),
    };
    const text = await formatProjectCommands([dir], preview);
    expect(text).not.toContain('npm ');
    expect(text).toContain('CommonJS');
  });
});

describe('detectModuleSystem', () => {
  it('reports only an explicit package.json "type"', () => {
    expect(detectModuleSystem(dir)).toBeUndefined();
    write('package.json', JSON.stringify({ name: 'x' }));
    expect(detectModuleSystem(dir)).toBeUndefined();
    write('package.json', JSON.stringify({ type: 'module' }));
    expect(detectModuleSystem(dir)).toBe('esm');
    write('package.json', JSON.stringify({ type: 'commonjs' }));
    expect(detectModuleSystem(dir)).toBe('commonjs');
    write('package.json', '{ broken');
    expect(detectModuleSystem(dir)).toBeUndefined();
  });

  // The eval fixture for tooluse-create-module: "type": "module", no scripts.
  it('is named in the context even when no command is detected', async () => {
    write('package.json', JSON.stringify({ name: 'f', type: 'module' }));
    expect(await formatProjectCommands([dir], policy)).toBe(
      '- **Module system:** ES modules (`"type": "module"` in package.json): `.js` files use `import`/`export`, not `require`/`module.exports`.',
    );
  });

  it('follows the commands, naming the directory in multi-root', async () => {
    write(
      'package.json',
      JSON.stringify({ type: 'commonjs', scripts: { test: 'vitest' } }),
    );
    const text = await formatProjectCommands([dir], policy);
    expect(text.split('\n')).toHaveLength(3);
    expect(text).toMatch(/npm test[\s\S]*\*\*Module system:\*\* CommonJS/);
    expect(await formatProjectCommands([dir, os.tmpdir()], policy)).toContain(
      `Module system in ${dir}:`,
    );
  });
});

describe('folderStructureMaxItems', () => {
  it('shrinks the tree in small windows', () => {
    expect(folderStructureMaxItems(8_192)).toBe(60);
    expect(folderStructureMaxItems(16_384)).toBe(120);
    expect(folderStructureMaxItems(32_768)).toBe(200);
    expect(folderStructureMaxItems(undefined)).toBe(200);
  });
});
