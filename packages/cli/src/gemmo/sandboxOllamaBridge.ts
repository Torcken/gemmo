/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Host-side Ollama bridge for the container sandbox.
 *
 * Upstream's Docker/Podman sandbox re-launches the whole CLI *inside* the
 * container. For Gemmo that breaks inference twice over:
 *
 *  1. `127.0.0.1:11434` inside the container is the container's own loopback,
 *     not the host's Ollama daemon; and
 *  2. the sandbox network is `--internal` by default (network off), so the host
 *     is not reachable at all.
 *
 * Opening the network would defeat the sandbox. Instead the host process (which
 * stays outside the container for the whole session and is covered by the
 * egress guard) listens on a Unix socket inside the per-session sandbox temp
 * directory, which is bind-mounted into the container. Inside the container,
 * `socat` re-exposes that socket as `127.0.0.1:11434` (see `entrypoint()` in
 * `utils/sandboxUtils.ts`), so the in-container CLI sees an ordinary loopback
 * endpoint and still performs full Gemma 4 model verification.
 *
 * The bridge is deliberately an HTTP *filter*, not a byte pipe: anything that
 * runs in the container (including shell commands the user approves) can reach
 * it, and a raw pipe would expose `/api/pull`, `/api/push`, `/api/delete` and
 * `/api/create`. Pull/push make the *host* daemon talk to the internet, which
 * would silently turn a network-off sandbox into a network-on one. Only the
 * read-only and inference endpoints the agent uses are forwarded.
 */

import * as fs from 'node:fs';
import * as http from 'node:http';
import { z } from 'zod';
import {
  OllamaClient,
  verifyGemma4Model,
  resolveOllamaEndpoint,
} from '@gemmo/core';

/**
 * Method + path pairs the bridge forwards. Mirrors the calls made by
 * `OllamaClient` (packages/core/src/providers/ollama/client.ts); keep the two
 * in sync. Paths are matched exactly (no prefix matching), after stripping any
 * query string.
 */
export const BRIDGE_ALLOWED_ROUTES: ReadonlyArray<readonly [string, string]> = [
  ['GET', '/api/version'],
  ['GET', '/api/tags'],
  ['GET', '/api/ps'],
  ['POST', '/api/show'],
  ['POST', '/api/chat'],
];

/**
 * Hop-by-hop headers that must not be forwarded (RFC 9110 §7.6.1), plus
 * `host`, which is rewritten for the real upstream.
 */
const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-connection',
  'transfer-encoding',
  'upgrade',
  'te',
  'trailer',
  'host',
]);

/**
 * Returns true when the bridge may forward a request with this method and
 * request target.
 *
 * @param method HTTP method as received (case-insensitive).
 * @param target Request target, e.g. `/api/chat` or `/api/tags?x=1`.
 */
export function isBridgeRouteAllowed(
  method: string | undefined,
  target: string | undefined,
): boolean {
  if (!method || !target) return false;
  // Only origin-form targets ("/path"); reject absolute-form
  // ("http://evil/...") and authority-form, which would turn the bridge into a
  // general forward proxy if mishandled.
  if (!target.startsWith('/')) return false;
  const path = target.split('?', 1)[0];
  const m = method.toUpperCase();
  return BRIDGE_ALLOWED_ROUTES.some(([am, ap]) => am === m && ap === path);
}

/** A running bridge. */
export interface OllamaBridge {
  /** Absolute path of the listening Unix socket on the host. */
  socketPath: string;
  /** Stops listening, aborts in-flight requests and removes the socket file. */
  close(): Promise<void>;
}

/** Options for {@link startOllamaBridge}. */
export interface OllamaBridgeOptions {
  /** Selected host session model; metadata is verified before listening. */
  model: string;
  /** Upper bound on context allocation, resolved from the host session. */
  numCtx: number;
  /** Host path of the Unix socket to create (must not exist). */
  socketPath: string;
  /**
   * Verified Ollama base URL on the host, e.g. `http://127.0.0.1:11434`.
   * Callers must only pass an endpoint that already passed
   * `resolveOllamaEndpoint` and is loopback; the bridge re-checks the scheme.
   */
  upstreamBaseUrl: string;
}

