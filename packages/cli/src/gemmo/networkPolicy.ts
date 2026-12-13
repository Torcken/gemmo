/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Builds Gemmo's outbound-network allowlist from settings
 * and installs the process-wide egress guard.
 *
 * Trust boundary: only *user*-scope settings can widen the allowlist.
 * Workspace settings live in the repository being worked on, which may be
 * hostile; letting them add hosts would let a cloned repo exfiltrate data by
 * declaring a "remote MCP server". Remote MCP servers declared in workspace
 * settings are therefore blocked until the user adds the host to their own
 * `security.network.allowedHosts`.
 */

import {
  debugLogger,
  installEgressGuard,
  type BlockedConnection,
} from '@gemmo/core';
import type { LoadedSettings } from '../config/settings.js';

/** Hosts reported once per process, to avoid flooding the UI. */
const reported = new Set<string>();

/**
 * Hosts `web_fetch` may use, from user settings only (`tools.webFetch`).
 * Empty when it is disabled, which keeps the tool unregistered.
 */
export function userWebFetchHosts(
  loadedSettings: LoadedSettings | undefined,
): string[] {
  const webFetch = loadedSettings?.user.settings.tools?.webFetch;
  if (webFetch?.enabled !== true) return [];
  return (webFetch.allowedHosts ?? [])
    .map((h) => h.trim())
    .filter((h) => h.length > 0);
}

/**
 * Collects hosts the user explicitly opted into, from user settings only.
 */
export function collectAllowedHosts(settings: LoadedSettings): string[] {
  const user = settings.user.settings;
  const hosts = new Set<string>(user.security?.network?.allowedHosts ?? []);

  // Explicit user-scope remote Ollama hosts are always allowlisted. The
  // schema-backed setting is string[]; the narrow cast only reads one key.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
  const remoteHosts: unknown = (user.ollama as { allowedRemoteHosts?: unknown })
    ?.allowedRemoteHosts;
  for (const host of Array.isArray(remoteHosts) ? remoteHosts : []) {
    if (typeof host !== 'string') continue;
    const normalized = host.trim().toLowerCase();
    if (normalized) hosts.add(normalized);
  }
  // Legacy boolean opt-in still allows the configured endpoint when no
  // explicit list is present; it is deprecated in docs/CONFIGURATION.md.
  if (user.ollama?.allowRemoteHost === true) {
    const endpoint =
      process.env['GEMMO_OLLAMA_HOST'] ||
      process.env['OLLAMA_HOST'] ||
      user.ollama?.endpoint;
    const host = hostOf(endpoint);
    if (host) hosts.add(host);
  }

  // Gemmo: hosts the user allowed for web_fetch (only when enabled).
  for (const entry of userWebFetchHosts(settings)) {
    const host = entry.includes('://') ? hostOf(entry) : entry;
    if (host) hosts.add(host);
  }

  // Remote MCP servers the user configured themselves.
  for (const server of Object.values(user.mcpServers ?? {})) {
    const url =
      (server as { httpUrl?: string; url?: string }).httpUrl ??
      (server as { url?: string }).url;
    const host = hostOf(url);
    if (host) hosts.add(host);
  }
  return [...hosts];
}

/**
 * Installs the egress guard for this process. Blocked attempts are written
 * to the debug log and, when `GEMMO_EGRESS_REPORT=1`, to stderr (used by
 * the offline verification test).
 */
export function installGemmoNetworkPolicy(settings: LoadedSettings): void {
  installEgressGuard({
    allowHosts: collectAllowedHosts(settings),
    onBlocked: (attempt: BlockedConnection) => {
      const key = `${attempt.host}:${attempt.port ?? ''}`;
      if (reported.has(key)) return;
      reported.add(key);
      debugLogger.warn(`[gemmo] blocked outbound connection to ${key}`);
      if (process.env['GEMMO_EGRESS_REPORT'] === '1') {
        process.stderr.write(`[gemmo-egress] blocked ${key}\n`);
      }
    },
  });
}

function hostOf(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const withScheme = /^[a-z]+:\/\//i.test(value) ? value : `http://${value}`;
    return new URL(withScheme).hostname.replace(/^\[|\]$/g, '').toLowerCase();
  } catch {
    return undefined;
  }
}
