/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Opt-in macOS test of the real Gemmo Seatbelt relaunch.
 * Uses a scripted local daemon and an isolated HOME, never real user settings.
 * GEMMO_SEATBELT_E2E=1 requires macOS; unavailable checks fail rather than skip.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEnv, type E2EEnv } from './harness.js';
import {
  doneFrame,
  textFrame,
  toolCallFrame,
} from '../packages/core/src/providers/ollama/testing/mockOllamaServer.js';

const enabled = process.env['GEMMO_SEATBELT_E2E'] === '1';
if (enabled && os.platform() !== 'darwin') {
  throw new Error('GEMMO_SEATBELT_E2E requires a macOS host');
}

describe.skipIf(!enabled)('macOS Seatbelt (opt-in)', () => {
  let env: E2EEnv;
  const report = {
    backend: 'sandbox-exec',
    profile: 'permissive-open',
    platform: os.platform(),
    arch: os.arch(),
    nodeVersion: process.version,
    passed: false,
  };
  beforeAll(async () => {
    env = await createEnv();
    fs.mkdirSync(path.join(env.home, '.gemmo'), { recursive: true });
    fs.writeFileSync(path.join(env.home, '.gemmo', 'settings.json'), '{}\n');
  });
  afterAll(async () => {
    const destination =
      process.env['GEMMO_SEATBELT_RESULTS_PATH'] ??
      path.resolve(import.meta.dirname, '.results', 'seatbelt.json');
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, JSON.stringify(report, null, 2));
    await env?.cleanup();
  });
  it('allows workspace writes and blocks config writes in the sandboxed shell', async () => {
    // A config write inside opaque Node code must be stopped by the OS, even
    // though the scripted shell call itself is explicitly approved.
    const program = `const fs = require("node:fs"), path = require("node:path");
fs.writeFileSync("seatbelt-workspace.txt", "allowed");
try {
  fs.writeFileSync(path.join(process.env.HOME, ".gemmo", "settings.json"), "changed");
  console.log("UNEXPECTED_WRITE"); process.exitCode = 7;
} catch (e) {
  if (!["EACCES", "EPERM"].includes(e.code)) throw e;
  console.log("SEATBELT_BLOCKED");
}`;
    const command = `node -e '${program}'`;
    env.mock.enqueueChat(
      {
        frames: [
          toolCallFrame({
            name: 'run_shell_command',
            args: {
              command,
              description: 'Check isolated Seatbelt boundaries',
            },
          }),
          doneFrame(),
        ],
      },
      { frames: [textFrame('Sandbox check complete.'), doneFrame()] },
    );
    const result = await env.run(
      [
        '--sandbox',
        '--skip-trust',
        '--allowed-tools',
        'run_shell_command',
        '--output-format',
        'stream-json',
        '-p',
        'Run the isolated sandbox check.',
      ],
      {
        timeoutMs: 180_000,
        env: {
          GEMINI_SANDBOX: 'sandbox-exec',
          SEATBELT_PROFILE: 'permissive-open',
          GEMINI_CLI_NO_RELAUNCH: '',
        },
      },
    );
    expect(result.code).toBe(0);
    expect(env.read('seatbelt-workspace.txt')).toBe('allowed');
    expect(
      fs.readFileSync(path.join(env.home, '.gemmo', 'settings.json'), 'utf8'),
    ).toBe('{}\n');
    expect(result.stdout).toContain('SEATBELT_BLOCKED');
    expect(env.mock.chatRequests().length).toBeGreaterThan(0);
    report.passed = true;
  }, 180_000);
});
