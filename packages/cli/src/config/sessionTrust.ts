/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Capture launch trust before settings without an inheritable environment grant. */
import { hasSessionTrust, setSessionTrustRoot } from '@gemmo/core';
import { requestedSessionTrust } from '../gemmo/argAliases.js';

/** Capture owner input once, before settings and dotenv; never persist trust. */
export function initializeSessionTrust(
  args: readonly string[],
  cwd = process.cwd(),
): void {
  const legacy = process.env['GEMINI_CLI_TRUST_WORKSPACE'];
  const requested = requestedSessionTrust(args);
  // Keep explicit denials in force, but consume positive legacy grants so ACP
  // sessions and arbitrary child processes cannot inherit a global bypass.
  if (legacy === 'true') delete process.env['GEMINI_CLI_TRUST_WORKSPACE'];
  setSessionTrustRoot((requested ?? legacy === 'true') ? cwd : undefined);
}

/** Forward trust only to intentional CLI/sandbox relaunches in the same cwd. */
export function withSessionTrust(args: readonly string[]): string[] {
  return hasSessionTrust(process.cwd()) ? ['--skip-trust', ...args] : [...args];
}
