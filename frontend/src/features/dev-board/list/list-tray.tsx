/**
 * THE TRAY (11 Dec 2026): In progress and Done, out of the list and into one
 * tray docked at the foot of the list's panel, so the list itself is what
 * needs you: Needs you and Waiting on someone. Both lists draw it, the
 * Homeroom bot tab's All workshop threads and a project's Workshop
 * (./task-cards.tsx TaskCards), at every width.
 *
 *   closed   one bar, about 48px, the whole of it one button:
 *              ◌ In progress 4 · 2 new    Done 158 · 6 today         ⌃
 *            the spinner while something in progress is running; where
 *            the bar is too narrow for all of it, the "new" and "today"
 *            parts go before a name is cut (`data-tight`, measured, so a
 *            longer language fits the same way)
 *   half     the closed bar and, under it in the same sheet, the one row
 *            of the tray that is open beside the list, lit as the list
 *            draws it (11 Dec 2026, below)
 *   open     the bar raises the tray over the foot of the list, which is not
 *            pushed and still scrolls behind it: In progress, then Done,
 *            each under its own small-caps head, their rows as the list
 *            draws them, at most about half the panel, scrolling inside.
 *            The chevron, now pointing down at the top right, shuts it, as
 *            Escape does
 *
 * Docked: at the foot of the list's panel at every length of list, clear of
 * the phone's tab bar and the Resume strip (`--platform-foot`, app.css THE
 * TRAY). The list's panel is a column as tall as the panel, whose last thing
 * is the tray, so a short list or an empty one leaves its space above the
 * bar, never under it; a long one scrolls behind it. Whether it is open
 * is the cards' own store (./open-cards.ts): open while In progress or Done
 * is, so `?cards=progress`, `?cards=done`, #homeroom-bot/history and a
 * door that opens Done open it, and it stays as it was left. A save from
 * before the tray opens nothing: it starts shut for everyone.
 *
 * Open, it is at most half the panel, and never taller than the room between
 * the pinned head (New chat, the search, Filters) and the panel's foot, so
 * its first head and the chevron that shuts it are always in sight
 * (`trayCap`, measured while it is open and written as `--ai-tray-room`).
 *
 * A ZERO IS SAID ON THE BAR (11 Dec 2026). Elsewhere in the shell a zero
 * says nothing; here it does, deliberately: "In progress   Done 83" read as
 * if In progress were broken, so the bar always says a name and its number,
 * "In progress 0", "Done 0". Only the parts after the number stay silent at
 * zero (no "0 new", no "0 today"), and the number is missing only while it
 * is still being read (null). The sections' own heads in the open tray draw
 * their "0" too (./list-card.tsx), so the two agree.
 *
 * HALF OPEN (11 Dec 2026). When the thread open beside the list is one of
 * the tray's rows and the tray is not open, the shut bar shows that row
 * under it, and nothing else of the tray: the bar is still the one button,
 * its `aria-expanded` false, and pressing it opens the tray, the row lit in
 * its place. Shutting an open tray while that thread is still open goes back
 * to half; a thread that is not in the tray gives the plain bar. Half is
 * worked out on every render (`trayState`), never kept: it writes nothing,
 * so a reload on that thread is half again and never open. The slot the
 * tray stands in grows by the row (`--ai-tray-peek`), so the row covers
 * nothing of the list.
 *
 * IT MOVES BOTH WAYS (11 Dec 2026). The sheet's height moves between shut,
 * half and open, opening and shutting alike, in the same time and on the
 * same curve, a shut played as an open in reverse (`TRAY_MOTION_MS`,
 * `TRAY_EASE`). Before, nothing moved but the chevron: opening jumped in two
 * steps as the rows were laid out, shutting in one. A shrinking tray keeps
 * what it showed until it is down, so the rows are seen going. Nothing moves
 * before the person has pressed or typed on the page (no tray sliding in on
 * every reload, or growing its row as the lists arrive), nor under reduced
 * motion (lib/reduced-motion.ts: the device's setting or Settings' own).
 */

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { ChevronUpIcon } from '@/components/ui/icons';

import { useMessages } from '../../../lib/i18n/react';
import { useIsomorphicLayoutEffect } from '../../../lib/legacy-dom';
import { reducedMotion } from '../../../lib/reduced-motion';

/** The closed bar's height: an open tray is never shorter, so its chevron is always there to shut it. */
export const TRAY_BAR = 48;

