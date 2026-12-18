/**
 * The signed-in Home's welcome hero (18 Dec 2026), the top of `#home-screen`.
 *
 * ── What it is ─────────────────────────────────────────────────────────
 *
 * The signed-out Home's hero (../guest/guest-home.tsx GuestHero), drawn for
 * a member: the same sky, serif, white stat pill and sun pill (its `gh-*`
 * classes and tokens, app.css "THE SIGNED-IN HOME'S HERO"), without the
 * wheel of apps. Its words column holds, top to bottom:
 *
 *   * the week's pill, "3 changes went live in your apps this week", only
 *     when something did (`HeroStat`; GET /api/home-panels' `week`,
 *     src/services/home-week.js);
 *   * the greeting, "Good afternoon, Jo", by the reader's own clock
 *     (`HeroGreeting`);
 *   * Home's search, moved here from the row that topped the page. It is
 *     emitted by ../home/index.tsx, not here, and keeps its id and wiring;
 *   * the actions: New project (the sun pill, `#home-new-project-top`) and,
 *     when votes wait on the viewer, "N votes waiting on you →", to Needs
 *     you (`HeroActions`).
 *
 * From 768px the hero has a right column: Get started while it is drawn
 * (./panels/get-started.tsx), else the newest change that went live in the
 * viewer's apps (`HeroLatest`), else nothing, and the hero is one column.
 * On a phone Get started follows the words inside the sky, and the newest
 * change is not drawn. Which of these shows is CSS (`:has()` on the
 * column's children), so nothing here has to tell the hero what it holds.
 *
 * ── Islands ────────────────────────────────────────────────────────────
 *
 * Each changing part is its own small component reading its own store, so a
 * vote counted or a week read re-renders that part and never the search
 * beside it (see ./index.tsx for why the field must not be re-rendered).
 * Every one renders nothing, or its fixed empty markup, until its store has
 * an answer: the prerender cannot know who is signed in, and the first
 * client render must agree with it.
 */

import { useRef, useState } from 'react';

import { CheckIcon, PlusIcon } from '@/components/ui/icons';

import { RichMessage, useMessages } from '../../lib/i18n/react';
import { agoStamp } from '../../lib/timestamp';
import { useIsomorphicLayoutEffect } from '../../lib/legacy-dom';
import { useStoreState } from '../../lib/use-store-state';
import { communityScopeStore } from '../workshop/community-scope';
import { gridStore } from './grid-store';
import { useHomeSearchKey } from './search-hint';
import { panelsStore, type WeekLatestView, type WeekView } from './panels-store';

/** The Needs you page, where every vote waiting on the viewer is listed (../communities/all-cards.tsx NEEDS_PAGE). */
const NEEDS_PAGE = '#needs';

/** A count as the reader writes numbers (1,099). */
const fmt = (n: number) => new Intl.NumberFormat(typeof document === 'undefined' ? undefined : document.documentElement.lang || undefined).format(n);

/** The pill: what went live in your apps this week. Nothing at zero, or before the read. */
export function HeroStatView({ week }: { week: WeekView | null }) {
  if (!week || !(week.changes > 0)) return null;
  return (
    <span className="gh-stat" data-home-hero-stat="">
      <i aria-hidden="true" />
      <span>
        <RichMessage id="home:hero.stat" values={{ count: week.changes, changes: fmt(week.changes) }} components={[<strong />]} />
      </span>
    </span>
  );
}

export function HeroStat() {
  return <HeroStatView week={useStoreState(panelsStore).week} />;
}

export type DayPart = 'morning' | 'afternoon' | 'evening';

/** The part of the day an hour (0-23) is in: before noon, before 6 pm, after. */
export function dayPart(hour: number): DayPart {
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

/**
 * The first word of the name somebody chose, or '' when they chose none. A
 * leading tag in square brackets (the staging fixtures' "[Staging demo] …")
 * is not a name, so it is passed over.
 */
export function firstName(displayName: unknown): string {
  if (typeof displayName !== 'string') return '';
  return displayName.replace(/^\s*\[[^\]]*\]/, '').trim().split(/\s+/)[0] || '';
}

