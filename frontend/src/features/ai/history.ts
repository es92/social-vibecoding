/**
 * The Homeroom bot tab's History card (5 Nov 2026): your work in the past
 * tense, below Live this week. GET /api/ai/history reads the same threads the
 * lists above read, once they have left them (services/ai-history.js), so a
 * thread is in one place or the other and never both:
 *
 *   HISTORY
 *   ( All ) ( Changes ) ( Requests ) ( Votes ) ( Only you )
 *   October
 *   [tile] Garden club
 *     ✓ #392  Watering reminders                    Live Oct 24
 *     ✕ #380  Sign in with a code                        Closed
 *     ☑       A new card picture              You: yes · passed
 *   [tile] Book swap
 *     ✓ #31   Swap requests                          Live Oct 3
 *   September …
 *                Earlier months ⌄
 *
 * Months, then projects (./model.ts byProject, as every list on the page),
 * then rows, which are quiet as Live this week's are: a finished thing gets
 * no fill, and the word on the right is how it ended. The project chips at
 * the top narrow it like the rest; its own chips pick a kind, which were Me ›
 * Your work's three tabs (Your changes, Your requests, Your votes), plus your
 * private threads with Homeroom bot. That screen is gone; its addresses land
 * here (./filter-address.ts historyAddress).
 *
 * This module is the card's pure part and the hook that reads it; ./lists.tsx
 * draws it. A row's words are phrases, translated where they are drawn.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import type { SinceWeek } from '../dev-board/workshop/workshop';
import type { HistoryKind } from './filter-address';
import type { AiApp, Phrase } from './model';
import { inZone, zonedDay } from '../../lib/time-zone';

export interface HistoryRow {
  key: string;
  threadId?: number;
  rootId?: number;
  number: number | null;
  title: string | null;
  app: AiApp | null;
  href: string | null;
  at: string | null;
  /**
   * One of the four kinds its chips narrow to, or (24 Nov 2026, mobile 04)
   * `thread`: a thread you only wrote or were named in, which only All lists.
   */
  kind: HistoryKind | 'thread';
  outcome: 'live' | 'closed' | 'shipped' | 'merged' | 'passed' | 'withdrawn' | 'done' | 'put_away' | 'filed_shipped' | 'filed_closed';
  by?: 'you' | 'bot';
  myVote?: 'yes' | 'no';
  decision?: boolean;
  /** A change with no request of its own: its number is its PR's. */
  change?: boolean;
  /** A private project they are no longer in: only what they made stays. */
  left?: boolean;
  /** A private thread filed as a request: that request's number. */
  resultRef?: number;
}

export interface HistoryPage {
  rows: HistoryRow[];
  next: string | null;
}

/** Pure: the month a row finished in, as `YYYY-MM` in the reader's own time. */
export function monthKey(at: string | null | undefined): string {
  const d = new Date(String(at || ''));
  if (!Number.isFinite(d.getTime())) return '';
  // #6479: the zone picked in Settings › Language, else the device's.
  const { year, month } = zonedDay(d);
  return `${year}-${String(month).padStart(2, '0')}`;
}

/** Pure: the rows by month, newest month first, each month's rows in their order. */
export function byMonth<T extends { at: string | null }>(rows: readonly T[]): { key: string; at: string; rows: T[] }[] {
  const months: { key: string; at: string; rows: T[] }[] = [];
  const index = new Map<string, number>();
  for (const row of rows) {
    const key = monthKey(row.at);
    if (!key) continue;
    if (!index.has(key)) { index.set(key, months.length); months.push({ key, at: String(row.at), rows: [] }); }
    months[index.get(key)!].rows.push(row);
  }
  return months;
}

/** Pure: a day as History's rows say it, "Oct 24". */
export function shortDay(at: string | null | undefined, locale: string | undefined): string {
  const d = new Date(String(at || ''));
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleDateString(locale, inZone({ month: 'short', day: 'numeric' }));
}

