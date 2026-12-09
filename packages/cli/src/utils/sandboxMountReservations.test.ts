/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Private reservation-ledger integrity and atomic failure recovery. */
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Storage } from '@gemmo/core';
import { beginMountReservations } from './sandboxMountReservations.js';

let root: string;
let file: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'gemmo-reservation-ledger-'));
  vi.spyOn(Storage, 'getGlobalRuntimeDir').mockReturnValue(root);
  file = path.join(root, 'sandbox-mounts/reservations.json');
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

it('stores leases privately and releases its lock after cleanup', () => {
  fs.chmodSync(root, 0o755);
  const cleanup = beginMountReservations().commit();
  if (process.platform !== 'win32') {
    expect(fs.statSync(root).mode & 0o777).toBe(0o700);
    expect(fs.statSync(path.dirname(file)).mode & 0o777).toBe(0o700);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  }
  cleanup();
  expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({
    leases: {},
    records: [],
  });
  expect(fs.readdirSync(path.dirname(file))).toEqual(['reservations.json']);
});

it.each([
  '{broken',
  '{"leases":[],"records":[]}',
  '{"leases":{},"records":[{"file":false}]}',
])('preserves a malformed ledger without overwriting it: %s', (content) => {
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, content);
  expect(() => beginMountReservations()).toThrow();
  expect(fs.readFileSync(file, 'utf8')).toBe(content);
  expect(fs.readdirSync(path.dirname(file))).toEqual(['reservations.json']);
});

it.skipIf(process.platform === 'win32')(
  'refuses a linked ledger without touching its target',
  () => {
    const target = path.join(root, 'keep');
    fs.writeFileSync(target, 'private canary');
    fs.mkdirSync(path.dirname(file));
    fs.symlinkSync(target, file);
    expect(() => beginMountReservations()).toThrow(/Invalid.*file/);
    expect(fs.readFileSync(target, 'utf8')).toBe('private canary');
  },
);

it('preserves the last ledger and removes partial staging after a failed rename', () => {
  beginMountReservations().commit()();
  const original = fs.readFileSync(file, 'utf8');
  const tx = beginMountReservations();
  vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => {
    throw new Error('test rename failure');
  });
  try {
    expect(() => tx.commit()).toThrow('test rename failure');
  } finally {
    tx.rollback();
  }
  expect(fs.readFileSync(file, 'utf8')).toBe(original);
  expect(fs.readdirSync(path.dirname(file))).toEqual(['reservations.json']);
});
