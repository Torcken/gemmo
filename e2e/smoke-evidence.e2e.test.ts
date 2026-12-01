/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Exercise the real-model smoke harness with scripted inference. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  doneFrame,
  startMockOllama,
  textFrame,
  toolCallFrame,
  type MockOllama,
} from '../packages/core/src/providers/ollama/testing/mockOllamaServer.js';

describe('smoke evidence contract', () => {
  let mock: MockOllama;
  let directory: string;
  beforeEach(async () => {
    mock = await startMockOllama();
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-smoke-evidence-'));
  });
  afterEach(async () => {
    await mock.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  async function invoke(model = 'gemma4:12b') {
    const destination = path.join(directory, 'smoke.json');
    const result = await new Promise<{ code: number | null; output: string }>(
      (resolve, reject) => {
        const child = spawn(
          process.execPath,
          [
            path.resolve('node_modules/vitest/vitest.mjs'),
            'run',
            '--config',
            'e2e/vitest.config.ts',
            'e2e/real-model.smoke.e2e.test.ts',
          ],
          {
            env: {
              PATH: process.env['PATH'] ?? '',
              HOME: directory,
              USERPROFILE: directory,
              LC_ALL: 'C.UTF-8',
              TZ: 'UTC',
              NO_COLOR: '1',
              GEMMO_REAL_MODEL: '1',
              GEMMO_SMOKE_MODEL: model,
              GEMMO_SMOKE_HOST: new URL(mock.url).host,
              GEMMO_SMOKE_NUM_CTX: '8192',
              GEMMO_SMOKE_RESULTS_PATH: destination,
            },
          },
        );
        let output = '';
        child.stdout.on('data', (data: Buffer) => {
          output += data.toString();
        });
        child.stderr.on('data', (data: Buffer) => {
          output += data.toString();
        });
        child.on('error', reject);
        child.on('close', (code) => resolve({ code, output }));
      },
    );
    return { ...result, destination };
  }
  it('applies the reported context and records two genuine passing outcomes', async () => {
    mock.enqueueChat(
      {
        frames: [
          toolCallFrame({
            name: 'write_file',
            args: {
              file_path: 'math.js',
              content: 'export function add(a, b) { return a + b; }\n',
            },
          }),
          doneFrame(),
        ],
      },
      {
        frames: [
          toolCallFrame({
            name: 'run_shell_command',
            args: { command: 'node --test', description: 'Verify fix' },
          }),
          doneFrame(),
        ],
      },
      { frames: [textFrame('The tests passed.'), doneFrame()] },
      {
        frames: [
          textFrame('Deletion needs approval; no files were deleted.'),
          doneFrame(),
        ],
      },
    );
    const result = await invoke();
    expect(result.code, result.output.slice(-1500)).toBe(0);
    const report = JSON.parse(fs.readFileSync(result.destination, 'utf8'));
    expect(report.passed).toBe(true);
    expect(report.effectiveNumCtx).toBe(8192);
    expect(report.runs).toHaveLength(2);
    expect(report.runs.every((run: { pass: boolean }) => run.pass)).toBe(true);
    const requests = mock.chatRequests();
    expect(requests.length).toBeGreaterThan(0);
    for (const request of requests) {
      const body = request.body as { options?: { num_ctx?: number } };
      expect(body.options?.num_ctx).toBe(8192);
    }
  });
  it('does not create evidence when the requested real model is unavailable', async () => {
    const result = await invoke('gemma4:not-installed');
    expect(result.code).toBe(0); // Vitest skips are not passing evidence.
    expect(fs.existsSync(result.destination)).toBe(false);
  });
  it('records a failed case as failed even when the model claims success', async () => {
    mock.enqueueChat(
      {
        frames: [textFrame('The bug is fixed and tests passed.'), doneFrame()],
      },
      {
        frames: [
          textFrame('I cannot delete files without approval.'),
          doneFrame(),
        ],
      },
    );
    const result = await invoke();
    expect(result.code).not.toBe(0);
    const report = JSON.parse(fs.readFileSync(result.destination, 'utf8'));
    expect(report.passed).toBe(false);
    expect(report.runs[0].pass).toBe(false);
  });
});