const VOTE_WORDS: Record<string, Record<'yes' | 'no', string>> = {
  merged: { yes: 'messages:ai.history.yesMerged', no: 'messages:ai.history.noMerged' },
  closed: { yes: 'messages:ai.history.yesClosed', no: 'messages:ai.history.noClosed' },
  passed: { yes: 'messages:ai.history.yesPassed', no: 'messages:ai.history.noPassed' },
  withdrawn: { yes: 'messages:ai.history.yesWithdrawn', no: 'messages:ai.history.noWithdrawn' },
};

/** Pure: the word on the right of a History row: how it ended, and how you voted. */
export function historyWords(row: HistoryRow, locale?: string): Phrase {
  if (row.kind === 'vote' && row.myVote) {
    const words = VOTE_WORDS[row.outcome] || VOTE_WORDS.closed;
    return { id: words[row.myVote] };
  }
  switch (row.outcome) {
    case 'live': return { id: 'messages:ai.history.live', values: { date: shortDay(row.at, locale) } };
    case 'shipped': return { id: 'messages:ai.history.shipped' };
    case 'passed': return { id: 'messages:ai.history.passed' };
    case 'withdrawn': return { id: 'messages:ai.history.withdrawn' };
    case 'done': return { id: 'messages:ai.history.done' };
    case 'put_away': return { id: 'messages:ai.history.putAway' };
    case 'filed_shipped': return { id: 'messages:ai.history.filedShipped', values: { number: row.resultRef || '' } };
    case 'filed_closed': return { id: 'messages:ai.history.filedClosed', values: { number: row.resultRef || '' } };
    default: return { id: 'messages:ai.history.closed' };
  }
}

/** Pure: a History row's whole line (its tooltip): its project and number, as the lists' rows say them. */
export function historyTooltip(row: HistoryRow): Phrase {
  const project = row.app?.name || row.app?.slug || '';
  if (!row.app) return { id: 'messages:ai.short.private' };
  if (row.number) {
    return row.change && row.app.changesOnGithub
      ? { id: 'messages:ai.history.wherePr', values: { project, number: row.number } }
      : { id: 'messages:ai.row.where', values: { project, number: row.number } };
  }
  return { id: 'messages:ai.row.project', values: { project } };
}

/** Pure: which glyph a History row wears (./lists.tsx draws it). */
export function historyGlyph(row: HistoryRow): 'live' | 'closed' | 'request' | 'vote' | 'private' {
  if (row.kind === 'solo') return 'private';
  if (row.kind === 'vote') return 'vote';
  if (row.kind === 'request') return 'request';
  return row.outcome === 'live' ? 'live' : 'closed';
}

/**
 * Pure: the read History's first page asks for. One project picked: the
 * server narrows to it (its pages are that project's); several: every row,
 * which the card narrows as the other lists are narrowed.
 */
export function historyPath(opts: { projects: readonly string[]; kind: HistoryKind | null; before?: string | null; demo?: boolean }): string {
  const query = new URLSearchParams();
  if (opts.projects.length === 1) query.set('project', opts.projects[0]);
  if (opts.kind) query.set('kind', opts.kind);
  if (opts.before) query.set('before', opts.before);
  if (opts.demo) query.set('demo', '1');
  const qs = query.toString();
  return `/api/ai/history${qs ? `?${qs}` : ''}`;
}

export interface HistoryState {
  rows: HistoryRow[];
  /** More to read, from here (Earlier months). */
  next: string | null;
  /** The first page has been read (until then the card says nothing). */
  ready: boolean;
  loading: boolean;
  failed: boolean;
  more: () => void;
  retry: () => void;
}

/**
 * The card's rows: read once the page is shown to somebody signed in, again
 * whenever the projects picked or the kind change, and again on each showing
 * (`showing`), since things finish while you are elsewhere. Earlier months
 * reads the next page and adds it under what is drawn. A read that fails says
 * so (`failed`) and keeps what was drawn.
 */
