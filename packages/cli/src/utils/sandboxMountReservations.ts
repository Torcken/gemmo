/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Cross-process leases keep reserved container bind sources alive until their last session exits. */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { lockSync } from 'proper-lockfile';
import { Storage, ensurePrivateDirectorySync, debugLogger } from '@gemmo/core';

/** Identity and original contents of a newly reserved host control path. */
export interface MountReservation {
  file: string;
  ino: number;
  dev: number;
  content?: string;
  mtimeMs?: number;
  ctimeMs?: number;
}
interface RecordLease extends MountReservation {
  users: string[];
}
interface Ledger {
  leases: Record<string, number>;
  records: RecordLease[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isRecordLease(item: unknown): item is RecordLease {
  if (!isRecord(item)) return false;
  const { file, ino, dev, content, mtimeMs, ctimeMs, users } = item;
  return (
    typeof file === 'string' &&
    typeof ino === 'number' &&
    typeof dev === 'number' &&
    (content === undefined || typeof content === 'string') &&
    (mtimeMs === undefined || typeof mtimeMs === 'number') &&
    (ctimeMs === undefined || typeof ctimeMs === 'number') &&
    Array.isArray(users) &&
    users.every((user: unknown) => typeof user === 'string')
  );
}
function isLedger(value: unknown): value is Ledger {
  return (
    isRecord(value) &&
    isRecord(value['leases']) &&
    Object.values(value['leases']).every(
      (pid) => typeof pid === 'number' && Number.isInteger(pid) && pid > 0,
    ) &&
    Array.isArray(value['records']) &&
    value['records'].every(isRecordLease)
  );
}
function releaseUnused(ledger: Ledger): void {
  for (const saved of [...ledger.records].reverse()) {
    saved.users = saved.users.filter(
      (user) => ledger.leases[user] !== undefined,
    );
    if (saved.users.length) continue;
    try {
      const current = fs.lstatSync(saved.file);
      if (
        current.ino !== saved.ino ||
        current.dev !== saved.dev ||
        current.isSymbolicLink()
      )
        continue;
      if (saved.content === undefined) fs.rmdirSync(saved.file);
      else if (
        current.isFile() &&
        current.nlink === 1 &&
        current.mtimeMs === saved.mtimeMs &&
        current.ctimeMs === saved.ctimeMs &&
        fs.readFileSync(saved.file, 'utf8') === saved.content
      )
        fs.unlinkSync(saved.file);
    } catch {
      /* Changed, nonempty or missing paths belong to their current owner. */
    }
  }
  ledger.records = ledger.records.filter((record) => record.users.length > 0);
}

/** A preparation transaction; commit releases the lock and returns session cleanup. */
export interface MountReservationTransaction {
  directory: string;
  claim(file: string): void;
  remember(reservation: MountReservation): void;
  commit(): () => void;
  rollback(): void;
}

/**
 * Serializes preparation/cleanup, not container lifetimes. Leases are private
 * runtime state; dead parent processes are pruned on the next preparation.
 * A short bounded synchronous lock wait matches the synchronous mount planner.
 */
export function beginMountReservations(): MountReservationTransaction {
  const runtime = Storage.getGlobalRuntimeDir();
  ensurePrivateDirectorySync(runtime);
  const directory = path.join(runtime, 'sandbox-mounts');
  ensurePrivateDirectorySync(directory);
  const file = path.join(directory, 'reservations.json');
  const acquire = () => {
    const until = Date.now() + 2000;
    while (true) {
      try {
        return lockSync(file, { realpath: false });
      } catch (error) {
        if (
          !(
            error instanceof Error &&
            'code' in error &&
            error.code === 'ELOCKED'
          ) ||
          Date.now() >= until
        )
          throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      }
    }
  };
  const read = (): Ledger => {
    try {
      const current = fs.lstatSync(file);
      if (
        !current.isFile() ||
        current.nlink !== 1 ||
        (process.getuid && current.uid !== process.getuid()) ||
        current.size > 2 * 1024 * 1024
      )
        throw new Error('Invalid sandbox mount reservation file.');
      fs.chmodSync(file, 0o600);
      const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!isLedger(parsed))
        throw new Error('Invalid sandbox mount reservation data.');
      return parsed;
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
        return { leases: {}, records: [] };
      throw error;
    }
  };
  const write = (ledger: Ledger) => {
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temporary, JSON.stringify(ledger), {
        flag: 'wx',
        mode: 0o600,
      });
      fs.renameSync(temporary, file);
    } finally {
      try {
        fs.unlinkSync(temporary);
      } catch {
        /* Already renamed. */
      }
    }
  };
  const unlock = acquire();
  let released = false;
  const rollback = () => {
    if (!released) {
      released = true;
      unlock();
    }
  };
  try {
    const ledger = read();
    for (const [lease, pid] of Object.entries(ledger.leases)) {
      try {
        process.kill(pid, 0);
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ESRCH')
          delete ledger.leases[lease];
      }
    }
    releaseUnused(ledger);
    const id = randomUUID();
    ledger.leases[id] = process.pid;
    return {
      directory,
      claim(target) {
        let current: fs.Stats;
        try {
          current = fs.lstatSync(target);
        } catch {
          return;
        }
        const record = ledger.records.find(
          (entry) =>
            entry.file === target &&
            entry.ino === current.ino &&
            entry.dev === current.dev,
        );
        if (record && !record.users.includes(id)) record.users.push(id);
      },
      remember(reservation) {
        ledger.records.push({ ...reservation, users: [id] });
      },
      rollback,
      commit() {
        write(ledger);
        rollback();
        let cleaned = false;
        return () => {
          if (cleaned) return;
          // A busy/failed runtime store must not interrupt the remaining exit
          // cleanup. Leave a lease for the next process to prune instead.
          try {
            const release = acquire();
            try {
              const current = read();
              delete current.leases[id];
              releaseUnused(current);
              write(current);
              cleaned = true;
            } finally {
              release();
            }
          } catch (error) {
            debugLogger.warn(
              'Could not release sandbox mount reservations:',
              error,
            );
          }
        };
      },
    };
  } catch (error) {
    rollback();
    throw error;
  }
}
