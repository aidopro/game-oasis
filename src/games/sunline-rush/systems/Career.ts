import { submitScore, topScores } from '../../../shared/leaderboard';
import { TRACKS } from '../game/Track';

export type Mode = 'gp' | 'ta' | 'quick';
export const MODE_LABEL: Record<Mode, string> = { gp: '월드 그랑프리', ta: '랭킹 배틀', quick: '퀵 레이스' };
export const GP_POINTS = [10, 6, 4, 2];

/** What to run after a page (re)load. Lives in the URL hash so it survives reloads inside sandboxed frames. */
export type Session = { mode: Mode; track: string; round: number; points: Record<string, number>; go: boolean };

export function readSession(): Session {
  const h = new URLSearchParams(location.hash.slice(1));
  const q = new URLSearchParams(location.search);
  const mode = (h.get('m') as Mode) || 'quick';
  const points: Record<string, number> = {};
  for (const kv of (h.get('p') ?? '').split(',').filter(Boolean)) {
    const [k, v] = kv.split(':');
    points[k] = Number(v) || 0;
  }
  return {
    mode: ['gp', 'ta', 'quick'].includes(mode) ? mode : 'quick',
    track: h.get('t') ?? q.get('track') ?? TRACKS[0].id,
    round: Number(h.get('r')) || 0,
    points,
    go: h.get('go') === '1',
  };
}

/** Switch to another track/mode: rewrite the hash and reload (each track builds its own world). */
export function launch(s: Omit<Session, 'go'>, go = true): void {
  const p = Object.entries(s.points).map(([k, v]) => `${k}:${v}`).join(',');
  const h = new URLSearchParams({ m: s.mode, t: s.track, r: String(s.round), p, go: go ? '1' : '0' });
  location.hash = h.toString();
  location.reload();
}

// ---------- personal records (this device) ----------
export type Run = { total: number; lap: number; at: number; mode: Mode };

function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function myRuns(track: string): Run[] {
  try {
    return JSON.parse(store()?.getItem(`sunline.rec.${track}`) ?? '[]') as Run[];
  } catch {
    return [];
  }
}

/** Keeps the 5 fastest totals; returns the 1-based rank of this run or 0 if it didn't make the list. */
export function saveRun(track: string, run: Run): number {
  const list = [...myRuns(track), run].sort((a, b) => a.total - b.total).slice(0, 5);
  try {
    store()?.setItem(`sunline.rec.${track}`, JSON.stringify(list));
  } catch {
    /* storage blocked: records just aren't kept */
  }
  return list.indexOf(run) + 1;
}

export { nickname, setNickname } from '../../../shared/leaderboard';

// ---------- online ranking: shared Game Oasis boards (sunline-<track>) ----------
export type Entry = { id: string; name: string; total: number; lap: number; at: number };

export async function topTen(track: string): Promise<Entry[] | null> {
  const { entries } = await topScores(`sunline-${track}`, 'asc', 10);
  return entries.map((e) => ({ id: e.mine ? 'me' : e.name, name: e.name, total: e.score, lap: 0, at: e.at }));
}

/** Every finished race goes to the shared board; returns true when it reached the online server. */
export async function submit(track: string, name: string, total: number, _lap: number): Promise<boolean> {
  return (await submitScore(`sunline-${track}`, total, 'asc', name || 'RACER')).sent;
}

export async function myId(): Promise<string | null> {
  return 'me';
}
