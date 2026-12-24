// Limits on how often one caller may hit our own API. Counts live in memory: there is one process.
export type Throttle = { allowed(who: string): boolean; hit(who: string): void };

/** Returns a function that says whether this caller may go on: at most `max` hits in any minute. */
export function throttle(ctx: { now: () => Date }, max: number): Throttle {
  const hits = new Map<string, number[]>();
  const recent = (who: string) => {
    const t = ctx.now().getTime();
    const list = (hits.get(who) ?? []).filter((x) => t - x < 60_000);
    if (list.length) hits.set(who, list);
    else hits.delete(who);
    return list;
  };
  return {
    allowed: (who) => recent(who).length < max,
    hit(who) {
      if (hits.size > 10_000) hits.clear(); // a flood of invented callers must not eat the memory
      hits.set(who, [...recent(who), ctx.now().getTime()]);
    },
  };
}
