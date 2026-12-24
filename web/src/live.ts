// Live updates for the console. The stream carries ids only, so any event simply means "fetch again".
import { useEffect, useState } from 'react';
import { api } from './api.ts';

/** Calls `load` now, on every change on the server, and after a reconnect. Returns whether the stream is up. */
export function useLive(load: () => void): boolean {
  const [connected, setConnected] = useState(true);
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
      setConnected(true);
      soon();
    };
    stream.onerror = () => setConnected(false);
    return () => {
      stream.close();
      window.clearTimeout(timer);
    };
  }, [load]);
  return connected;
}
