/**
 * What a part of Homeroom shows once it has stopped because of an error.
 *
 * `<Island>` (./island-boundary.tsx) takes a part that threw off the page.
 * It left nothing in its place, so a page that stopped was an empty page and
 * nothing said why. This is what it draws there now, by the part's name:
 *
 *   - a PAGE: that it stopped, and Reload, inside the page's own root;
 *   - a REGION drawn through ./legacy-portals.tsx: the same, small, where it
 *     has the room;
 *   - a part that is not a page: nothing in its place, and one line at the
 *     foot of the screen (features/shell/stopped-notice.tsx) if a person
 *     would miss it;
 *   - any other part: nothing, as before.
 *
 * ── The page's root stays ─────────────────────────────────────────────
 *
 * A page's root is looked up by id all over: the router measures and reveals
 * it, Home's live refresh asks whether it is shown, leaving an app hides
 * #app-view by its class, and ./boot-recovery.ts reads a shell with no root,
 * or an empty one, as a start-up that failed and loads the page again by
 * itself. So the text stands in a root with the same id, shown and hidden by
 * the same owner as the page's own: a page that stopped while hidden stays
 * hidden, and is there when it is gone to again.
 *
 * ── It must not fail ──────────────────────────────────────────────────
 *
 * It is drawn when something already went wrong, and an error here would go
 * up to the next boundary, or to the root, which empties the page. So it
 * reads no data, asks the catalog inside a try with the English beside it,
 * and stands inside `Quiet`, which draws nothing if it throws after all.
 *
 * Reload is the only thing it does, on the press. It never reloads or tries
 * the part again by itself: a reload drops typed text and a running app.
 */

import {
  Component, useEffect, useRef, useState, type ReactNode, type RefObject,
} from 'react';

import { Button } from '@/components/ui/button';
import { WarningTriangleIcon } from '@/components/ui/icons';

import { useIsomorphicLayoutEffect } from './legacy-dom';
import { useVisibilityHiddenClass } from './visibility-store';

/** The islands that are pages (../Shell.tsx), and the id of each one's root. */
export const STOPPED_PAGES: Readonly<Record<string, string>> = {
  HomeScreen: 'home-screen',
  WorkshopScreen: 'workshop-screen',
  WeeklyDigestScreen: 'weekly-digest-screen',
  CommunitiesScreen: 'communities-screen',
  LeaderboardScreen: 'leaderboard-screen',
  ProfileScreen: 'profile-screen',
  AdminScreen: 'admin-screen',
  SettingsScreen: 'settings-screen',
  MessagesScreen: 'messages-screen',
  AiScreen: 'ai-screen',
  LandingScreen: 'auth-landing-screen',
  WaitingScreen: 'auth-waiting-screen',
  WaitlistScreen: 'auth-waitlist-screen',
  MoreScreen: 'auth-more-screen',
  AppViewIsland: 'app-view',
};

/**
 * The islands that are not pages and that a person would miss: something
 * they use all the time, or something that opens on a press and would now do
 * nothing. The line at the foot of the screen speaks for these.
 */
export const STOPPED_SAID: ReadonlySet<string> = new Set([
  'PlatformHeader', // Back, the bell and the menu
  'PlatformTabs', // the way to every page
  'NavDrawer', // on a phone, a community's places
  'SidePanel', // what is open beside an app
  'ImproveIsland', // the header's menu
  'AppContextIsland', // an app's own menu
  'NotificationsIsland', // the bell's list
  'StagingOverlay', // a change's preview
  'VisualCompareOverlay', // before and after, side by side
  'Dialogs', // every dialog
  'FirstSession', // a newcomer's first screens
  'InvitePreview', // what an invite link opens
  'LegacyPortals', // a project's page, all of its regions at once
]);

/**
 * The rest say nothing: decoration, a word about something else, or a
 * shortcut to what is still on screen.
 */
