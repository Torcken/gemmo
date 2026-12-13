/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';
import { isLoopbackHostname, resolveOllamaEndpoint } from './endpoint.js';
import { OllamaError, OllamaErrorKind } from './errors.js';

describe('isLoopbackHostname', () => {
  it.each([
    'localhost',
    '127.0.0.1',
    '127.12.0.5',
    '[::1]',
    '::1',
    '::ffff:127.0.0.1',
    '[::ffff:7f00:1]',
  ])('treats %s as loopback', (h) => {
    expect(isLoopbackHostname(h)).toBe(true);
  });

  it.each([
    '192.168.1.10',
    '10.0.0.1',
    'example.com',
    // DNS names are never trusted to be loopback (rebinding risk).
    'localhost.example.com',
    '127.0.0.1.nip.io',
    '128.0.0.1',
    '[::2]',
  ])('treats %s as remote', (h) => {
    expect(isLoopbackHostname(h)).toBe(false);
  });
});

describe('resolveOllamaEndpoint', () => {
  it.each([
    ['http://127.0.0.1:80', 'http://127.0.0.1'],
    ['localhost:00080/api/chat?x=1', 'http://localhost'],
    ['http://[::1]:80/', 'http://[::1]'],
    ['HTTP://0.0.0.0:80/', 'http://127.0.0.1'],
    ['http://[::]:80/', 'http://[::1]'],
    ['http://localhost:80\t/path', 'http://localhost'],
    ['https://localhost:443/', 'https://localhost'],
    ['http://localhost/path:80', 'http://localhost:11434'],
    ['http://localhost?port=:80', 'http://localhost:11434'],
  ])('preserves endpoint port semantics for %s', (raw, expected) => {
    expect(resolveOllamaEndpoint(raw).baseUrl).toBe(expected);
  });

  it.each([
    'http://private-user:credential-canary@[bad',
    'private-user:credential-canary@[bad',
    'https://private-user:credential-canary@localhost:999999',
    'http://localhost:bad/path?token=credential-canary',
    'http://private-user:credential-canary@localhost',
  ])(
    'does not disclose malformed or credential-bearing endpoints: %s',
    (raw) => {
      try {
        resolveOllamaEndpoint(raw);
        expect.fail('Endpoint should be refused');
      } catch (error) {
        expect(error).toBeInstanceOf(OllamaError);
        expect(String(error)).not.toContain('credential-canary');
        expect(String(error)).not.toContain('private-user');
        expect((error as Error).cause).toBeUndefined();
      }
    },
  );

  it('defaults to the documented local endpoint', () => {
    expect(resolveOllamaEndpoint(undefined)).toEqual({
      baseUrl: 'http://127.0.0.1:11434',
      isLoopback: true,
    });
  });

  it('accepts OLLAMA_HOST-style host:port and bare host', () => {
    expect(resolveOllamaEndpoint('localhost:11500').baseUrl).toBe(
      'http://localhost:11500',
    );
    expect(resolveOllamaEndpoint('127.0.0.1').baseUrl).toBe(
      'http://127.0.0.1:11434',
    );
  });

  it('maps the 0.0.0.0 server bind address to loopback', () => {
    expect(resolveOllamaEndpoint('0.0.0.0:11434').baseUrl).toBe(
      'http://127.0.0.1:11434',
    );
  });

  it('strips paths so only documented /api routes are used', () => {
    expect(resolveOllamaEndpoint('http://127.0.0.1:11434/v1/').baseUrl).toBe(
      'http://127.0.0.1:11434',
    );
  });

  // Threat: a project-level setting pointing inference at an attacker server.
  it('refuses remote hosts without explicit opt-in', () => {
    expect(() =>
      resolveOllamaEndpoint('http://evil.example.com:11434'),
    ).toThrow(
      expect.objectContaining({ kind: OllamaErrorKind.ENDPOINT_NOT_ALLOWED }),
    );
  });

  it('allows remote hosts only with opt-in and reports them as non-loopback', () => {
    expect(resolveOllamaEndpoint('http://gpu-box.lan:11434', true)).toEqual({
      baseUrl: 'http://gpu-box.lan:11434',
      isLoopback: false,
    });
  });

  it('prefers the explicit allowlist over the legacy boolean', () => {
    expect(
      resolveOllamaEndpoint('http://gpu-box.lan:11434', false, ['gpu-box.lan']),
    ).toEqual({ baseUrl: 'http://gpu-box.lan:11434', isLoopback: false });
    expect(() =>
      resolveOllamaEndpoint('http://other.lan:11434', true, ['gpu-box.lan']),
    ).toThrow(
      expect.objectContaining({ kind: OllamaErrorKind.ENDPOINT_NOT_ALLOWED }),
    );
  });

  it('rejects embedded credentials (they would leak into diagnostics)', () => {
    expect(() =>
      resolveOllamaEndpoint('http://user:secret@127.0.0.1:11434'),
    ).toThrow(OllamaError);
  });

  it('rejects non-http schemes', () => {
    expect(() => resolveOllamaEndpoint('file:///etc/passwd')).toThrow(
      OllamaError,
    );
  });
});
