/**
 * DISCOVER MORE SHARED APPS: the signed-out Home's list of every other
 * public app, under Featured apps (../home/open-apps.tsx `visitor`; H12 of
 * the Round 2 home designs, approved 17 Dec 2026). It takes the place More
 * apps (../home/more-list.tsx) has there, and the signed-in Home and the
 * Communities page keep that one.
 *
 * In order:
 *
 *   * THE HEAD: "Discover more shared apps" in the page's serif, and how many
 *     it lists: "145 more" while nothing is chosen (Featured is above it),
 *     "28 matches" once a kind is picked or a search is typed. On a phone the
 *     heading is small caps, as More apps' was;
 *   * THE BAR: the search (it used to be the top bar's, ./guest-home.tsx
 *     GuestBarSearch, which a project's page still has), the kind chips
 *     (All, then Templates where the directory has one, then its kinds:
 *     ./guest-data.ts presentKinds) and, from 768px, the sort. A kind or a search narrows this list alone:
 *     Featured above it stays whole, and its apps are among the matches;
 *   * THE GRID of small cards (SharedCard): from 768px two rows' worth less
 *     one, then "Build a new app" as the last tile, and "See more shared apps"
 *     adds two rows at a time; on a phone eight simpler cards two across,
 *     and "Show more apps →" adds eight;
 *   * ITS STATES, as More apps has them: placeholder cards while the
 *     directory is read, the failed block with Try again, and "Nothing
 *     matches that yet" with a way back to everything.
 *
 * Its root carries `data-more-list`, so the sort is the same pill More apps
 * draws (app.css), and the kinds keep `data-home-join-kind` and the sort
 * `data-home-join-sort`, which the declared checks and the tours find.
 */
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { Chip, FadeRail } from '@/components/ui/chip';
import { ChevronDownIcon, PlusIcon, SearchIcon } from '@/components/ui/icons';
import { Select } from '@/components/ui/select';

import { useMessages } from '../../lib/i18n/react';
import { AppsLoadError } from '../apps/load-error';
import { CommunityCardSkeleton, CommunityCrew, CommunityIcon, CommunityPicture, communityFromDirectory } from '../communities/card';
import { OPEN_PAGE, OPEN_SORTS, type OpenSort, fmt, sortOpen } from '../home/more-list';
import { rankCommunities } from '../home/use-home-query';
import { WipCard } from '../home/wip-kit';
import { shownPlays } from '../popularity/popularity';
import { TemplateTag } from '../templates/template-ui';
import { CARD_MOTION, CardArrow, NewTag, ProjectLink } from './guest-discover';
import { isNew, isTemplate, templateCommunities, type GuestApp } from './guest-data';
import { GUEST_SHARED_ID } from './guest-home';


/**
 * How many cards the grid shows first and adds each time, for `cols` cards
 * to a row: from 768px two rows less one, the Build tile filling the
 * second, then two rows at a time; on a phone a page of eight.
 */
export function sharedPage(cols: number, phone: boolean): { first: number; step: number } {
  if (phone) return { first: OPEN_PAGE, step: OPEN_PAGE };
  const row = Math.max(1, Math.floor(cols) || 1);
  return { first: Math.max(1, row * 2 - 1), step: row * 2 };
}

/**
 * A small card: the picture (or the icon on its colour), "Template" over it
 * for a template, else "New" where it is new. A template says how many
 * communities use it ("38 communities") where another card says its opens.
 * From 768px the icon beside the name over its use and how many
 * members ("175 opens · 45 members"), then at its foot what went live this
 * week as a green tag and who built it; on a phone the name, what it is, its
 * use on a line of its own, and who built it. Its use is the plays (a game)
 * or opens (anything else) every other card shows (17 Dec 2026: these cards
 * had none, and Featured's above them did); an app with none yet says who
 * was active this week on a phone instead, where a sentence is missing. The
 * name is its one link, stretched over the card, as on every card.
 */
