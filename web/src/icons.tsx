// The one icon set of all screens: drawn on a grid of 24, one line weight, round ends. No second set, no emoji.
import { ACTION } from './labels.ts';

const PATHS = {
  box: 'M4 8l8-4 8 4v8.5L12 21l-8-4.500z M4 8l8 4.300L20 8 M12 12.300V21',
  chart: 'M5 20v-7 M12 20V5 M19 20v-10',
  store:
    'M4.500 10v9.500h15V10 M3 10l2-5.500h14L21 10c0 3-4.500 3-4.500 0 0 3-4.500 3-4.500 0 0 3-4.500 3-4.500 0 0 3-4.500 3-4.500 0z M10 19.500v-5h4v5',
  chat: 'M20 12a7.500 7 0 0 1-11 6.200L4 20l1.600-4.200A7.200 7 0 1 1 20 12z',
  phone: 'M6.500 4h3l1.500 4.500-2 1.500a11 11 0 0 0 5 5l1.500-2 4.500 1.500v3a2 2 0 0 1-2.200 2A16 16 0 0 1 4.500 6.200 2 2 0 0 1 6.500 4z',
  phoneOff: 'M3.500 15.500l1-3C9 9.500 15 9.500 19.500 12.500l1 3-3.700 1-1.300-2.700a11 11 0 0 0-7 0L7.200 16.500z',
  pin: 'M12 21s6.500-5.800 6.500-11a6.500 6.500 0 0 0-13 0C5.500 15.200 12 21 12 21z M12 12.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z',
  cash: 'M3.500 7h17v10h-17z M12 14.300a2.300 2.300 0 1 0 0-4.600 2.300 2.300 0 0 0 0 4.600z M6.500 10v4 M17.500 10v4',
  clock: 'M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17z M12 7.500V12l3 2',
  calendar: 'M4.500 6h15v14h-15z M4.500 10.500h15 M8.500 3.500V7 M15.500 3.500V7',
  check: 'M5 12.500l4.500 4.500L19 7.500',
  cross: 'M6 6l12 12 M18 6L6 18',
  stop: 'M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17z M6.200 6.200l11.600 11.600',
  back: 'M9 6L4.500 10.500 9 15 M4.500 10.500H15a4.500 4.500 0 0 1 0 9h-4',
  person: 'M12 11.500a3.800 3.800 0 1 0 0-7.500 3.800 3.800 0 0 0 0 7.500z M4.500 20.500c.6-4 3.600-6 7.500-6s6.900 2 7.500 6',
  headset:
    'M4.500 14v-2a7.500 7.500 0 0 1 15 0v2 M4.500 13.500H8V19H6a1.500 1.500 0 0 1-1.500-1.500z M19.500 13.500H16V19h2a1.500 1.500 0 0 0 1.500-1.500z M18 19c0 1.500-1.500 2.200-4 2.200',
  search: 'M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13z M15.300 15.300L20.500 20.500',
  filter: 'M4 7h16 M7 12h10 M10 17h4',
  risk: 'M12 4v16 M6 10l6-6 6 6',
  out: 'M10 4.500H5v15h5 M15 8l4 4-4 4 M19 12H9.500',
  send: 'M4 11.500L20 4.500 14 20l-3-6.500z M11 13.500l4-4',
  left: 'M10.500 6L4.500 12l6 6 M4.500 12h15',
  right: 'M13.500 6l6 6-6 6 M19.500 12h-15',
  down: 'M6 9.500l6 6 6-6',
  eye: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z M12 14.700a2.700 2.700 0 1 0 0-5.400 2.700 2.700 0 0 0 0 5.400z',
  copy: 'M8.500 8.500h11v11h-11z M15.500 8.500v-4h-11v11h4',
  play: 'M7.500 5l11 7-11 7z',
  shirt: 'M8.500 4L3.500 7l2 4 2-1v10h9V10l2 1 2-4-5-3c-1 2-6 2-7 0z',
  kurta: 'M8.500 3.500L4 6l1.500 5.500L8 10.500 7 20.500h10l-1-10 2.500 1L20 6l-4.500-2.500L12 6z M12 6v6',
  bottle: 'M9.500 3.500h5V7h-5z M9.500 7C7.500 8 7 9.500 7 11.500v7a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-7C17 9.500 16.500 8 14.500 7 M7 13h10',
  lipstick: 'M9.500 12V7l5-3.500V12 M8 12h8v8.500H8z M8 16h8',
  earbuds: 'M8 4.500a3 3 0 1 0 0 6h1.500v9H7.500v-9 M16 4.500a3 3 0 1 1 0 6h-1.500v9h2v-9',
  pillow: 'M4.500 6.500c3 1.200 12 1.200 15 0 1.200 3 1.200 8 0 11-3-1.200-12-1.200-15 0-1.200-3-1.200-8 0-11z',
  trimmer: 'M8.500 9h7l-1 11.500h-5z M8.500 9V6h7v3 M9.500 6V3.500 M12 6V3.500 M14.500 6V3.500 M12 12.500v3',
} as const;
export type IconName = keyof typeof PATHS;

