/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Real ACP stdio sessions must load settings per cwd on creation and resume and preserve owner-only endpoint permissions. */
import { it, expect } from 'vitest';
import * as acp from '@agentclientprotocol/sdk';
import { spawn } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import fs from 'node:fs';
import path from 'node:path';
import { CLI_ENTRY, createEnv } from './harness.js';
import {
  doneFrame,
  textFrame,
} from '../packages/core/dist/src/providers/ollama/testing/mockOllamaServer.js';

it('resolves new/resumed ACP workspace settings and refuses workspace remote-host grants', async () => {
  const env = await createEnv();
  const ownerSettings = path.join(env.home, '.gemmo', 'settings.json');
  fs.mkdirSync(path.dirname(ownerSettings), { recursive: true });
  // Loading owner dotenv after bootstrap must not recreate global trust.
  fs.writeFileSync(
    path.join(env.home, '.env'),
    'GEMINI_CLI_TRUST_WORKSPACE=true\n',
    { mode: 0o600 },
  );
  fs.writeFileSync(
    ownerSettings,
    JSON.stringify({
      ollama: { endpoint: env.mock.url, numCtx: 65536, allowRemoteHost: false },
      model: { name: 'gemma4:12b' },
    }),
  );
  const workspaceA = path.join(env.repo, 'project-a');
  const workspaceB = path.join(env.repo, 'project-b');
  const writeSettings = (cwd: string, settings: unknown) => {
    fs.mkdirSync(path.join(cwd, '.gemmo'), { recursive: true });
    fs.writeFileSync(
      path.join(cwd, '.gemmo', 'settings.json'),
      JSON.stringify(settings),
    );
  };
  writeSettings(workspaceA, {
    model: { name: 'gemma4:e4b' },
    ollama: { numCtx: 8192 },
  });
  writeSettings(workspaceB, {
    model: { name: 'gemma4:12b' },
    ollama: { numCtx: 16384 },
  });
  // Gemmo: launch trust does not authorize other ACP workspace roots. These
  // projects are explicitly trusted by their owner for the settings regression.
  fs.writeFileSync(
    path.join(env.home, '.gemmo', 'trustedFolders.json'),
    JSON.stringify({
      [workspaceA]: 'TRUST_FOLDER',
      [workspaceB]: 'TRUST_FOLDER',
    }),
  );
  const untrustedWorkspace = path.join(env.repo, 'untrusted-project');
  writeSettings(untrustedWorkspace, { model: { name: 'gemma4:e4b' } });

  const child = spawn(
    process.execPath,
    ['--no-deprecation', CLI_ENTRY, '--experimental-acp', '--skip-trust'],
    {
      cwd: env.repo,
      env: {
        PATH: process.env.PATH ?? '',
        HOME: env.home,
        USERPROFILE: env.home,
        GEMMO_HOME: env.home,
        GEMINI_CLI_NO_RELAUNCH: 'true',
        GEMINI_CLI_TRUST_WORKSPACE: 'true',
        GEMMO_EGRESS_REPORT: '1',
        NO_COLOR: '1',
        TERM: 'dumb',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );
  let stderr = '';
  child.stderr.on('data', (data) => {
    stderr += String(data);
  });
  const exited = new Promise<void>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', () => resolve());
  });
  const connection = new acp.ClientSideConnection(
    () => ({
      requestPermission: async () => ({ outcome: { outcome: 'cancelled' } }),
      sessionUpdate: async () => {},
    }),
    acp.ndJsonStream(
      Writable.toWeb(child.stdin),
      Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
    ),
  );
  // Closing a failed child must not create an unhandled SDK rejection in tests.
  void connection.closed.catch(() => {});
  try {
    const initialized = await connection.initialize({
      protocolVersion: acp.PROTOCOL_VERSION,
      clientCapabilities: {},
    });
    expect(initialized.authMethods).toHaveLength(1);
    expect(initialized.authMethods[0].id).toBe('ollama-local');
    await connection.authenticate({ methodId: initialized.authMethods[0].id });
    const untrusted = await connection.newSession({
      cwd: untrustedWorkspace,
      mcpServers: [],
    });
    expect(untrusted.models?.currentModelId).toBe('gemma4:12b');
    expect(untrusted.modes?.availableModes.map(({ id }) => id)).not.toContain(
      'yolo',
    );
    const prompt = async (sessionId: string, model: string, numCtx: number) => {
      env.mock.enqueueChat({
        frames: [textFrame('ACP settings verified.'), doneFrame()],
      });
      const before = env.mock.chatRequests().length;
      const result = await connection.prompt({
        sessionId,
        prompt: [{ type: 'text', text: 'hello' }],
      });
      expect(result.stopReason, stderr).toBe('end_turn');
      const requests = env.mock.chatRequests().slice(before);
      expect(requests.length, stderr).toBeGreaterThan(0);
      expect(requests[0].body).toMatchObject({
        model,
        options: { num_ctx: numCtx },
      });
    };
    await prompt(untrusted.sessionId, 'gemma4:12b', 65536);
    const first = await connection.newSession({
      cwd: workspaceA,
      mcpServers: [],
    });
    await prompt(first.sessionId, 'gemma4:e4b', 8192);
    const second = await connection.newSession({
      cwd: workspaceB,
      mcpServers: [],
    });
    await prompt(second.sessionId, 'gemma4:12b', 16384);
    writeSettings(workspaceA, {
      model: { name: 'gemma4:12b' },
      ollama: { numCtx: 32768 },
    });
    await connection.loadSession({
      sessionId: first.sessionId,
      cwd: workspaceA,
      mcpServers: [],
    });
    await prompt(first.sessionId, 'gemma4:12b', 32768);

    // Both entry points must keep remote opt-in restricted to the owner scope.
    writeSettings(workspaceA, {
      ollama: { endpoint: 'http://192.0.2.7:11434', allowRemoteHost: true },
    });
    const chats = env.mock.chatRequests().length;
    await expect(
      connection.newSession({ cwd: workspaceA, mcpServers: [] }),
    ).rejects.toThrow(/non-local|local-only/);
    await expect(
      connection.loadSession({
        sessionId: first.sessionId,
        cwd: workspaceA,
        mcpServers: [],
      }),
    ).rejects.toThrow();
    expect(env.mock.chatRequests()).toHaveLength(chats);
  } finally {
    child.stdin.end();
    const graceful = setTimeout(() => child.kill('SIGTERM'), 1000);
    const forced = setTimeout(() => child.kill('SIGKILL'), 5000);
    try {
      await exited;
    } finally {
      clearTimeout(graceful);
      clearTimeout(forced);
      await env.cleanup();
    }
  }
});
