/**
 * COMMUNITIES TO JOIN: the foot of the Communities page
 * (../communities/index.tsx); the bottom of Home, signed in or out, from One
 * Home (#6361) until Home drew Open apps (./open-apps.tsx). It is the
 * signed-out directory's picture card (features/guest Card, GuestCover), so
 * the page a visitor browses before signing up is the page they land on
 * after. A card is the same either way (#6609): its picture,
 * one count, its name and its sentence, with no footer and no Join. The
 * whole card opens the project's page, where Join already sits next to what
 * the community is about; joining there takes the community off this list
 * (sv:membership-changed).
 *
 * Every card is the community card (../communities/card.tsx, approved 20
 * Nov 2026: "use this style everywhere") as Home draws it, one shape with a
 * picture or without (option G, 15 Dec 2026).
 *
 * Kind chips over the cards, fading at whichever edge has more chips past it
 * so the row is never just cut off (the same rail as the AI page's project
 * chips). Then FEATURED, every community an admin featured that the
 * reader is not in, in the admin's order (featured_order), drawn by the
 * component Home's Featured is drawn by (./featured-rows.tsx FeaturedRows,
 * 25 Dec 2026): rows of larger cards over the card grid that all fill, one
 * sideways row on a phone. It was at most six here (#7229), in small covers
 * of one size, and a seventh was only in the list below.
 * Featured is the first group of the section, of the chosen kind, and left
 * out while a search is typed (its matches are the list).
 * Its heading names the chosen kind ("Featured in Games") so the group reads
 * as that kind's. Then MORE COMMUNITIES (#6584, #6597): every community of
 * the kind that Featured does not already show, so no community appears
 * twice, drawn by the list Home draws as More apps (./more-list.tsx
 * MoreList, 15 Dec 2026: "with code reuse, in case things change in the
 * future"). Its head says "More communities" ("Results for …" while a search
 * is typed), how many and which ("1–8 of 132"), and the sort in the round
 * sort pill (Most active, New, Most built this week; six sorts in a menu on
 * the filter line before); its grid is Home's cards, eight to a page with
 * the page numbers under it (more loaded as the reader scrolled before); its
 * placeholders, its failed block with Try again and its empty lines are
 * Home's. The directory is GET /api/public/apps, which answers every public
 * project at once today, so the pages page through it here.
 */
import { type ReactNode, useMemo, useState } from 'react';

import { Chip, FadeRail } from '@/components/ui/chip';

import { useMessages } from '../../lib/i18n/react';
import { useGridColumns } from '../communities/card';
import { SMALL_CAPS_LABEL } from '../guest/guest-discover';
import { featuredApps, presentCategories, type GuestApp } from '../guest/guest-data';
import { FeaturedRows } from './featured-rows';
import { MoreList } from './more-list';
import { SectionHeading } from './panels/ui';
import { matchesQuery } from './use-home-query';

/** How many times the directory is tried again after its first failure. */
export const DIRECTORY_RETRIES = 2;

/** How long the directory waits before trying again. */
export const DIRECTORY_RETRY_DELAY_MS = 2000;