/** Decoration for the eye: the words beside it say the same. */
export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);

/** Our sign, the same drawing as the app icon (web/public/icon.svg): a parcel that is a speech bubble. The parts have names, because the opening moves them. */
export const Mark = () => (
  <svg className="mark" viewBox="0 0 48 48" aria-hidden="true">
    <rect className="mark-ground" width="48" height="48" rx="13" />
    <path className="mark-parcel" d="M14 10h20a5 5 0 0 1 5 5v14a5 5 0 0 1-5 5H22l-8 6.500V34a5 5 0 0 1-5-5V15a5 5 0 0 1 5-5z" />
    <path className="mark-tape" d="M20 10h8v9.500l-4-2.500-4 2.500z" />
    <g className="mark-dots">
      <circle cx="17" cy="26" r="2.200" />
      <circle cx="24" cy="26" r="2.200" />
      <circle cx="31" cy="26" r="2.200" />
    </g>
  </svg>
);

/** Why a delivery failed. */
export const REASON_ICON: Record<string, IconName> = {
  CUSTOMER_NOT_REACHABLE: 'phoneOff',
  ADDRESS_ISSUE: 'pin',
  COD_NOT_READY: 'cash',
  CUSTOMER_REFUSED: 'cross',
  FUTURE_DELIVERY_REQUESTED: 'calendar',
};

const PRODUCT: [name: RegExp, icon: IconName][] = [
  [/kurta|kurti|dress|saree/i, 'kurta'],
  [/shirt|tee|hoodie|top/i, 'shirt'],
  [/earbud|headphone|audio|speaker/i, 'earbuds'],
  [/pillow|mattress|bed|cushion/i, 'pillow'],
  [/trimmer|shaver|razor/i, 'trimmer'],
  [/lipstick|kajal|lip/i, 'lipstick'],
  [/wash|serum|cream|oil|shampoo|lotion/i, 'bottle'],
];
/** What is in the parcel, on a tile of one shape. The TMS sends no photos, and an invented one would show something else than what was ordered. */
export const Product = ({ name, away = false }: { name: string; away?: boolean }) => (
  <span className={'tile' + (away ? ' away' : '')} aria-hidden="true">
    <Icon name={PRODUCT.find(([words]) => words.test(name))?.[1] ?? 'box'} />
  </span>
);

const TONE: Record<string, IconName> = { white: 'clock', green: 'check', yellow: 'person', pink: 'stop' };
/** A status. The icon and the words carry it, the colour comes last: it reads the same in black and white. */
export const Tag = ({ text, tone }: { text: string; tone: string }) => (
  <b className={'tag ' + tone}>
    <Icon name={tone === 'pink' && text.startsWith(ACTION.rto) ? 'back' : TONE[tone]} />
    {text}
  </b>
);
