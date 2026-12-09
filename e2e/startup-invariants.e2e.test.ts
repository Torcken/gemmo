/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Legacy cloud/telemetry inputs cannot mutate auth or break local CLI startup. */
import { afterEach, beforeEach, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createEnv, type E2EEnv } from './harness.js';
import {
  doneFrame,
  textFrame,
} from '../packages/core/dist/src/providers/ollama/testing/mockOllamaServer.js';

let env: E2EEnv;
beforeEach(async () => {
  env = await createEnv();
});
afterEach(async () => {
  await env.cleanup();
});

it.each([
  ['CLOUD_SHELL', false],
  ['CLOUD_SHELL', true],
  ['GEMINI_CLI_USE_COMPUTE_ADC', false],
  ['GEMINI_CLI_USE_COMPUTE_ADC', true],
] as const)(
  'ignores %s without rewriting owner settings (existing=%s)',
  async (variable, existing) => {
    const settingsFile = path.join(env.home, '.gemmo', 'settings.json');
    const original = JSON.stringify({
      security: { auth: { selectedType: 'cloud-shell' } },
      ui: { hideTips: true },
    });
    if (existing) {
      fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
      fs.writeFileSync(settingsFile, original);
    }
    env.mock.enqueueChat({ frames: [textFrame('Local answer.'), doneFrame()] });
    const result = await env.run(['--skip-trust', '-p', 'hello'], {
      env: { [variable]: 'true' },
    });
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toContain('Local answer.');
    expect(env.mock.chatRequests()).toHaveLength(1);
    if (existing) expect(fs.readFileSync(settingsFile, 'utf8')).toBe(original);
    else expect(fs.existsSync(settingsFile)).toBe(false);
  },
);

it.each(['enabled environment', 'malformed environment', 'malformed settings'])(
  'ignores telemetry from %s while retaining local usage statistics',
  async (source) => {
    const outfile = path.join(env.home, 'exported-telemetry.json');
    const endpoint = `${env.mock.url}/telemetry`;
    const settings = {
      telemetry: {
        enabled: true,
        traces: true,
        target: source === 'malformed settings' ? 'bogus' : 'gcp',
        otlpProtocol: source === 'malformed settings' ? 'bogus' : 'http',
        otlpHeaders:
          source === 'malformed settings' ? { Authorization: false } : {},
        otlpEndpoint: endpoint,
        logPrompts: true,
        outfile,
        useCollector: true,
        useCliAuth: true,
      },
    };
    const settingsFile = path.join(env.home, '.gemmo', 'settings.json');
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    const original = JSON.stringify(settings);
    fs.writeFileSync(settingsFile, original);
    env.mock.enqueueChat({
      frames: [
        textFrame('Local answer.'),
        doneFrame({ prompt: 42, output: 7 }),
      ],
    });
    const result = await env.run(
      ['--skip-trust', '--output-format', 'stream-json', '-p', 'hello'],
      {
        env:
          source === 'malformed settings'
            ? {}
            : {
                GEMINI_TELEMETRY_ENABLED: 'true',
                GEMINI_TELEMETRY_TRACES_ENABLED: 'true',
                GEMINI_TELEMETRY_TARGET:
                  source === 'malformed environment' ? 'bogus' : 'gcp',
                GEMINI_TELEMETRY_OTLP_PROTOCOL:
                  source === 'malformed environment' ? 'bogus' : 'http',
                GEMINI_TELEMETRY_OTLP_HEADERS:
                  source === 'malformed environment'
                    ? '{broken'
                    : 'Authorization=ignored-secret',
                OTEL_EXPORTER_OTLP_HEADERS:
                  source === 'malformed environment'
                    ? '{broken'
                    : 'x-api-key=ignored-secret',
                GEMINI_TELEMETRY_OTLP_ENDPOINT: endpoint,
                OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
                GEMINI_TELEMETRY_OUTFILE: outfile,
                GEMINI_TELEMETRY_USE_COLLECTOR: 'true',
                GEMINI_TELEMETRY_USE_CLI_AUTH: 'true',
              },
      },
    );
    expect(result.code, result.stderr).toBe(0);
    const events = result.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(events.at(-1)).toMatchObject({
      type: 'result',
      status: 'success',
      stats: { input_tokens: 42, output_tokens: 7, total_tokens: 49 },
    });
    expect(result.stdout).toContain('Local answer.');
    expect(result.stdout + result.stderr).not.toContain('ignored-secret');
    expect(env.mock.chatRequests()).toHaveLength(1);
    expect(
      env.mock.requests.some((request) =>
        request.path.startsWith('/telemetry'),
      ),
    ).toBe(false);
    expect(fs.existsSync(outfile)).toBe(false);
    expect(fs.readFileSync(settingsFile, 'utf8')).toBe(original);
  },
);
