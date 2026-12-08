/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Exercise real Git/system grep so option-like patterns cannot pass by falling back to JavaScript. */
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Config } from '../config/config.js';
import { createMockWorkspaceContext } from '../test-utils/mockWorkspaceContext.js';
import { createMockMessageBus } from '../test-utils/mock-message-bus.js';
import * as shellUtils from '../utils/shell-utils.js';
import { GrepTool } from './grep.js';
import type { ExecuteOptions, ToolResult } from './tools.js';

const nativeExec = shellUtils.execStreaming;

describe.skipIf(process.platform === 'win32')(
  'native grep fallback safety',
  () => {
    let workspace: string;
    let tool: GrepTool;
    beforeEach(async () => {
      workspace = await fs.realpath(
        await fs.mkdtemp(path.join(os.tmpdir(), 'gemmo-grep-fallback-')),
      );
      execFileSync('git', ['init', '-q', workspace]);
      const context = createMockWorkspaceContext(workspace);
      const config = {
        getTargetDir: () => workspace,
        getWorkspaceContext: () => context,
        getFileExclusions: () => ({ getGlobExcludes: () => [] }),
        getFileFilteringOptions: () => ({
          respectGitIgnore: false,
          respectGeminiIgnore: false,
          maxFileCount: 1000,
          searchTimeout: 30000,
          customIgnoreFilePaths: [],
        }),
        validatePathAccess: (p: string) =>
          context.isPathWithinWorkspace(p) ? null : 'outside workspace',
        isPathAllowed: (p: string) => context.isPathWithinWorkspace(p),
        storage: { getProjectTempDir: () => path.join(workspace, 'tmp') },
      } as unknown as Config;
      tool = new GrepTool(config, createMockMessageBus());
    });
    afterEach(async () => {
      vi.restoreAllMocks();
      await fs.rm(workspace, { recursive: true, force: true });
    });

    // S-10: '-e', '--help', etc. must be regex data, never native command options.
    for (const backend of ['git', 'grep'] as const) {
      it.each(['-n', '--help', '-e', '--', '--count'])(
        `${backend} searches for option-like pattern %s with filtering and match limits`,
        async (pattern) => {
          const content = `needle ${pattern} end`;
          await fs.writeFile(
            path.join(workspace, '--fixture.txt'),
            `${content}\n${content}\n`,
          );
          await fs.writeFile(path.join(workspace, 'excluded.txt'), content);
          let nativeCompleted = false;
          const execution = vi
            .spyOn(shellUtils, 'execStreaming')
            .mockImplementation(async function* (command, args, options) {
              yield* nativeExec(command, args, options);
              nativeCompleted = true;
            });
          const invocation = tool.build({
            pattern,
            include_pattern: '--fixture.txt',
            max_matches_per_file: 1,
          }) as unknown as {
            isCommandAvailable(command: string): Promise<boolean>;
            execute(options: ExecuteOptions): Promise<ToolResult>;
          };
          // Select the native fallback under test regardless of installed ripgrep.
          invocation.isCommandAvailable = async (command) =>
            command === backend;
          const result = await invocation.execute({
            abortSignal: new AbortController().signal,
          });
          expect(result.error).toBeUndefined();
          expect(result.llmContent).toContain('File: --fixture.txt');
          expect(result.llmContent).toContain(`L1: ${content}`);
          expect(result.llmContent).not.toContain('L2:');
          expect(result.llmContent).not.toContain('File: excluded.txt');
          // A swallowed native error followed by a JS search must fail this test.
          expect(nativeCompleted).toBe(true);
          expect(execution).toHaveBeenCalledOnce();
          expect(execution.mock.calls[0][0]).toBe(backend);
        },
      );
    }
  },
);
