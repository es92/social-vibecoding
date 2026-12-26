/**
 * The signed-in Home's welcome hero (18 Dec 2026), the top of `#home-screen`.
 *
 * ── What it is ─────────────────────────────────────────────────────────
 *
 * The signed-out Home's hero (../guest/guest-home.tsx GuestHero), drawn for
 * a member: the same sky, serif and pills (its `gh-*` classes and tokens,
 * app.css "THE SIGNED-IN HOME'S HERO"), without the wheel of apps. Its words
 * column holds, top to bottom:
 *
 *   * the greeting, "Good afternoon, Jo", by the reader's own clock
 *     (`HeroGreeting`);
 *   * Home's search, moved here from the row that topped the page. It is
 *     emitted by ../home/index.tsx, not here, and keeps its id and wiring;
 *   * the actions (`HeroActions`): when votes wait on the viewer, "🗳️ N votes
 *     waiting on you", to Needs you, then New project
 *     (`#home-new-project-top`). ONE of them is the sun pill: the votes while
 *     any wait, else New project (25 Dec 2026).
 *
 * Beside them stands Get started while it is drawn
 * (./panels/get-started.tsx), else the newest change that went live in the
 * viewer's apps with how many did this week (`HeroLatest`; GET
 * /api/home-panels' `week`, src/services/home-week.js), else nothing, and
 * the hero is one column. Which of these shows is CSS (`:has()` on the
 * column's children), so nothing here has to tell the hero what it holds.
 *
 * BESIDE THE WORDS OR UNDER THEM IS THE SKY'S OWN WIDTH, not the window's:
 * the side menu open or folded moves it by 180px (app.css, `@container
 * home-sky`). On a phone, or in a sky too narrow for the two buttons beside a
 * card, it all goes under the words, and the newest change is one line.
 *
 * ── Islands ────────────────────────────────────────────────────────────
 *
 * Each changing part is its own small component reading its own store, so a
 * vote counted or a week read re-renders that part and never the search
 * beside it (see ./index.tsx for why the field must not be re-rendered).
 * Until its store has an answer each one renders its loading placeholder: the
 * prerender cannot know who is signed in, and the first client render must
 * agree with it. The placeholder is in the document for everybody and drawn
 * for nobody, except where <html data-home-hold> names the part: that is what
 * this device's last visit held (../../lib/first-paint-reserve.ts), so Pinned
 * apps, under the hero, does not move when the parts arrive (app.css "WHILE
 * THE HERO'S PARTS ARE ON THEIR WAY").
 */

import { useEffect, useRef, useState } from 'react';

import { CheckIcon, PlusIcon } from '@/components/ui/icons';

import { RichMessage, useMessages } from '../../lib/i18n/react';
import { agoStamp } from '../../lib/timestamp';
import { useIsomorphicLayoutEffect } from '../../lib/legacy-dom';
import { DESKTOP_QUERY } from '../../lib/layout';
import { saveHero } from '../../lib/first-paint-reserve';
import { useStoreState } from '../../lib/use-store-state';
import { communityScopeStore } from '../workshop/community-scope';
import { gridStore } from './grid-store';
import { useHomeSearchKey } from './search-hint';
import { panelsStore, type WeekLatestView, type WeekView } from './panels-store';

/** The Needs you page, where every vote waiting on the viewer is listed (../communities/all-cards.tsx NEEDS_PAGE). */
const NEEDS_PAGE = '#needs';

/** A count as the reader writes numbers (1,099). */
const fmt = (n: number) => new Intl.NumberFormat(typeof document === 'undefined' ? undefined : document.documentElement.lang || undefined).format(n);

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

/**
 * The name the greeting uses for `user` (App.user): the first word of the
 * name they chose, else their username, else '' (plain "Good afternoon").
 * A username they never chose is not a name to greet them by: one the
 * account still has to pick (`needsUsernameChoice`, users.needs_username_choice)
 * or a provisional handle an invite's phone sign-up made from their name
 * (`usernameProvisional`, users.username_provisional_since), both from
 * GET /api/auth/me.
 */
export function greetingName(user: unknown): string {
  if (!user || typeof user !== 'object') return '';
  const u = user as { displayName?: unknown; username?: unknown; needsUsernameChoice?: unknown; usernameProvisional?: unknown };
  const chosen = firstName(u.displayName);
  if (chosen) return chosen;
  if (u.needsUsernameChoice === true || u.usernameProvisional === true) return '';
  return typeof u.username === 'string' ? u.username.trim() : '';
}

