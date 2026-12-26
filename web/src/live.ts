// Live updates for the console. The stream carries ids only, so any event simply means "fetch again".
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from './api.ts';
import { trouble } from './labels.ts';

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
  // Another filter means another `load`. The stream is the same for all of them, so it stays open and calls the latest one.
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
    load();
  }, [load]);
  useEffect(() => {
    let timer: number | undefined;
    // Many events can arrive together. One fetch, at most every 400 ms, covers them all.
    const soon = () => {
      timer ??= window.setTimeout(() => {
        timer = undefined;
        latest.current();
      }, 400);
    };
    let stream: EventSource;
    let retry: number | undefined;
    const connect = () => {
      window.clearTimeout(retry);
      stream = new EventSource(api.opsStreamUrl());
      stream.onmessage = soon;
      stream.onopen = () => {
        setUp(true);
        soon(); // whatever changed while it was not open yet, or broken off
      };
      stream.onerror = () => {
        setUp(false);
        // A broken line the browser mends by itself. After an answer such as 502, in the minute of a deploy, it gives up for good.
        if (stream.readyState === EventSource.CLOSED) retry = window.setTimeout(connect, 3000);
      };
    };
    connect();
    // The browser keeps a page somebody has left for a while, with its open stream. It allows six connections to one
    // server, so a few reloads in a row would leave none for the page on screen. A page that comes back connects again.
    const leave = () => {
      window.clearTimeout(retry);
      stream.close();
    };
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) connect();
    };
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', back);
    return () => {
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', back);
      leave();
      window.clearTimeout(timer);
    };
  }, []);
  return useLiveStatus();
}

/** The value once it has stood still for a moment. For a search field: one question when somebody stops typing, not one per letter. */
export function useSettled<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** Renders again every half minute, so that "waiting for 12 min" stays true on a screen where nothing else happens. */
export function useTick(): void {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);
}

/**
 * One button or form of the desk. What went wrong stays next to it, in words, until the next try: the live refresh, which
 * may come a moment later, knows nothing of it and must not wipe it.
 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(false);
  async function run(action: () => Promise<unknown>): Promise<boolean> {
    if (running.current) return false; // a double click is one click
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
      return true;
    } catch (e) {
      setError(trouble(e));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run, forget: () => setError('') };
}
