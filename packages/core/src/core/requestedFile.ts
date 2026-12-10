/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Conservative recovery for a direct file-creation request that
 * ended without tool use. This is a reminder to the model, not authorization;
 * the caller checks tool availability and enforces a one-follow-up limit.
 */
import fs from 'node:fs';
import path from 'node:path';

/**
 * Recognize an explicit leading "Create src/file.ext" request. Explanations,
 * examples, negative constraints and ambiguous requests are left alone.
 */
export function requestedCreationPath(prompt: string): string | undefined {
  if (
    /\b(?:do not|don't|without|example|hypothetical|only|just|show|explain|describe|illustrate|demonstrate)\b/i.test(
      prompt,
    )
  )
    return undefined;
  const match = prompt.match(
    /^\s*(?:please\s+)?create\s+(?:the\s+file\s+|a\s+file\s+(?:named|at)\s+|file\s+)?[`"']?((?:\.\/)?[\w@-][\w@./-]*\.[a-z0-9]{1,10})(?=[`"'\s,:;]|$)/i,
  );
  const file = match?.[1];
  if (!file || file.split('/').includes('..')) return undefined;
  return file;
}

/**
 * Return a reminder only for a missing, writable path within the workspace.
 * Never probe a path rejected by the configured access checks. Existing paths
 * (including symlinks), inaccessible parents and uncertain states are skipped.
 */
export function missingRequestedFileFollowUp(
  file: string,
  root: string,
  canWrite: (absolutePath: string) => boolean,
): string | undefined {
  const absolute = path.resolve(root, file);
  const relative = path.relative(root, absolute);
  if (
    !relative ||
    relative.startsWith('..') ||
    path.isAbsolute(relative) ||
    !canWrite(absolute)
  )
    return undefined;
  try {
    fs.lstatSync(absolute);
    return undefined;
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !('code' in error) ||
      error.code !== 'ENOENT'
    )
      return undefined;
  }
  return `The user explicitly requested creation of \`${file}\`, but that file is still missing and no tools have run for this request. Use the actual tool-call interface to call write_file, respecting all approvals and constraints. Do not print a textual or XML imitation of a tool call; only a successful actual tool result changes files. Code blocks or JSON descriptions do not execute tools. If you cannot make the change, explain the constraint clearly. Report only changes that actually happened.`;
}
