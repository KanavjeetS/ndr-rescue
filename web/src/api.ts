// Typed client for the server API. Every endpoint here already exists and is covered by tests/flows.test.ts.
// The login itself is in a cookie that no script can read, ours included. What we keep is whose it is and until when: "name|time".
const VISIT_KEY = 'desk_visit';
/** Fired on window when the server no longer accepts our login. Its detail says what did not get through. */
export const LOGGED_OUT = 'ops-logged-out';
export type Lost = 'nothing' | 'message' | 'change';

function getVisit(): string {
  try {
    return localStorage.getItem(VISIT_KEY) ?? '';
  } catch {
    return '';
  }
}
export function setVisit(visit: string): void {
  try {
    localStorage.setItem(VISIT_KEY, visit);
    localStorage.removeItem('ops_token'); // here lay the whole login until 26 Dec 2026
  } catch {
    /* storage may be unavailable */
  }
}

/** The name that goes on whatever this browser does at the desk, or '' without a login. */
export function signedInAs(): string {
  const [name, until] = getVisit().split('|');
  return Number(until) > Date.now() ? name : '';
}

/** An answer other than "fine". `body` is what the server said about it; without a body there was no answer at all. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly body: Record<string, unknown> | null,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const visit = getVisit();
  const send = async (signal?: AbortSignal) => {
    const answer = await fetch(url, {
      method,
      signal,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { res: answer, text: await answer.text() };
  };
  // A connection can hang or break off; through Vercel we have seen it. Reading twice does no harm, so a read is asked once more.
  // A message or a booking never is: the first one may have arrived.
  const { res, text } = await (method === 'GET' ? send(AbortSignal.timeout(8000)).catch(() => send()) : send()).catch((e: Error) => {
    throw new ApiError(e.message, null);
  });
  let json: unknown = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* not ours: an error page of a proxy */
  }
  // Another tab may have signed in again since this call went out. Then only the old login is over, not the new one.
  if (res.status === 401 && visit && visit === getVisit() && url !== '/api/ops/login') {
    setVisit('');
    const detail: Lost = method === 'GET' || url.endsWith('/search') ? 'nothing' : url.endsWith('/messages') ? 'message' : 'change';
    window.dispatchEvent(new CustomEvent(LOGGED_OUT, { detail }));
  }
  if (!res.ok) throw new ApiError((json as { error?: string }).error ?? `HTTP ${res.status}`, json as Record<string, unknown>);
  return json as T;
}

/** What the simulated call says next, and the keys it offers (server/src/agent/call.ts). */
export type CallPrompt = { language: string; say: string; keys: { key: string; text: string }[]; at: string; over: boolean };

export const api = {
  health: () => request<{ ok: boolean; eval_hooks: boolean; llm: string; time: string }>('GET', '/health'),
  // Ops console
  login: async (name: string, password = '') => {
    const { user, until } = await request<{ user: string; until: number }>('POST', '/api/ops/login', { name, password });
    setVisit(`${user}|${until}`);
  },
  logout: () => request('POST', '/api/ops/logout'),
  /** `find` may be a customer's phone number, so it goes in the body: addresses end up in access logs. */
  conversations: (query: Record<string, string> = {}, find = '') =>
    find
      ? request<{ me: string; total: number; conversations: any[] }>('POST', '/api/ops/conversations/search', { ...query, find })
      : request<{ me: string; total: number; conversations: any[] }>('GET', '/api/ops/conversations?' + new URLSearchParams(query)),
  /** `reveal`: '1' opens the customer's details and puts a line on the timeline, 'still' keeps an open screen up to date. */
  conversation: (id: string, reveal: '' | '1' | 'still' = '') => request<any>('GET', `/api/ops/conversations/${id}${reveal && '?reveal=' + reveal}`),
  /** `take`: yes, also from the colleague who has it. */
  takeover: (id: string, take = false) => request('POST', `/api/ops/conversations/${id}/takeover`, { take }),
  /** `anyway`: yes, although the customer still waits for an answer. */
  handback: (id: string, anyway = false) => request('POST', `/api/ops/conversations/${id}/handback`, { anyway }),
  closeChat: (id: string, note: string) => request('POST', `/api/ops/conversations/${id}/close`, { note }),
  /** `anyway`: the writer has read the warning about promises and means it. */
  opsMessage: (id: string, text: string, anyway = false) => request('POST', `/api/ops/conversations/${id}/messages`, { text, anyway }),
  /** `already`: the TMS has exactly this, so nothing was sent to it or to the customer. */
  opsAction: (id: string, action: Record<string, string | number>) =>
    request<{ already?: boolean }>('POST', `/api/ops/conversations/${id}/actions`, action),
  metrics: (query: Record<string, string> = {}) => request<any>('GET', '/api/ops/metrics?' + new URLSearchParams(query)),
  facets: () => request<{ brands: string[]; cities: string[]; reasons: string[] }>('GET', '/api/ops/facets'),
  brands: () => request<any>('GET', '/api/ops/brands'),
  saveBrand: (brand: string, config: unknown) => request<any>('PUT', `/api/ops/brands/${encodeURIComponent(brand)}`, config),
  testNdr: (body: Record<string, string | boolean>) => request<any>('POST', '/api/ops/test-ndr', body),
  simulate: (count: number, stand_in: boolean) => request<{ started: number; busy?: boolean }>('POST', '/api/ops/simulate', { count, stand_in }),
  opsStreamUrl: () => '/api/ops/stream',
  skipWait: (id: string) => request<{ did: 'reminder' | 'handoff' }>('POST', `/api/ops/conversations/${id}/skip-wait`),
  // Landing page
  /** `failing_since`: the TMS has given us no new test parcel since then. */
  demo: () => request<{ can_create: boolean; open_console: boolean; failing_since?: string }>('GET', '/api/demo'),
  demoChat: (body: { reason_code: string; language: string; stand_in?: boolean }) => request<{ chat_token: string }>('POST', '/api/demo/chat', body),
  // Customer chat
  chat: (token: string) => request<any>('GET', `/api/chat/${token}`),
  chatSend: (token: string, text: string, id: string) =>
    request<{ messages: { text: string }[] }>('POST', `/api/chat/${token}/messages`, { text, id }),
  callPlaced: (token: string) => request<{ rings: boolean; stand_in: boolean }>('POST', `/api/chat/${token}/voice`, { event: 'ring' }),
  callAnswered: (token: string) => request<CallPrompt>('POST', `/api/chat/${token}/voice`, { event: 'answer' }),
  callNotTaken: (token: string, event: 'declined' | 'no_answer') => request('POST', `/api/chat/${token}/voice`, { event }),
  callKey: (token: string, digit: string, at: string) => request<CallPrompt>('POST', `/api/chat/${token}/voice`, { event: 'key', digit, at }),
  chatStreamUrl: (token: string) => `/api/chat/${token}/stream`,
};
