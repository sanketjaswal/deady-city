// Sitero 26 platform link: decides if this is a TRIAL or a FINAL run, and
// sends the final score to the platform's backend.
//
// Link params (set by the platform):
//   id        "email|name|team"      → FINAL run when it holds a valid email + name
//   game      leaderboard game name  (default "Dead City")
//   admin     base64 of the score API URL (…/submitscore)
//   platform  base64 of the leaderboard page URL
//   test=1    developer check: the platform validates but saves nothing
// No (valid) id → TRIAL run: play freely, the score is never sent anywhere.

const decode = (v) => {
  if (!v) return '';
  try {
    // links may turn '+' into spaces or use the URL-safe alphabet
    let s = v.trim().replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const out = atob(s).trim();
    return /^https?:\/\//i.test(out) ? out : '';
  } catch {
    return '';
  }
};

export function readSession(search = location.search) {
  const q = new URLSearchParams(search);
  const id = (q.get('id') || '').trim();
  const [email = '', name = '', team = ''] = id.split('|').map((s) => s.trim());
  const emailOk = /^[^\s@|]+@[^\s@|]+\.[a-z]{2,}$/i.test(email);
  const final = emailOk && name.length > 0;
  return {
    final,
    mode: final ? 'final' : 'trial',
    id: final ? id : '',
    email: final ? email : '',
    name: final ? name : '',
    team: final ? team : '',
    game: (q.get('game') || 'Dead City').trim(),
    api: decode(q.get('admin')),
    board: decode(q.get('platform')),
    test: q.get('test') === '1',
  };
}

// key that marks "this player already finished their final run" on this device
export const doneKey = (S) => `bc-final:${S.game}:${S.id.toLowerCase()}`;

// POST the final score. Resolves { ok, messages } and never throws.
export async function submitScore(S, score, timeTaken) {
  if (!S.final) return { ok: false, messages: ['Trial run: score not saved'] };
  if (!S.api) return { ok: false, messages: ['The game link has no score address. Please contact the organiser.'] };
  const body = { id: S.id, gname: S.game, score: Math.round(score), timeTaken: Math.round(timeTaken * 10) / 10 };
  if (S.test) body.test = true;
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 15000);
    const r = await fetch(S.api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
    clearTimeout(to);
    const data = await r.json().catch(() => null);
    const messages = Array.isArray(data) ? data.map(String) : data && typeof data === 'object' ? [String(data.message || data.error || JSON.stringify(data))] : [];
    console.info('[platform] submitscore', r.status, messages);
    return { ok: r.ok, messages };
  } catch (e) {
    console.warn('[platform] submitscore failed', e);
    return { ok: false, messages: ['No connection. Check your internet and try again.'] };
  }
}
