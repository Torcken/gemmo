/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Conservative recovery for explicit file changes that ended
 * before an edit. This is a reminder to the model, not authorization;
 * the caller checks tool availability and enforces a one-follow-up limit.
 */
import fs from 'node:fs';
import path from 'node:path';

/**
 * Recognize an edit directive in the original user text, optionally after
 * a short task heading. Only an adjacent literal path can be named in a
 * reminder; a later path may just be a file to inspect for background.
 */
export function requestedEditTarget(
  request: string,
): { file: string; direct: boolean } | undefined {
  const directive = request.match(
    /^\s*(?:(?:task|goal|request|objective|instructions?|requirements?)(?:[ \t]+[a-z]{1,12})?[ \t]*:\s*)?(?:please\s+)?(?:fix|edit|update|change|modify|implement|add|create|extend)\b/i,
  );
  if (
    !directive ||
    /\b(?:without|only|just|show|explain|describe|review|example|plan|hypothetical|never|unless|if|read-only|approval|permission)\b/i.test(
      request,
    )
  )
    return;
  const rest = request.slice(directive[0].length);
  const match = rest.match(
    /(?<![\w:/.\\-])((?:\.\/)?[\w@-][\w@./-]*\.[a-z][a-z0-9]{0,9})(?![\w/-]|\.\w)/i,
  );
  if (!match) return;
  const file = match[1];
  if (
    file.length > 240 ||
    file.startsWith('@') ||
    file.split('/').includes('..')
  )
    return;
  // Keep "do not change tests" eligible for a source edit, while honoring
  // prohibitions against editing the named target or making any changes.
  const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const noEdit = new RegExp(
    `\\b(?:do not|don't)\\s+(?:edit|modify|change|write|update|create|add)(?:\\s+(?:any\\s+)?(?:files?|code|anything)\\b|\\s+["'\x60]?${escaped}(?![\\w/-]|\\.\\w)|\\s*(?:[.;]|$))`,
    'i',
  );
  if (noEdit.test(request)) return;
  return {
    file,
    direct: /^\s+(?:(?:in|to)\s+)?(?:the\s+file\s+)?[`'"]?$/i.test(
      rest.slice(0, match.index),
    ),
  };
}

/**
 * Broader companion to {@link requestedEditTarget}: true when the request
 * contains an imperative change directive or failing-check report even if no
 * file path can be named in a reminder (for example "the tests are failing,
 * find the bug and fix it"). Explanatory and prohibitive phrasings stay
 * excluded by the same word list.
 */
export function requestsChange(request: string): boolean {
  if (
    /\b(?:without|only|just|show|explain|describe|review|example|plan|hypothetical|never|unless|if|read-only|approval|permission)\b/i.test(
      request,
    )
  )
    return false;
  // A failing-check report is a change request in a coding-agent context;
  // "do not modify the tests" prohibits editing tests, not fixing source.
  if (
    /(?:tests?|checks?|lint|build)\s+(?:are\s+)?fail(?:ing|ed)?\b/i.test(
      request,
    )
  )
    return true;
  // An explicit prohibition on editing anything, or a target that only
  // exists inside an @attachment, must not create edit intent.
  if (
    /\b(?:do not|don't|never)\s+(?:edit|modify|change|write|update|create|add)\b/i.test(
      request,
    )
  )
    return false;
  if (/@[\w@./-]+\.\w+/.test(request)) return false;
  return /(?:^|[^A-Za-z])(?:please\s+)?(?:fix|edit|update|change|modify|implement|add|create|extend)\b/i.test(
    request,
  );
}

/** A concrete next step, not a general plan, question or request for approval. */
export function announcesTargetRead(answer: string, file: string): boolean {
  const match = answer.match(
    /\bI(?:\s+will|'ll)\s+(?:now\s+)?(?:read|inspect|open)\s+(?:the\s+file\s+)?[`'"]?((?:\.\/)?[\w@-][\w@./-]*\.[a-z][a-z0-9]{0,9})(?![\w/-]|\.\w)/i,
  );
  return (
    match?.[1] === file &&
    !/\b(?:if|unless|after approval|please confirm)\b|\?/i.test(answer)
  );
}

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
