/**
 * PRIVATE REQUESTS IN THE WORKSHOP'S LIST (11 Dec 2026, #5048's requests).
 * A project's List (./board-list.tsx) gives platform admins one more section
 * after Waiting on someone, in the list and not the tray (./task-cards.tsx
 * `after`), drawn as the others are:
 *
 *   ⌄ PRIVATE REQUESTS 2  🔒 admins only
 *     🔒 Token in a log line                         Open
 *        R#12 · 1d ago · 2 comments
 *
 * Its head is a section's head (./list-card.tsx) with the lock and "admins
 * only" beside the count, in muted ink; no accent and no dot, since nothing
 * here is unread. Each row is a list row (../../ai/lists.tsx Row) with the
 * lock in the picture's place and a quiet Open at its end. A row opens the
 * request in place, under itself, as the Workshop's Private requests page
 * does (../workshop/private-requests.tsx RequestDetail): what it says, its
 * comments, the comment box and Close request. A private request has no page
 * and is never a thread. The section opens and folds as the others do, and
 * past its first five says Show N more.
 *
 * Nobody else gets any of it: the rows are read only once the viewer is
 * known to be an admin (usePrivateRequestList), and the route answers 404 to
 * anyone else. With none open, or none a search finds, there is no section.
 *
 * The search finds them too (title, what it says, who filed it, its number),
 * on what this page already holds; Filters' priority, category, assignee and
 * vote are facts a private request does not have, so while one is set the
 * section is not drawn. Yours leaves it whole: a private request waits on
 * the admins, not on whoever filed it.
 *
 * Where the List is not drawn (the Board), the Workshop keeps its quiet row
 * to the Private requests page (../workshop/workshop.tsx).
 */

import { useEffect, useState, type ReactNode } from 'react';

import { ChevronDownIcon, LockIcon } from '@/components/ui/icons';

import { useMessages } from '../../../lib/i18n/react';
import { matchesSearch } from '../../../lib/search-rank.js';
import { agoStamp } from '../../../lib/timestamp';
import { BAND_FIRST, type Line } from '../../ai/lines';
import { MORE, Row } from '../../ai/lists';
import { PRIVATE_REQUEST_OPEN, pendingPrivateRequestId, takePendingPrivateRequest } from '../workshop/private-request-door';
import { RequestDetail, usePrivateRequestList, type PrivateRequest } from '../workshop/private-requests';
import { ListCard } from './list-card';
import { joinFacts } from './task-cards';

/** How many rows the section shows before its Show more: Waiting on someone's number. */
export const PRIVATE_FIRST = BAND_FIRST.busy;

/** Whether the section is open, kept in this browser as the other sections' state is (./open-cards.ts). */
const OPEN_KEY = 'devBoardPrivateOpen';

/** Pure: what was stored, as the section's state: open unless it was shut. */
export function storedPrivateOpen(raw: string | null): boolean {
  return raw !== '0';
}

/**
 * Pure: the private requests the list shows. Every one with no search; the
 * ones a search finds in their title, what they say, who filed them or their
 * number; none while a filter is set, since they carry none of its facts.
 */
export function privateMatches(requests: readonly PrivateRequest[], q: string, filtered: boolean): PrivateRequest[] {
  if (filtered) return [];
  const query = String(q || '').trim();
  if (!query) return requests.slice();
  return requests.filter((r) => matchesSearch(query, r.title, r.description, r.createdBy, `#${r.id}`, `R#${r.id}`));
}

/**
 * The List's private requests: this project's open ones for an admin (none
 * for anyone else), narrowed by the list's search and filters. A door that
 * names one the list does not hold yet (the bell's row, for one filed since
 * it was read) reads them again.
 */
export function useListPrivateRequests(slug: string, q: string, filtered: boolean) {
  const list = usePrivateRequestList(slug);
  const { admin, requests, reload } = list;
  useEffect(() => {
    if (!admin) return undefined;
    const asked = () => {
      const id = pendingPrivateRequestId(slug);
      if (id != null && !requests.some((r) => r.id === id)) reload();
    };
    window.addEventListener(PRIVATE_REQUEST_OPEN, asked);
    return () => window.removeEventListener(PRIVATE_REQUEST_OPEN, asked);
  }, [admin, slug, requests, reload]);
  return { ...list, shown: admin ? privateMatches(requests, q, filtered) : [] };
}

