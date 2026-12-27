/**
 * MORE: the list of every other community at the foot of a page, drawn by
 * this one component wherever it is (15 Dec 2026, "with code reuse, in case
 * things change in the future"): Home's More apps (./open-apps.tsx, which
 * the signed-out Home draws too) and the Communities page's More communities
 * (./communities-to-join.tsx). A change to its head, its cards' look, its
 * sorts, its paging or its states is made here and shows on every page.
 *
 * In order:
 *
 *   * THE HEAD: the list's name in small caps (the page names it: More apps,
 *     a chosen kind's name, More communities; "Results for …" while a search
 *     is typed), then "1–8 of 40" and the sort (Most active, New, Most built
 *     this week) in the platform's own sort pill. The sort orders this list
 *     alone, so it sits on it; it is drawn when there are two cards to order;
 *   * THE GRID of the landing's community cards (../guest/guest-discover.tsx
 *     Card: picture band, icon, name, members, sentence and this week; "New"
 *     where it is), four across where four fit and two on a phone, eight to
 *     a page;
 *   * THE PAGES under it: the first and last page and the page you are on
 *     with a neighbour each side (just the current page on a narrow phone),
 *     "…" where pages are left out (pageWindow). Where the page asks to
 *     `grow` instead (the signed-out Home's phone) it grows by a page under
 *     "Show more apps →";
 *   * ITS STATES: placeholder cards while the directory is read, the shared
 *     failed block with Try again, "Nothing matches that yet" for a search
 *     or a kind with nothing in it (with a way back to every kind), and the
 *     all-joined line when nothing is left.
 *
 * The page hands it what to list, already narrowed to the chosen kind and
 * less what the page shows above it: Featured, and on Home Pinned apps (the
 * Communities page leaves out every community you are in). It also says
 * which of them you have joined (`joined`), whose cards are marked. This
 * sorts, searches and pages it. Its root carries
 * `data-more-list`, the scope app.css draws it by (the --home-h-* tokens it
 * reads and its sort pill), so it looks the same wherever it is mounted.
 */
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { ChevronDownIcon } from '@/components/ui/icons';
import { Select } from '@/components/ui/select';

import { useMessages } from '../../lib/i18n/react';
import { useMinWidth } from '../../lib/use-min-width';
import { AppsLoadError } from '../apps/load-error';
import { CommunityCardSkeleton } from '../communities/card';
import { Card } from '../guest/guest-discover';
import { sortApps, type GuestApp } from '../guest/guest-data';
import { rankCommunities } from './use-home-query';
import { WipCard } from './wip-kit';

/** Cards to a page of the list: two full rows of four. */
export const OPEN_PAGE = 8;

/** The sorts the list's head offers, in the order it shows them. */
export const OPEN_SORTS = ['trending', 'new', 'week'] as const;
export type OpenSort = (typeof OPEN_SORTS)[number];

/** The directory in a sort's order. `week` is the most changes live in the last seven days. */
export function sortOpen(apps: readonly GuestApp[], sort: OpenSort): GuestApp[] {
  if (sort !== 'week') return sortApps(apps, sort);
  const indexed = apps.map((app, i) => ({ app, i }));
  indexed.sort((a, b) => (b.app.merged_week || 0) - (a.app.merged_week || 0)
    || (b.app.active_users || 0) - (a.app.active_users || 0) || a.i - b.i);
  return indexed.map((x) => x.app);
}

/**
 * The page numbers a pager draws, 0-based, in order: the first and last page,
 * and the page you are on with `near` neighbours each side, clamped to the
 * range. `'gap'` stands where pages are skipped, one always, so the row keeps
 * a predictable width. The wide window is at most five numbers; the narrow
 * one (near 0) at most three.
 */
export function pageWindow(pages: number, at: number, near: number): Array<number | 'gap'> {
  const last = pages - 1;
  const indexes = new Set<number>([0, last]);
  for (let n = Math.max(0, at - near); n <= Math.min(last, at + near); n++) indexes.add(n);
  const sorted = [...indexes].sort((a, b) => a - b);
  const out: Array<number | 'gap'> = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push('gap');
    out.push(n);
  });
  return out;
}

/** A count as the reader writes numbers (1,099). */
// The page's language, read only where there is a page (a server render has none).
export const fmt = (n: number) => new Intl.NumberFormat((typeof document !== 'undefined' && document.documentElement.lang) || undefined).format(n);

