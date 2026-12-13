/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @fileoverview Resolves the effective Ollama runtime configuration from
 * loaded settings, for the CLI subcommands (`doctor`, `models`, `status`).
 *
 * This must apply *exactly* the same precedence and trust rules as
 * `loadCliConfig` (config.ts) so a diagnostic never reports a different
 * endpoint or model than the agent would actually use:
 *   endpoint: GEMMO_OLLAMA_HOST > OLLAMA_HOST > settings `ollama.endpoint`
 *   model:    --model > GEMMO_MODEL > settings `model.name` > gemma4:12b
 *   remote-host opt-in: *user* settings only.
 */

import {
  DEFAULT_GEMMA4_MODEL,
  OllamaClient,
  resolveOllamaSettings,
  resolveOllamaModelName,
  type OllamaSettings,
} from '@gemmo/core';
import type { LoadedSettings } from '../config/settings.js';

/** Effective runtime values plus where each came from (for diagnostics). */
export interface GemmoRuntime {
  settings: OllamaSettings;
  endpointSource: 'GEMMO_OLLAMA_HOST' | 'OLLAMA_HOST' | 'settings' | 'default';
  modelSource: '--model' | 'GEMMO_MODEL' | 'settings' | 'default';
}

/**
 * Computes the effective runtime configuration.
 *
 * @param loaded Loaded settings (all scopes).
 * @param modelFlag Value of `--model`, if given.
 */
export function resolveRuntime(
  loaded: LoadedSettings,
  modelFlag?: string,
): GemmoRuntime {
  const merged = loaded.merged;
  const envHost = process.env['GEMMO_OLLAMA_HOST'];
  const ollamaHost = process.env['OLLAMA_HOST'];
  const endpointSource: GemmoRuntime['endpointSource'] = envHost
    ? 'GEMMO_OLLAMA_HOST'
    : ollamaHost
      ? 'OLLAMA_HOST'
      : merged.ollama?.endpoint &&
          merged.ollama.endpoint !== 'http://127.0.0.1:11434'
        ? 'settings'
        : 'default';

  const envModel = process.env['GEMMO_MODEL'];
  const configured = merged.model?.name;
  const model = resolveOllamaModelName(
    modelFlag || envModel || configured,
    DEFAULT_GEMMA4_MODEL,
  );
  let modelSource: GemmoRuntime['modelSource'] = 'default';
  if (modelFlag) {
    modelSource = '--model';
  } else if (envModel) {
    modelSource = 'GEMMO_MODEL';
  } else if (resolveOllamaModelName(configured, '')) {
    modelSource = 'settings';
  }

  return {
    settings: resolveOllamaSettings({
      endpoint: envHost || ollamaHost || merged.ollama?.endpoint,
      allowRemoteHost: loaded.user.settings.ollama?.allowRemoteHost === true,
      allowedRemoteHosts: loaded.user.settings.ollama?.allowedRemoteHosts ?? [],
      model,
      numCtx: merged.ollama?.numCtx,
      think: merged.ollama?.think,
      keepAlive: merged.ollama?.keepAlive,
      requestTimeoutMs: merged.ollama?.requestTimeoutMs,
    }),
    endpointSource,
    modelSource,
  };
}

/**
 * Creates a client for the effective endpoint.
 * @throws {OllamaError} `ENDPOINT_NOT_ALLOWED` if the endpoint violates policy.
 */
export function createRuntimeClient(runtime: GemmoRuntime): OllamaClient {
  return new OllamaClient({
    endpoint: runtime.settings.endpoint,
    allowRemoteHost: runtime.settings.allowRemoteHost,
    allowedRemoteHosts: runtime.settings.allowedRemoteHosts,
    chatTimeoutMs: runtime.settings.requestTimeoutMs,
  });
}

/** Formats a byte count as GiB with one decimal ("7.5 GiB"). */
export function formatGiB(bytes: number | undefined): string {
  if (bytes === undefined) return 'unknown';
  return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
}