export function CommunitiesToJoin({ apps, failed = false, exclude, signedIn, query, onRetry, headingAction, emptyLine, ids }: {
  /** The public directory, or null while it loads. */
  apps: GuestApp[] | null;
  /** The directory could not be read: say so, with a way to try again. */
  failed?: boolean;
  /** Communities already on this Home (joined or pinned), left out of the list. */
  exclude: ReadonlySet<string>;
  /** Only the heading and the ids the tours and declared checks find. */
  signedIn: boolean;
  query: string;
  /** Read the directory again, from the line that says it could not be. */
  onRetry?: () => void;
  /** A control at the end of the heading's row: the visitor's search button (../guest/guest-discover.tsx). */
  headingAction?: ReactNode;
  /** Drawn in the section's place when a search matches nothing. Without it the section is not drawn: the Communities page says so itself. */
  emptyLine?: ReactNode;
  /** The section's and its Featured label's ids where it is drawn a second time in the document (the Communities page): Home's own stay Home's. */
  ids?: { section: string; featured: string };
}) {
  const t = useMessages('home');
  const ta = useMessages('auth');
  // Signed in, the kinds are one line over the list, and its place and
  // Featured's are held while the directory is read.
  const wip = signedIn;
  const [kind, setKind] = useState<string | null>(null);

  const pool = useMemo(() => (apps || []).filter((a) => !exclude.has(a.slug)), [apps, exclude]);
  const kinds = useMemo(() => presentCategories(pool), [pool]);
  // Every featured community of the kind, in the admin's order. The signed-in
  // pages stopped at six from #7229 until 25 Dec 2026, so that the last row
  // was full; every row is now, whatever the count (./featured-rows.tsx).
  const featured = useMemo(() => (query ? [] : featuredApps(pool).filter((a) => !kind || a.category === kind)), [pool, kind, query]);
  const [probe, setProbe] = useState<HTMLUListElement | null>(null);
  const cols = useGridColumns(probe);
  const holdFeatured = wip && !apps && !failed && !query;
  // More communities: every community of the kind that Featured does not
  // already show (#6597), less what is already yours; the list sorts,
  // searches and pages it (./more-list.tsx). While a search is typed
  // Featured is left out, so its matches are all in the list.
  const rest = useMemo(() => {
    if (!apps) return null;
    const shown = new Set(featured.map((a) => a.slug));
    return pool.filter((a) => !shown.has(a.slug) && (!kind || a.category === kind));
  }, [apps, pool, kind, featured]);
  // Standard (WIP): the kinds are one line right over the list (app.css
  // `.wip-filterbar`); the sort is the list's own, on its head.
  const oneLine = wip && !query && kinds.length > 0;

  // A search with nothing to join (none match, or the directory is not in)
  // draws no section: the page says so.
  if (query && !rest?.some((a) => matchesQuery(query, a.name, a.community_name, a.slug, a.description))) return emptyLine ?? null;
  // Nothing drawn on a card depends on being signed in (#6609): a member and
  // a visitor get the same card, and Join is the project page's.
  const heading = signedIn ? t('home:join.heading') : t('home:join.headingSignedOut');
  const featuredId = ids ? ids.featured : signedIn ? 'home-join-featured-label' : 'guest-join-featured-label';
  return (
    // The id is the signed-in Home's (the tours and the declared checks find
    // it); the landing draws the same section signed out, in the same
    // document, so it goes without one there.
    <section id={ids ? ids.section : signedIn ? 'home-join-section' : undefined} data-home-join-section="" className="px-3 pb-6" aria-busy={apps ? undefined : true}>
      <SectionHeading action={headingAction}>{heading}</SectionHeading>
      {!query && kinds.length ? (
        <div className={oneLine ? 'wip-filterbar' : undefined}>
        <FadeRail role="group" aria-label={ta('auth:guest.categories.label')} className={oneLine ? 'min-w-0 flex-1 gap-2 px-0 py-0' : '-mx-3 gap-2 px-3 pt-1 pb-3'}>
          <Chip size="bar" className="min-h-11" selected={!kind} data-home-join-kind="all" onClick={() => setKind(null)}>
            {ta('auth:guest.category.all')}
          </Chip>
          {kinds.map((k) => (
            <Chip key={k} size="bar" className="min-h-11" selected={kind === k} data-home-join-kind={k} onClick={() => setKind(kind === k ? null : k)}>
              {ta(`auth:guest.category.${k}`)}
            </Chip>
          ))}
        </FadeRail>
        </div>
      ) : holdFeatured ? (
        // The filter line's place, held while the directory is read (27 Nov
        // 2026): the line's own box with two chips' shapes in it, so it is
        // the line's height and the cards under it do not drop by it when
        // the kinds land.
        <div className="wip-filterbar animate-pulse" data-loading="" aria-hidden="true">
          <span className="flex min-w-0 flex-1 gap-2">
            <span className="h-11 w-16 shrink-0 rounded-full bg-zinc-200/70 dark:bg-zinc-800/70" />
            <span className="h-11 w-24 shrink-0 rounded-full bg-zinc-200/70 dark:bg-zinc-800/70" />
          </span>
        </div>
      ) : null}
      {holdFeatured ? (
        // Its place is held while the directory is read, by placeholders in
        // Featured's own rows, so the rows under it move little when the
        // cards land (FEATURED_HELD says how many).
        <div data-home-join-featured="" data-loading="" className="pb-4 animate-pulse" aria-hidden="true">
          <h3 className={`${SMALL_CAPS_LABEL} px-1 pb-2`}>{t('home:join.featured')}</h3>
          <FeaturedRows apps={null} cols={cols} probeRef={setProbe} />
        </div>
      ) : null}
      {featured.length ? (
        <div data-home-join-featured="" className="pb-4">
          <h3 id={featuredId} className={`${SMALL_CAPS_LABEL} px-1 pb-2`}>
            {/* One name for one thing on Home (phone review, 23 Nov 2026): the
                row is Featured in every look, not "Featured apps / communities". */}
            {kind ? t('home:join.featuredKind', { kind: ta(`auth:guest.category.${kind}`) }) : t('home:join.featured')}
          </h3>
          <FeaturedRows apps={featured} labelledBy={featuredId} cols={cols} probeRef={setProbe} />
        </div>
      ) : null}
      {/* More communities: Home's More apps list (./more-list.tsx), so the
          two pages' lists are one list. */}
      <MoreList
        apps={rest}
        failed={failed}
        query={query}
        label={t('home:join.more')}
        kind={kind}
        onShowAll={() => setKind(null)}
        onRetry={onRetry}
      />
    </section>
  );
}

