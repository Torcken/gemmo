/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Exercises real tar archives through the extension extraction path. */
import { afterEach, beforeEach, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { gzipSync } from 'node:zlib';
import { Header, type HeaderData } from 'tar';
import { extractFile } from './github.js';

let work: string;
beforeEach(async () => {
  work = await fs.mkdtemp(path.join(os.tmpdir(), 'gemmo-extension-tar-'));
});
afterEach(async () => {
  await fs.rm(work, { recursive: true, force: true });
});

function entry(data: HeaderData, content = ''): Buffer {
  const body = Buffer.from(content);
  const header = Buffer.alloc(512);
  new Header({ mode: 0o644, ...data, size: body.length }).encode(header);
  return Buffer.concat([
    header,
    body,
    Buffer.alloc((512 - (body.length % 512)) % 512),
  ]);
}

async function extract(entries: Buffer[]): Promise<string> {
  const archive = path.join(work, 'extension.tar.gz');
  await fs.writeFile(
    archive,
    gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)])),
  );
  const destination = path.join(work, 'destination');
  await fs.mkdir(destination);
  await extractFile(archive, destination);
  return destination;
}

it('extracts an ordinary extension archive with tar 8', async () => {
  const destination = await extract([
    entry({ path: 'gemmo-extension.json', type: 'File' }, '{"name":"test"}'),
  ]);
  expect(
    await fs.readFile(path.join(destination, 'gemmo-extension.json'), 'utf8'),
  ).toBe('{"name":"test"}');
});

// Regression for tar link-containment advisories: neither the link nor a later
// file through it may write outside the disposable extraction directory.
it.each(['../outside', '..\\outside', 'pivot/../outside'])(
  'contains an archive symlink targeting %s',
  async (linkpath) => {
    const outside = path.join(work, 'outside');
    await fs.mkdir(outside);
    await fs.writeFile(path.join(outside, 'secret.txt'), 'original');
    await extract([
      entry({ path: 'pivot', type: 'SymbolicLink', linkpath: '.' }),
      entry({ path: 'escape', type: 'SymbolicLink', linkpath }),
      entry({ path: 'escape/secret.txt', type: 'File' }, 'overwritten'),
    ]);
    expect(await fs.readFile(path.join(outside, 'secret.txt'), 'utf8')).toBe(
      'original',
    );
  },
);
