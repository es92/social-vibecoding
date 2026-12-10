/**
 * The side panel's WIDTH (#2886) — the divider between a running app and the
 * panel beside it can be dragged, and the width it is left at is this
 * device's from then on.
 *
 * ── One knob, the one the layout already has ─────────────────────────
 *
 * public/css/app.css sizes both halves off `--side-panel-w`: the panel is that
 * wide, and `html[data-side-panel] #app-view` takes it as a right margin. So a
 * chosen width is that property, written inline on <html> — which is not
 * React-owned (main.tsx hydrates <body>), the same reason mount.ts writes
 * `data-side-panel` there directly. With nothing chosen the property is
 * absent and the stylesheet's `clamp(360px, 36vw, 560px)` answers, exactly as
 * before this existed.
 *
 * ── Neither half can be dragged unusably small ────────────────────────
 *
 * The panel keeps MIN_PANEL_W: its document takes its phone layout, and below
 * a phone's width that layout stops fitting. The app keeps MIN_APP_W — the
 * figure app.css already floors `#app-view` at while the panel is up — so the
 * widest the panel can go is the window, less whatever sits left of the app
 * (the rail), less that. The bound is re-read on every use, so a window that
 * narrows gives a remembered width back instead of letting it squeeze the app.
 *
 * ── The bot page's own columns (3 Nov 2026 – 10 Dec 2026) ─────────────
 *
 * The Homeroom bot page once had a column of its own beside its list, and a
 * preview's beside that, each with its own key here. All workshop threads
 * is the Workshop's page now (features/ai/index.tsx), whose column and
 * preview keep the Workshop's widths (../dev-board/workshop/side-divider.tsx,
 * `WS_PREVIEW_WIDTH_KEY` below); the panel's own edge is not drawn there.
 *
 * iPhone Duo held sideways has an 84px column of system chrome on the right
 * (`--platform-strip-w`, side-strip.ts). The width chosen is what is left of
 * the column: measured from the panel's left edge to the column, not as the
 * panel's box, which counted the column, so the first 84px of a drag moved
 * nothing.
 *
 * ── Per device, and never trusted blindly ─────────────────────────────
 *
 * localStorage, one number. Every read and write is wrapped: storage can be
 * absent, full, or throw on access (a private window, blocked site data), and
 * any of those is simply "the default width". A stored value is clamped to
 * the current window before it is applied; it is never rewritten by a clamp,
 * so a window that grows back gets the chosen width back too.
 */

/** localStorage key for the side panel's chosen width, in CSS pixels. */
export const WIDTH_KEY = 'usernode_side_panel_w_v1';

/**
 * The preview's width beside a private thread in a project's Workshop
 * (6 Dec 2026, features/dev-board/list/beside-chat.tsx): its own key and
 * property, because the Workshop's column has a different room from the
 * Homeroom bot tab's, and a width dragged on one page should not move the
 * preview on the other.
 */
export const WS_PREVIEW_WIDTH_KEY = 'usernode_ws_preview_w_v1';

/** How far past the list's floor a drag must go to hide it, and how far back
 *  out the edge must be dragged to bring it back. */
export const SNAP_PX = 48;

/**
 * THE SNAP RULE, ONE FOR EVERY LIST THAT CAN BE DRAGGED AWAY (1 Dec 2026).
 * The bot tab's divider (./side-panel.tsx) and the Workshop's
 * (../dev-board/workshop/side-divider.tsx) both ask it: `past` is how far
 * the drag has gone beyond the list's floor, `back` how far the pointer has
 * come back from where the list was hidden, in CSS pixels along the drag.
 */
export function snapsAway(past: number): boolean {
  return past > SNAP_PX;
}

export function snapsBack(back: number): boolean {
  return back > SNAP_PX;
}

/** The CSS property each key drives on <html>. */
const WIDTH_PROPERTY: Record<string, string> = {
  [WIDTH_KEY]: '--side-panel-w',
  [WS_PREVIEW_WIDTH_KEY]: '--ws-preview-chosen-w',
};

