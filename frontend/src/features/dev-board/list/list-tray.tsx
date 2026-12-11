/**
 * THE TRAY (11 Dec 2026): In progress and Done, out of the list and into one
 * tray docked at the foot of the list's panel, so the list itself is what
 * needs you: Needs you and Waiting on someone. Both lists draw it, the
 * Homeroom bot tab's All workshop threads and a project's Workshop
 * (./task-cards.tsx TaskCards), at every width.
 *
 *   closed   one bar, about 48px, the whole of it one button:
 *              ◌ In progress 4 · 2 new    Done 158 · 6 today         ⌃
 *            the spinner while something in progress is running; a zero
 *            says nothing (no number, no "0 new"); where the bar is too
 *            narrow for all of it, the "new" and "today" parts go before a
 *            name is cut (`data-tight`, measured, so a longer language
 *            fits the same way)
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
 */

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { ChevronUpIcon } from '@/components/ui/icons';

import { useMessages } from '../../../lib/i18n/react';
import { useIsomorphicLayoutEffect } from '../../../lib/legacy-dom';

/** The closed bar's height: an open tray is never shorter, so its chevron is always there to shut it. */
export const TRAY_BAR = 48;

/** Air kept between the pinned head and an open tray's top. */
export const TRAY_AIR = 8;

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
  open: boolean;
  onToggle: (open: boolean) => void;
  progress: TrayPart;
  done: TrayPart;
  /** The two sections (ListCards), drawn in the tray's sheet. */
  children: ReactNode;
}

function Part({ part, which }: { part: TrayPart; which: 'progress' | 'done' }): ReactNode {
  const count = part.count || 0;
  return (
    <span className="ai-tray-part" data-ai-tray-part={which}>
      {part.running ? <span className="dc-status-spinner-arc ai-tray-spin" aria-hidden="true" data-ai-tray-running="" /> : null}
      <span className="ai-tray-name">{part.name}</span>
      {count > 0 ? <span className="ai-tray-n" data-ai-tray-count="">{count}</span> : null}
      {count > 0 && part.extra ? <span className="ai-tray-extra" data-ai-tray-extra="">{part.extra}</span> : null}
    </span>
  );
}

export function ListTray({ open, onToggle, progress, done, children }: ListTrayProps): ReactNode {
  const t = useMessages('project');
  const bodyId = useId();
  const trayRef = useRef<HTMLDivElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const rowRef = useRef<HTMLSpanElement | null>(null);
  const fullRef = useRef<HTMLSpanElement | null>(null);
  // Too narrow for every part: the "new" and "today" parts go first.
  const [tight, setTight] = useState(false);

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

  const toggle = () => onToggle(!open);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape' || !open) return;
    e.stopPropagation();
    onToggle(false);
    toggleRef.current?.focus();
  };

  return (
    <div ref={trayRef} className="ai-tray" data-ai-tray={open ? 'open' : 'shut'} data-tight={tight ? '' : undefined} onKeyDown={onKeyDown}>
      <div className="ai-tray-sheet">
        <button
          ref={toggleRef}
          type="button"
          className="ai-tray-toggle"
          aria-expanded={open}
          // Named only while open, as a section's body is (./list-card.tsx):
          // the shut tray is prerendered into the shell, which declares its ids.
          aria-controls={open ? bodyId : undefined}
          aria-label={open ? t('project:boardList.tray.hide') : undefined}
          title={open ? t('project:boardList.tray.hide') : undefined}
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
