/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Diagnostic model selection must use the same anchored aliases as inference. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LoadedSettings } from '../config/settings.js';
import { resolveRuntime } from './runtime.js';

beforeEach(() => vi.stubEnv('GEMMO_MODEL', ''));
afterEach(() => vi.unstubAllEnvs());

it.each([
  'autocoder:latest',
  'auto-coder:latest',
  'gemini-coder:latest',
  'auto:custom',
  'models/my-coder:latest',
  'auto',
  'gemini-3.1-pro',
  'models/gemini-3.1-pro',
])('resolves %s consistently from settings, flags and environment', (model) => {
  const loaded = {
    merged: { model: { name: model } },
    user: { settings: {} },
  } as unknown as LoadedSettings;
  const expected = model.includes(':') ? model : 'gemma4:12b';
  expect(resolveRuntime(loaded).settings.model).toBe(expected);
  expect(resolveRuntime(loaded, model).settings.model).toBe(expected);
  vi.stubEnv('GEMMO_MODEL', model);
  expect(resolveRuntime(loaded).settings.model).toBe(expected);
});
