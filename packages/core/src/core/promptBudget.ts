/**
 * @license
 * Copyright (C) 2026 Guillaume S. Condamine & all awesome contributors.
 * SPDX-License-Identifier: Apache-2.0
 */

/** @fileoverview One prompt's active-time deadline, shared by retries and continuations. */

/** Tracks elapsed task time while excluding overlapping approval waits. */
export class PromptBudget {
  private readonly startedAt = Date.now();
  private readonly controller = new AbortController();
  private readonly waiting = new Set<string>();
  private pausedAt?: number;
  private pausedMs = 0;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly durationMs: number) {
    this.arm();
  }

  /** Signal passed through compression, model requests and retry delays. */
  get signal(): AbortSignal {
    return this.controller.signal;
  }

  /** Whether the active-time budget is spent, including synchronous work. */
  get expired(): boolean {
    return this.durationMs > 0 && this.elapsed >= this.durationMs;
  }

  private get elapsed(): number {
    return (this.pausedAt ?? Date.now()) - this.startedAt - this.pausedMs;
  }

  /** Pauses/resumes for a scheduler's approval UI; simultaneous waits count once. */
  setWaiting(scheduler: string, waiting: boolean): void {
    if (waiting) this.waiting.add(scheduler);
    else this.waiting.delete(scheduler);
    if (this.waiting.size && this.pausedAt === undefined) {
      this.pausedAt = Date.now();
    } else if (!this.waiting.size && this.pausedAt !== undefined) {
      this.pausedMs += Date.now() - this.pausedAt;
      this.pausedAt = undefined;
    }
    this.arm();
  }

  /** Releases the timer on completed tasks, replacement prompts and disposal. */
  dispose(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private arm(): void {
    this.dispose();
    if (
      this.durationMs <= 0 ||
      this.controller.signal.aborted ||
      this.pausedAt !== undefined
    )
      return;
    const remaining = this.durationMs - this.elapsed;
    if (remaining <= 0) {
      this.controller.abort(
        new DOMException('Prompt time budget exceeded', 'TimeoutError'),
      );
      return;
    }
    this.timer = setTimeout(
      () => this.arm(),
      Math.min(remaining, 2_147_483_647),
    );
    this.timer.unref?.();
  }
}
