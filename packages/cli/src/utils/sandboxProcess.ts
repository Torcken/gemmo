/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Private stdin replay for sandbox child processes without argument or environment exposure. */
import {
  spawn,
  type ChildProcess,
  type SpawnOptions,
} from 'node:child_process';

/** Gemmo: preserve TTY inheritance, or privately replay input on each restart. */
export function spawnSandboxProcess(
  command: string,
  args: string[],
  options: SpawnOptions,
  input: string | undefined,
): ChildProcess {
  process.stdin.pause();
  const child = spawn(command, args, {
    ...options,
    stdio: input === undefined ? 'inherit' : ['pipe', 'inherit', 'inherit'],
  });
  if (input !== undefined) {
    child.stdin?.on('error', (error: NodeJS.ErrnoException) => {
      // Early-exiting children may close stdin without consuming the buffer.
      if (error.code !== 'EPIPE' && error.code !== 'ERR_STREAM_DESTROYED') {
        child.emit('error', error);
        child.kill();
      }
    });
    // Wait for spawn so the caller's process-error handlers are installed first.
    child.once('spawn', () => child.stdin?.end(input));
  }
  return child;
}
