// What the product does, in one picture: the parcel leaves a shut door, turns round, and arrives.

/** `bare`: without a ground of its own, where the page has the four colours already. */
export const Road = ({ bare = false }: { bare?: boolean }) => (
  <svg className="road" viewBox="0 0 380 234" preserveAspectRatio={bare ? 'xMidYMid meet' : 'xMidYMid slice'} aria-hidden="true">
    <defs>
      <linearGradient id="layers" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#fbe6c6" />
        <stop offset="0.38" stopColor="#e08a2c" />
        <stop offset="0.72" stopColor="#7a4526" />
        <stop offset="1" stopColor="#341a10" />
      </linearGradient>
    </defs>
    {!bare && <rect width="380" height="234" fill="url(#layers)" />}
    <path className="track" d="M58 62 C 150 12, 332 18, 320 82 C 310 136, 112 92, 122 142 C 130 184, 220 174, 322 174" />
    <circle className="ground" cx="58" cy="62" r="27" />
    <path className="pic" transform="translate(46 50)" d="M6 6l12 12 M18 6L6 18" />
    <circle className="ground done" cx="322" cy="174" r="27" />
    <path className="pic" transform="translate(310 162)" d="M5 12.500l4.500 4.500L19 7.500" />
    <g className="van">
      <g transform="translate(-28 -28)">
        <svg width="56" height="56" viewBox="0 0 48 48">
          <rect width="48" height="48" rx="13" fill="#341a10" />
          <path fill="#fff1d9" d="M14 10h20a5 5 0 0 1 5 5v14a5 5 0 0 1-5 5H22l-8 6.500V34a5 5 0 0 1-5-5V15a5 5 0 0 1 5-5z" />
          <path fill="#e08a2c" d="M20 10h8v9.500l-4-2.500-4 2.500z" />
        </svg>
      </g>
    </g>
  </svg>
);