function propertyFor(key: string): string {
  return WIDTH_PROPERTY[key] ?? WIDTH_PROPERTY[WIDTH_KEY];
}

/** The narrowest the panel may be dragged. */
export const MIN_PANEL_W = 320;

/** The narrowest the app beside it may be left (app.css's `min-width: 480px`). */
export const MIN_APP_W = 480;

/** One arrow-key press; Shift moves four times as far. */
export const KEY_STEP = 16;

export interface WidthBounds {
  min: number;
  max: number;
}

/** What `bounds` reads, so it can be driven without a browser. */
export interface LayoutProbe {
  innerWidth: number;
  /** Where the app view begins from the window's inline-start edge (the rail's width). */
  appLeft: number;
  /** The Duo's column on the panel's side, which the panel runs under but does not count. */
  rightInset?: number;
  /** The narrowest the neighbour may be left: the app's, or the bot's list's
   *  (with a preview open, the floors of every other column together). */
  neighbourMin?: number;
  /** The narrowest this column may be dragged, when not MIN_PANEL_W. */
  selfMin?: number;
  /** Where the stylesheet holds this column wider than its own minimum: the
   *  bot page's column beside its list, never narrower than the room less
   *  the list's 42rem (app.css, THE THREAD TAKES THE SPARE ROOM). A drag or
   *  a key stops there; a stored width is applied as stored (`storedBounds`)
   *  and the stylesheet raises it on screen, so a layout without the floor
   *  (a preview's columns, which read this column's width) reads the width
   *  chosen, as it did. */
  floor?: number;
  /** Where the column's room ends, from the window's inline-start edge, when
   *  another column follows it (the thread before a preview); the window's
   *  far edge otherwise. */
  endAt?: number;
}

/** The far end of the room the panel's width is measured to, on the panel's side. */
function roomRight(probe: LayoutProbe): number {
  return probe.innerWidth - Math.max(0, probe.rightInset || 0);
}

/** The range the panel's width may take in this window. */
export function bounds(probe: LayoutProbe): WidthBounds {
  const room = Math.floor(roomRight(probe) - Math.max(0, probe.appLeft) - (probe.neighbourMin ?? MIN_APP_W));
  const min = Math.max(probe.selfMin ?? MIN_PANEL_W, probe.floor ?? 0);
  return { min, max: Math.max(min, room) };
}

/** The range a stored width is applied in: `bounds` less the column's
 *  `floor`, which the stylesheet holds on screen itself. */
export function storedBounds(probe: LayoutProbe): WidthBounds {
  return bounds({ ...probe, floor: undefined });
}

/** The panel's width as chosen: its inner edge to the end of the room. */
export function shownWidth(panelLeft: number, probe: LayoutProbe): number {
  return Math.round((probe.endAt ?? roomRight(probe)) - panelLeft);
}

/**
 * A box's start edge from the window's inline-start edge. Everything in this
 * file reads in these figures, so its sums hold in Arabic, where the panel is
 * pinned to the left and the rail to the right.
 */
export function inlineStartOf(box: { left: number; right: number }, win: Window = window): number {
  return win.document?.documentElement?.dir === 'rtl' ? win.innerWidth - box.right : box.left;
}

