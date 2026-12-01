/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Downloads accept only explicit default-registry Gemma tags. */
import { expect, it } from 'vitest';
import { isPullableTag } from './modelPull.js';

it.each(['gemma4', 'gemma4:e4b', 'gemma4:e4b-mlx', 'gemma4:12b'])(
  'accepts %s',
  (tag) => {
    expect(isPullableTag(tag)).toBe(true);
  },
);
it.each([
  'gemma4x',
  'gemma4-anything',
  'gemma4/',
  'gemma4:',
  'registry.host/ns/gemma4',
  'some.host/ns/gemma4x',
  'gemma4:cloud',
  'llama3:latest',
])('refuses %s before downloading', (tag) => {
  expect(isPullableTag(tag)).toBe(false);
});
