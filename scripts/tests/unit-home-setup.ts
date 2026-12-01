/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Give unit test workers private state outside the real user home. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestProject } from 'vitest/node';

export default function setup(project: TestProject): () => void {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-unit-home-'));
  project.config.env = {
    ...project.config.env,
    GEMMO_HOME: home,
    LC_ALL: process.platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8',
    TZ: 'UTC',
  };
  return () => fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 });
}
