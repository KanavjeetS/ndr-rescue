// The opening of the app: the parcel lands, gets its tape and starts to talk, then four layers lift off the screen.
// Once per visit, on the start page and the desk. Never over a customer's chat or a call: they came to read, not to watch.
// It covers a screen that loads underneath, it takes no clicks and ends at the first one, and whoever asked for less motion does not get it.
import { useEffect, useState } from 'react';
import { Mark } from './icons.tsx';

const SEEN = 'opened';
function firstTime(): boolean {
  try {
    if (/^\/(c|call)\//.test(window.location.pathname) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    if (sessionStorage.getItem(SEEN)) return false;
    sessionStorage.setItem(SEEN, '1');
    return true;
  } catch {
    return false; // without storage it would come back on every page
  }
}
const first = firstTime(); // asked once per page load, not once per render

export function Opening() {
  const [on, setOn] = useState(first);
  // Whoever presses something wants to get on with it.
  useEffect(() => {
    if (!on) return;
    const end = () => setOn(false);
    const presses = ['pointerdown', 'keydown'] as const;
    presses.forEach((p) => window.addEventListener(p, end));
    return () => presses.forEach((p) => window.removeEventListener(p, end));
  }, [on]);
  if (!on) return null;
  return (
    <div className="opening" aria-hidden="true">
      <i className="layer brownie" onAnimationEnd={() => setOn(false)} />
      <i className="layer coffee" />
      <i className="layer caramel" />
      <div className="layer cream">
        <Mark />
        <p>Dellivery</p>
      </div>
    </div>
  );
}
