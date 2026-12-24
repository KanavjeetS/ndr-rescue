// Moving between screens without a page load. Six screens do not need a router library.
import { useEffect, useState, type MouseEvent } from 'react';

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
window.addEventListener('popstate', changed); // the browser's Back and Forward

export function go(url: string, replace = false): void {
  window.history[replace ? 'replaceState' : 'pushState'](null, '', url);
  changed();
}

/** The current address, as "/console?state=WITH_OPS". The component renders again whenever it changes. */
export function useUrl(): URL {
  const [href, setHref] = useState(window.location.href);
  useEffect(() => {
    const l = () => setHref(window.location.href);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return new URL(href);
}

/** The list as it was last filtered, so "All shipments" returns to it. */
export const lastList = { url: '/console' };

/** For <a onClick={follow}>: a plain click stays in the app, Ctrl-click still opens a new tab. */
export function follow(e: MouseEvent<HTMLAnchorElement>): void {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  go(e.currentTarget.href);
  window.scrollTo(0, 0);
}