/** `width`, held inside `b` and rounded to a whole pixel. */
export function clampWidth(width: number, b: WidthBounds): number {
  return Math.round(Math.min(b.max, Math.max(b.min, width)));
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function storage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** The width this device chose for `key`, or null for the default. */
export function readStoredWidth(store: StorageLike | null = storage(), key: string = WIDTH_KEY): number | null {
  try {
    const raw = store ? store.getItem(key) : null;
    if (raw == null) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function writeStoredWidth(width: number, store: StorageLike | null = storage(), key: string = WIDTH_KEY): void {
  try {
    if (store) store.setItem(key, String(Math.round(width)));
  } catch {
    /* a width that does not survive a reload is the default next time */
  }
}

export function clearStoredWidth(store: StorageLike | null = storage(), key: string = WIDTH_KEY): void {
  try {
    if (store) store.removeItem(key);
  } catch {
    /* nothing stored, or nowhere to store it: the default either way */
  }
}

/** Was the list kept under `key` (the Workshop's, ../dev-board/workshop/list-closed.ts) left hidden on this device? */
export function readListClosed(store: StorageLike | null | undefined, key: string): boolean {
  if (store === undefined) store = storage();
  try {
    return !!store && store.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function writeListClosed(closed: boolean, store: StorageLike | null | undefined, key: string): void {
  if (store === undefined) store = storage();
  try {
    if (!store) return;
    if (closed) store.setItem(key, '1');
    else store.removeItem(key);
  } catch {
    /* a choice that does not survive a reload is the split next time */
  }
}

/**
 * The width the list's edge opens to when it is pulled back out: the width
 * last chosen, never narrower than MIN_PANEL_W and never wider than this
 * window allows. Null when nothing was chosen, so the stylesheet's own
 * split answers.
 */
export function reopenWidth(stored: number | null, b: WidthBounds): number | null {
  if (stored == null) return null;
  return clampWidth(Math.max(stored, MIN_PANEL_W), b);
}

/**
 * Apply `width` to the layout, or null to hand it back to the stylesheet.
 * Only `key`'s own property is written — `--side-panel-w` beside an app,
 * `--ws-preview-chosen-w` for a preview in the Workshop's column — so a drag
 * on one edge never moves the other. Each is set only while a width is
 * chosen: a property that is always there could not say whether it was a
 * choice.
 */
export function applyWidth(
  width: number | null,
  root: HTMLElement = document.documentElement,
  key: string = WIDTH_KEY,
): void {
  const property = propertyFor(key);
  if (width == null) root.style.removeProperty(property);
  else root.style.setProperty(property, `${Math.round(width)}px`);
}

/**
 * The live layout's probe. With no app on screen (#app-view has no box)
 * what is left of the panel's neighbour is the rail, docked: a folded or
 * peeking one takes no width.
 */
export function probeLayout(win: Window = window): LayoutProbe {
  let appLeft = 0;
  try {
    const rtl = win.document.documentElement?.dir === 'rtl';
    const app = win.document.getElementById('app-view');
    const box = app ? app.getBoundingClientRect() : null;
    if (box && box.width > 0) appLeft = inlineStartOf(box, win);
    else {
      const rail = win.document.getElementById('platform-tabs');
      if (rail && !rail.classList.contains('platform-tabs-peek')) appLeft = Math.max(0, rtl ? win.innerWidth - rail.getBoundingClientRect().left : rail.getBoundingClientRect().right);
    }
  } catch {
    appLeft = 0;
  }
  let rightInset = 0;
  try {
    const doc = win.document;
    const style = doc.body ? win.getComputedStyle(doc.body) : null;
    const px = (name: string): number => {
      const raw = style ? style.getPropertyValue(name).trim() : '';
      const n = parseFloat(raw);
      if (!Number.isFinite(n) || n <= 0) return 0;
      // A figure can be written in rem, and getComputedStyle hands back the
      // substituted token stream, not pixels. Read it against the root's own
      // type size; a px value parses as it always has.
      if (/^-?(?:\d+\.?\d*|\.\d+)rem$/.test(raw)) {
        const root = parseFloat(win.getComputedStyle(doc.documentElement).fontSize);
        return n * (Number.isFinite(root) && root > 0 ? root : 16);
      }
      return n;
    };
    const panelSide = doc.documentElement.dir === 'rtl' ? 'left' : 'right';
    if (doc.documentElement.getAttribute('data-side-strip') === panelSide) rightInset = px('--platform-strip-w');
  } catch {
    rightInset = 0;
  }
  return { innerWidth: win.innerWidth, appLeft, rightInset, neighbourMin: MIN_APP_W };
}
