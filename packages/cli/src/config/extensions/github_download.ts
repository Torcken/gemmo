/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Validated archive downloads with scoped credentials, bounded transfers and atomic publication. */
import * as https from 'node:https';
import type { IncomingMessage } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { isAllowed, validateUrlDestination } from '@gemmo/core';
import { githubAuthorization, lookupPublicAddress } from './githubTransport.js';

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const IDLE_TIMEOUT_MS = 30_000;
const TOTAL_TIMEOUT_MS = 5 * 60_000;

/** Optional headers for the initial origin; custom headers never cross origins. */
export interface DownloadOptions {
  headers?: Record<string, string>;
}

async function validateDestination(url: string): Promise<URL> {
  let destination: URL;
  try {
    destination = new URL(url);
  } catch {
    throw new Error('Invalid extension download URL.');
  }
  if (
    destination.protocol !== 'https:' ||
    destination.username ||
    destination.password ||
    !isAllowed(destination.hostname) ||
    !(await validateUrlDestination(destination.href))
  )
    throw new Error(
      'Extension downloads require an approved public HTTPS destination.',
    );
  return destination;
}

function request(
  destination: URL,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      destination.href,
      {
        headers,
        lookup: lookupPublicAddress,
        timeout: IDLE_TIMEOUT_MS,
        signal,
      },
      (response) => {
        // Staging setup is asynchronous. Keep early stream errors handled until
        // pipeline attaches its own listeners; pipeline also checks stored errors.
        response.on('error', () => {});
        resolve(response);
      },
    );
    req.on('error', reject);
    req.on('timeout', () =>
      req.destroy(new Error('Extension download idle timeout.')),
    );
  });
}

/**
 * Downloads only from approved public HTTPS hosts, checking each redirect and
 * connection-time DNS. A 30-second idle timeout and five-minute total deadline
 * bound the chain. Only complete archives atomically replace the destination;
 * errors leave an existing destination intact and remove private staging.
 */
export async function downloadFile(
  url: string,
  dest: string,
  options?: DownloadOptions,
  redirectCount = 0,
): Promise<void> {
  const controller = new AbortController();
  const deadline = setTimeout(
    () => controller.abort(new Error('Extension download deadline exceeded.')),
    TOTAL_TIMEOUT_MS,
  );
  const { signal } = controller;
  let response: IncomingMessage | undefined;
  let staging: string | undefined;
  // The race also bounds asynchronous destination validation before https.get.
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), {
      once: true,
    });
  });
  try {
    let destination = await Promise.race([validateDestination(url), aborted]);
    let customHeaders = options?.headers;
    for (let count = redirectCount; ; count++) {
      signal.throwIfAborted();
      const headers: Record<string, string> = {
        'User-Agent': 'gemmo',
        Accept: 'application/octet-stream',
        ...customHeaders,
      };
      const authorization = githubAuthorization(destination);
      if (authorization) headers['Authorization'] = authorization;
      response = await request(destination, headers, signal);
      if (!REDIRECTS.has(response.statusCode ?? 0)) break;
      const location = response.headers.location;
      response.destroy(); // Never leave an unread redirect body/socket behind.
      if (count >= 10) throw new Error('Too many redirects');
      if (!location)
        throw new Error('Redirect response missing Location header');
      let next: string;
      try {
        next = new URL(location, destination).href;
      } catch {
        throw new Error('Invalid extension download redirect.');
      }
      const target = await Promise.race([validateDestination(next), aborted]);
      // An approved download host is not entitled to caller-supplied secrets.
      // Drop all custom headers at the first origin change, even on a return hop.
      if (target.origin !== destination.origin) customHeaders = undefined;
      destination = target;
    }
    if (response.statusCode !== 200)
      throw new Error(`Request failed with status code ${response.statusCode}`);
    signal.throwIfAborted();
    staging = await fs.promises.mkdtemp(
      path.join(path.dirname(dest), '.gemmo-download-'),
    );
    await fs.promises.chmod(staging, 0o700);
    const partial = path.join(staging, 'archive');
    await pipeline(
      response,
      fs.createWriteStream(partial, { flags: 'wx', mode: 0o600 }),
      { signal },
    );
    if (!response.complete)
      throw new Error('Extension download ended prematurely.');
    signal.throwIfAborted();
    await fs.promises.chmod(partial, 0o600);
    await fs.promises.rename(partial, dest);
  } finally {
    clearTimeout(deadline);
    response?.destroy();
    if (staging)
      await fs.promises.rm(staging, { recursive: true, force: true });
  }
}