export function MoreList({ apps, joined, failed = false, query, label, kind = null, onShowAll, grow = false, onRetry }: {
  /**
   * What to list, or null while it loads: the directory already narrowed by
   * the page (its chosen kind, less what the page shows above it, and see
   * the header). The list sorts, searches and pages it.
   */
  apps: GuestApp[] | null;
  /** The slugs of the communities the viewer is in, where the list has any: their cards say "Joined". */
  joined?: ReadonlySet<string>;
  /** The directory could not be read: say so, with a way to try again. */
  failed?: boolean;
  query: string;
  /** The list's name while nothing is typed: the page's (More apps, a kind's name, More communities). */
  label: string;
  /**
   * The kind chosen above it. A new one starts the list on its first page,
   * and a kind with nothing in it offers every kind again (`onShowAll`).
   */
  kind?: string | null;
  onShowAll?: () => void;
  /** Grow by a page under "Show more apps →" rather than paging (the signed-out Home's phone). */
  grow?: boolean;
  onRetry?: () => void;
}) {
  const t = useMessages('home');
  const ta = useMessages('auth');
  const wide = useMinWidth(480);
  const [shown, setShown] = useState(OPEN_PAGE);
  const [sort, setSort] = useState<OpenSort>('trending');
  const [page, setPage] = useState(0);
  const listTop = useRef<HTMLDivElement | null>(null);

  const list = useMemo(
    () => rankCommunities(sortOpen(apps || [], sort), query, { description: true }),
    [apps, sort, query],
  );
  useEffect(() => { setPage(0); setShown(OPEN_PAGE); }, [kind, query, sort]);

  const pages = Math.max(1, Math.ceil(list.length / OPEN_PAGE));
  const at = Math.min(page, pages - 1);
  const slice = grow ? list.slice(0, shown) : list.slice(at * OPEN_PAGE, at * OPEN_PAGE + OPEN_PAGE);
  const from = grow ? 1 : at * OPEN_PAGE + 1;

  const goPage = (n: number) => {
    setPage(n);
    listTop.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const sortMenu = (
    <span className="wip-sort" data-home-join-sort-box="">
      <Select
        variant="plain"
        className="w-auto"
        aria-label={t('home:join.sort.label')}
        data-home-join-sort=""
        value={sort}
        onChange={(e) => setSort(e.target.value as OpenSort)}
      >
        {OPEN_SORTS.map((s) => (
          <option key={s} value={s}>
            {s === 'trending' ? t('home:join.sort.active') : s === 'new' ? t('home:join.sort.new') : t('home:open.sort.week')}
          </option>
        ))}
      </Select>
      <ChevronDownIcon className="wip-sort-mark" aria-hidden="true" />
    </span>
  );
  let body: ReactNode;
  if (failed) {
    body = (
      <WipCard data-home-join-failed="">
        <AppsLoadError
          title={t('home:join.failed')}
          detail={t('home:join.failedDetail')}
          retryLabel={t('home:join.retry')}
          retryAttrs={{ 'data-home-join-retry': '' }}
          onRetry={onRetry}
        />
      </WipCard>
    );
  } else if (!apps) {
    body = (
      <div className="loading-shape" aria-label={ta('auth:guest.loading')}>
        <ul className="cm-grid home-h-grid" data-cm-grid="join">
          {[0, 1, 2, 3].map((i) => (
            <li key={i} className="home-h-gitem" data-loading="">
              <CommunityCardSkeleton />
            </li>
          ))}
        </ul>
      </div>
    );
  } else if (!list.length && (query || kind)) {
    body = (
      <p className="home-h-none" data-home-h-none="">
        {t('home:open.none')}
        <button type="button" className="home-h-none-link" onClick={onShowAll} hidden={!kind}>
          {t('home:open.showAll')}
        </button>
      </p>
    );
  } else {
    body = (
      <div className="home-h-body">
        {list.length ? (
          <ul className="cm-grid home-h-grid" data-cm-grid="join" data-home-h-list="">
            {slice.map((app, i) => (
              // The landing's community card (../guest/guest-discover.tsx):
              // its name is its one link, stretched over the whole card.
              <li key={app.slug} className="home-h-gitem" data-home-h-row={app.slug}>
                <Card app={app} eager={i < 4} joined={joined?.has(app.slug)} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="home-h-none">{t('home:join.allJoined')}</p>
        )}
        {grow && slice.length < list.length ? (
          <button type="button" className="home-h-more" data-home-h-more="" onClick={() => setShown((n) => n + OPEN_PAGE)}>
            {t('home:open.showMore')} <span aria-hidden="true">→</span>
          </button>
        ) : null}
        {pages > 1 && !grow ? (
          <nav className="home-h-pages" aria-label={t('home:open.pages')} data-home-h-pages="">
            <button type="button" className="home-h-page-step" disabled={at === 0} onClick={() => goPage(at - 1)}>
              {t('home:open.prevPage')}
            </button>
            {pageWindow(pages, at, wide ? 1 : 0).map((n, i) => (
              n === 'gap' ? (
                <span key={`gap-${i}`} className="home-h-page-gap" aria-hidden="true">…</span>
              ) : (
                <button
                  key={n}
                  type="button"
                  className="home-h-page"
                  aria-current={n === at ? 'page' : undefined}
                  onClick={() => goPage(n)}
                >
                  {n + 1}
                </button>
              )
            ))}
            <button type="button" className="home-h-page-step" disabled={at >= pages - 1} onClick={() => goPage(at + 1)}>
              {t('home:open.nextPage')}
            </button>
          </nav>
        ) : null}
      </div>
    );
  }

  const range = t('home:open.range', { from, to: from + slice.length - 1, total: fmt(list.length) });
  const title = query ? t('home:open.results', { query }) : label;

  return (
    <div className="min-w-0" ref={listTop} data-more-list="">
      <div className="home-h-listhead">
        <h3 className="home-h-cap" data-home-join-rest="">{title}</h3>
        {list.length ? (
          <span className="home-h-listtools">
            <span className="home-h-range" data-home-h-range="">{range}</span>
            {list.length > 1 ? sortMenu : null}
          </span>
        ) : null}
      </div>
      {body}
    </div>
  );
}
