/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

// Gemmo modification (2026, Guillaume S. Condamine & all awesome
// contributors): upstream validated Google login, Gemini API key and Vertex AI
// credentials here. Gemmo has no hosted back-end, so the only valid method
// is the local Ollama provider and no credential is ever read from the
// environment or keychain.

import { AuthType } from '@gemmo/core';

/**
 * Validates the selected inference back-end.
 *
 * @returns `null` when valid, otherwise a user-facing error message.
 */
export async function validateAuthMethod(
  authMethod: string,
): Promise<string | null> {
  if (authMethod === AuthType.OLLAMA) {
    return null;
  }
  return (
    `Gemmo only supports local inference through Ollama (got "${authMethod}"). ` +
    'Google sign-in and API keys are not used.'
  );
}
