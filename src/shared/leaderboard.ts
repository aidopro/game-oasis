import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';

/**
 * Shared scores. With Supabase configured every player sees the same boards;
 * otherwise everything stays in this browser's localStorage.
 * ponytail: no server-side score validation; add a Supabase edge function if cheating shows up.
 */
export type Entry = { name: string; score: number; at: number; mine?: boolean };
export type Order = 'asc' | 'desc';

export const online = () => Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
function readJson<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(store()?.getItem(key) ?? 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
}
function writeJson(key: string, v: unknown) {
  try {
    store()?.setItem(key, JSON.stringify(v));
  } catch {
    /* storage blocked */
  }
}

export const cleanName = (n: string) => n.replace(/[<>&"'`]/g, '').trim().slice(0, 12) || 'PLAYER';
export function nickname(): string {
  return (store()?.getItem('oasis.nick') ?? '').slice(0, 12);
}
export function setNickname(n: string) {
  try {
    store()?.setItem('oasis.nick', cleanName(n));
  } catch {
    /* ignore */
  }
}

const better = (order: Order) => (a: number, b: number) => (order === 'asc' ? a - b : b - a);

export function localRuns(board: string): Entry[] {
  return readJson<Entry[]>(`oasis.lb.${board}`, []);
}
export function localBest(board: string, order: Order): number | null {
  const r = [...localRuns(board)].sort((a, b) => better(order)(a.score, b.score))[0];
  return r ? r.score : null;
}

async function rest(path: string, init?: RequestInit): Promise<Response> {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!r.ok) throw new Error(`supabase ${r.status}`);
  return r;
}

/** Top entries for a board, best first, one line per player. Falls back to local runs when offline. */
export async function topScores(board: string, order: Order, limit = 10): Promise<{ entries: Entry[]; online: boolean }> {
  const me = nickname();
  if (online()) {
    try {
      const r = await rest(`scores?board=eq.${encodeURIComponent(board)}&select=name,score,created_at&order=score.${order}&limit=${limit * 5}`);
      const rows = (await r.json()) as { name: string; score: number; created_at: string }[];
      const seen = new Set<string>();
      const entries: Entry[] = [];
      for (const row of rows) {
        if (seen.has(row.name)) continue;
        seen.add(row.name);
        entries.push({ name: row.name, score: Number(row.score), at: Date.parse(row.created_at), mine: row.name === me });
        if (entries.length >= limit) break;
      }
      return { entries, online: true };
    } catch {
      /* fall through to local */
    }
  }
  const entries = [...localRuns(board)]
    .sort((a, b) => better(order)(a.score, b.score))
    .slice(0, limit)
    .map((e) => ({ ...e, mine: true }));
  return { entries, online: false };
}

export type Recent = { board: string; name: string; score: number; at: number };

/** Latest records across all boards (dashboard feed). */
export async function recentScores(limit = 12): Promise<Recent[]> {
  if (online()) {
    try {
      const r = await rest(`scores?select=board,name,score,created_at&order=created_at.desc&limit=${limit}`);
      const rows = (await r.json()) as { board: string; name: string; score: number; created_at: string }[];
      return rows.map((x) => ({ board: x.board, name: x.name, score: Number(x.score), at: Date.parse(x.created_at) }));
    } catch {
      /* local */
    }
  }
  return readJson<Recent[]>('oasis.recent', []).slice(0, limit);
}

/** Distinct players and total runs on a board. */
export async function boardStats(board: string): Promise<{ players: number; runs: number }> {
  if (online()) {
    try {
      const r = await rest(`scores?board=eq.${encodeURIComponent(board)}&select=name&limit=5000`);
      const rows = (await r.json()) as { name: string }[];
      return { players: new Set(rows.map((x) => x.name)).size, runs: rows.length };
    } catch {
      /* local */
    }
  }
  const n = readJson<Recent[]>('oasis.recent', []).filter((x) => x.board === board).length;
  return { players: n ? 1 : 0, runs: n };
}

/**
 * Records a finished run. Always kept locally (top 10 per board); sent online when configured.
 * Returns the run's place on the local list (1-based, 0 = not in it) and whether it is a new personal best.
 */
export async function submitScore(board: string, score: number, order: Order, name = nickname()): Promise<{ localRank: number; personalBest: boolean; sent: boolean }> {
  if (!Number.isFinite(score) || score <= 0) return { localRank: 0, personalBest: false, sent: false };
  const prevBest = localBest(board, order);
  const run: Entry = { name: cleanName(name), score, at: Date.now() };
  const list = [...localRuns(board), run].sort((a, b) => better(order)(a.score, b.score)).slice(0, 10);
  writeJson(`oasis.lb.${board}`, list);
  writeJson('oasis.recent', [{ board, name: run.name, score, at: run.at }, ...readJson<Recent[]>('oasis.recent', [])].slice(0, 60));

  let sent = false;
  if (online()) {
    try {
      await rest('scores', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ board, name: run.name, score }) });
      sent = true;
    } catch {
      sent = false;
    }
  }
  const personalBest = prevBest === null || better(order)(score, prevBest) < 0;
  return { localRank: list.indexOf(run) + 1, personalBest, sent };
}

/** Contact / bug report. Returns false when there is no online inbox (caller falls back to a GitHub issue). */
export async function sendReport(r: { kind: string; game: string; name: string; contact: string; message: string }): Promise<boolean> {
  if (!online()) return false;
  try {
    await rest('reports', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ ...r, page: location.href.slice(0, 300), ua: navigator.userAgent.slice(0, 200) }),
    });
    return true;
  } catch {
    return false;
  }
}
