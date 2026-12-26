// Moving between screens without a page load. Six screens do not need a router library.
import { useEffect, useState, type MouseEvent } from 'react';

const listeners = new Set<() => void>();
/** The screen changed, and its heading has not taken the keyboard focus yet. */
let arrived = false;
let path = window.location.pathname;
function changed(): void {
  if (path !== window.location.pathname) arrived = true;
  path = window.location.pathname;
  listeners.forEach((l) => l());
}
window.addEventListener('popstate', changed); // the browser's Back and Forward

/** The screen changed without a new address: the door opened. */
export function enter(): void {
  arrived = true;
}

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

/**
 * For the heading of a screen: <h1 tabIndex={-1} ref={arrive}>. After a page load the browser starts at the top by itself.
 * After a step inside the app the link that was pressed is gone, so the keyboard and the screen reader go on from here.
 */
export function arrive(heading: HTMLElement | null): void {
  if (!heading || !arrived) return;
  arrived = false;
  heading.focus({ preventScroll: true });
}

/** The list as it was last filtered, so "All shipments" returns to it. `find` is what was typed into its search field: it may
 *  be a phone number, so it lives here and never in the address bar. */
export const lastList = {
  /** Kept for the tab, so that it survives a reload. It holds filters, never what was typed. */
  get url(): string {
    try {
      return sessionStorage.getItem('last list') ?? '/console';
    } catch {
      return '/console';
    }
  },
  set url(url: string) {
    try {
      sessionStorage.setItem('last list', url);
    } catch {
      /* storage may be unavailable */
    }
  },
  find: '',
  /** What was on screen and how far down, so that Back from a shipment returns to the same row and not to the top. Only while the page lives. */
  kept: undefined as { of: string; list: any; tally: any; pages: number } | undefined,
  y: 0,
};

/** For <a onClick={follow}>: a plain click stays in the app, Ctrl-click still opens a new tab. */
export function follow(e: MouseEvent<HTMLAnchorElement>): void {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  go(e.currentTarget.href);
  window.scrollTo(0, 0);
}
