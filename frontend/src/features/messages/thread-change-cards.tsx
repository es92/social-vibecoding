/**
 * A CHANGE'S BAR, PINNED UNDER THE THREAD'S HEAD (8 Dec 2026, request #7529;
 * 10 Dec 2026, "pinned bar, plain card").
 *
 * A private thread with Homeroom bot can hold several changes, and each has
 * its own part of the thread: from the bot's plan for it down to where the
 * next change begins. Each change's progress is said in ONE place on the
 * thread's page, its bar; the cards in the thread carry no step bar of their
 * own (./thread-cards.ts), and the lines that stood under the opening message
 * as a second copy are gone from it (./thread-changes.tsx):
 *
 *   1. A CARD WHERE EACH PART BEGINS: above the message the change starts
 *      at (`startId`, services/private-thread-changes.js; a change with no
 *      message of its own, a draft, begins with the thread). Its face is the
 *      bar: the change's title, whose turn it is, and the five steps with
 *      their names, a tick on each one done and the one it is at lit
 *      (StepLine, the look the lines had). Under the face, its project.
 *      Its public thread is one link on the change's one card in the
 *      thread, not here (./public-thread-link.tsx).
 *
 *      ┌ Night theme                                   [Your turn] ┐
 *      │ ▬▬▬▬▬▬  ▬▬▬▬▬▬  ▬▬▬▬▬▬  ▬▬▬▬▬▬  ▭▭▭▭▭▭                     │
 *      │ ✓ Ask   ✓ Plan  ✓ Build  Vote    Live                    │
 *      ├───────────────────────────────────────────────────────────┤
 *      └ Plant Pal                                                 ┘
 *
 *   2. HELD UNDER THE HEAD AS YOU SCROLL PAST IT. Once the face reaches the
 *      thread's head it is grabbed: it stays there as a row, about 74px on a
 *      phone, as wide as the discussion card, flattening from the card's top
 *      (inset, round corners, its outline) into the row over its first 28px,
 *      while the card's foot scrolls on under it. The next card stacks under
 *      it, in the thread's order. A row lets go when its part ends: the next
 *      card pushes it up and out from under the head. A change still active
 *      (the bot plans or builds it, it waits its turn, or it waits for the
 *      reader) holds on to the end of the thread, and once another row is
 *      held under it, it FOLDS to one line, 44px: its title, its step's name
 *      and its turn. Only the row of the part being read keeps its steps, so
 *      two changes take about 118px, not twice the bar. Scrolled back above a
 *      card, its row drops back into its place. Tapping a row goes to where
 *      its part began.
 *   3. THE BUILDING CARD, the discussion card's last block while the bot
 *      builds something here or something waits its turn: "Homeroom bot is
 *      building it", the time left, and a bar; one row and bar for each
 *      change when there is more than one.
 *
 * The rows are drawn in one layer over the top of the scroller, under the
 * head (ThreadChangePins, mounted after the scroller as its sibling, as
 * Jump to latest is): nothing inside the scroller moves when a row is
 * grabbed, and the card's face in the thread is only hidden while its row
 * stands over it. Where the rows stand is measured on scroll (grabStack,
 * pure) and kept in a small store (createPinStore), so a scroll redraws the
 * rows and the cards whose state changed, never the thread.
 *
 * With the keyboard up on a phone, no row is held (app.css), so the reply
 * box keeps its room.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode, RefObject } from 'react';

import { useMessages } from '../../lib/i18n/react';
import { dotText } from './bot-shared';
import { StepLine, TurnTag, stepName, type ChangeTurn, type ThreadChange } from './thread-changes';
import { scrollBehavior } from './unread-anchor';

// ── Where the cards go ───────────────────────────────────────────────────

/**
 * Pure: whether a change's row holds on to the end of the thread rather than
 * letting go when its part ends: the bot is planning or building it, it
 * waits its turn, or it waits for the reader.
 */
export function holdsOn(turn: ChangeTurn): boolean {
  return turn === 'building' || turn === 'planning' || turn === 'line' || turn === 'you';
}