export function SharedCard({ app, eager = false, phone = false }: { app: GuestApp; eager?: boolean; phone?: boolean }) {
  const t = useMessages('home');
  const community = communityFromDirectory(app);
  // Whether the picture is the one shown: the icon beside the name repeats it otherwise.
  const [picture, setPicture] = useState(!!community.pictureUrl);
  const members = Math.max(0, Math.floor(Number(app.member_count) || 0));
  const live = Math.max(0, Math.floor(Number(app.merged_week) || 0));
  const active = Math.max(0, Math.floor(Number(app.active_users) || 0));
  const plays = shownPlays(app.plays);
  // A template says how many communities use it where another card says its
  // opens; one nobody has started from yet reads as any other card.
  const communities = templateCommunities(app);
  const uses = communities
    ? t('home:communities.templateCommunities', { count: communities, formatted: communities.toLocaleString() })
    : plays
      ? t(community.played ? 'home:communities.plays' : 'home:communities.opens', { count: plays, formatted: plays.toLocaleString() })
      : '';
  // What marks the line for the checks: the communities, else the plays.
  const usesAttrs = communities ? { 'data-cm-communities': String(communities) } : { 'data-cm-plays': String(plays) };
  const about = (app.description || '').trim();
  const line = about || (!uses && active ? t('home:open.activeWeek', { count: active, n: fmt(active) }) : '');
  return (
    <article data-guest-card={app.slug} data-cm-size="shared" data-cm-lift="" className={CARD_MOTION}>
      <CommunityPicture community={community} eager={eager} attrs={{ 'data-guest-card-cover': '' }} onPicture={setPicture}>
        {isTemplate(app) ? <TemplateTag /> : isNew(app) ? <NewTag /> : null}
        <CardArrow />
      </CommunityPicture>
      <span className="cm-card-body">
        <span className="cm-card-head">
          {picture && !phone ? (
            <span className="cm-card-face"><CommunityIcon community={community} eager={eager} /></span>
          ) : null}
          <span className="cm-card-id">
            <ProjectLink
              slug={app.slug}
              data-guest-card-link=""
              className="cm-card-name outline-none after:absolute after:inset-0 after:z-[1] after:content-['']"
            >
              {app.name}
            </ProjectLink>
            {phone ? (
              <>
                {line ? <span className="gh-shared-line" data-guest-card-about="">{line}</span> : null}
                {uses ? <span className="gh-shared-uses" {...usesAttrs}>{uses}</span> : null}
              </>
            ) : uses || members ? (
              <span className="cm-card-members gh-shared-facts" data-cm-members="">
                {uses ? <span {...usesAttrs}>{uses}</span> : null}
                {members ? <span>{t('home:communities.members', { count: members, formatted: members.toLocaleString() })}</span> : null}
              </span>
            ) : null}
          </span>
        </span>
        <span className="gh-shared-foot">
          {!phone && live ? (
            <span className="gh-shared-live" data-cm-live="">
              <i aria-hidden="true" />
              {t('home:communities.liveThisWeek', { count: live, formatted: live.toLocaleString() })}
            </span>
          ) : null}
          <CommunityCrew collaborators={community.collaborators} faceKey={app.slug} />
        </span>
      </span>
    </article>
  );
}

/** The last tile from 768px: "Build a new app", which asks for an account first. */
function BuildTile({ onBuild }: { onBuild: () => void }) {
  const t = useMessages('home');
  return (
    <button type="button" className="cm-card gh-shared-build" data-cm-size="shared" data-guest-shared-build="" onClick={onBuild}>
      <span className="gh-shared-build-pic">
        <span className="gh-shared-plus" aria-hidden="true"><PlusIcon className="h-[26px] w-[26px]" strokeWidth="2" /></span>
      </span>
      <span className="cm-card-body">
        <span className="cm-card-id">
          <span className="cm-card-name">{t('home:open.buildTile')}</span>
          <span className="gh-shared-line">{t('home:open.buildTileSub')}</span>
        </span>
      </span>
    </button>
  );
}

