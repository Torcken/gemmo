/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Runs the source launcher against controlled Node versions without network or installation. */
import { beforeEach, afterEach, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

let root;
let checkout;
let bin;
let workspace;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-launch-'));
  checkout = path.join(root, 'checkout');
  bin = path.join(root, 'bin');
  workspace = path.join(root, 'workspace');
  for (const dir of [
    bin,
    workspace,
    path.join(checkout, 'bundle'),
    path.join(checkout, 'node_modules'),
  ])
    fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(
    new URL('../../start.sh', import.meta.url),
    path.join(checkout, 'start.sh'),
  );
  fs.writeFileSync(
    path.join(checkout, 'bundle', 'gemmo.js'),
    '// prepared bundle\n',
  );
  fs.writeFileSync(
    path.join(bin, 'node'),
    `#!/bin/sh
case "$1" in
  -p) printf '%s\\n' "$GEMMO_TEST_NODE_MAJOR" ;;
  --version) printf 'v%s.0.0\\n' "$GEMMO_TEST_NODE_MAJOR" ;;
  *) printf '%s\\n' "$@" > "$GEMMO_TEST_ARGS"; pwd -P >> "$GEMMO_TEST_CALLS" ;;
esac
`,
    { mode: 0o755 },
  );
  fs.writeFileSync(
    path.join(bin, 'curl'),
    '#!/bin/sh\nprintf "curl\\n" >> "$GEMMO_TEST_CALLS"\n',
    { mode: 0o755 },
  );
  fs.writeFileSync(
    path.join(bin, 'npm'),
    '#!/bin/sh\nprintf "npm\\n" >> "$GEMMO_TEST_CALLS"\nexit 99\n',
    { mode: 0o755 },
  );
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it.skipIf(process.platform === 'win32').each(['20', '21', '22', '24'])(
  'enforces the Node.js 22 baseline with Node %s before probing or launching',
  (major) => {
    const calls = path.join(root, 'calls');
    const args = path.join(root, 'args');
    const result = spawnSync(
      '/bin/sh',
      [path.join(checkout, 'start.sh'), '--version'],
      {
        cwd: workspace,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${bin}${path.delimiter}${process.env.PATH}`,
          GEMMO_TEST_NODE_MAJOR: major,
          GEMMO_TEST_CALLS: calls,
          GEMMO_TEST_ARGS: args,
          GEMMO_OLLAMA_HOST: 'http://127.0.0.1:11434',
        },
      },
    );
    if (Number(major) < 22) {
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('needs 22 or newer');
      expect(fs.existsSync(calls)).toBe(false);
      expect(fs.existsSync(args)).toBe(false);
    } else {
      expect(result.status, result.stderr).toBe(0);
      expect(fs.readFileSync(args, 'utf8')).toBe(
        `${path.join(checkout, 'bundle/gemmo.js')}\n--version\n`,
      );
      expect(fs.readFileSync(calls, 'utf8')).toBe(`curl\n${workspace}\n`);
    }
  },
);
