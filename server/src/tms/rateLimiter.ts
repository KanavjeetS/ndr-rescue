// Client-side rate limit, one window per TMS key.
// The TMS allows 30 calls a minute per key. We stay under it on purpose, because a 429
// costs more than a short wait, and because the tester may be using the same key.
//
// It is a sliding window: we remember the time of each call in the last 60 seconds.
// Background work (polling, reconciling) has a smaller cap, so customer-facing writes
// always find room.

export class RateBudgetError extends Error {
  constructor() {
    super('TMS rate budget would not free up before the deadline');
  }
}

export type Priority = 'interactive' | 'background';

export class RateLimiter {
  private calls = new Map<string, number[]>();
  private blockedUntil = new Map<string, number>();

  constructor(
    private perMin: number,
    private backgroundPerMin: number,
    private now: () => number = Date.now,
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  /** Calls made with this key in the last 60 seconds. */
  used(key: string): number {
    const t = this.now();
    return (this.calls.get(key) ?? []).filter((x) => t - x < 60_000).length;
  }

  /** The TMS answered 429: nobody uses this key until Retry-After has passed. */
  block(key: string, ms: number): void {
    this.blockedUntil.set(key, Math.max(this.blockedUntil.get(key) ?? 0, this.now() + ms));
  }

  /** Resolves when one call may be made. Throws if that would be after the deadline. */
  async acquire(key: string, priority: Priority, deadlineAt: number): Promise<void> {
    const cap = priority === 'interactive' ? this.perMin : this.backgroundPerMin;
    for (;;) {
      const t = this.now();
      const recent = (this.calls.get(key) ?? []).filter((x) => t - x < 60_000);
      this.calls.set(key, recent);
      const blocked = (this.blockedUntil.get(key) ?? 0) - t;
      let waitMs = 0;
      if (blocked > 0) waitMs = blocked;
      else if (recent.length >= cap) waitMs = recent[recent.length - cap] + 60_000 - t + 5;
      if (waitMs <= 0) {
        recent.push(t);
        return;
      }
      if (t + waitMs > deadlineAt) throw new RateBudgetError();
      await this.sleep(waitMs);
    }
  }
}