/**
 * Pure: which changes have a card, and above which message each is drawn:
 * the first message of the thread at or after the one it begins at (its own,
 * or the next one drawn when that one is not). `ids` are the thread's
 * messages as drawn, oldest first (an id below 1 is a message still being
 * sent, and never takes a card). A change that begins before every message
 * loaded so far (its start is on an earlier page) has its card above the
 * first, and so does one with no start of its own (a draft: its bar is the
 * only place its steps are said); one that begins after all of them has
 * none yet. The map's lists keep the changes' own order (the server's:
 * oldest first).
 */
export function cardPlaces(ids: readonly number[], changes: readonly ThreadChange[]): Map<number, ThreadChange[]> {
  const out = new Map<number, ThreadChange[]>();
  const drawn = ids.filter((id) => Number.isSafeInteger(id) && id > 0);
  for (const change of changes) {
    const own = Number(change.startId);
    const start = Number.isSafeInteger(own) && own > 0 ? own : drawn[0];
    if (start === undefined) continue;
    const at = drawn.find((id) => id >= start);
    if (at === undefined) continue;
    const list = out.get(at);
    if (list) list.push(change); else out.set(at, [change]);
  }
  return out;
}

// ── What is held under the head ──────────────────────────────────────────

/** One card in the thread, measured from the line rows are held at (px, down from it). */
export interface GrabAnchor {
  key: string;
  /** Its top: 0 at the line, below 0 once scrolled past it. */
  top: number;
  /** Its height. */
  h: number;
  /** Where its part of the thread ends (the next card's top, or the thread's end). */
  end: number;
  /** It holds on to the end of the thread (holdsOn). */
  held: boolean;
}

/**
 * One row held under the head: its top in the layer, its height, and how far
 * it has flattened (0 card, 1 row). `folded`: drawn as one line, because
 * another row is held under it; `full` is its height unfolded.
 */
export interface GrabPin {
  key: string;
  y: number;
  h: number;
  t: number;
  folded: boolean;
  full: number;
}

/** The scroll over which a card flattens into its row. */
export const FLATTEN_PX = 28;
/** The most rows held at once: more would take the thread's room. */
export const MAX_PINS = 3;
/** A held row folded to one line, once another is held under it: a tap target's height. */
export const FOLDED_PX = 44;

/**
 * Pure: the rows held under the head, top first. Cards are taken in the
 * thread's order; one is grabbed once its top reaches the foot of the rows
 * already held. One that lets go is pushed up with its part's end (the next
 * card), and the rows under it slide up with it; once it is wholly under the
 * rows above, it is gone. A row that holds on folds to one line (`folded`
 * high) once the next card is grabbed under it: that card is taken when its
 * top reaches the folded row's foot, so it is grabbed where it stands and
 * nothing jumps.
 */
export function grabStack(anchors: readonly GrabAnchor[], { flatten = FLATTEN_PX, max = MAX_PINS, folded = FOLDED_PX } = {}): GrabPin[] {
  let slot = 0;
  const pins: GrabPin[] = [];
  const held = new Set(anchors.filter((a) => a.held).map((a) => a.key));
  for (const a of anchors) {
    if (pins.length >= max) break;
    // The row above, if it holds on and is not folded yet, folds for this one.
    const last = pins[pins.length - 1];
    const fold = last && !last.folded && held.has(last.key) ? Math.max(0, last.h - folded) : 0;
    if (a.top > slot - fold) break;
    if (fold) {
      last.h -= fold;
      last.folded = true;
      slot -= fold;
    }
    const y = a.held ? slot : Math.min(slot, a.end - a.h);
    if (y + a.h <= slot) continue;
    const t = Math.max(0, Math.min(1, (slot - a.top) / flatten));
    pins.push({ key: a.key, y: Math.round(y), h: Math.round(a.h), t: Math.round(t * 100) / 100, folded: false, full: Math.round(a.h) });
    slot = y + a.h;
  }
  return pins;
}

