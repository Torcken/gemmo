/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Shared resolution of retained upstream model aliases to the active Ollama tag. */

// Match complete upstream names only. Explicit Ollama tags (including colons)
// and unrelated namespaces must still pass normal Gemma 4 metadata verification.
const UPSTREAM_MODEL_ALIAS =
  /^(?:models\/)?(?:(?:auto|pro|flash|flash-lite)|(?:gemini-|auto-gemini-|gemma-)[a-z0-9][a-z0-9._-]*)$/i;

/** Resolve a missing/upstream model name while preserving explicit local tags. */
export function resolveOllamaModelName(
  requested: string | undefined,
  active: string,
): string {
  const name = (requested ?? '').trim();
  return !name || UPSTREAM_MODEL_ALIAS.test(name) ? active : name;
}