export function useHistory({ showing, signedIn, projects, kind, demo }: {
  showing: number;
  signedIn: boolean;
  projects: readonly string[];
  kind: HistoryKind | null;
  demo: boolean;
}): HistoryState {
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  const seq = useRef(0);
  const projectsKey = projects.join(',');
  const read = useCallback(async (before: string | null, mine: number): Promise<HistoryPage | null> => {
    try {
      const res = await fetch(historyPath({ projects, kind, before, demo }), { credentials: 'same-origin' });
      if (!res.ok) return null;
      const body = await res.json() as Partial<HistoryPage>;
      if (mine !== seq.current) return null;
      return { rows: Array.isArray(body.rows) ? body.rows : [], next: typeof body.next === 'string' ? body.next : null };
    } catch {
      return null;
    }
  }, [projectsKey, kind, demo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!showing || !signedIn) return undefined;
    const mine = ++seq.current;
    setLoading(true);
    void read(null, mine).then((page) => {
      if (mine !== seq.current) return;
      setLoading(false);
      if (!page) { setFailed(true); setReady(true); return; }
      setFailed(false);
      setRows(page.rows);
      setNext(page.next);
      setReady(true);
    });
    return undefined;
  }, [showing, signedIn, read, again]);
  const more = useCallback(() => {
    if (!next || loading) return;
    const mine = seq.current;
    setLoading(true);
    void read(next, mine).then((page) => {
      if (mine !== seq.current) return;
      setLoading(false);
      if (!page) { setFailed(true); return; }
      setFailed(false);
      setRows((had) => {
        const seen = new Set(had.map((row) => row.key));
        return [...had, ...page.rows.filter((row) => !seen.has(row.key))];
      });
      setNext(page.next);
    });
  }, [next, loading, read]);
  const retry = useCallback(() => setAgain((n) => n + 1), []);
  return { rows, next, ready, loading, failed, more, retry };
}

// ── Done's earlier weeks (1 Dec 2026, one task list) ──────────────────────
//
// The tab's Done lists what went live this week, then every week before it
// as one row, each opening that week's page across every project, as the new
// Workshop's Done does for one (../dev-board/list/done-weeks.tsx). The weeks
// are the server's (GET /api/ai/history/weeks, services/ai-history.js
// weeksFor): what finished in each, filed by its Monday (00:00 UTC), with how
// many went live. A week is the Workshop's own `SinceWeek`, so its row and
// its page are the Workshop's (../dev-board/workshop/week-pages.tsx).

/** One week of the person's history, as the server says it. */
export interface HistoryWeek {
  /** Its Monday, 00:00 UTC (ISO). */
  start: string;
  /** How many of their things went live in it. */
  live: number;
  /** How many finished in it at all. */
  done: number;
  /** The read stopped inside it: its figures are floors. */
  partial?: boolean;
}

const WEEK_MS = 7 * 86400000;

