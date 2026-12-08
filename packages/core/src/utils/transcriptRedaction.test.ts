/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Persistence-only redaction preserves live data and resumable message structure. */
import { expect, it } from 'vitest';
import { redactSecrets, serializeForStorage } from './transcriptRedaction.js';

it('redacts dotenv assignments, quoted credentials, authorization and private keys', () => {
  const text =
    'APP_MODE=test\nAPI_KEY=canary-one\nDB_PASSWORD="canary two"\n{"password":"canary-three"}\nAuthorization: Bearer canary-four\n-----BEGIN PRIVATE KEY-----\ncanary-five\n-----END PRIVATE KEY-----';
  const redacted = redactSecrets(text);
  for (const secret of [
    'canary-one',
    'canary two',
    'canary-three',
    'canary-four',
    'canary-five',
  ])
    expect(redacted).not.toContain(secret);
  expect(redacted).toContain('APP_MODE=test');
});

it('serializes a redacted copy without changing live tool arguments or structural fields', () => {
  const record = {
    id: 'tool-1',
    args: { apiKey: 'dummy-secret', port: 4000 },
    result: 'PASSWORD=other-secret',
    tokens: { input: 100 },
    content: [{ text: 'safe text' }],
  };
  const stored = JSON.parse(serializeForStorage(record));
  expect(stored).toEqual({
    ...record,
    args: { apiKey: '[redacted]', port: 4000 },
    result: 'PASSWORD=[redacted]',
  });
  expect(record.args.apiKey).toBe('dummy-secret');
  expect(record.result).toBe('PASSWORD=other-secret');
});

it('supports explicit owner opt-out and retains ordinary diagnostic text', () => {
  const record = { content: 'API_KEY=kept-by-owner\nBuild passed: 42 tokens' };
  expect(JSON.parse(serializeForStorage(record, false))).toEqual(record);
  expect(redactSecrets('Build passed: 42 tokens')).toBe(
    'Build passed: 42 tokens',
  );
});

it('keeps already-redacted history stable across subsequent writes', () => {
  const first = redactSecrets('API_KEY=canary\nPASSWORD="other canary"');
  expect(redactSecrets(first)).toBe(first);
  expect(
    serializeForStorage(JSON.parse(serializeForStorage({ content: first }))),
  ).toBe(serializeForStorage({ content: first }));
});

it('recognizes JWT tokens without repeatedly scanning ordinary long words', () => {
  expect(
    redactSecrets('value eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signature'),
  ).toBe('value [redacted]');
  const text = 'eyJ'.repeat(20000);
  expect(redactSecrets(text)).toBe(text);
});