/** Who is signed in, as far as the greeting needs: null when nobody is. */
function viewer(): { name: string } | null {
  try {
    const user = (window as any).App?.user;
    return user ? { name: firstName(user.displayName) } : null;
  } catch {
    return null;
  }
}

/**
 * The greeting. The document is written before anybody's clock or name is
 * known, and it may carry no <h1> (tests/shell-build.test.js, request #7166:
 * the screen that is shown names itself once it is drawn), so the first
 * render is nothing, and a layout effect (before the first paint) draws it
 * once somebody is signed in; it is read again when the shell says who that
 * is (`sv:session`). Signed out, the landing's own hero has the page's <h1>.
 */
export function HeroGreeting() {
  const t = useMessages('home');
  const [said, setSaid] = useState<{ part: DayPart; name: string } | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  useIsomorphicLayoutEffect(() => {
    const read = () => {
      const who = viewer();
      setSaid(who ? { part: dayPart(new Date().getHours()), name: who.name } : null);
    };
    read();
    document.addEventListener('sv:session', read);
    // A wider window may have room for the name again: greet afresh and measure.
    window.addEventListener('resize', read);
    return () => {
      document.removeEventListener('sv:session', read);
      window.removeEventListener('resize', read);
    };
  }, []);
  // ONE LINE, ALWAYS (18 Dec 2026): a greeting with the name that does not
  // fit on the heading's one line greets without it. Measured before the
  // paint, and again whenever the heading's box changes (Home shown, the
  // window resized) or the page's fonts arrive, since the serif decides
  // the width.
  const current = useRef(said);
  current.current = said;
  useIsomorphicLayoutEffect(() => {
    const el = heading.current;
    if (!el) return undefined;
    const check = () => {
      const now = current.current;
      if (!now || !now.name || !el.clientWidth) return;
      if (el.scrollWidth > el.clientWidth + 1) setSaid({ part: now.part, name: '' });
    };
    check();
    let observer: ResizeObserver | null = null;
    try { observer = new ResizeObserver(check); observer.observe(el); } catch { /* measured once */ }
    try { document.fonts?.ready?.then(check); } catch { /* no font events */ }
    return () => observer?.disconnect();
  }, [said]);
  if (!said) return null;
  const { part, name } = said;
  // Whole literals, so the catalog inventory can see each id asked for.
  let words: string;
  if (name) {
    words = part === 'morning' ? t('home:hero.greeting.morning', { name })
      : part === 'afternoon' ? t('home:hero.greeting.afternoon', { name })
        : t('home:hero.greeting.evening', { name });
  } else {
    words = part === 'morning' ? t('home:hero.greeting.morningPlain')
      : part === 'afternoon' ? t('home:hero.greeting.afternoonPlain')
        : t('home:hero.greeting.eveningPlain');
  }
  return <h1 ref={heading} className="gh-hero-title home-hero-title" data-home-hero-title="">{words}</h1>;
}

/**
 * The search's key chip, "Ctrl K" (or "⌘ K" on a Mac), at the field's end on
 * a computer (./search-hint.ts useHomeSearchKey). Hidden from a screen
 * reader: the field's own aria-keyshortcuts announces the shortcut.
 */
export function HeroSearchKey() {
  const t = useMessages('home');
  const key = useHomeSearchKey();
  if (key === 'none') return null;
  return (
    <kbd className="home-hero-search-key" aria-hidden="true">
      {key === 'cmd' ? t('home:search.keyCmd') : t('home:search.keyCtrl')}
    </kbd>
  );
}

