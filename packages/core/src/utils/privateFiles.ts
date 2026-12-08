/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Private runtime storage with legacy-mode repair and atomic replacement. */
import {
  promises as fs,
  mkdirSync,
  lstatSync,
  chmodSync,
  writeFileSync,
  renameSync,
  unlinkSync,
} from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isNodeError } from './errors.js';

/** Synchronous counterpart for storage setup and synchronous transcript writes. */
export function ensurePrivateDirectorySync(directory: string): void {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = lstatSync(directory);
  if (!stat.isDirectory() || (process.getuid && stat.uid !== process.getuid()))
    throw new Error(
      'Runtime state directory must be owned by the current user.',
    );
  chmodSync(directory, 0o700);
}

/** Creates or tightens an owner-controlled state directory, refusing symlinks. */
export async function ensurePrivateDirectory(directory: string): Promise<void> {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory() || (process.getuid && stat.uid !== process.getuid()))
    throw new Error(
      'Runtime state directory must be owned by the current user.',
    );
  await fs.chmod(directory, 0o700);
}

/** Tightens legacy files before reading; links cannot redirect state access. */
export async function restrictPrivateFile(file: string): Promise<void> {
  try {
    const stat = await fs.lstat(file);
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      (process.getuid && stat.uid !== process.getuid())
    )
      throw new Error(
        'Runtime state file must be a regular owner-controlled file.',
      );
    await fs.chmod(file, 0o600);
  } catch (error) {
    if (!isNodeError(error) || error.code !== 'ENOENT') throw error;
  }
}

/** Synchronous legacy-file repair for transcript and debug writers. */
export function restrictPrivateFileSync(file: string): void {
  try {
    const stat = lstatSync(file);
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      (process.getuid && stat.uid !== process.getuid())
    )
      throw new Error(
        'Runtime state file must be a regular owner-controlled file.',
      );
    chmodSync(file, 0o600);
  } catch (error) {
    if (!isNodeError(error) || error.code !== 'ENOENT') throw error;
  }
}

/** Synchronous atomic replacement for synchronous state writers. */
export function writePrivateFileSync(file: string, content: string): void {
  ensurePrivateDirectorySync(path.dirname(file));
  restrictPrivateFileSync(file);
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, content, {
      encoding: 'utf8',
      mode: 0o600,
      flag: 'wx',
    });
    renameSync(temporary, file);
  } finally {
    try {
      unlinkSync(temporary);
    } catch {
      /* Already renamed, or cleanup failed. */
    }
  }
}

/** Replaces state atomically using a private, exclusively created sibling file. */
export async function writePrivateFile(
  file: string,
  content: string | Uint8Array,
): Promise<void> {
  await ensurePrivateDirectory(path.dirname(file));
  await restrictPrivateFile(file);
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, content, {
      encoding: 'utf8',
      mode: 0o600,
      flag: 'wx',
    });
    await fs.rename(temporary, file);
  } finally {
    // A failed rename leaves the previous complete file intact.
    await fs.unlink(temporary).catch(() => {});
  }
}