export function SharedApps({ apps, failed = false, query, search, onSearch, narrowed, kinds, kind, onKind, cols, phone, onBuild, onRetry }: {
  /** What to list, or null while it loads: the directory of the kind picked, less Featured while nothing is chosen. */
  apps: GuestApp[] | null;
  failed?: boolean;
  /** The search, trimmed (what the list is matched against). */
  query: string;
  /** What the field holds, and the way to change it (the landing keeps it on its history entry). */
  search: string;
  onSearch: (value: string) => void;
  /** A kind is picked or a search typed: the count says matches, not more. */
  narrowed: boolean;
  kinds: readonly string[];
  kind: string | null;
  onKind: (kind: string | null) => void;
  /** Cards to a row of the grid, as Featured's probe reads it. */
  cols: number;
  /** Under 768px: the simpler cards, no sort, no Build tile, "Show more apps →". */
  phone: boolean;
  /** Build a new app (an account first); no tile without it. */
  onBuild?: () => void;
  onRetry?: () => void;
}) {
  const t = useMessages('home');
  const ta = useMessages('auth');
  const [sort, setSort] = useState<OpenSort>('trending');
  const { first, step } = sharedPage(cols, phone);
  const [extra, setExtra] = useState(0);
  const field = useRef<HTMLInputElement>(null);

  const list = useMemo(
    () => rankCommunities(sortOpen(apps || [], sort), query, { description: true }),
    [apps, sort, query],
  );
  useEffect(() => { setExtra(0); }, [kind, query, sort]);
  // ⌘K (Ctrl K) puts the cursor in the search, as it did in the top bar's.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && field.current && field.current.offsetParent) {
        e.preventDefault();
        field.current.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const shown = list.slice(0, first + extra * step);
  const build = !phone && !!onBuild;
  const count = narrowed
    ? t('home:open.sharedMatches', { count: list.length, n: fmt(list.length) })
    : t('home:open.sharedMore', { count: list.length, n: fmt(list.length) });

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
        <ul className="cm-grid home-h-grid gh-shared-grid" data-cm-grid="join">
          {[0, 1, 2, 3].map((i) => (
            <li key={i} className="home-h-gitem" data-loading="">
              <CommunityCardSkeleton />
            </li>
          ))}
        </ul>
      </div>
    );
  } else if (!list.length && narrowed) {
    body = (
      <p className="home-h-none" data-home-h-none="">
        {t('home:open.none')}
        <button type="button" className="home-h-none-link" onClick={() => { onKind(null); onSearch(''); }}>
          {t('home:open.showAll')}
        </button>
      </p>
    );
  } else {
    body = (
      <>
        <ul className="cm-grid home-h-grid gh-shared-grid" data-cm-grid="join" data-home-h-list="">
          {shown.map((app, i) => (
            <li key={app.slug} className="home-h-gitem" data-home-h-row={app.slug}>
              <SharedCard app={app} eager={i < 4} phone={phone} />
            </li>
          ))}
          {build ? (
            <li className="home-h-gitem">
              <BuildTile onBuild={onBuild!} />
            </li>
          ) : null}
        </ul>
        {shown.length < list.length ? (
          // A phone's "Show more apps →", as More apps had it; from 768px a white pill.
          <button
            type="button"
            className={phone ? 'home-h-more' : 'gh-pill gh-pill-white gh-shared-more'}
            data-home-h-more=""
            onClick={() => setExtra((n) => n + 1)}
          >
            {phone ? <>{t('home:open.showMore')} <span aria-hidden="true">→</span></> : t('home:open.seeMore')}
          </button>
        ) : null}
      </>
    );
  }

  return (
    <div id={GUEST_SHARED_ID} className="gh-shared min-w-0" data-more-list="" data-guest-shared="">
      <div className="gh-shared-head">
        <h3 className="gh-shared-title" data-home-join-rest="">{t('home:open.shared')}</h3>
        {apps && !failed && list.length ? <span className="home-h-range" data-home-h-range="">{count}</span> : null}
      </div>
      <div className="gh-shared-bar">
        <label className="gh-shared-search">
          <SearchIcon className="gh-shared-search-glyph" strokeWidth="1.8" aria-hidden="true" />
          <input
            ref={field}
            type="search"
            data-guest-search=""
            value={search}
            placeholder={t('home:open.sharedSearch')}
            aria-label={t('home:open.sharedSearch')}
            onChange={(e) => onSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') onSearch(''); }}
          />
        </label>
        {kinds.length ? (
          <FadeRail role="group" aria-label={ta('auth:guest.categories.label')} className="gh-shared-kinds gap-2">
            <Chip size="bar" className="min-h-11" selected={!kind} data-home-join-kind="all" onClick={() => onKind(null)}>
              {ta('auth:guest.category.all')}
            </Chip>
            {kinds.map((k) => (
              <Chip key={k} size="bar" className="min-h-11" selected={kind === k} data-home-join-kind={k} onClick={() => onKind(kind === k ? null : k)}>
                {ta(`auth:guest.category.${k}`)}
              </Chip>
            ))}
          </FadeRail>
        ) : null}
        {list.length > 1 ? sortMenu : null}
      </div>
      {body}
    </div>
  );
}