export const STOPPED_SILENT: ReadonlySet<string> = new Set([
  'SkipToNavigation', // the tabs are still a Tab away
  'ConnectionStatus', // the connection's word
  'LanguageNotice', // shown once, for a language picked by itself
  'MobileInstallBanner', // an offer
  'ViewAsNonAdminBanner', // the mode ends in Settings as well
  'PagePlaceholder', // decoration while a page loads
  'ParkedStrip', // the app opens from Home as well
  'StripBack', // the device's own Back is there
  'DevConsolePanel', // a developer's tool
  'OnboardingTour', // the walk through Home, opened on request
  'StoppedNotice', // the line itself
]);

/** Portal hosts that hold a whole page: they get the page's words. */
const PAGE_HOSTS: ReadonlySet<string> = new Set(['app-content', 'dev-workshop']);

/** Narrower than this and a region draws nothing: a chip, a menu's edge. */
const REGION_MIN_WIDTH = 200;

/** A message, or its English when the catalog cannot answer. */
function say(id: string, english: string): string {
  try {
    const text = (globalThis as { PlatformI18n?: { t?: (id: string) => unknown } }).PlatformI18n?.t?.(id);
    // A key with no message comes back as itself.
    if (typeof text === 'string' && text && text !== id && text !== id.slice(id.indexOf(':') + 1)) return text;
  } catch { /* the English stands */ }
  return english;
}

export const stoppedWords = {
  page: () => say('core:stopped.page.title', 'This page stopped because of an error.'),
  pageDetail: () => say('core:stopped.page.detail', 'Reload starts Homeroom again on this page.'),
  region: () => say('core:stopped.region.title', 'This part of the page stopped because of an error.'),
  notice: () => say('core:stopped.notice.text', 'Part of Homeroom stopped because of an error.'),
  reload: () => say('core:stopped.action.reload', 'Reload'),
  dismiss: () => say('core:stopped.action.dismiss', 'Dismiss'),
};

/** Drawn again in the new language when it changes. */
export function useLanguageRepaint(): void {
  const [, repaint] = useState(0);
  useEffect(() => {
    const again = () => repaint((n) => n + 1);
    document.addEventListener('homeroom:language-changed', again);
    return () => document.removeEventListener('homeroom:language-changed', again);
  }, []);
}

export function ReloadButton({ size = 'pill', className = '' }: { size?: 'pill' | 'xsText'; className?: string }): ReactNode {
  return (
    <Button
      type="button"
      layout="shrink"
      variant="pillAccent"
      size={size}
      className={className}
      data-stopped-reload=""
      onClick={() => { window.location.reload(); }}
    >
      {stoppedWords.reload()}
    </Button>
  );
}

/** The mark and words every page that could not load draws (features/apps/load-error.tsx). */
function StoppedText({ words, detail, small = false }: { words: string; detail?: string; small?: boolean }): ReactNode {
  return (
    <div role="alert" className="flex flex-col items-center gap-2 px-6 py-8 text-center">
      <WarningTriangleIcon className={small ? 'h-6 w-6 text-amber-600 dark:text-amber-400' : 'h-8 w-8 text-amber-600 dark:text-amber-400'} aria-hidden="true" />
      <p className={small ? 'max-w-sm text-sm text-zinc-700 dark:text-zinc-300' : 'text-[0.9375rem] font-semibold text-zinc-900 dark:text-zinc-100'}>{words}</p>
      {detail ? <p className="max-w-xs text-sm text-zinc-500 dark:text-zinc-400">{detail}</p> : null}
      <ReloadButton className="mt-1" />
    </div>
  );
}

type Placeholder = { drop?: () => unknown };

/**
 * A loading placeholder over this part comes off while the part is shown: the
 * page under it would have taken it off as it drew itself (../head.html).
 */
function useNoPlaceholderOver(ref: RefObject<HTMLElement | null>): void {
  useIsomorphicLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const look = () => {
      if (!el.getClientRects().length) return;
      try { (window as unknown as { PagePlaceholder?: Placeholder }).PagePlaceholder?.drop?.(); } catch { /* its own limit takes it off */ }
    };
    const put = new MutationObserver(look);
    put.observe(document.documentElement, { attributes: true, attributeFilter: ['data-page-placeholder'] });
    // Its size says when it comes on screen, whichever element hid it.
    const shown = typeof ResizeObserver === 'function' ? new ResizeObserver(look) : null;
    shown?.observe(el);
    look();
    return () => { put.disconnect(); shown?.disconnect(); };
  }, [ref]);
}

