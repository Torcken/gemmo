/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it, vi } from 'vitest';
import { parseNdjsonStream } from './ndjson.js';
import { OllamaErrorKind } from './errors.js';

const enc = new TextEncoder();

async function* chunks(...parts: Array<string | Uint8Array>) {
  for (const p of parts) yield typeof p === 'string' ? enc.encode(p) : p;
}

async function collect(gen: AsyncIterable<unknown>): Promise<unknown[]> {
  const out: unknown[] = [];
  for await (const v of gen) out.push(v);
  return out;
}

describe('parseNdjsonStream', () => {
  it.each([
    ['{"text":"oversized-secret-canary"}\n'],
    ['{"text":"oversized-', 'secret-canary"}\n'],
    ['{"text":"oversized-secret-canary"}'],
    [' '.repeat(21) + '\n'],
    ['{"ok":1}\n' + '{"text":"oversized-secret-canary"}\n{"ok":2}\n'],
  ])(
    'enforces the cap before parsing a complete or partial line: %j',
    async (...parts) => {
      await expect(
        collect(parseNdjsonStream(chunks(...parts), 20)),
      ).rejects.toMatchObject({ kind: OllamaErrorKind.INVALID_RESPONSE });
    },
  );

  it('accepts lines exactly at the limit and resets the count for the next line', async () => {
    const line = '{"x":1}';
    expect(
      await collect(parseNdjsonStream(chunks(line, '\n', line), line.length)),
    ).toEqual([{ x: 1 }, { x: 1 }]);
  });

  it('counts UTF-16 code units through split UTF-8 bytes and decoder flushing', async () => {
    const line = '"🐐"';
    const bytes = enc.encode(line);
    expect(
      await collect(
        parseNdjsonStream(
          chunks(...Array.from(bytes, (b) => Uint8Array.of(b))),
          line.length,
        ),
      ),
    ).toEqual(['🐐']);
    // The final dangling UTF-8 sequence adds a replacement character at EOF.
    await expect(
      collect(
        parseNdjsonStream(
          chunks(enc.encode(' '.repeat(4)), Uint8Array.of(0xc3)),
          4,
        ),
      ),
    ).rejects.toMatchObject({ kind: OllamaErrorKind.INVALID_RESPONSE });
  });

  it('scans only newly decoded text for a long fragmented line', async () => {
    const line = JSON.stringify({ text: 'a'.repeat(4096) });
    const original = String.prototype.indexOf;
    let scanned = 0;
    const scan = vi
      .spyOn(String.prototype, 'indexOf')
      .mockImplementation(function (this: string, search, position) {
        if (search === '\n') scanned += this.length - (position ?? 0);
        return original.call(this, search, position);
      });
    let result;
    try {
      const bytes = Array.from(enc.encode(line), (byte) => Uint8Array.of(byte));
      result = await collect(parseNdjsonStream(chunks(...bytes, '\n')));
    } finally {
      scan.mockRestore();
    }
    expect(result).toEqual([{ text: 'a'.repeat(4096) }]);
    expect(scanned).toBeLessThanOrEqual(line.length + 1);
  });

  it('stops consuming the source after an oversized complete frame', async () => {
    let closed = false;
    let readLater = false;
    async function* source() {
      try {
        yield enc.encode('{"secret":"' + 'x'.repeat(40) + '"}\n');
        readLater = true;
        yield enc.encode('{"later":1}\n');
      } finally {
        closed = true;
      }
    }
    await expect(
      collect(parseNdjsonStream(source(), 20)),
    ).rejects.toMatchObject({
      kind: OllamaErrorKind.INVALID_RESPONSE,
      retryable: false,
    });
    expect(closed).toBe(true);
    expect(readLater).toBe(false);
  });

  it('parses several objects arriving in one chunk', async () => {
    expect(
      await collect(parseNdjsonStream(chunks('{"a":1}\n{"a":2}\n'))),
    ).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it('reassembles a line split across chunks', async () => {
    expect(
      await collect(
        parseNdjsonStream(chunks('{"message":{"con', 'tent":"hi"}}\n')),
      ),
    ).toEqual([{ message: { content: 'hi' } }]);
  });

  // Regression guard: naive per-chunk decoding turns split code points into
  // U+FFFD and corrupts non-ASCII model output.
  it('handles a multi-byte UTF-8 code point split across chunks', async () => {
    const bytes = enc.encode('{"t":"é🐐"}\n');
    const out = await collect(
      parseNdjsonStream(
        chunks(bytes.slice(0, 7), bytes.slice(7, 9), bytes.slice(9)),
      ),
    );
    expect(out).toEqual([{ t: 'é🐐' }]);
  });

  it('parses a final line with no trailing newline', async () => {
    expect(await collect(parseNdjsonStream(chunks('{"done":true}')))).toEqual([
      { done: true },
    ]);
  });

  it('skips blank keep-alive lines and CRLF endings', async () => {
    expect(
      await collect(parseNdjsonStream(chunks('\n{"a":1}\r\n\n', '{"a":2}\n'))),
    ).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it('fails loudly on a malformed frame instead of skipping it', async () => {
    await expect(
      collect(parseNdjsonStream(chunks('{"a":1}\n{not json}\n'))),
    ).rejects.toMatchObject({ kind: OllamaErrorKind.INVALID_RESPONSE });
  });

  // Threat: a hostile or broken endpoint streaming an endless line to exhaust memory.
  it('bounds memory for a line without newline', async () => {
    await expect(
      collect(parseNdjsonStream(chunks('{"a":"', 'x'.repeat(200)), 100)),
    ).rejects.toMatchObject({ kind: OllamaErrorKind.INVALID_RESPONSE });
  });

  it('accepts a web ReadableStream', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode('{"x":1}\n'));
        c.close();
      },
    });
    expect(await collect(parseNdjsonStream(stream))).toEqual([{ x: 1 }]);
  });
});
