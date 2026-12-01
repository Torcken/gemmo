/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview ZIP extraction that refuses symbolic links and escaping
 * paths before anything is written.
 *
 * Archives from extension and skill installs are untrusted. Check the whole
 * central directory before writing, then stream regular files with exclusive
 * creation and reject symlinks in destination directories. This replaces
 * extract-zip, whose symlink traversal advisories have no patched release.
 */

import * as path from 'node:path';
import { createWriteStream, promises as fs } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import yauzl from 'yauzl';

/** Unix file-type bits in the upper 16 bits of `externalFileAttributes`. */
const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;

/**
 * Returns why an entry is refused, or undefined when it is safe.
 *
 * @param fileName Entry name as stored in the archive.
 * @param externalFileAttributes Raw attributes; Unix mode is the upper half.
 */
export function unsafeZipEntryReason(
  fileName: string,
  externalFileAttributes: number,
): string | undefined {
  if (((externalFileAttributes >>> 16) & S_IFMT) === S_IFLNK) {
    return 'is a symbolic link';
  }
  const normalized = fileName.replace(/\\/g, '/');
  if (
    normalized.startsWith('/') ||
    normalized.includes(':') ||
    path.posix.normalize(normalized).split('/').includes('..')
  ) {
    return 'points outside the extraction directory';
  }
  return undefined;
}

/** Reads every entry of the central directory without extracting. */
function listEntries(
  zipPath: string,
): Promise<{ zip: yauzl.ZipFile; entries: yauzl.Entry[] }> {
  return new Promise((resolve, reject) => {
    yauzl.open(
      zipPath,
      { lazyEntries: true, autoClose: false },
      (openErr, zip) => {
        if (openErr || !zip) {
          reject(openErr ?? new Error(`Cannot open ${zipPath}`));
          return;
        }
        const entries: yauzl.Entry[] = [];
        zip.on('entry', (entry: yauzl.Entry) => {
          entries.push(entry);
          zip.readEntry();
        });
        zip.on('end', () => {
          resolve({ zip, entries });
        });
        zip.on('error', (error: Error) => {
          zip.close();
          reject(error);
        });
        zip.readEntry();
      },
    );
  });
}

/** Creates each directory without following existing links or junctions. */
async function ensureDirectory(root: string, relative: string): Promise<void> {
  let current = root;
  for (const part of relative.split('/').filter((p) => p && p !== '.')) {
    current = path.join(current, part);
    try {
      await fs.mkdir(current);
    } catch (error) {
      if (
        !(error instanceof Error && 'code' in error && error.code === 'EEXIST')
      ) {
        throw error;
      }
    }
    if (!(await fs.lstat(current)).isDirectory()) {
      throw new Error(
        `Refusing to extract through a non-directory: ${current}`,
      );
    }
  }
}

/**
 * Extracts `zipPath` into `dir` (absolute) after checking every entry.
 * Throws before writing when any archive entry is a symbolic link or escapes
 * `dir`. Existing files are never overwritten. A later I/O failure can leave
 * partial output; callers extract into disposable staging directories.
 */
export async function extractZipSafely(
  zipPath: string,
  dir: string,
): Promise<void> {
  // Keep the same archive handle for validation and extraction.
  const { zip, entries } = await listEntries(zipPath);
  try {
    for (const entry of entries) {
      const reason = unsafeZipEntryReason(
        entry.fileName,
        entry.externalFileAttributes,
      );
      if (reason) {
        throw new Error(
          `Refusing to extract ${path.basename(zipPath)}: entry "${entry.fileName}" ${reason}.`,
        );
      }
    }
    await fs.mkdir(dir, { recursive: true });
    if (!(await fs.lstat(dir)).isDirectory()) {
      throw new Error(`Refusing to extract into a non-directory: ${dir}`);
    }
    const root = await fs.realpath(dir);
    for (const entry of entries) {
      const name = path.posix.normalize(entry.fileName.replace(/\\/g, '/'));
      if (name.endsWith('/')) {
        await ensureDirectory(root, name);
        continue;
      }
      await ensureDirectory(root, path.posix.dirname(name));
      const input = await new Promise<Readable>((resolve, reject) => {
        zip.openReadStream(entry, (error, stream) => {
          if (error) reject(error);
          else resolve(stream);
        });
      });
      // Exclusive creation refuses existing files, including symlinks and hard
      // links. Only executable bits survive; special permission bits do not.
      const mode =
        (entry.externalFileAttributes >>> 16) & 0o111 ? 0o755 : 0o644;
      await pipeline(
        input,
        createWriteStream(path.join(root, name), { flags: 'wx', mode }),
      );
    }
  } finally {
    zip.close();
  }
}