/**
 * Starts the bridge.
 *
 * @returns Once the socket is listening.
 * @throws If the upstream URL is not plain HTTP or the socket cannot be bound.
 */
export async function startOllamaBridge(
  options: OllamaBridgeOptions,
): Promise<OllamaBridge> {
  const upstream = new URL(options.upstreamBaseUrl);
  if (upstream.protocol !== 'http:') {
    // Loopback Ollama is plain HTTP; HTTPS only appears with a remote host,
    // which the container sandbox refuses before getting here.
    throw new Error(
      `Ollama bridge supports only http:// upstreams, got ${upstream.protocol}`,
    );
  }
  // URL keeps IPv6 literals bracketed; http.request wants them bare.
  const upstreamHost = upstream.hostname.replace(/^\[|\]$/g, '');
  const upstreamPort = Number(upstream.port || 80);
  resolveOllamaEndpoint(options.upstreamBaseUrl, false);
  if (
    !Number.isInteger(options.numCtx) ||
    options.numCtx < 8192 ||
    options.numCtx > 262144
  )
    throw new Error('Invalid sandbox session context size');
  const client = new OllamaClient({ endpoint: options.upstreamBaseUrl });
  const verdict = verifyGemma4Model(
    options.model,
    await client.showModel(options.model),
  );
  if (!verdict.allowed)
    throw new Error(`Sandbox model rejected: ${verdict.detail}`);

  const sampling = z
    .object({
      num_ctx: z.number().int().positive().optional(),
      num_predict: z.number().int().positive().optional(),
      temperature: z.number().min(0).max(2).optional(),
      top_p: z.number().min(0).max(1).optional(),
      top_k: z.number().int().min(0).max(1000).optional(),
      min_p: z.number().min(0).max(1).optional(),
      repeat_penalty: z.number().min(0).max(10).optional(),
      repeat_last_n: z.number().int().min(0).max(262144).optional(),
      presence_penalty: z.number().min(-2).max(2).optional(),
      frequency_penalty: z.number().min(-2).max(2).optional(),
      seed: z.number().int().optional(),
      stop: z.array(z.string()).max(32).optional(),
    })
    .strict();
  const showSchema = z
    .object({
      model: z.literal(options.model),
      verbose: z.boolean().optional(),
    })
    .strict();
  const chatSchema = z
    .object({
      model: z.literal(options.model),
      messages: z
        .array(
          z
            .object({
              role: z.enum(['system', 'user', 'assistant', 'tool']),
              content: z.string().optional(),
              images: z.array(z.string()).optional(),
              tool_calls: z.array(z.unknown()).optional(),
              tool_name: z.string().optional(),
              tool_call_id: z.string().optional(),
              thinking: z.string().optional(),
            })
            .strict(),
        )
        .max(4096),
      tools: z.array(z.unknown()).optional(),
      stream: z.boolean().optional(),
      think: z.union([z.boolean(), z.string()]).optional(),
      format: z
        .union([z.literal('json'), z.record(z.string(), z.unknown())])
        .optional(),
      options: sampling.optional(),
      keep_alive: z.unknown().optional(),
    })
    .strict();

  const inflight = new Set<http.ClientRequest>();

  let active = 0;
  const server = http.createServer(async (req, res) => {
    if (!isBridgeRouteAllowed(req.method, req.url)) {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          error:
            'Gemmo sandbox: this Ollama endpoint is not available inside ' +
            'the sandbox. Manage models (pull/delete) on the host.',
        }),
      );
      // Drain any request body so the connection can be reused cleanly.
      req.resume();
      return;
    }

    if (active >= 4) {
      res.writeHead(429);
      res.end(JSON.stringify({ error: 'Sandbox inference concurrency limit' }));
      req.resume();
      return;
    }
    active++;
    res.once('close', () => {
      active--;
    });
    let payload: Buffer | undefined;
    try {
      const maxBody = 8 * 1024 * 1024;
      const body = await new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let rejected = false;
        req.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBody) {
            if (!rejected) reject(new Error('Body too large'));
            rejected = true;
            return;
          }
          if (!rejected) chunks.push(chunk);
        });
        req.on('end', () => {
          if (!rejected) resolve(Buffer.concat(chunks));
        });
        req.on('error', reject);
        req.on('aborted', () => reject(new Error('Request aborted')));
      });
      if (req.method === 'POST') {
        const parsed: unknown = JSON.parse(body.toString('utf8'));
        if (req.url?.split('?')[0] === '/api/show')
          payload = Buffer.from(JSON.stringify(showSchema.parse(parsed)));
        else {
          const chat = chatSchema.parse(parsed);
          const { keep_alive: _keepAlive, ...safe } = chat;
          payload = Buffer.from(
            JSON.stringify({
              ...safe,
              options: {
                ...chat.options,
                num_ctx: options.numCtx,
                num_predict: Math.min(
                  chat.options?.num_predict ?? options.numCtx,
                  options.numCtx,
                ),
              },
            }),
          );
        }
      } else if (body.length) throw new Error('GET bodies are forbidden');
    } catch (error) {
      if (!res.destroyed) {
        res.writeHead(403, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            error: `Gemmo sandbox: request rejected (${error instanceof Error ? error.message : 'invalid JSON'})`,
          }),
        );
      }
      req.resume();
      return;
    }

    const headers: http.OutgoingHttpHeaders = {};
    for (const [name, value] of Object.entries(req.headers)) {
      if (
        value !== undefined &&
        !HOP_BY_HOP.has(name) &&
        name !== 'content-length'
      )
        headers[name] = value;
    }
    headers['host'] = upstream.host;
    if (payload) headers['content-length'] = payload.length;

    const proxied = http.request(
      {
        host: upstreamHost,
        port: upstreamPort,
        method: req.method,
        path: req.url,
        headers,
      },
      (upstreamRes) => {
        const outHeaders: http.OutgoingHttpHeaders = {};
        for (const [name, value] of Object.entries(upstreamRes.headers)) {
          if (value !== undefined && !HOP_BY_HOP.has(name)) {
            outHeaders[name] = value;
          }
        }
        res.writeHead(upstreamRes.statusCode ?? 502, outHeaders);
        // pipe() preserves Ollama's NDJSON streaming chunk by chunk.
        upstreamRes.pipe(res);
      },
    );
    inflight.add(proxied);
    const deadline = setTimeout(
      () => proxied.destroy(new Error('Sandbox inference deadline exceeded')),
      300_000,
    );
    proxied.setTimeout(120_000, () =>
      proxied.destroy(new Error('Sandbox upstream idle timeout')),
    );
    proxied.on('close', () => {
      clearTimeout(deadline);
      inflight.delete(proxied);
    });
    proxied.on('error', (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            error: `Gemmo sandbox bridge: Ollama unreachable (${err.message})`,
          }),
        );
      } else {
        // Mid-stream failure: cut the connection so the client sees a
        // truncated stream (classified retryable) instead of a hang.
        res.destroy(err);
      }
    });
    // If the in-container client disconnects (e.g. user cancelled), stop
    // generation upstream instead of letting the model run on.
    res.on('close', () => {
      if (!res.writableFinished) proxied.destroy();
    });
    proxied.end(payload);
  });

  // Each HTTP request is short-lived or a single stream; no keep-alive pooling
  // concerns, but don't let idle sockets hold the session open at close().
  server.keepAliveTimeout = 5_000;
  server.headersTimeout = 10_000;
  server.requestTimeout = 300_000;
  server.maxConnections = 16;

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.socketPath, () => {
      server.off('error', reject);
      resolve();
    });
  });
  fs.chmodSync(options.socketPath, 0o600);

  return {
    socketPath: options.socketPath,
    close: () =>
      new Promise<void>((resolve) => {
        for (const r of inflight) r.destroy();
        server.closeAllConnections();
        server.close(() => {
          try {
            fs.rmSync(options.socketPath, { force: true });
          } catch {
            // The temp dir is removed by the sandbox cleanup anyway.
          }
          resolve();
        });
      }),
  };
}
