/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Incremental newline-delimited JSON (NDJSON) decoder for
 * Ollama streaming responses.
 *
 * Ollama streams `/api/chat` and `/api/pull` as one JSON object per line.
 * The HTTP body, however, arrives in arbitrary byte chunks, so a chunk may:
 *   - contain several complete lines,
 *   - end in the middle of a line (or even mid UTF-8 code point),
 *   - contain only a fragment of one very long line.
 *
 * State machine (per call to {@link parseNdjsonStream}):
 *   Each chunk is scanned once for newlines. Bounded line fragments are joined
 *   only when a line completes, avoiding rescanning/copying an ever-growing
 *   prefix. A non-blank remainder at EOF is parsed as a final line.
 *
 * Invariants:
 *   - Every emitted value is the result of `JSON.parse` on exactly one line.
 *   - No line is ever emitted twice or partially.
 *   - Retained line text is bounded by `maxLineChars` (UTF-16 code units),
 *     including complete, blank and unterminated lines. Parsing work is linear
 *     in decoded input size; no prior chunk prefix is scanned again.
 */

import { OllamaError, OllamaErrorKind } from './errors.js';

/** Default cap on a single NDJSON line: 16 × 1024 × 1024 UTF-16 code units. */
export const DEFAULT_MAX_NDJSON_LINE_CHARS = 16 * 1024 * 1024;

/**
 * Decodes a byte stream into parsed JSON values, one per line.
 *
 * @param body The response body stream.
 * @param maxLineChars Upper bound for a buffered line, in UTF-16 code units.
 * @yields Each parsed line as `unknown`: callers must validate the shape,
 *   because the stream comes from outside the process.
 * @throws {OllamaError} `INVALID_RESPONSE` on malformed JSON or an oversized
 *   line. Transport errors from the underlying reader propagate unchanged so
 *   the caller can normalize them with its abort-signal context.
 */
export async function* parseNdjsonStream(
  body: AsyncIterable<Uint8Array> | ReadableStream<Uint8Array>,
  maxLineChars = DEFAULT_MAX_NDJSON_LINE_CHARS,
): AsyncGenerator<unknown, void, undefined> {
  if (!Number.isSafeInteger(maxLineChars) || maxLineChars < 0) {
    throw new RangeError(
      'NDJSON line limit must be a nonnegative safe integer.',
    );
  }
  // Keep incomplete UTF-8 code points in the decoder, not in replacement text.
  const decoder = new TextDecoder('utf-8');
  let fragments: string[] = [];
  let lineChars = 0;

  function* consume(text: string): Generator<unknown> {
    let start = 0;
    for (;;) {
      const newline = text.indexOf('\n', start);
      const end = newline === -1 ? text.length : newline;
      const size = end - start;
      // Check before slicing, joining or parsing, even if a single chunk holds
      // a complete oversized frame. Never echo the daemon's content in errors.
      if (lineChars + size > maxLineChars) {
        throw new OllamaError(
          OllamaErrorKind.INVALID_RESPONSE,
          `Ollama stream line exceeded ${maxLineChars} characters.`,
          // Retrying a deterministic resource bound multiplies the same cost.
          { retryable: false },
        );
      }
      if (size > 0) fragments.push(text.slice(start, end));
      lineChars += size;
      if (newline === -1) return;
      const line = fragments.join('');
      fragments = [];
      lineChars = 0;
      const parsed = parseLine(line);
      if (parsed !== SKIP) yield parsed;
      start = newline + 1;
    }
  }

  for await (const chunk of toAsyncIterable(body)) {
    yield* consume(decoder.decode(chunk, { stream: true }));
  }
  // Flushing can add U+FFFD for a dangling sequence; it must also count toward
  // the cap before a final line is parsed.
  yield* consume(decoder.decode());
  const parsed = parseLine(fragments.join(''));
  if (parsed !== SKIP) yield parsed;
}

/** Sentinel for blank lines (keep-alives / trailing newline). */
const SKIP: unique symbol = Symbol('skip');

function parseLine(line: string): unknown {
  const trimmed = line.trim();
  if (trimmed === '') {
    return SKIP;
  }
  try {
    return JSON.parse(trimmed) as unknown;
  } catch (e) {
    // Do not echo the full line: it may contain model output with user code.
    throw new OllamaError(
      OllamaErrorKind.INVALID_RESPONSE,
      `Ollama returned a malformed stream frame (${trimmed.length} chars).`,
      { cause: e },
    );
  }
}

/**
 * Web `ReadableStream` is async-iterable in Node >= 18, but its TypeScript
 * lib typing is not always; normalize both representations.
 */
function toAsyncIterable(
  body: AsyncIterable<Uint8Array> | ReadableStream<Uint8Array>,
): AsyncIterable<Uint8Array> {
  if (Symbol.asyncIterator in body) {
    return body;
  }
  return readerIterable(body);
}

/** Adapts a web stream without async-iterator support via its reader. */
function readerIterable(
  stream: ReadableStream<Uint8Array>,
): AsyncIterable<Uint8Array> {
  return {
    async *[Symbol.asyncIterator]() {
      const reader = stream.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          if (value) yield value;
        }
      } finally {
        reader.releaseLock();
      }
    },
  };
}
