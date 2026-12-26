// The desk's moving parts, without an animation library: a number that counts to its value, a ring that fills,
// and a flag that is true for a moment after something changed. Everything else that moves is plain CSS.
import { useEffect, useRef, useState } from 'react';

/** People who asked their system for less motion get the final value at once. */
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Grey shapes where something will stand in a moment, in about its size: the page does not jump when it comes. */
export const Skeleton = ({ of, n }: { of: 'glance-waits' | 'figures-wait' | 'rows' | 'panels' | 'case-waits'; n: number }) => (
  <ul className={of + ' to-come'} aria-hidden="true">
    {Array.from({ length: n }, (_, i) => (
      <li key={i} className="skeleton" />
    ))}
  </ul>
);

/** The number on its way from what is on screen to `target`. Starts at 0, so a fresh screen counts up. */
export function useCountUp(target: number, ms = 700): number {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = from.current;
    if (start === target || still()) {
      from.current = target;
      setShown(target);
      return;
    }
    const began = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const done = Math.min(1, (now - began) / ms);
      // Fast at first, slow at the end: the eye can read the last digits as they settle.
      const value = start + (target - start) * (1 - (1 - done) ** 3);
      from.current = value;
      setShown(value);
      if (done < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, ms]);
  return shown;
}

const whole = (n: number) => Math.round(n).toLocaleString('en-IN');

/** A figure that counts up to its value. `format` turns the running number into text, for rupees or minutes. */
export function Count({ value, format = whole }: { value: number; format?: (n: number) => string }) {
  return <>{format(useCountUp(value))}</>;
}

/** A share of 100 as a ring. The number itself stands next to it as text; the ring is decoration for the eye. */
export function Ring({ pct }: { pct: number }) {
  const r = 15;
  const around = 2 * Math.PI * r;
  const shown = useCountUp(Math.max(0, Math.min(100, pct)));
  return (
    <svg className="ring" viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r={r} />
      <circle className="ring-value" cx="18" cy="18" r={r} strokeDasharray={around} strokeDashoffset={around * (1 - shown / 100)} />
    </svg>
  );
}

/** True for a moment after `value` changed, so the row it belongs to can light up. Not on the first render. */
export function useChanged(value: unknown, ms = 1600): boolean {
  const [on, setOn] = useState(false);
  const last = useRef(value);
  useEffect(() => {
    if (last.current === value) return;
    last.current = value;
    setOn(true);
    const timer = window.setTimeout(() => setOn(false), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return on;
}
