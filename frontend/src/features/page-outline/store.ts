/**
 * WHICH PAGE'S OUTLINE IS UP (prototype, loading placeholder survey).
 *
 * `<html data-page-outline="…">` shows one of ./outlines.tsx. The script in
 * head.html writes it from the address before the first paint of a cold load;
 * `showPageOutline` writes it for a link followed inside the running app. It
 * is taken off in the frame the page itself is drawn (READY), or after
 * OUTLINE_MS whatever happens.
 */

export type PageOutline = 'thread' | 'decision' | 'change' | 'hub' | 'workshop' | 'review' | 'needs' | 'messages' | 'conversation' | 'reply' | 'settings' | 'app' | 'plain';

const ATTR = 'data-page-outline';
const OUTLINE_MS = 10_000;

/** What each page draws first: once one of these has a box, the page is up. */
const READY: Record<PageOutline, string> = {
  thread: 'body > .dev-ws-side #dev-topic-thread .messages-thread-header, .thread-host-failed',
  change: 'body > .dev-ws-side #dev-topic-thread .messages-thread-header, .thread-host-failed',
  decision: 'body > .dev-ws-side #dev-topic-thread .messages-thread-header, .thread-host-failed',
  hub: '#dev-workshop [data-app-banner]',
  workshop: '#dev-workshop .ai-lists',
  review: '#dev-workshop [data-rf-body], #dev-workshop [data-rf-done], #dev-workshop [data-needs-act]',
  needs: '#workshop-screen [data-needs-act], #workshop-screen [data-rf-body], #workshop-screen [data-rf-done], #workshop-screen [data-needs-empty], #workshop-screen [data-needs-outline]',
  conversation: '#messages-screen .messages-thread-pane .messages-thread-header, #messages-screen .messages-reply-pane .messages-message[id]',
  messages: '#messages-screen .messages-layout[data-messages-room] .messages-list-pane',
  reply: '#messages-screen .messages-reply-pane .messages-message[id]',
  settings: '#settings-screen input',
  app: '#app-frame-host iframe[data-outline-loaded], #app-content > *',
  plain: '',
};

const LOOK_MS = 60;
/** From 768px a thread stands beside its list: once the list is in, the column draws its own shape (thread-host.tsx). */
const READY_WIDE: Partial<Record<PageOutline, string>> = {
  thread: '#dev-workshop .ai-lists, .thread-host-failed',
  decision: '#dev-workshop .ai-lists, .thread-host-failed',
  change: '#dev-workshop .ai-lists, .thread-host-failed',
};
const readyFor = (outline: PageOutline): string => (window.matchMedia('(min-width: 768px)').matches && READY_WIDE[outline]) || READY[outline];
/** Asks the browser for boxes there and then: only on a tap, never while a page loads. */
const drawn = (selector: string) => Array.from(document.querySelectorAll(selector)).some((el) => el.getClientRects().length > 0);

let watching = 0;
let until = 0;
let settling = 0;
/*
 * Whether the page is up is told by a ResizeObserver, after the browser's own
 * layout. Reading its box from a timer made the browser style the whole page
 * again each time, which on a slowed processor held the page back by 0.7 s.
 */
let boxes: ResizeObserver | null = null;
let seen = new WeakSet<Element>();
let up = false;
function startLooking(): void {
  if (settling) window.clearTimeout(settling);
  settling = 0;
  boxes?.disconnect();
  boxes = null;
  seen = new WeakSet<Element>();
  up = false;
}
function lookFor(selector: string): void {
  boxes ||= new ResizeObserver((entries) => {
    if (up || !entries.some((e) => e.borderBoxSize?.[0]?.inlineSize > 0)) return;
    up = true;
    const root = document.documentElement;
    // The hub's ask (Get the app) is decided a few frames after the banner is
    // drawn; the outline stays over them, so the hub is shown once, whole.
    if (root.getAttribute(ATTR) === 'hub') { settling = window.setTimeout(dropPageOutline, 120); return; }
    dropPageOutline();
  });
  for (const el of Array.from(document.querySelectorAll(selector))) {
    if (seen.has(el)) continue;
    seen.add(el);
    boxes.observe(el);
  }
}
function watch(): void {
  watching = 0;
  const now = document.documentElement.getAttribute(ATTR) as PageOutline | null;
  if (!now) return;
  // 'plain' only keeps Home's placeholder off the first paint; app.js's boot
  // step has shown the page's own root by the time this runs.
  if (now === 'plain' || performance.now() > until) { dropPageOutline(); return; }
  if (now === 'app') {
    const frame = document.querySelector<HTMLIFrameElement>('#app-frame-host iframe:not([data-outline-heard])');
    if (frame && frame.getAttribute('src')) {
      frame.setAttribute('data-outline-heard', '');
      frame.addEventListener('load', () => frame.setAttribute('data-outline-loaded', ''), { once: true });
    }
  }
  if (!up) lookFor(readyFor(now));
  watching = window.setTimeout(watch, LOOK_MS);
}

export function dropPageOutline(): void {
  const root = document.documentElement;
  startLooking();
  if (!root.hasAttribute(ATTR)) return;
  root.removeAttribute(ATTR);
  root.removeAttribute('data-page-root');
  root.removeAttribute('data-page-outline-bare');
  root.style.removeProperty('--page-outline-name');
  root.style.removeProperty('--page-outline-place');
}

export function showPageOutline(outline: PageOutline, named: { name?: string | null; place?: string | null; color?: string | null; bare?: boolean } = {}): void {
  if (!window.matchMedia('(min-width: 768px)').matches) {
    if (outline === 'messages' || outline === 'reply') return;
    if (outline === 'decision') outline = 'thread';
  }
  if (outline !== 'plain' && drawn(readyFor(outline))) return;
  const root = document.documentElement;
  root.toggleAttribute('data-page-outline-bare', !!named.bare);
  if (named.name) root.style.setProperty('--page-outline-name', JSON.stringify(named.name));
  if (named.place) root.style.setProperty('--page-outline-place', JSON.stringify(named.place));
  if (named.color) {
    root.style.setProperty('--community-tint', named.color);
    root.setAttribute('data-community-tint', '');
  }
  startLooking();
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