/** Air kept between the pinned head and an open tray's top. */
export const TRAY_AIR = 8;

/** How long the sheet takes to move between shut, half and open, either way. */
export const TRAY_MOTION_MS = 220;

/** The curve it moves on: opening eases out; shutting is the same played in reverse. */
export const TRAY_EASE = 'cubic-bezier(0.2, 0, 0, 1)';

/** A row's height, until the half-open row has been measured (the list's 44px row, its 8px under it). */
const PEEK_GUESS = 52;

/** Shut, the bar alone; half, the bar and the one row open beside the list; open, both sections. */
export type TrayState = 'shut' | 'half' | 'open';

const RANK: Readonly<Record<TrayState, number>> = { shut: 0, half: 1, open: 2 };

/**
 * Pure: which of the three the tray is in. `chosen`: open in the cards'
 * store, which is the person's own open (kept) or an address's ask for this
 * visit (`?cards=`, #homeroom-bot/history, a door). `matched`: a search or a
 * filter finds something only in the tray (not kept). `peek`: the row open
 * beside the list is one of the tray's, and the rows are read. Half is never
 * kept anywhere: it is this, worked out again on every render.
 */
export function trayState({ chosen, matched = false, peek }: { chosen: boolean; matched?: boolean; peek: boolean }): TrayState {
  if (chosen || matched) return 'open';
  return peek ? 'half' : 'shut';
}

/**
 * Pure: how tall an open tray may be, in px. `foot` is the tray's bottom
 * edge (the panel's foot), `panelTop` the top of the panel it is docked in
 * as it is on screen, `headFoot` the bottom of the list's pinned head, all
 * from the top of the viewport. At most half the panel, never above the head,
 * and never less than the bar itself. Null when it cannot be measured.
 */
export function trayCap(foot: number, panelTop: number, headFoot: number | null): number | null {
  if (![foot, panelTop].every(Number.isFinite) || foot <= panelTop) return null;
  const top = Math.max(panelTop, headFoot != null && Number.isFinite(headFoot) ? headFoot : panelTop);
  const half = (foot - panelTop) / 2;
  const room = foot - top - TRAY_AIR;
  return Math.max(TRAY_BAR, Math.floor(Math.min(half, room)));
}

/** The box the list scrolls in: the nearest ancestor that scrolls, or null where the page itself does. */
function scrollerOf(el: Element): Element | null {
  for (let at = el.parentElement; at && at !== document.body && at !== document.documentElement; at = at.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(at).overflowY)) return at;
  }
  return null;
}

/** The top of the panel as it is on screen: its scroller's, or, where the page scrolls, the foot of the fixed header. */
function panelTopOf(tray: Element): number {
  const scroller = scrollerOf(tray);
  if (scroller) return scroller.getBoundingClientRect().top;
  const header = document.getElementById('platform-header');
  return header ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
}

/** How tall the open tray may be where it is now (`trayCap`), read off the page. */
function measureCap(tray: HTMLElement): number | null {
  const head = tray.closest('.dev-ws-pane')?.querySelector('.dev-ws-pane-head') || null;
  return trayCap(tray.getBoundingClientRect().bottom, panelTopOf(tray), head ? head.getBoundingClientRect().bottom : null);
}

/** One half of the closed bar: a section's name, its number and what moved in it. */
export interface TrayPart {
  name: string;
  /** Null while it is being read; zero says nothing. */
  count: number | null;
  /** "2 new", "6 today": the first thing dropped where the bar is narrow. */
  extra?: string | null;
  /** Something in it is running: the small spinner before its name. */
  running?: boolean;
}

export interface ListTrayProps {
  /** Shut, half or open (`trayState`). */
  state: TrayState;
  onToggle: (open: boolean) => void;
  progress: TrayPart;
  done: TrayPart;
  /** Half open: the one row open beside the list, as the list draws it. */
  peek?: ReactNode;
  /** The two sections (ListCards), drawn in the tray's sheet. */
  children: ReactNode;
}

function Part({ part, which }: { part: TrayPart; which: 'progress' | 'done' }): ReactNode {
  // A zero is said here (A ZERO IS SAID ON THE BAR, above); what follows it is not.
  const count = part.count;
  return (
    <span className="ai-tray-part" data-ai-tray-part={which}>
      {part.running ? <span className="dc-status-spinner-arc ai-tray-spin" aria-hidden="true" data-ai-tray-running="" /> : null}
      <span className="ai-tray-name">{part.name}</span>
      {count != null ? <span className="ai-tray-n" data-ai-tray-count="">{count}</span> : null}
      {count ? (part.extra ? <span className="ai-tray-extra" data-ai-tray-extra="">{part.extra}</span> : null) : null}
    </span>
  );
}

