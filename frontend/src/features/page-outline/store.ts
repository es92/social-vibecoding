/**
 * WHICH PAGE'S OUTLINE IS UP (prototype, loading placeholder survey).
 *
 * `<html data-page-outline="…">` shows one of ./outlines.tsx. The script in
 * head.html writes it from the address before the first paint of a cold load;
 * `showPageOutline` writes it for a link followed inside the running app. It
 * is taken off in the frame the page itself is drawn (READY), or after
 * OUTLINE_MS whatever happens.
 */

export type PageOutline = 'thread' | 'change' | 'hub' | 'workshop' | 'review' | 'needs' | 'conversation' | 'settings' | 'app' | 'plain';

const ATTR = 'data-page-outline';
const OUTLINE_MS = 10_000;

/** What each page draws first: once one of these has a box, the page is up. */
const READY: Record<PageOutline, string> = {
  thread: 'body > .dev-ws-side #dev-topic-thread .messages-thread-header, .thread-host-failed',
  change: 'body > .dev-ws-side #dev-topic-thread .messages-thread-header, .thread-host-failed',
  hub: '#dev-workshop [data-app-banner]',
  workshop: '#dev-workshop .ai-lists',
  review: '#dev-workshop [data-rf-body], #dev-workshop [data-rf-done], #dev-workshop [data-needs-act]',
  needs: '#workshop-screen [data-needs-act], #workshop-screen [data-rf-body], #workshop-screen [data-rf-done], #workshop-screen [data-needs-empty], #workshop-screen [data-needs-outline]',
  conversation: '#messages-screen .messages-thread-pane .messages-thread-header, #messages-screen .messages-reply-pane .messages-message[id]',
  settings: '#settings-screen input',
  app: '#app-frame-host iframe[data-outline-loaded], #app-content > *',
  plain: '',
};

/**
 * How often the page underneath is looked at. Not every frame: reading a box
 * makes the browser lay the whole page out there and then, and on a slow
 * phone that held back the very page being waited for.
 */
const LOOK_MS = 60;
const drawn = (selector: string) => Array.from(document.querySelectorAll(selector)).some((el) => el.getClientRects().length > 0);

let watching = 0;
let until = 0;
let settling = 0;
function watch(): void {
  watching = 0;
  const root = document.documentElement;
  const now = root.getAttribute(ATTR) as PageOutline | null;
  if (!now) return;
  // 'plain' only keeps Home's placeholder off the first paint; app.js's boot
  // step has shown the page's own root by the time this runs.
  if (now === 'app') {
    const frame = document.querySelector<HTMLIFrameElement>('#app-frame-host iframe:not([data-outline-heard])');
    if (frame && frame.getAttribute('src')) {
      frame.setAttribute('data-outline-heard', '');
      frame.addEventListener('load', () => frame.setAttribute('data-outline-loaded', ''), { once: true });
    }
  }
  const here = now === 'plain' || drawn(READY[now]);
  // The hub's ask (Get the app) is decided a few frames after the banner is
  // drawn; the outline stays over them, so the hub is shown once, whole.
  if (here && now === 'hub' && !settling) settling = performance.now();
  const up = here && (now !== 'hub' || performance.now() - settling > 120);
  if (up || performance.now() > until) { dropPageOutline(); return; }
  watching = window.setTimeout(watch, LOOK_MS);
}

export function dropPageOutline(): void {
  const root = document.documentElement;
  settling = 0;
  root.removeAttribute(ATTR);
  root.removeAttribute('data-page-root');
  root.removeAttribute('data-page-outline-bare');
  root.style.removeProperty('--page-outline-name');
  root.style.removeProperty('--page-outline-place');
}

export function showPageOutline(outline: PageOutline, named: { name?: string | null; place?: string | null; color?: string | null; bare?: boolean } = {}): void {
  // Wider than a phone the page stands beside the sidebar; not drawn here yet.
  if (window.matchMedia('(min-width: 768px)').matches) return;
  if (outline !== 'plain' && drawn(READY[outline])) return;
  const root = document.documentElement;
  root.toggleAttribute('data-page-outline-bare', !!named.bare);
  if (named.name) root.style.setProperty('--page-outline-name', JSON.stringify(named.name));
  if (named.place) root.style.setProperty('--page-outline-place', JSON.stringify(named.place));
  if (named.color) {
    root.style.setProperty('--community-tint', named.color);
    root.setAttribute('data-community-tint', '');
  }
  root.setAttribute(ATTR, outline);
  until = performance.now() + OUTLINE_MS;
  if (!watching) watching = window.setTimeout(watch, LOOK_MS);
}

/** After hydration: watch an outline the head script put up. */
export function installPageOutline(): void {
  if (typeof window === 'undefined') return;
  (window as any).UsernodePageOutline = { show: showPageOutline, drop: dropPageOutline };
  until = performance.now() + OUTLINE_MS;
  if (!watching) watching = window.setTimeout(watch, LOOK_MS);
}

