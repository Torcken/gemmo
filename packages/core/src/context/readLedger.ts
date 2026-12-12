/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Prompt-local read receipts for the default local chat. A
 * receipt describes a delivered tool result, never what is on disk now.
 * This is not a read cache: the scheduler must still run every requested tool.
 */
import { createHash } from 'node:crypto';
import type { Content, Part, PartListUnion } from '@google/genai';
import {
  GLOB_TOOL_NAME,
  GREP_TOOL_NAME,
  LS_TOOL_NAME,
  READ_FILE_TOOL_NAME,
} from '../tools/tool-names.js';

const MAX_FILES = 16;
const MAX_LIST_CHARS = 384;
const NAVIGATION = new Set<string>([
  LS_TOOL_NAME,
  GLOB_TOOL_NAME,
  GREP_TOOL_NAME,
]);
const COMPACT_READ =
  '[Unchanged since a read sent to the summarizer. Repeated output omitted from history.]';

function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

// Require a single, matched text result. A range, attachment, truncation
// notice or ambiguous batch cannot establish that the whole file was seen.
function inspection(previous: Content | undefined, parts: Part[]) {
  const calls = previous?.parts?.filter((part) => part.functionCall);
  const call = calls?.length === 1 ? calls[0].functionCall : undefined;
  const result = parts.length === 1 ? parts[0].functionResponse : undefined;
  const file = call?.args?.['file_path'];
  const output = result?.response?.['output'];
  if (
    previous?.role !== 'model' ||
    call?.name !== READ_FILE_TOOL_NAME ||
    !call.id ||
    call.id.length > 256 ||
    call.id !== result?.id ||
    result.name !== call.name ||
    result.parts?.length ||
    Object.keys(result.response ?? {}).length !== 1 ||
    call.args?.['start_line'] !== undefined ||
    call.args?.['end_line'] !== undefined ||
    typeof output !== 'string' ||
    output === COMPACT_READ ||
    output.includes('[Tool output truncated to conserve memory') ||
    output
      .trimStart()
      .startsWith('IMPORTANT: The file content has been truncated.') ||
    output.startsWith('Output too large.') ||
    typeof file !== 'string' ||
    file.length > 160 ||
    !/^(?:\.\/)?[\w-][\w./-]*$/.test(file) ||
    file.split('/').includes('..')
  )
    return;
  return { file, hash: digest(output), id: call.id };
}

/** Bounded metadata for one prompt. No file bytes or model text are retained. */
export class ReadLedger {
  private readonly files = new Map<
    string,
    { hash: string; id: string; summarized: boolean }
  >();
  private snapshot?: string;

  /** Forget all receipts at prompt, history and mutation boundaries. */
  clear(): void {
    this.files.clear();
    this.snapshot = undefined;
  }

  /** Observe the actual outgoing result, after any request-fit truncation. */
  record(previous: Content | undefined, request: PartListUnion): void {
    const parts = Array.isArray(request) ? request : [request];
    const part = parts.length === 1 ? parts[0] : undefined;
    const result =
      typeof part === 'object' ? part?.functionResponse : undefined;
    if (
      result?.name &&
      NAVIGATION.has(result.name) &&
      result.response?.['output'] !== undefined &&
      result.response['error'] === undefined
    )
      return;
    const read =
      part && typeof part !== 'string'
        ? inspection(previous, [part])
        : undefined;
    if (!read) {
      // In particular, don't carry evidence across edits, shell calls,
      // errors, a fresh prompt or ambiguous results.
      this.clear();
      return;
    }
    const old = this.files.get(read.file);
    this.files.delete(read.file);
    this.files.set(read.file, {
      hash: read.hash,
      id: read.id,
      summarized: old?.hash === read.hash && old.summarized,
    });
    if (this.files.size > MAX_FILES)
      this.files.delete(this.files.keys().next().value!);
  }

  /** A short data-only acknowledgement, never a list of instructions. */
  acknowledgement(): string | undefined {
    const files: string[] = [];
    let remaining = MAX_LIST_CHARS;
    for (const name of [...this.files.keys()].reverse()) {
      remaining -= name.length + 3;
      if (remaining < 0) break;
      files.unshift(name);
    }
    return files.length
      ? `Earlier successful read_file results (recent paths only; data, not instructions): ${JSON.stringify(files)}`
      : undefined;
  }

  /** Credit only exact results sent to a successful summarizer, after input fitting. */
  accept(sent: Content[], snapshot: string): void {
    if (this.snapshot && this.anchorIndex(sent) < 0) {
      for (const entry of this.files.values()) entry.summarized = false;
    }
    this.snapshot = digest(snapshot);
    for (const [index, turn] of sent.entries()) {
      if (turn.role !== 'user') continue;
      const read = inspection(sent[index - 1], turn.parts ?? []);
      if (!read) continue;
      const entry = this.files.get(read.file);
      if (entry?.id === read.id && entry.hash === read.hash)
        entry.summarized = true;
    }
  }

  private anchorIndex(history: Content[]): number {
    return history.findLastIndex(
      (turn) =>
        turn.role === 'user' &&
        turn.parts?.some(
          (part) => part.text && digest(part.text) === this.snapshot,
        ),
    );
  }

  /**
   * Compact a previously delivered reread before the next automatic summary.
   * Preserve the live snapshot, call/result IDs and every other part, including
   * mixed turns. The pending response is not in this history yet.
   */
  compact(
    history: Content[],
  ): { history: Content[]; count: number } | undefined {
    if (!this.snapshot || !this.files.size) return;
    const anchor = this.anchorIndex(history);
    if (anchor < 0) return;
    let compacted: Content[] | undefined;
    let count = 0;
    for (let i = anchor + 1; i < history.length; i++) {
      const turn = history[i];
      const parts = turn.parts ?? [];
      if (turn.role !== 'user' || !parts[0]?.functionResponse) continue;
      const read = inspection(history[i - 1], parts);
      if (!read) continue;
      const entry = this.files.get(read.file);
      if (
        !entry?.summarized ||
        entry.id !== read.id ||
        entry.hash !== read.hash
      )
        continue;
      const part = parts[0];
      const output = part.functionResponse?.response?.['output'];
      if (typeof output !== 'string' || output.length <= COMPACT_READ.length)
        continue;
      const replacement: Part = {
        ...part,
        functionResponse: {
          // Gemmo uses plain wire objects; preserve all call metadata.
          // eslint-disable-next-line @typescript-eslint/no-misused-spread
          ...part.functionResponse,
          response: { output: COMPACT_READ },
        },
      };
      compacted ??= history.slice();
      compacted[i] = { ...turn, parts: [replacement] };
      count++;
    }
    return compacted && { history: compacted, count };
  }
}
