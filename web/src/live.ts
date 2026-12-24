// Live updates for the console. The stream carries ids only, so any event simply means "fetch again".
import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api.ts';

// Whether the stream is up. Kept outside React because the header that shows it sits above the screen that owns the stream.
let up = true;
const watchers = new Set<() => void>();
function setUp(now: boolean): void {
  up = now;
  watchers.forEach((w) => w());
}
const watch = (w: () => void) => {
  watchers.add(w);
  return () => void watchers.delete(w);
};
/** True while the server is feeding this screen. */
export const useLiveStatus = (): boolean => useSyncExternalStore(watch, () => up);

/** Calls `load` now, on every change on the server, and after a reconnect. Returns whether the stream is up. */
export function useLive(load: () => void): boolean {
  useEffect(() => {
    load();
    let timer: number | undefined;
    // Many events can arrive together. One fetch, at most every 400 ms, covers them all.
    const soon = () => {
      timer ??= window.setTimeout(() => {
        timer = undefined;
        load();
      }, 400);
    };
    const stream = new EventSource(api.opsStreamUrl());
    stream.onmessage = soon;
    stream.onopen = () => {
      setUp(true);
      soon();
    };
    stream.onerror = () => setUp(false);
    return () => {
      stream.close();
      window.clearTimeout(timer);
    };
  }, [load]);
  return useLiveStatus();
}
