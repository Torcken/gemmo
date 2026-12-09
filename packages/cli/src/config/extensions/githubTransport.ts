/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Shared GitHub credential boundaries and connection-time public DNS validation. */
import type { LookupFunction } from 'node:net';
import { safeLookup } from '@gemmo/core';

/** Reads the optional GitHub credential; an empty environment value is unset. */
export function getGitHubToken(): string | undefined {
  return process.env['GITHUB_TOKEN'] || undefined;
}

/** Returns the optional GitHub token only for the two trusted HTTPS origins. */
export function githubAuthorization(destination: URL): string | undefined {
  if (
    destination.protocol !== 'https:' ||
    destination.port ||
    destination.username ||
    destination.password ||
    !['github.com', 'api.github.com'].includes(destination.hostname)
  )
    return undefined;
  const token = getGitHubToken();
  return token ? `token ${token}` : undefined;
}

/**
 * Validates the address actually used by the socket, not just the earlier DNS
 * result. Node also allows string families; safeLookup takes numeric families.
 */
export const lookupPublicAddress: LookupFunction = (
  hostname,
  options,
  callback,
) =>
  safeLookup(
    hostname,
    {
      all: options.all,
      family: typeof options.family === 'number' ? options.family : undefined,
    },
    callback,
  );