/** Who is signed in, as far as the greeting needs: null when nobody is. */
function viewer(): { name: string } | null {
  try {
    const user = (window as any).App?.user;
    return user ? { name: greetingName(user) } : null;
  } catch {
    return null;
  }
}

/**
 * Whether the greeting must keep to one line: on a computer, where it lines
 * up with the right column. A phone's greeting may wrap and keeps the name.
 */
function oneLineGreeting(): boolean {
  try { return !!window.matchMedia?.(DESKTOP_QUERY).matches; } catch { return false; }
}

/** The greeting's words. Whole literals, so the catalog inventory can see each id asked for. */
function greetingWords(t: (id: string, values?: Record<string, string>) => string, part: DayPart, name: string): string {
  if (name) {
    return part === 'morning' ? t('home:hero.greeting.morning', { name })
      : part === 'afternoon' ? t('home:hero.greeting.afternoon', { name })
        : t('home:hero.greeting.evening', { name });
  }
  return part === 'morning' ? t('home:hero.greeting.morningPlain')
    : part === 'afternoon' ? t('home:hero.greeting.afternoonPlain')
      : t('home:hero.greeting.eveningPlain');
}

/**
 * The greeting. The document is written before anybody's clock or name is
 * known, and it may carry no <h1> (tests/shell-build.test.js, request #7166:
 * the screen that is shown names itself once it is drawn), so the first
 * render is an empty box, and a layout effect (before the first paint) draws
 * the greeting once somebody is signed in; it is read again when the shell
 * says who that is (`sv:session`). Signed out, the landing's own hero has the
 * page's <h1>. The box is drawn only on a device that kept this member's
 * greeting: it shows the kept words, in the greeting's own type, so one line
 * or two is decided by the words themselves.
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
  // ONE LINE ON A COMPUTER (18 Dec 2026): a greeting with the name that
  // does not fit on the heading's one line greets without it. Measured
  // before the paint, and again whenever the heading's box changes (Home
  // shown, the window resized) or the page's fonts arrive, since the serif
  // decides the width. On a phone (19 Dec 2026) it wraps and keeps the name.
  const current = useRef(said);
  current.current = said;
  useIsomorphicLayoutEffect(() => {
    const el = heading.current;
    if (!el) return undefined;
    const check = () => {
      const now = current.current;
      if (!now || !now.name || !el.clientWidth || !oneLineGreeting()) return;
      if (el.scrollWidth > el.clientWidth + 1) setSaid({ part: now.part, name: '' });
    };
    check();
    let observer: ResizeObserver | null = null;
    try { observer = new ResizeObserver(check); observer.observe(el); } catch { /* measured once */ }
    try { document.fonts?.ready?.then(check); } catch { /* no font events */ }
    return () => observer?.disconnect();
  }, [said]);
  // Kept for the next visit, which may come at another time of day.
  useEffect(() => {
    if (!said) return;
    saveHero({
      greeting: (['morning', 'afternoon', 'evening'] as const).map((part) => greetingWords(t, part, said.name)),
      lang: document.documentElement.lang,
    });
  }, [said, t]);
  if (!said) return <div className="gh-hero-title home-hero-title" data-home-greeting-wait="" aria-hidden="true" />;
  const words = greetingWords(t, said.part, said.name);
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
 * The votes waiting on the viewer, when any are, and New project.
 *
 * ONE SUN PILL (25 Dec 2026): what waits on you leads and is the filled one,
 * with a ballot box before its words as New project has its plus, and New
 * project is white beside it. With no votes there is no such button, and New
 * project is the sun pill again.
 *
 * New project is shown when Home's grid says the viewer may make one (a
 * private member may not), as the row it came from did. The votes are the
 * Communities tab's own count (../workshop/community-scope.ts `badgeNeeds`),
 * so the two always agree.
 *
 * `waiting` is before the grid has said whether New project is offered. The
 * row then carries that button's words as an attribute, and app.css draws the
 * shape of each button expected (a ::before and an ::after, the votes' from
 * the words kept on this device), as wide as the button it stands for. They
 * are not elements, because the row's rules count its children.
 */
