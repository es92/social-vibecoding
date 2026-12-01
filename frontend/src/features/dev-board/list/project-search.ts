/**
 * THE WORKSHOP LIST'S SEARCH, IN WHAT WAS SAID (1 Dec 2026, one task list,
 * rule 9). The Homeroom bot tab's search finds the messages of your chat
 * with the bot as well as the rows (../../ai/search.ts); the new Workshop's
 * List finds the messages said in this project's threads as well as its
 * rows: its requests', changes' and decisions' discussions (GET
 * /api/apps/:slug/message-search, services/ai-search.js searchProject).
 * They are listed under the cards as the tab lists its own (../../ai/lists.tsx
 * FoundCards), each a link to the page of the thread it is in.
 *
 * The same rules as the tab's: one read SEARCH_WAIT after the last key, none
 * under SEARCH_MIN characters, the last answer kept while the next is read,
 * and a read that failed says so with a way to ask again.
 */

import { useCallback, useEffect, useState } from 'react';

import { useMessages } from '../../../lib/i18n/react';
import { getDateLocale } from '../../../lib/i18n/runtime';
import type { FoundLine } from '../../ai/lines';
import { SEARCH_MIN, SEARCH_WAIT, cleanQuery, foundDay, markParts } from '../../ai/search';

/** One message the project's search found, as the server answers it. */
export interface ProjectHit {
  messageId: number;
  kind: 'issue' | 'session' | 'governance';
  ref: number;
  prNumber: number | null;
  threadTitle: string | null;
  who: string | null;
  mine: boolean;
  snippet: string;
  ranges: [number, number][];
  at: string | null;
}

export interface ProjectFound {
  q: string;
  rows: ProjectHit[];
  more: boolean;
  state: 'answered' | 'failed' | 'unasked';
}

const KINDS: ReadonlySet<string> = new Set(['issue', 'session', 'governance']);
const id = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null);

/** Pure: the read for a query on a project. */
export function projectSearchPath(slug: string, q: string): string {
  return `/api/apps/${encodeURIComponent(slug)}/message-search?${new URLSearchParams({ q }).toString()}`;
}

/** Pure: the server's answer for `q`, with anything that is not a row taken out. */
export function cleanProjectFound(body: unknown, q: string): ProjectFound {
  const said = body && typeof body === 'object' ? body as { rows?: unknown; more?: unknown } : {};
  const rows: ProjectHit[] = [];
  for (const raw of Array.isArray(said.rows) ? said.rows : []) {
    const row = raw && typeof raw === 'object' ? raw as Record<string, unknown> : null;
    const messageId = id(row?.messageId);
    const ref = id(row?.ref);
    if (!row || !messageId || !ref || !KINDS.has(String(row.kind)) || typeof row.snippet !== 'string' || !row.snippet) continue;
    rows.push({
      messageId,
      kind: row.kind as ProjectHit['kind'],
      ref,
      prNumber: id(row.prNumber),
      threadTitle: typeof row.threadTitle === 'string' && row.threadTitle ? row.threadTitle : null,
      who: typeof row.who === 'string' && row.who ? row.who : null,
      mine: row.mine === true,
      snippet: row.snippet,
      ranges: Array.isArray(row.ranges) ? row.ranges.filter((r): r is [number, number] => Array.isArray(r) && r.length === 2) : [],
      at: typeof row.at === 'string' ? row.at : null,
    });
  }
  return { q, rows, more: said.more === true, state: 'answered' };
}

/** Pure: the page of the thread a hit is in: its request's, its change's or its decision's. */
export function hitHref(slug: string, hit: Pick<ProjectHit, 'kind' | 'ref' | 'prNumber'>): string {
  const app = `#app/${encodeURIComponent(slug)}/dev`;
  if (hit.kind === 'issue') return `${app}/issues/${hit.ref}`;
  if (hit.kind === 'governance') return `${app}/governance/${hit.ref}`;
  return hit.prNumber ? `${app}/changes/${hit.prNumber}/${hit.ref}` : `${app}/proposals/${hit.ref}`;
}

/**
 * The messages in this project's threads that match what the search box
 * says, as the found rows the tab's FoundCards draws, with `open` to follow
 * one (the Workshop's panel beside the list, else its page).
 */
export function useProjectSearch(slug: string, query: string, open: (href: string) => void): {
  foundLines: FoundLine[];
  foundMore: boolean;
  foundFailed: boolean;
  /** The answer for what the box says now has come back (or the query is too short to ask). */
  settled: boolean;
  retry: () => void;
} {
  const tm = useMessages('messages');
  const tp = useMessages('project');
  const q = cleanQuery(query);
  const [found, setFound] = useState<ProjectFound | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!q || !slug) { setFound(null); return undefined; }
    if (q.length < SEARCH_MIN) { setFound({ q, rows: [], more: false, state: 'unasked' }); return undefined; }
    let asked = true;
    const stop = typeof AbortController === 'undefined' ? null : new AbortController();
    const timer = setTimeout(() => {
      void fetch(projectSearchPath(slug, q), { credentials: 'same-origin', signal: stop?.signal })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null)
        .then((body: unknown) => {
          if (!asked) return;
          setFound(body ? cleanProjectFound(body, q) : { q, rows: [], more: false, state: 'failed' });
        });
    }, SEARCH_WAIT);
    return () => { asked = false; clearTimeout(timer); stop?.abort(); };
  }, [slug, q, again]);
  const retry = useCallback(() => setAgain((n) => n + 1), []);
  const locale = getDateLocale();
  const now = found && found.q === q ? found : null;
  const foundLines: FoundLine[] = q && found && found.state === 'answered' ? found.rows.map((hit) => {
    const place = hit.threadTitle || tp('project:boardList.search.untitled');
    const date = foundDay(hit.at, locale);
    const href = hitHref(slug, hit);
    const who = hit.mine ? tm('messages:ai.row.byYou') : hit.who ? `@${hit.who}` : tp('project:boardList.search.someone');
    return {
      key: `found:${hit.messageId}`,
      href,
      messageId: hit.messageId,
      q: found.q,
      thread: true,
      parts: markParts(hit.snippet, hit.ranges),
      place,
      date,
      name: tp('project:boardList.search.row', { who, snippet: hit.snippet, place, date }),
      go: () => open(href),
    };
  }) : [];
  return {
    foundLines,
    foundMore: foundLines.length > 0 && !!found?.more,
    foundFailed: now?.state === 'failed',
    settled: !q || !!now,
    retry,
  };
}
