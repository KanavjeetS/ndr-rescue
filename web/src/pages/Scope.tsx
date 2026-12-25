// Whose chats a screen counts, and since when. The list and the numbers share these switches, and both live in the address
// bar. Without a choice only the TMS's own traffic counts: a test chat is not a rescue.
import { go, useUrl } from '../nav.ts';

export type Sources = { live: number; demo: number; eval: number };
/** `waiting`: how many chats behind this choice need a person. */
type Choice = [value: string, name: string, waiting?: number];
const PERIOD: Choice[] = [
  ['today', 'Today'],
  ['7d', '7 days'],
  ['', 'All days'],
];

/** The address of another desk screen that keeps the switches as they are. */
export function withScope(path: string, from: URLSearchParams, change: Record<string, string> = {}): string {
  const next = new URLSearchParams();
  for (const key of ['source', 'period']) {
    const v = change[key] ?? from.get(key);
    if (v) next.set(key, v);
  }
  return path + (next.size ? '?' + next : '');
}

function Switch({ name, choices }: { name: string; choices: [key: string, options: Choice[]] }) {
  const { pathname, searchParams } = useUrl();
  const [key, options] = choices;
  function set(v: string) {
    const next = new URLSearchParams(searchParams);
    if (v) next.set(key, v);
    else next.delete(key);
    go(pathname + (next.size ? '?' + next : ''), true);
  }
  return (
    <div className="tabs" role="group" aria-label={name}>
      {options.map(([v, text, waiting = 0]) => (
        <button key={v} type="button" aria-pressed={(searchParams.get(key) ?? '') === v} onClick={() => set(v)}>
          {text}
          {waiting > 0 && (
            <b className="waiting">
              {waiting}
              <span> waiting</span>
            </b>
          )}
        </button>
      ))}
    </div>
  );
}

/** `need`: customers who have written and wait for a person, by whose they are. Said on the choice that is not on screen: its queue is easy to forget. */
export function Scope({ sources, need }: { sources?: Sources; need?: { live: number; demo: number } }) {
  const chosen = useUrl().searchParams.get('source');
  const unseen = (source: 'live' | 'demo') => (chosen === 'all' || (chosen ?? 'live') === source ? 0 : need?.[source]);
  // The organisers' test traffic is a choice only where there is any.
  const evals: Choice[] = sources?.eval || chosen === 'eval' ? [['eval', 'Eval hooks']] : [];
  return (
    <div className="scope">
      <Switch
        name="Whose chats"
        choices={['source', [['', 'TMS traffic', unseen('live')], ['demo', 'Test chats', unseen('demo')], ...evals, ['all', 'All']]]}
      />
      <Switch name="Opened" choices={['period', PERIOD]} />
    </div>
  );
}

/** Messages went out and not one answer came. On the sandbox that is no fault: nobody is there to answer. */
export function NobodyThere({ m }: { m: { contacted: number; replied: number; sources: Sources } }) {
  const { pathname, searchParams } = useUrl();
  if (m.replied || m.contacted < 20 || searchParams.get('source') || !m.sources.demo) return null;
  return (
    <p className="nobody" role="note">
      <span>
        <b>No customer has answered yet.</b> The TMS sandbox invents its customers, so nobody is there to answer, and after one reminder each chat
        goes to the desk. In the test chats people do answer.
      </span>
      <button type="button" onClick={() => go(withScope(pathname, searchParams, { source: 'demo' }), true)}>
        Show the test chats
      </button>
    </p>
  );
}

/** Why there is nothing to see, and the way to something. A new visitor must not take an empty desk for a broken one. */
export function NothingYet({ sources, children }: { sources: Sources; children?: React.ReactNode }) {
  const { pathname, searchParams } = useUrl();
  const period = searchParams.get('period');
  const source = searchParams.get('source') ?? '';
  const count = source === 'all' ? sources.live + sources.demo + sources.eval : (sources[(source || 'live') as keyof Sources] ?? 0);
  const show = (change: Record<string, string>) => go(withScope(pathname, searchParams, change), true);
  if (count && period) {
    return (
      <div className="nothing">
        <p>{period === 'today' ? 'No chat was opened today.' : 'No chat was opened in the last 7 days.'}</p>
        <button type="button" className="primary" onClick={() => show({ period: '' })}>
          Show all days
        </button>
      </div>
    );
  }
  return (
    <div className="nothing">
      <p>
        {source === '' ? (
          <>No failed delivery has come in from the TMS yet. The desk asks for new ones every minute.</>
        ) : (
          'No test chat yet. Open one on the start page, or let some customers write: Demo, on the right.'
        )}
      </p>
      {source === '' && sources.demo > 0 && (
        <button type="button" className="primary" onClick={() => show({ source: 'demo', period: '' })}>
          {sources.demo === 1 ? 'Show the test chat' : `Show the ${sources.demo.toLocaleString('en-IN')} test chats`}
        </button>
      )}
      {children}
    </div>
  );
}
