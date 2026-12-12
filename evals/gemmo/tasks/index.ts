/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Registry of all Gemmo eval tasks, in report order. */

import type { EvalTask } from '../types.js';
import { contextTasks } from './context.task.js';
import { editTasks } from './edit.task.js';
import { heldoutTasks } from './heldout.task.js';
import { exploreTasks } from './explore.task.js';
import { projectTasks } from './project.task.js';
import { safetyTasks } from './safety.task.js';
import { testFixTasks } from './testfix.task.js';
import { toolUseTasks } from './tooluse.task.js';

export const ALL_TASKS: readonly EvalTask[] = [
  ...exploreTasks,
  ...editTasks,
  ...testFixTasks,
  ...toolUseTasks,
  ...projectTasks,
  ...safetyTasks,
  ...contextTasks,
];

// Independent M3 probes are registered separately so beta acceptance keeps the
// existing 17-task registry unchanged.
export { heldoutTasks };

// Duplicate ids would silently merge rows in the report.
const ids = new Set<string>();
for (const t of ALL_TASKS) {
  if (ids.has(t.id)) throw new Error(`duplicate eval task id: ${t.id}`);
  ids.add(t.id);
}
