/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview Best-effort secret redaction for persisted history, never live requests. */
import { NEVER_ALLOWED_VALUE_PATTERNS } from '../services/environmentSanitization.js';

const SECRET_NAME =
  /(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|secret|password|passwd|authorization|credential|private[_-]?key|connection[_-]?string|database[_-]?url|(?:^|_)token$)/i;
// Bound key lengths so long ordinary tool output does not cause quadratic scans.
const SECRET_ASSIGNMENT =
  /(\b[\w.-]{0,80}(?:api[_-]?key|token|secret|password|passwd|authorization|credential|private[_-]?key|connection[_-]?string|database[_-]?url)[\w.-]{0,80}["']?[ \t]*[:=][ \t]*)(?:\[redacted\]|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^\s,;}\]]+)/gi;

/** Redacts credential assignments, private keys, authorization and known token formats. */
export function redactSecrets(text: string): string {
  let redacted = text
    .replace(
      /-----BEGIN [^-\r\n]*PRIVATE KEY-----[\s\S]*?-----END [^-\r\n]*PRIVATE KEY-----/g,
      '[redacted private key]',
    )
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9+/_=.-]+/gi, '$1 [redacted]')
    .replace(/\bsk-[A-Za-z0-9_-]{20,}\b/g, '[redacted]')
    .replace(SECRET_ASSIGNMENT, '$1[redacted]');
  // Gemmo: a token begins at a word boundary. Without this anchor, repeated
  // JWT prefixes in a large file cause overlapping bounded-token scans.
  for (const pattern of NEVER_ALLOWED_VALUE_PATTERNS)
    redacted = redacted.replace(
      new RegExp(`\\b(?:${pattern.source})`, 'gi'),
      '[redacted]',
    );
  return redacted;
}

/** Serializes a redacted copy without mutating in-memory messages or tool arguments. */
export function serializeForStorage(
  value: unknown,
  enabled = true,
  space?: number,
): string {
  return JSON.stringify(
    value,
    enabled
      ? (key: string, item: unknown) => {
          if (typeof item !== 'string') return item;
          return SECRET_NAME.test(key) ? '[redacted]' : redactSecrets(item);
        }
      : undefined,
    space,
  );
}