export function ListTray({ state, onToggle, progress, done, peek = null, children }: ListTrayProps): ReactNode {
  const t = useMessages('project');
  const bodyId = useId();
  const trayRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const peekRef = useRef<HTMLDivElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const rowRef = useRef<HTMLSpanElement | null>(null);
  const fullRef = useRef<HTMLSpanElement | null>(null);
  // Too narrow for every part: the "new" and "today" parts go first.
  const [tight, setTight] = useState(false);
  // WHAT IS DRAWN: the state asked for, except while the sheet moves down
  // from a bigger one, which stays drawn until it is down (IT MOVES BOTH
  // WAYS, above). `open` is the open tray drawn: its sections in sight.
  const [drawn, setDrawn] = useState<TrayState>(state);
  const open = drawn === 'open';
  // The row last peeked, kept so a tray going down from half still shows it
  // after the thread beside the list has changed.
  const lastPeek = useRef<ReactNode>(null);
  if (peek) lastPeek.current = peek;
  const peekShown = drawn === 'half' ? (peek || lastPeek.current) : null;
  // The motion under way, the height the sheet rests at, and the height a
  // motion broken off was at, for the next to start from.
  const motion = useRef<Animation | null>(null);
  const restH = useRef<number | null>(null);
  const carry = useRef<number | null>(null);
  const peekH = useRef<number | null>(null);
  // Nothing moves until the person has pressed or typed on the page.
  const armed = useRef(false);
  useEffect(() => {
    const arm = () => { armed.current = true; };
    window.addEventListener('pointerdown', arm, { capture: true, once: true });
    window.addEventListener('keydown', arm, { capture: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', arm, { capture: true });
      window.removeEventListener('keydown', arm, { capture: true });
    };
  }, []);

  useEffect(() => {
    const row = rowRef.current;
    const full = fullRef.current;
    if (!row || !full || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => setTight(full.scrollWidth > row.clientWidth + 0.5);
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(row);
    seen.observe(full);
    return () => seen.disconnect();
  }, []);

  // Open: how tall it may be, measured before it is painted and again when
  // the panel, the window or a scroll moves the head or the foot.
  useIsomorphicLayoutEffect(() => {
    const tray = trayRef.current;
    if (!open || !tray) return undefined;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const cap = measureCap(tray);
      if (cap == null) tray.style.removeProperty('--ai-tray-room');
      else tray.style.setProperty('--ai-tray-room', `${cap}px`);
    };
    const soon = () => { if (!frame) frame = requestAnimationFrame(measure); };
    measure();
    const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(soon);
    const pane = tray.closest('.dev-ws-pane');
    if (seen) {
      seen.observe(tray);
      if (pane) seen.observe(pane);
    }
    window.addEventListener('resize', soon);
    document.addEventListener('scroll', soon, { capture: true, passive: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      seen?.disconnect();
      window.removeEventListener('resize', soon);
      document.removeEventListener('scroll', soon, { capture: true });
      tray.style.removeProperty('--ai-tray-room');
    };
  }, [open]);

  // How tall the sheet rests, and its half-open row, kept as they change.
  useEffect(() => {
    const sheet = sheetRef.current;
    const tray = trayRef.current;
    if (!sheet || !tray || typeof ResizeObserver === 'undefined') return undefined;
    const seen = new ResizeObserver(() => {
      const row = peekRef.current;
      if (row) {
        peekH.current = row.getBoundingClientRect().height;
        tray.style.setProperty('--ai-tray-peek', `${peekH.current}px`);
      }
      if (!motion.current) restH.current = sheet.getBoundingClientRect().height;
    });
    seen.observe(sheet);
    if (peekRef.current) seen.observe(peekRef.current);
    return () => seen.disconnect();
  }, [drawn]);

  // THE MOTION, before each change is painted, and after the open tray's
  // room is measured (above), so it moves to where the tray will rest. Growing: the new state is
  // drawn at once and the sheet moves up to it from where it was. Shrinking:
  // what was drawn stays while the sheet moves down to the new state's
  // height (the bar, or the bar and its row), then the new state is drawn.
  useIsomorphicLayoutEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const running = motion.current;
    const fromH = running ? sheet.getBoundingClientRect().height : (carry.current ?? restH.current);
    carry.current = null;
    if (running) { running.cancel(); motion.current = null; }
    const still = !armed.current || reducedMotion() || typeof sheet.animate !== 'function';
    if (still) {
      if (drawn !== state) { setDrawn(state); return; }
      restH.current = sheet.getBoundingClientRect().height;
      return;
    }
    const move = (from: number, to: number, then: (() => void) | null) => {
      if (Math.abs(to - from) < 1) { then?.(); return; }
      const grows = to > from;
      const anim = sheet.animate(
        [{ height: `${Math.min(from, to)}px` }, { height: `${Math.max(from, to)}px` }],
        { duration: TRAY_MOTION_MS, easing: TRAY_EASE, direction: grows ? 'normal' : 'reverse', fill: 'forwards' },
      );
      motion.current = anim;
      anim.onfinish = () => {
        if (motion.current !== anim) return;
        if (then) { carry.current = to; then(); return; }
        anim.cancel();
        motion.current = null;
        restH.current = sheet.getBoundingClientRect().height;
      };
    };
    if (RANK[state] < RANK[drawn]) {
      // Down: to the bar, or to the bar and the row it keeps.
      let row = peekH.current;
      if (row == null) {
        const lit = sheet.querySelector('[data-ai-tray-body] [data-ai-lit]');
        const box = lit ? (lit.closest('[data-ai-row]') || lit) : null;
        row = box ? box.getBoundingClientRect().height + 8 : PEEK_GUESS;
      }
      const to = state === 'shut' ? TRAY_BAR : TRAY_BAR + row;
      if (fromH == null) { setDrawn(state); return; }
      move(fromH, to, () => setDrawn(state));
      return;
    }
    if (drawn !== state) { carry.current = fromH; setDrawn(state); return; }
    // Drawn as asked: from where it was to where it rests now.
    const to = sheet.getBoundingClientRect().height;
    if (fromH == null) { restH.current = to; return; }
    move(fromH, to, null);
  }, [state, drawn]);

  useEffect(() => () => { motion.current?.cancel(); }, []);

  // The bar says what was asked, at once, while the sheet is still moving.
  const asked = state === 'open';
  const toggle = () => onToggle(!asked);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape' || !asked) return;
    e.stopPropagation();
    onToggle(false);
    toggleRef.current?.focus();
  };

  return (
    <div ref={trayRef} className="ai-tray" data-ai-tray={drawn} data-tight={tight ? '' : undefined} onKeyDown={onKeyDown}>
      <div ref={sheetRef} className="ai-tray-sheet">
        <button
          ref={toggleRef}
          type="button"
          className="ai-tray-toggle"
          aria-expanded={asked}
          // Named only while open, as a section's body is (./list-card.tsx):
          // the shut tray is prerendered into the shell, which declares its ids.
          aria-controls={open ? bodyId : undefined}
          aria-label={asked ? t('project:boardList.tray.hide') : undefined}
          title={asked ? t('project:boardList.tray.hide') : undefined}
          onClick={toggle}
          data-ai-tray-toggle=""
        >
          <span ref={rowRef} className="ai-tray-parts">
            <Part part={progress} which="progress" />
            <Part part={done} which="done" />
          </span>
          {/* The whole of the bar at its natural width, unseen: what tells it that it is too narrow. */}
          <span ref={fullRef} className="ai-tray-parts ai-tray-measure" aria-hidden="true">
            <Part part={progress} which="progress" />
            <Part part={done} which="done" />
          </span>
          <ChevronUpIcon className="ai-tray-chev" aria-hidden="true" />
        </button>
        {/* Half open: the one row open beside the list, under the bar. */}
        {peekShown ? <div ref={peekRef} className="ai-tray-peek" data-ai-tray-peek="">{peekShown}</div> : null}
        {/* The two sections are in the page while it is shut as well (hidden),
            shut themselves, so a check can find them where they are. */}
        <div
          id={open ? bodyId : undefined}
          className="ai-tray-body"
          role="region"
          aria-label={t('project:boardList.tray.region')}
          hidden={!open}
          data-ai-tray-body=""
        >
          {children}
        </div>
      </div>
    </div>
  );
}
