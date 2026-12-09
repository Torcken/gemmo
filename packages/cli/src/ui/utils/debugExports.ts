/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Reserve private session-local Ink snapshot/recording destinations, including worker companion files. */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Config } from '@gemmo/core';
import { ensurePrivateDirectorySync } from '@gemmo/core';

/**
 * Reserves destinations before Ink's worker opens them. Ink overwrites these
 * files, retaining their 0600 modes; frame dumps also create a text companion.
 */
export function reserveDebugExport(
  config: Pick<Config, 'storage' | 'getSessionId'>,
  kind: 'snapshot' | 'recording',
): string {
  const project = config.storage.getProjectTempDir();
  const debug = path.join(project, 'debug');
  const session = path.join(
    debug,
    `session-${encodeURIComponent(config.getSessionId())}`,
  );
  for (const directory of [project, debug, session])
    ensurePrivateDirectorySync(directory);
  const file = path.join(session, `${kind}-${randomUUID()}.json`);
  const created: string[] = [];
  try {
    for (const destination of kind === 'snapshot'
      ? [file, `${file}.dump.txt`]
      : [file]) {
      fs.writeFileSync(destination, '', { flag: 'wx', mode: 0o600 });
      created.push(destination);
      fs.chmodSync(destination, 0o600);
    }
    return file;
  } catch (error) {
    for (const destination of created) fs.unlinkSync(destination);
    throw error;
  }
}
