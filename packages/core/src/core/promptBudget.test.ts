/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */
/** @fileoverview Deadline and overlapping approval-wait regressions. */
import { afterEach, expect, it, vi } from 'vitest';
import { PromptBudget } from './promptBudget.js';

afterEach(() => vi.useRealTimers());

it('aborts in-flight work when active task time is spent', async () => {
  vi.useFakeTimers();
  const budget = new PromptBudget(100);
  await vi.advanceTimersByTimeAsync(99);
  expect(budget.signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(budget.expired).toBe(true);
  expect(budget.signal.aborted).toBe(true);
  budget.dispose();
});

it('excludes overlapping approval waits exactly once', async () => {
  vi.useFakeTimers();
  const budget = new PromptBudget(100);
  await vi.advanceTimersByTimeAsync(25);
  budget.setWaiting('one', true);
  await vi.advanceTimersByTimeAsync(1000);
  budget.setWaiting('two', true);
  budget.setWaiting('one', false);
  await vi.advanceTimersByTimeAsync(1000);
  expect(budget.expired).toBe(false);
  budget.setWaiting('two', false);
  await vi.advanceTimersByTimeAsync(74);
  expect(budget.signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(budget.signal.aborted).toBe(true);
  budget.dispose();
});

it('recognizes synchronous elapsed work and permits a disabled budget', () => {
  vi.useFakeTimers();
  const budget = new PromptBudget(100);
  const disabled = new PromptBudget(0);
  vi.setSystemTime(Date.now() + 200);
  expect(budget.expired).toBe(true);
  expect(disabled.expired).toBe(false);
  budget.dispose();
  disabled.dispose();
});