/**
 * The roots whose `hidden` the router writes itself (App._setScreenVisible).
 * Every other page's is the visibility store's.
 */
export const ROUTER_ROOTS: ReadonlySet<string> = new Set(['settings-screen', 'app-view']);

function PageRoot({ id, rootRef, hidden }: { id: string; rootRef: RefObject<HTMLDivElement | null>; hidden: boolean }): ReactNode {
  useLanguageRepaint();
  useNoPlaceholderOver(rootRef);
  // In the middle by its margins: in a window too low for it, it scrolls from its top.
  const text = <div className="my-auto"><StoppedText words={stoppedWords.page()} detail={stoppedWords.pageDetail()} /></div>;
  const start = hidden ? 'hidden ' : '';
  // Each kind of root in the place its page's has: the project's page and the
  // running app, the sign-in pages over everything, and the rest.
  if (id === 'app-view') {
    return (
      <div ref={rootRef} id={id} role="main" data-stopped="page" data-app-surface="platform" className={`${start}flex flex-col`} style={{ flex: 1, minHeight: 0, height: 0 }}>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{text}</div>
      </div>
    );
  }
  if (id.startsWith('auth-')) {
    return (
      <main ref={rootRef} id={id} data-stopped="page" className={`${start}fixed inset-0 z-40 flex flex-col overflow-y-auto platform-safe-scroll bg-white dark:bg-zinc-950`}>{text}</main>
    );
  }
  // `flex` inline: on a phone app.css gives some of these pages the height of
  // what is in them, and this one fills the screen.
  return (
    <main ref={rootRef} id={id} data-stopped="page" className={`${start}flex flex-col overflow-y-auto platform-safe-scroll`} style={{ position: 'relative', flex: '1 1 0%' }}>{text}</main>
  );
}

/** Shown while the store says the page is, as the page's own root was. */
function StoreRoot({ id }: { id: string }): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  // Home is the one page the document ships shown (App._isScreenVisible).
  useVisibilityHiddenClass(ref, id, id === 'home-screen');
  return <PageRoot id={id} rootRef={ref} hidden />;
}

/** Starts as the root it replaces was left, which is still in the document now; the router writes the class from there. */
function RouterRoot({ id }: { id: string }): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  const [hidden] = useState(() => typeof document === 'undefined' || (document.getElementById(id)?.classList.contains('hidden') ?? true));
  return <PageRoot id={id} rootRef={ref} hidden={hidden} />;
}

/**
 * In a portal's host. Not every host has room for a text (a card's menu, a
 * filter's strip), and a host can be hidden when its part stops, so it is
 * measured: drawn, and taken back while the host is narrow or cuts it off.
 */
function StoppedRegion({ host }: { host: Element }): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  useLanguageRepaint();
  useNoPlaceholderOver(ref);
  useIsomorphicLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      el.classList.remove('hidden');
      const fits = host.clientWidth >= REGION_MIN_WIDTH && el.offsetHeight <= host.clientHeight + 1;
      el.classList.toggle('hidden', !fits);
    };
    measure();
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    sizes?.observe(host);
    return () => sizes?.disconnect();
  }, [host]);
  const page = PAGE_HOSTS.has(host.id);
  return (
    <div ref={ref} data-stopped={page ? 'page' : 'region'}>
      {page
        ? <StoppedText words={stoppedWords.page()} detail={stoppedWords.pageDetail()} />
        : <StoppedText words={stoppedWords.region()} small />}
    </div>
  );
}

/** The text's own boundary: nothing at all rather than a second error. */
class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

/** What stands in the place of the part `name` once it has stopped. */
export function stoppedInPlace(name: string, host?: Element | null): ReactNode {
  if (host) return <Quiet><StoppedRegion host={host} /></Quiet>;
  const page = STOPPED_PAGES[name];
  if (!page) return null;
  return <Quiet>{ROUTER_ROOTS.has(page) ? <RouterRoot id={page} /> : <StoreRoot id={page} />}</Quiet>;
}