/** Pure: whether two stacks draw the same. */
export function samePins(a: readonly GrabPin[], b: readonly GrabPin[]): boolean {
  return a.length === b.length && a.every((p, i) => p.key === b[i].key && p.y === b[i].y && p.h === b[i].h && p.t === b[i].t
    && p.folded === b[i].folded);
}

/** Where the layer stands over the scroller, and its rows. */
export interface PinFrame {
  pins: GrabPin[];
  /** The layer's top, left and width, in the sheet. */
  top: number;
  left: number;
  width: number;
  /** Each held card's inset from the discussion card's side, by key. */
  inset: Record<string, number>;
}

const EMPTY_FRAME: PinFrame = { pins: [], top: 0, left: 0, width: 0, inset: {} };

/** The thread's held rows, for the layer and the cards: a scroll redraws only what reads them. */
export interface PinStore {
  get(): PinFrame;
  set(next: PinFrame): void;
  subscribe(fn: () => void): () => void;
}

export function createPinStore(): PinStore {
  let frame = EMPTY_FRAME;
  const listeners = new Set<() => void>();
  return {
    get: () => frame,
    set(next) {
      if (samePins(frame.pins, next.pins) && frame.top === next.top && frame.left === next.left && frame.width === next.width) return;
      frame = next;
      for (const fn of listeners) fn();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
  };
}

/** Whether the card `key` is standing under its row now (its row has begun to flatten). */
function useGrabbed(store: PinStore | null | undefined, key: string): boolean {
  return useSyncExternalStore(
    store ? store.subscribe : noSubscribe,
    () => !!store && store.get().pins.some((p) => p.key === key && p.t > 0),
    () => false,
  );
}
const noSubscribe = () => () => {};

// ── The card, and its row ────────────────────────────────────────────────

/**
 * The bar: what a card's face and its held row both draw. Its title and
 * whose turn it is, then the five steps with their names (StepLine, drawn
 * with spans: a row is a button). Folded to one line (a row with another
 * held under it), the steps give way to the name of the step it is at, which
 * a live change says once, by its tag.
 */
function ChangeFace({ change }: { change: ThreadChange }): ReactNode {
  const t = useMessages('messages');
  const live = change.step === 'live' && change.turn === 'live';
  return (
    <>
      <span className="thread-change-card-top">
        <span className="thread-change-card-title" title={change.title}>{change.title}</span>
        {live ? null : <span className="thread-change-card-stepword" data-thread-change-stepword="">{t(stepName(change.step))}</span>}
        <TurnTag change={change} />
      </span>
      <StepLine change={change} inline />
    </>
  );
}

/**
 * A change's card, where its part of the thread begins: the bar as its face,
 * hidden while its row stands over it under the head, and under the face its
 * project. Its public thread is linked once, from the change's one card in
 * the thread (./public-thread-link.tsx), not from its bar.
 */
export function ThreadChangeCard({ change, store }: { change: ThreadChange; store?: PinStore | null }): ReactNode {
  const grabbed = useGrabbed(store, change.key);
  const live = change.turn === 'live' && !change.busy;
  const foot = !!change.app.name;
  return (
    <div className="thread-change-card" data-thread-change-card="" data-change-key={change.key} data-turn={change.turn}
      data-held={holdsOn(change.turn) ? '' : undefined} data-live={live ? '' : undefined} data-grabbed={grabbed ? '' : undefined}>
      <div className="thread-change-face" data-thread-change-face="">
        <ChangeFace change={change} />
      </div>
      {foot ? (
        <div className="thread-change-card-foot" data-thread-change-foot="">
          <span className="thread-change-card-app" data-thread-change-app="">{change.app.name}</span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The line the rows are held at: the foot of the thread's head, which floats
 * over the scroller's top (`.dev-request-bar`), so nothing shows between the
 * two. Without a head, the scroller's own padding at its top.
 */
function grabLine(scroller: HTMLElement): number {
  const top = scroller.getBoundingClientRect().top;
  const head = scroller.parentElement?.querySelector<HTMLElement>(':scope > .dev-request-bar');
  const r = head ? head.getBoundingClientRect() : null;
  if (r && r.height > 0 && r.bottom > top) return r.bottom;
  const style = getComputedStyle(scroller);
  const pad = parseFloat(style.scrollPaddingTop) || parseFloat(style.paddingTop) || 0;
  return top + pad;
}

/**
 * Pure enough: the thread's cards measured from the grab line, in its order:
 * each card's face, the part that is held (its foot scrolls on under the
 * row). `held` says, by key, which hold on to the end of the thread.
 */
function measureAnchors(scroller: HTMLElement, line: number, held: ReadonlySet<string>): { anchors: GrabAnchor[]; inset: Record<string, number>; card: DOMRect | null } {
  const replies = scroller.querySelector<HTMLElement>('[data-thread-page-replies]');
  const card = replies ? replies.getBoundingClientRect() : null;
  const end = card ? card.bottom - line : Number.POSITIVE_INFINITY;
  const nodes = Array.from(scroller.querySelectorAll<HTMLElement>('[data-thread-change-card]'));
  const anchors: GrabAnchor[] = [];
  const inset: Record<string, number> = {};
  nodes.forEach((node, i) => {
    const key = node.getAttribute('data-change-key') || '';
    if (!key) return;
    const r = (node.querySelector<HTMLElement>(':scope > [data-thread-change-face]') || node).getBoundingClientRect();
    const next = nodes[i + 1];
    anchors.push({
      key,
      top: r.top - line,
      h: r.height,
      end: held.has(key) ? Number.POSITIVE_INFINITY : next ? next.getBoundingClientRect().top - line : end,
      held: held.has(key),
    });
    inset[key] = card ? Math.max(0, Math.round(r.left - card.left)) : 0;
  });
  return { anchors, inset, card };
}

/**
 * The rows held under the thread's head: a layer over the top of the
 * scroller, as wide as the discussion card. It measures the thread's cards
 * as it scrolls and writes where they stand into `store`, which the cards
 * read to hide themselves under their rows.
 */
export function ThreadChangePins({ scroller, changes, store }: {
  scroller: RefObject<HTMLElement | null>;
  changes: readonly ThreadChange[];
  store: PinStore;
}): ReactNode {
  const t = useMessages('messages');
  const layer = useRef<HTMLDivElement | null>(null);
  const frame = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_FRAME);
  const byKey = useMemo(() => new Map(changes.map((c) => [c.key, c])), [changes]);
  const heldKeys = useMemo(() => [...changes].filter((c) => holdsOn(c.turn)).map((c) => c.key).join('\n'), [changes]);

  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof window === 'undefined') return undefined;
    const held = new Set(heldKeys ? heldKeys.split('\n') : []);
    let raf = 0;
    const measure = () => {
      raf = 0;
      // The layer is the scroller's sibling, placed in the sheet they share.
      const box = el.parentElement;
      if (!box || !el.isConnected || !layer.current) { store.set(EMPTY_FRAME); return; }
      const line = grabLine(el);
      const { anchors, inset, card } = measureAnchors(el, line, held);
      const sheet = box.getBoundingClientRect();
      const pins = grabStack(anchors);
      store.set({
        pins,
        top: Math.round(line - sheet.top),
        left: card ? Math.round(card.left - sheet.left) : 0,
        width: card ? Math.round(card.width) : 0,
        inset,
      });
    };
    const soon = () => { if (!raf) raf = window.requestAnimationFrame(measure); };
    measure();
    el.addEventListener('scroll', soon, { passive: true });
    window.addEventListener('resize', soon);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(soon) : null;
    if (ro) {
      ro.observe(el);
      const replies = el.querySelector('[data-thread-page-replies]');
      if (replies) ro.observe(replies);
    }
    return () => {
      el.removeEventListener('scroll', soon);
      window.removeEventListener('resize', soon);
      ro?.disconnect();
      if (raf) window.cancelAnimationFrame(raf);
      store.set(EMPTY_FRAME);
    };
  }, [scroller, store, heldKeys, changes]);

  /**
   * Back to where the change's part began: its card, with its project and
   * public thread, just under the rows that hold on above it, unfolded (they
   * fold only once it is grabbed again).
   */
  const jump = (key: string) => {
    const el = scroller.current;
    const node = el ? Array.from(el.querySelectorAll<HTMLElement>('[data-thread-change-card]')).find((n) => n.getAttribute('data-change-key') === key) : null;
    if (!el || !node) return;
    const index = frame.pins.findIndex((p) => p.key === key);
    const above = frame.pins.slice(0, Math.max(0, index))
      .filter((p) => holdsOn(byKey.get(p.key)?.turn || 'posted'))
      .reduce((sum, p) => sum + p.full, 0);
    const by = node.getBoundingClientRect().top - grabLine(el) - above - 8;
    el.scrollTo({ top: Math.max(0, el.scrollTop + by), behavior: scrollBehavior() });
  };

  return (
    <div ref={layer} className="thread-change-pins" data-thread-change-pins="" hidden={!frame.pins.length}
      style={{ top: `${frame.top}px`, left: `${frame.left}px`, width: `${frame.width}px` }}>
      {frame.pins.map((pin, i) => {
        const change = byKey.get(pin.key);
        if (!change) return null;
        const x = Math.round((frame.inset[pin.key] ?? 16) * (1 - pin.t));
        const r = Math.round(16 * (1 - pin.t));
        const live = change.turn === 'live' && !change.busy;
        // The card's face has square lower corners where its foot carries on under it.
        const footed = !!change.app.name;
        return (
          <button key={pin.key} type="button" className="thread-change-pin" data-thread-change-pin="" data-change-key={pin.key}
            data-turn={change.turn} data-live={live ? '' : undefined} data-flat={pin.t >= 0.5 ? '' : undefined}
            data-folded={pin.folded ? '' : undefined}
            style={{
              top: `${pin.y}px`, height: `${pin.h}px`, insetInline: `${x}px`,
              borderRadius: footed ? `${r}px ${r}px 0 0` : `${r}px`,
              paddingInline: `${14 + ((frame.inset[pin.key] ?? 16) - x)}px`, zIndex: MAX_PINS + 1 - i,
            }}
            onClick={() => jump(pin.key)}>
            <ChangeFace change={change} />
            <span className="sr-only">{t('messages:threadChanges.card.jump')}</span>
          </button>
        );
      })}
    </div>
  );
}

// ── The building card ────────────────────────────────────────────────────

/** One row of the building card. */
export interface BuildRow {
  change: ThreadChange;
  state: 'building' | 'checking' | 'line';
  /** Minutes left, about: null when there is no clock to go by, 0 when it is taking longer than usual. */
  left: number | null;
  /** How far its bar is, 0 to 1; null with no clock to go by, when it has no bar. */
  done: number | null;
}

/**
 * Pure: what the building card holds: each change the bot is building, then
 * each that waits its turn, in the thread's order. Its time left is the
 * bot's usual build time less how long this try has run, never below 1
 * while within it; past it, 0 ("taking longer than usual"). The bar stops
 * short of its end until the change is ready.
 */
export function buildRows(changes: readonly ThreadChange[], now = Date.now()): BuildRow[] {
  const rows: BuildRow[] = [];
  for (const change of changes) {
    if (change.turn !== 'building') continue;
    const started = change.startedAt ? Date.parse(change.startedAt) : NaN;
    const typical = Number(change.typicalMinutes) || 0;
    let left: number | null = null;
    let done: number | null = null;
    if (Number.isFinite(started) && typical > 0) {
      const ran = Math.max(0, (now - started) / 60000);
      left = ran >= typical ? 0 : Math.max(1, Math.round(typical - ran));
      done = Math.max(0.04, Math.min(0.92, ran / typical));
    }
    rows.push({ change, state: change.checking ? 'checking' : 'building', left, done });
  }
  for (const change of changes) {
    if (change.turn === 'line') rows.push({ change, state: 'line', left: null, done: 0 });
  }
  return rows;
}

/** Pure: the card's words, as message ids and values. */
export function buildingWords(rows: readonly BuildRow[]): { title: { id: string; values?: Record<string, unknown> }; sub: { id: string; values?: Record<string, unknown> } } | null {
  if (!rows.length) return null;
  if (rows.length === 1) {
    const [row] = rows;
    if (row.state === 'line') {
      return { title: { id: 'messages:threadChanges.building.lineTitle' }, sub: { id: 'messages:threadChanges.building.lineSub' } };
    }
    const title = { id: row.state === 'checking' ? 'messages:threadChanges.building.checkingTitle' : 'messages:threadChanges.building.title' };
    if (row.state === 'checking') return { title, sub: { id: 'messages:threadChanges.building.checkingSub' } };
    if (row.left === null) return { title, sub: { id: 'messages:threadChanges.building.sub' } };
    if (row.left === 0) return { title, sub: { id: 'messages:threadChanges.building.longerSub' } };
    return { title, sub: { id: 'messages:threadChanges.building.leftSub', values: { count: row.left } } };
  }
  const building = rows.filter((r) => r.state !== 'line').length;
  return {
    title: building
      ? { id: 'messages:threadChanges.building.many', values: { count: building } }
      : { id: 'messages:threadChanges.building.manyLine', values: { count: rows.length } },
    sub: { id: 'messages:threadChanges.building.manySub' },
  };
}

/** Pure: a row's own status, beside its name on a card with more than one. */
export function rowStatus(row: BuildRow): { id: string; values?: Record<string, unknown> } {
  if (row.state === 'line') return { id: 'messages:threadChanges.turn.line' };
  if (row.state === 'checking') return { id: 'messages:threadChanges.building.rowChecking' };
  if (row.left === null) return { id: 'messages:threadChanges.turn.building' };
  if (row.left === 0) return { id: 'messages:threadChanges.building.rowLonger' };
  return { id: 'messages:threadChanges.building.rowLeft', values: { count: row.left } };
}

function Bar({ row }: { row: BuildRow }): ReactNode {
  if (row.done === null) return null;
  return (
    <span className="thread-building-bar" aria-hidden="true" data-state={row.state}>
      <i style={{ width: `${Math.round(row.done * 100)}%` }}></i>
    </span>
  );
}

/**
 * The building card: the discussion card's last block while the bot builds
 * a change of this thread, or one waits its turn. Nothing is drawn with
 * neither.
 */
export function ThreadBuildingCard({ changes }: { changes: readonly ThreadChange[] | null | undefined }): ReactNode {
  const t = useMessages('messages');
  const list = changes || [];
  const ticking = list.some((c) => c.turn === 'building' && c.startedAt && c.typicalMinutes);
  // The time left moves with the clock: read again every half minute while it says one.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return undefined;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, [ticking]);
  const rows = buildRows(list, now);
  const words = buildingWords(rows);
  if (!words) return null;
  const many = rows.length > 1;
  const one = rows[0].change;
  return (
    <div className="thread-building" data-thread-building="" data-thread-building-count={rows.length} role="status">
      {many ? null : (
        <div className="thread-building-eyebrow" data-thread-building-eyebrow="">{dotText([one.title, one.app.name])}</div>
      )}
      <div className="thread-building-title" data-thread-building-title="">{t(words.title.id, words.title.values)}</div>
      <div className="thread-building-sub">{t(words.sub.id, words.sub.values)}</div>
      {rows.map((row) => {
        const status = rowStatus(row);
        return (
          <div key={row.change.key} className="thread-building-row" data-thread-building-row={row.state}>
            {many ? (
              <div className="thread-building-row-head">
                <span className="thread-building-row-name" title={row.change.title}>{row.change.title}</span>
                <span className="thread-building-row-status">{t(status.id, status.values)}</span>
              </div>
            ) : null}
            <Bar row={row} />
          </div>
        );
      })}
    </div>
  );
}