export function PrivateCard({ slug, requests, canWrite, narrowed, onClosed }: {
  slug: string;
  /** The rows to draw (useListPrivateRequests `shown`): never empty, or the section is not drawn. */
  requests: readonly PrivateRequest[];
  canWrite: boolean;
  /** A search narrows the list: the section is open and every match shown, as the others are. */
  narrowed: boolean;
  /** One was closed from its row. */
  onClosed: (id: number) => void;
}): ReactNode {
  const t = useMessages('project');
  const tm = useMessages('messages');
  const [open, setOpen] = useState(true);
  const [openId, setOpenId] = useState<number | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let raw: string | null = null;
    try { raw = window.localStorage.getItem(OPEN_KEY); } catch { raw = null; }
    setOpen(storedPrivateOpen(raw));
  }, []);
  const toggle = (next: boolean) => {
    setOpen(next);
    try { window.localStorage.setItem(OPEN_KEY, next ? '1' : '0'); } catch { /* a private window keeps it for this visit only */ }
  };

  // A door that names one (the bell's row, ../workshop/private-request-door.ts):
  // taken once the rows hold it, then opened in place and scrolled to.
  useEffect(() => {
    const asked = () => {
      const id = pendingPrivateRequestId(slug);
      if (id == null) return;
      const at = requests.findIndex((r) => r.id === id);
      if (at < 0) return;
      takePendingPrivateRequest(slug);
      setOpen(true);
      setOpenId(id);
      if (at >= PRIVATE_FIRST) setAll(true);
      requestAnimationFrame(() => {
        document.querySelector(`[data-private-request="${id}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      });
    };
    asked();
    window.addEventListener(PRIVATE_REQUEST_OPEN, asked);
    return () => window.removeEventListener(PRIVATE_REQUEST_OPEN, asked);
  }, [slug, requests]);

  const first = narrowed ? Infinity : PRIVATE_FIRST;
  const hidden = Math.max(0, requests.length - first);
  const visible = hidden && !all ? requests.slice(0, first) : requests;
  const someone = t('project:workshop.private.someone');
  const openWord = t('project:workshop.private.list.open');
  const hideWord = t('project:workshop.private.list.hide');

  const lineOf = (r: PrivateRequest): Line => {
    const ago = agoStamp(r.createdAt).text;
    const comments = r.commentCount ? t('project:workshop.private.comments', { count: r.commentCount }) : '';
    const isOpen = openId === r.id;
    const word = isOpen ? hideWord : openWord;
    return {
      key: `private-request:${r.id}`,
      kind: 'private-request',
      app: null,
      glyph: 'lock',
      number: r.id,
      title: r.title,
      right: word,
      tooltip: r.title,
      why: null,
      owe: false,
      open: () => setOpenId(isOpen ? null : r.id),
      project: '',
      // The row's one small line: "R#12 · 1d ago · 2 comments".
      ref: t('project:workshop.private.list.number', { number: r.id }),
      when: joinFacts([ago, comments], t),
      sub: joinFacts([r.createdBy || someone, ago, comments], t),
      end: { kind: 'state', text: word },
      pic: null,
      at: r.createdAt,
      expanded: isOpen,
    };
  };

  return (
    <ListCard
      id="private"
      list="private"
      name={t('project:workshop.private.title')}
      count={requests.length}
      line=""
      aside={(
        <>
          <LockIcon className="board-card-aside-lock" aria-hidden="true" />
          <span className="board-card-aside-text">{t('project:workshop.private.list.adminsOnly')}</span>
        </>
      )}
      open={open}
      some={requests.length > 0}
      held={narrowed}
      onToggle={toggle}
    >
      <div data-ws-private-list="">
        {visible.map((r, i) => (
          <div key={r.id} data-private-request={r.id}>
            <Row line={lineOf(r)} striped={i % 2 === 1} />
            {openId === r.id ? (
              <RequestDetail
                slug={slug}
                request={r}
                canWrite={canWrite}
                onClosed={() => {
                  setOpenId(null);
                  onClosed(r.id);
                }}
              />
            ) : null}
          </div>
        ))}
        {hidden ? (
          <button
            type="button"
            className={MORE}
            onClick={() => setAll(!all)}
            aria-expanded={all}
            data-ai-group-more=""
            data-ws-private-more=""
          >
            {all ? tm('messages:ai.work.showLess') : tm('messages:ai.work.showMore', { count: hidden })}
            <ChevronDownIcon className={`h-4 w-4 transition-transform motion-reduce:transition-none${all ? ' rotate-180' : ''}`} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </ListCard>
  );
}