export function HeroActionsView({ canCreate, votes, waiting = false }: { canCreate: boolean; votes: number; waiting?: boolean }) {
  const t = useMessages('home');
  return (
    <div
      className="gh-hero-actions home-hero-actions"
      data-home-hero-actions=""
      data-waiting={waiting ? t('home:create.label') : undefined}
    >
      {votes > 0 ? (
        <a href={NEEDS_PAGE} className="gh-pill gh-pill-sun" data-home-hero-votes="" aria-label={t('home:hero.votes', { count: votes })}>
          <span className="home-hero-votes-mark" aria-hidden="true">🗳️</span>
          <span className="home-hero-votes-long" aria-hidden="true">{t('home:hero.votes', { count: votes })}</span>
          <span className="home-hero-votes-short" aria-hidden="true">{t('home:hero.votesShort', { count: votes })}</span>
        </a>
      ) : null}
      {canCreate ? (
        <button
          type="button"
          id="home-new-project-top"
          className={votes > 0 ? 'gh-pill gh-pill-white' : 'gh-pill gh-pill-sun'}
          onClick={() => { (window as any).App?.showCreateModal?.(); }}
        >
          <PlusIcon className="gh-pill-plus" strokeWidth="2.4" aria-hidden="true" />
          {t('home:create.label')}
        </button>
      ) : null}
    </div>
  );
}

export function HeroActions() {
  const grid = useStoreState(gridStore);
  const scope = useStoreState(communityScopeStore);
  const t = useMessages('home');
  // The votes button's words, for the next visit's placeholder; null is not counted yet.
  useEffect(() => {
    const count = scope.badgeNeeds;
    if (count != null) saveHero({ votes: count > 0 ? [t('home:hero.votesShort', { count }), t('home:hero.votes', { count })] : [] });
  }, [scope.badgeNeeds, t]);
  return <HeroActionsView canCreate={!!(grid.ready && grid.create)} votes={Number(scope.badgeNeeds) || 0} waiting={!grid.ready} />;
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
 * The newest change that went live in the viewer's apps, as one link that
 * opens it. It is drawn two ways, and app.css shows one of them:
 *
 *   * beside the words, a card: the app's picture (its icon when it has
 *     none), the app and when the change went live, its title, and how many
 *     went live this week;
 *   * under them, one line: the app's icon and "3 changes went live this week".
 *
 * Nothing in it is a second link, so its name says what both forms show.
 * Drawn only where nothing else holds its place: once Get started is closed
 * or finished (the section is hidden). Until the panels' first paint it is the
 * card's shape, or the line's, for a device that showed one last time.
 */
export function HeroLatestView({ painted, startedShown, week }: { painted: boolean; startedShown: boolean; week: WeekView | null }) {
  const t = useMessages('home');
  const latest = week && week.latest;
  if (!painted) {
    return (
      <div className="home-latest home-beside-wait" data-home-latest-wait="" aria-hidden="true">
        <span className="home-latest-picture" />
        <span className="home-latest-words" />
        <span className="home-latest-line"><span className="home-latest-icon" /></span>
      </div>
    );
  }
  if (startedShown || !latest) return null;
  const when = agoStamp(latest.liveAt).text;
  const count = { count: week!.changes, changes: fmt(week!.changes) };
  return (
    <a href={latest.href} className="home-latest" data-home-hero-latest="" aria-label={t('home:hero.latest.label', { ...count, app: latest.name, title: latest.title })}>
      <span className="home-latest-picture" aria-hidden="true">
        {latest.picture ? <img src={latest.picture} alt="" loading="lazy" draggable={false} /> : <LatestIcon latest={latest} />}
      </span>
      <span className="home-latest-words" aria-hidden="true">
        <span className="home-latest-top">
          <b className="home-latest-app">{latest.name}</b>
          {when ? <span className="home-latest-when"><CheckIcon className="home-latest-check" strokeWidth="3" />{when}</span> : null}
        </span>
        <span className="home-latest-title">{latest.title}</span>
        <span className="home-latest-foot">
          <span className="home-latest-count">{t('home:hero.latest.week', count)}</span>
          <span className="home-latest-open">{t('home:hero.latest.open')} →</span>
        </span>
      </span>
      <span className="home-latest-line" aria-hidden="true">
        <LatestIcon latest={latest} />
        <span className="home-latest-line-words"><RichMessage id="home:hero.latest.line" values={count} components={[<b />]} /></span>
        <span>→</span>
      </span>
    </a>
  );
}

export function HeroLatest() {
  const { painted, started, week } = useStoreState(panelsStore);
  return <HeroLatestView painted={painted} startedShown={!!(started && started.mode === 'cards')} week={week} />;
}