/**
 * New project and, when votes wait on the viewer, the way to them. New
 * project is shown when Home's grid says the viewer may make one (a private
 * member may not), as the row it came from did. The votes are the
 * Communities tab's own count (../workshop/community-scope.ts `badgeNeeds`),
 * so the two always agree.
 */
export function HeroActionsView({ canCreate, votes }: { canCreate: boolean; votes: number }) {
  const t = useMessages('home');
  return (
    <div className="gh-hero-actions home-hero-actions" data-home-hero-actions="">
      {canCreate ? (
        <button
          type="button"
          id="home-new-project-top"
          className="gh-pill gh-pill-sun"
          onClick={() => { (window as any).App?.showCreateModal?.(); }}
        >
          <PlusIcon className="gh-pill-plus" strokeWidth="2.4" aria-hidden="true" />
          {t('home:create.label')}
        </button>
      ) : null}
      {votes > 0 ? (
        <a href={NEEDS_PAGE} className="gh-pill gh-pill-white" data-home-hero-votes="" aria-label={t('home:hero.votes', { count: votes })}>
          <span className="home-hero-votes-long" aria-hidden="true">{t('home:hero.votes', { count: votes })}</span>
          <span className="home-hero-votes-short" aria-hidden="true">{t('home:hero.votesShort', { count: votes })}</span>
          <span aria-hidden="true">→</span>
        </a>
      ) : null}
    </div>
  );
}

export function HeroActions() {
  const grid = useStoreState(gridStore);
  const scope = useStoreState(communityScopeStore);
  return <HeroActionsView canCreate={!!(grid.ready && grid.create)} votes={Number(scope.badgeNeeds) || 0} />;
}

function LatestIcon({ latest }: { latest: WeekLatestView }) {
  const { url, emoji, color } = latest.icon;
  return (
    <span className="home-latest-icon" style={color ? { background: color } : undefined} aria-hidden="true">
      {url ? <img src={url} alt="" draggable={false} /> : emoji ? <span>{emoji}</span> : <span>{latest.name.slice(0, 1).toUpperCase()}</span>}
    </span>
  );
}

/**
 * The newest change that went live in the viewer's apps, as a card that
 * opens it: the app's picture, the app, the change's title, and how many
 * went live this week. Drawn only where nothing else holds the right
 * column: once Get started is closed or finished (the section is hidden).
 */
export function HeroLatestView({ painted, startedShown, week }: { painted: boolean; startedShown: boolean; week: WeekView | null }) {
  const t = useMessages('home');
  const latest = week && week.latest;
  if (!painted || startedShown || !latest) return null;
  const when = agoStamp(latest.liveAt).text;
  return (
    <a href={latest.href} className="home-latest" data-home-hero-latest="" aria-label={t('home:hero.latest.label', { app: latest.name, title: latest.title })}>
      {when ? (
        <span className="gh-wheel-bubble home-latest-note" aria-hidden="true">
          <span className="gh-wheel-check"><CheckIcon className="h-3 w-3" strokeWidth="3.2" /></span>
          <span>{t('home:hero.latest.wentLive', { when })}</span>
        </span>
      ) : null}
      <span className="home-latest-picture" aria-hidden="true">
        {latest.picture ? <img src={latest.picture} alt="" loading="lazy" draggable={false} /> : <LatestIcon latest={latest} />}
      </span>
      <span className="home-latest-words" aria-hidden="true">
        <span className="home-latest-app"><LatestIcon latest={latest} /><b>{latest.name}</b></span>
        <span className="home-latest-title">{latest.title}</span>
        <span className="home-latest-foot">
          <span className="home-latest-count">{t('home:hero.latest.newest', { count: week!.changes })}</span>
          <span className="home-latest-open">{t('home:hero.latest.open')} →</span>
        </span>
      </span>
    </a>
  );
}

export function HeroLatest() {
  const { painted, started, week } = useStoreState(panelsStore);
  return <HeroLatestView painted={painted} startedShown={!!(started && started.mode === 'cards')} week={week} />;
}
