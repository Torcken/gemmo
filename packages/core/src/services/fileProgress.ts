/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Detect repeated file work across chat compression boundaries.
 * Only fingerprints survive a turn. Similarity is advisory: it is never a
 * reason to suppress a tool call, retry a denial or declare a task complete.
 */
import { createHash } from 'node:crypto';
import type { Content, PartListUnion } from '@google/genai';
import {
  READ_FILE_TOOL_NAME,
  SHELL_TOOL_NAME,
  WRITE_FILE_TOOL_NAME,
} from '../tools/tool-names.js';

const READ_WINDOW = 16;
const UNCHANGED_READS = 6;
const WRITE_WINDOW = 10;
const SIMILAR_WRITES = 4;
/** Identical failing shell runs in a row, with no file change between them. */
const STALLED_SHELL_RUNS = 3;
/**
 * Conservative failure markers in shell output. Matched only when the exact
 * same command repeats, so a stray word in an unrelated log is not enough.
 */
const SHELL_FAILURE_PATTERN =
  /(✖|not ok|assertionerror|# fail [1-9]|\bfail(?:ed|ing|s)?\s+[1-9]\b|exit code [1-9])/i;

function fingerprint(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

// Full rewrites often vary only in documentation. This is deliberately not
// a parser: restrict the heuristic to small C-style source files. Never use
// this digest for file equality or writes.
function writeFingerprint(file: string, content: string): string {
  if (
    content.length <= 64 * 1024 &&
    /\.(?:[cm]?[jt]sx?|java|go|rs|c|cpp|h)$/i.test(file)
  ) {
    let inDoc = false;
    const lines = content.split(/\r?\n/).filter((line) => {
      const text = line.trimStart();
      if (text.startsWith('/**')) inDoc = true;
      if (!inDoc) return text && !text.startsWith('//');
      const end = text.indexOf('*/');
      if (end < 0) return false;
      inDoc = false;
      return text.slice(end + 2).trim() !== '';
    });
    if (!inDoc && lines.length >= 3) return fingerprint(lines.join('\n'));
  }
  return fingerprint(content);
}

/** Per-prompt, bounded evidence of completed file operations, independent of chat history. */
export class FileProgress {
  private readonly reads = new Map<string, string>();
  private repeatedReads = 0;
  private writes: Array<{ target: string; digest: string }> = [];
  private lastShellCommand: string | undefined;
  private failingShellRuns = 0;

  /** A second uninterrupted window of unchanged results after the first advisory. */
  get stalledReads(): boolean {
    return this.repeatedReads >= 2 * UNCHANGED_READS;
  }

  /** Observe one matching call/result pair. Ambiguous or mixed batches break the streak. */
  observe(
    previous: Content | undefined,
    request: PartListUnion,
  ): 'read' | 'write' | 'verify' | undefined {
    const parts = Array.isArray(request) ? request : [request];
    const part = parts.length === 1 ? parts[0] : undefined;
    const result =
      typeof part === 'string' ? undefined : part?.functionResponse;
    const calls = previous?.parts?.filter((part) => part.functionCall);
    const call = calls?.length === 1 ? calls[0].functionCall : undefined;
    const file = call?.args?.['file_path'];
    const output = result?.response?.['output'];
    const paired =
      previous?.role === 'model' &&
      !!call?.id &&
      call.id === result?.id &&
      call.name === result.name &&
      result.response?.['error'] === undefined &&
      Object.keys(result.response ?? {}).length === 1 &&
      !result.parts?.length &&
      typeof output === 'string';
    if (!paired) {
      this.clear();
      return;
    }

    if (call.name === SHELL_TOOL_NAME) {
      // Any shell call breaks a read streak, as before. Additionally, the
      // exact same command failing again with no file change in between is
      // an incorrect-verification loop, not progress.
      this.reads.clear();
      this.repeatedReads = 0;
      const command = call.args?.['command'];
      if (typeof command !== 'string' || !command.trim()) {
        this.lastShellCommand = undefined;
        this.failingShellRuns = 0;
        return;
      }
      const digest = fingerprint(command.trim());
      const failed = SHELL_FAILURE_PATTERN.test(output);
      if (digest === this.lastShellCommand) {
        this.failingShellRuns = failed ? this.failingShellRuns + 1 : 0;
      } else {
        this.lastShellCommand = digest;
        this.failingShellRuns = failed ? 1 : 0;
      }
      if (this.failingShellRuns >= STALLED_SHELL_RUNS) return 'verify';
      return;
    }

    if (typeof file !== 'string' || !file) {
      this.clear();
      return;
    }

    if (call.name === READ_FILE_TOOL_NAME) {
      this.writes = [];
      const key = fingerprint(
        JSON.stringify([
          file,
          call.args?.['start_line'],
          call.args?.['end_line'],
        ]),
      );
      const digest = fingerprint(output);
      // Count unchanged results, not just requests. A new range, a new file
      // or a change on disk is progress, even when reads are out of order.
      this.repeatedReads =
        this.reads.get(key) === digest ? this.repeatedReads + 1 : 0;
      this.reads.delete(key);
      this.reads.set(key, digest);
      if (this.reads.size > READ_WINDOW)
        this.reads.delete(this.reads.keys().next().value!);
      if (this.repeatedReads >= UNCHANGED_READS) return 'read';
      return;
    }

    const content = call.args?.['content'];
    if (
      call.name !== WRITE_FILE_TOOL_NAME ||
      typeof content !== 'string' ||
      call.args?.['modified_by_user']
    ) {
      this.clear();
      return;
    }
    this.reads.clear();
    this.repeatedReads = 0;
    // A completed write is a real change: restart any shell streak.
    this.lastShellCommand = undefined;
    this.failingShellRuns = 0;
    const target = fingerprint(file);
    const digest = writeFingerprint(file, content);
    this.writes.push({ target, digest });
    if (this.writes.length > WRITE_WINDOW) this.writes.shift();
    // Allow an alternating companion file, but don't interrupt a batch
    // refactor or treat successive substantive changes as a loop.
    if (
      new Set(this.writes.map((entry) => entry.target)).size <= 2 &&
      this.writes.filter(
        (entry) => entry.target === target && entry.digest === digest,
      ).length >= SIMILAR_WRITES
    )
      return 'write';
    return;
  }

  private clear(): void {
    this.reads.clear();
    this.repeatedReads = 0;
    this.writes = [];
    this.lastShellCommand = undefined;
    this.failingShellRuns = 0;
  }
}