/** The last try at the public directory: when it was sent, and its whole answer, null if it could not be read. */
let lastTry: { at: number; body: Promise<any> } | null = null;

/**
 * The answer of a try sent in the last moments, or still on its way; null
 * without one. The signed-out page opens on this same list (../auth/
 * landing.tsx), and is shown only once the sign-in check has answered: Home
 * asked for it as the shell started, so it is there by then or nearly.
 */
export function directoryJustAsked(): Promise<any> | null {
  return lastTry && Date.now() - lastTry.at < 20_000 ? lastTry.body : null;
}

/** One try at the public directory: its list, or null if it could not be read. */
function readOnce(): Promise<GuestApp[] | null> {
  // An answer the server never sends ends as a failed read, not as loading
  // placeholders left up for good (#6609 review): to the section, a held
  // request and one that failed are the same, and it has a Retry.
  // Asked of the network directly (#7284 review): the shell's service worker
  // replays a cached copy when the network fails, which would keep Home
  // looking loaded while its directory cannot be read.
  const init: RequestInit = { credentials: 'same-origin', cache: 'no-store' };
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    init.signal = AbortSignal.timeout(8000);
  }
  const asked = fetch('/api/public/apps?include_wallets=0', init)
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null);
  lastTry = { at: Date.now(), body: asked };
  return asked
    .then((body) => {
      if (!Array.isArray(body?.apps)) return null;
      // The month's figures ride the same answer (publicMonthActivity):
      // kept for Home's people box (./open-apps.tsx), null when left out.
      const m = body.month;
      monthActivity = m && typeof m === 'object'
        ? {
          changes: Math.max(0, Number(m.changes) || 0),
          contributors: Math.max(0, Number(m.contributors) || 0),
          allTimeContributors: Math.max(0, Number(m.all_time_contributors) || 0),
        }
        : null;
      return body.apps as GuestApp[];
    })
    .catch(() => null);
}

/**
 * This month across the public directory: changes voted in and live, and the
 * people who made them; and everyone who ever has (0 from a server that does
 * not say).
 */
export interface MonthActivity { changes: number; contributors: number; allTimeContributors: number }

/** The last read's month figures, or null before a read or when it had none. */
let monthActivity: MonthActivity | null = null;
export function directoryMonth(): MonthActivity | null {
  return monthActivity;
}

/** Wait between tries. */
const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** The public directory, read once per page load (GET /api/public/apps). */
let directory: Promise<GuestApp[] | null> | null = null;
export function readDirectory(refresh = false): Promise<GuestApp[] | null> {
  if (refresh) directory = null;
  if (!directory) {
    // A hiccup is not a failure (request #7285): a failed try is tried again
    // up to DIRECTORY_RETRIES times, DIRECTORY_RETRY_DELAY_MS apart, and only
    // the last one is reported. Every caller shares this one round.
    let round: Promise<GuestApp[] | null>;
    round = (async () => {
      for (let i = 0; i <= DIRECTORY_RETRIES; i += 1) {
        if (i > 0) await wait(DIRECTORY_RETRY_DELAY_MS);
        const apps = await readOnce();
        if (apps) return apps;
      }
      // Dropped so the next visit or Try again starts a fresh round. Only if
      // no later round has replaced this one meanwhile.
      if (directory === round) directory = null;
      return null;
    })();
    directory = round;
  }
  return directory;
}