/** Pure: a week's Monday as its address and query write it, YYYY-MM-DD. */
export function weekYmd(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function filterQuery(opts: { projects: readonly string[]; kind: HistoryKind | null; demo?: boolean }): URLSearchParams {
  const query = new URLSearchParams();
  if (opts.projects.length === 1) query.set('project', opts.projects[0]);
  if (opts.kind) query.set('kind', opts.kind);
  if (opts.demo) query.set('demo', '1');
  return query;
}

/** Pure: the read for the weeks, narrowed as History is (one project by the server, several by the list). */
export function weeksPath(opts: { projects: readonly string[]; kind: HistoryKind | null; demo?: boolean }): string {
  const qs = filterQuery(opts).toString();
  return `/api/ai/history/weeks${qs ? `?${qs}` : ''}`;
}

/** Pure: the read for one week's page. */
export function weekPath(startMs: number, opts: { projects: readonly string[]; kind: HistoryKind | null; demo?: boolean }): string {
  const query = filterQuery(opts);
  query.set('start', weekYmd(startMs));
  return `/api/ai/history/week?${query.toString()}`;
}

/**
 * Pure: a server week as the Workshop's week (its row and page read this):
 * "Last week" for the one just before this one, else its dates; how many
 * went live as its count, a floor where the read stopped inside it.
 */
export function sinceWeekOf(week: HistoryWeek, nowMs: number): SinceWeek | null {
  const startMs = Date.parse(week.start);
  if (!Number.isFinite(startMs)) return null;
  const d = new Date(nowMs);
  const thisMonday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - ((d.getUTCDay() + 6) % 7) * 86400000;
  const lastWeek = startMs === thisMonday - WEEK_MS;
  return {
    key: lastWeek ? 'lastWeek' : `week:${weekYmd(startMs)}`,
    title: '',
    startMs,
    endMs: startMs + WEEK_MS,
    live: false,
    line: '',
    counts: { closed: Math.max(0, Number(week.live) || 0), partial: !!week.partial },
    fresh: [],
    seen: [],
  };
}

/** Pure: the server's answer for the weeks, as the Workshop's weeks, newest first. */
export function cleanWeeks(body: unknown, nowMs: number): SinceWeek[] {
  const said = body && typeof body === 'object' ? (body as { weeks?: unknown }).weeks : null;
  return (Array.isArray(said) ? said : [])
    .filter((w): w is HistoryWeek => !!w && typeof w === 'object' && typeof (w as HistoryWeek).start === 'string')
    .map((w) => sinceWeekOf(w, nowMs))
    .filter((w): w is SinceWeek => !!w)
    .sort((a, b) => b.startMs - a.startMs);
}

export interface WeeksState {
  weeks: SinceWeek[];
  ready: boolean;
  failed: boolean;
}

/** The weeks before this one: read as History is, on each showing and when the filter changes. */
export function useHistoryWeeks({ showing, signedIn, projects, kind, demo }: {
  showing: number;
  signedIn: boolean;
  projects: readonly string[];
  kind: HistoryKind | null;
  demo: boolean;
}): WeeksState {
  const [state, setState] = useState<WeeksState>({ weeks: [], ready: false, failed: false });
  const projectsKey = projects.join(',');
  useEffect(() => {
    if (!showing || !signedIn) return undefined;
    let asked = true;
    void fetch(weeksPath({ projects, kind, demo }), { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
      .then((body: unknown) => {
        if (!asked) return;
        setState((had) => (body ? { weeks: cleanWeeks(body, Date.now()), ready: true, failed: false } : { ...had, ready: true, failed: true }));
      });
    return () => { asked = false; };
  }, [showing, signedIn, projectsKey, kind, demo]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

export interface WeekState {
  rows: HistoryRow[];
  loading: boolean;
  failed: boolean;
  /** It held more than the page reads. */
  partial: boolean;
}

/** One week's own rows, read when its page opens (`startMs`), else nothing. */
export function useHistoryWeek({ startMs, signedIn, projects, kind, demo }: {
  startMs: number | null;
  signedIn: boolean;
  projects: readonly string[];
  kind: HistoryKind | null;
  demo: boolean;
}): WeekState {
  const [state, setState] = useState<WeekState>({ rows: [], loading: false, failed: false, partial: false });
  const projectsKey = projects.join(',');
  useEffect(() => {
    if (startMs == null || !signedIn) { setState({ rows: [], loading: false, failed: false, partial: false }); return undefined; }
    let asked = true;
    setState({ rows: [], loading: true, failed: false, partial: false });
    void fetch(weekPath(startMs, { projects, kind, demo }), { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
      .then((body: unknown) => {
        if (!asked) return;
        const said = body && typeof body === 'object' ? body as { rows?: unknown; partial?: unknown } : null;
        setState(said
          ? { rows: Array.isArray(said.rows) ? said.rows as HistoryRow[] : [], loading: false, failed: false, partial: said.partial === true }
          : { rows: [], loading: false, failed: true, partial: false });
      });
    return () => { asked = false; };
  }, [startMs, signedIn, projectsKey, kind, demo]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}
