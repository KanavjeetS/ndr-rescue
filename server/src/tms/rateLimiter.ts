// Client-side rate limit, one window per TMS key.
// The TMS allows 30 calls a minute per key. We stay under it on purpose, because a 429
// costs more than a short wait, and because the tester may be using the same key.
//
// It is a sliding window: we remember the time of each call in the last 60 seconds.
// Background work (polling, reconciling) has a smaller cap, so customer-facing writes
// always find room. Reading the feed of failed deliveries is background work too, but it has a few calls of its own each
// minute: in a busy hour the bookings would else keep us from ever writing to the next customer.

export class RateBudgetError extends Error {
  constructor() {
    super('TMS rate budget would not free up before the deadline');
  }
}

/** 'feed' = background work that gets FEED_SHARE calls a minute also when customers use up the rest. */
export type Priority = 'interactive' | 'background' | 'feed';
/** Four pages are 200 failed deliveries. The client expects about 400 a day. */
export const FEED_SHARE = 4;

/** Room for calls that belong together: the look at a shipment and the booking after it. Without it, thirty yeses in one minute spend
 *  every call on looking, and nobody is booked. */
export class Hold {
  constructor(public left: number) {}
}

export class RateLimiter {
  private holds = new Map<string, Set<Hold>>();
  private calls = new Map<string, number[]>();
  private feedCalls = new Map<string, number[]>();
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

  forget(key: string): void {
    for (const m of [this.calls, this.feedCalls, this.blockedUntil]) m.delete(key);
  }

  private held(key: string): number {
    return [...(this.holds.get(key) ?? [])].reduce((sum, h) => sum + h.left, 0);
  }

  /** Can background work make this many calls right now? The retry job asks before it takes a chat, so that no customer waits behind it. */
  hasRoom(key: string, calls: number): boolean {
    return this.waitFor(key, this.backgroundPerMin, calls) <= 0;
  }

  /** Runs `work` with room for `calls` calls, or without a hold when they do not come free within `withinMs`. */
  async holding<T>(key: string, calls: number, withinMs: number, work: (hold: Hold | undefined) => Promise<T>): Promise<T> {
    const holds = this.holds.get(key) ?? new Set<Hold>();
    this.holds.set(key, holds);
    let hold: Hold | undefined;
    const deadlineAt = this.now() + withinMs;
    for (;;) {
      const waitMs = this.waitFor(key, this.perMin, calls);
      if (waitMs <= 0) {
        holds.add((hold = new Hold(calls)));
        break;
      }
      if (this.now() + waitMs > deadlineAt) break;
      await this.sleep(waitMs);
    }
    try {
      return await work(hold);
    } finally {
      if (hold) holds.delete(hold);
    }
  }

  /** How long until `calls` more fit under the cap. What others hold counts as used. */
  private waitFor(key: string, cap: number, calls = 1): number {
    const t = this.now();
    const recent = (this.calls.get(key) ?? []).filter((x) => t - x < 60_000);
    this.calls.set(key, recent);
    const blocked = (this.blockedUntil.get(key) ?? 0) - t;
    if (blocked > 0) return blocked;
    const over = recent.length + this.held(key) + calls - cap;
    if (over <= 0) return 0;
    // Only calls that have been made grow old. When the rest is held, somebody is about to use it or let it go.
    return over <= recent.length ? recent[over - 1] + 60_000 - t + 5 : 500;
  }

  /** Resolves when one call may be made. Throws if that would be after the deadline. */
  async acquire(key: string, priority: Priority, deadlineAt: number, hold?: Hold, hurry?: AbortSignal): Promise<void> {
    for (;;) {
      if (hurry?.aborted) throw new RateBudgetError();
      const t = this.now();
      const feed = (this.feedCalls.get(key) ?? []).filter((x) => t - x < 60_000);
      const cap = priority === 'interactive' || (priority === 'feed' && feed.length < FEED_SHARE) ? this.perMin : this.backgroundPerMin;
      const mine = Boolean(hold?.left);
      const waitMs = this.waitFor(key, mine ? Infinity : cap);
      if (waitMs <= 0) {
        this.calls.get(key)!.push(t);
        if (mine) hold!.left--;
        if (priority === 'feed') this.feedCalls.set(key, [...feed, t]);
        return;
      }
      if (t + waitMs > deadlineAt) throw new RateBudgetError();
      await this.sleep(hurry ? Math.min(waitMs, 250) : waitMs); // somebody may come and wait behind a retry
    }
  }
}
