import { useEffect, useRef, type MutableRefObject, type RefObject } from 'react';

import { attachKeyboardHold, type HoldEnv } from '../../lib/keyboard-hold';
import { useIsomorphicLayoutEffect } from '../../lib/legacy-dom';

/*
 * #3757: a conversation stays on its newest line while the reader is there.
 *
 * "I'm at the bottom of my chat with the Homeroom bot, I send a message, and
 * I don't realize it has a new message because it doesn't autoscroll down."
 * The thread used to decide whether to follow a new message by measuring how
 * far it was from the bottom AFTER that message had been drawn. A short line
 * passed; a bot reply of a few paragraphs is taller than the old 180px
 * allowance on its own, so the reader who was exactly at the bottom counted
 * as scrolled up and was left there. And nothing followed what grew after
 * the draw: an image or a link card loading, the bot's activity cards
 * updating in place, the composer or the keyboard taking height from the
 * scroller.
 *
 * So whether the reader is at the bottom is taken from where THEY last put
 * the scroller (its scroll events), before anything new arrives, and kept in
 * `pinned`. While it holds, a new message, and any later change of size of
 * the rows or of the scroller itself, puts the scroller back at the bottom.
 * A reader who scrolled up to read history is never moved.
 *
 * And the keyboard coming up is not the reader scrolling (iOS app, 5 Oct
 * 2026: tapping the message box in the Homeroom bot's DM sent the
 * transcript back to its oldest line). While the composer's keys arrive,
 * lib/keyboard-hold.ts holds the bottom: a scroll event then puts the
 * scroller back at the newest line instead of un-pinning it.
 */

/** How far from the bottom still counts as at the bottom: about two lines. */
export const STICK_SLACK_PX = 120;

export interface ScrollBox {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}

/** Whether a scroller is at, or within `slack` of, the bottom of its content. */
export function isNearBottom(el: ScrollBox, slack: number = STICK_SLACK_PX): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= slack;
}

/** #5019: how close to the top of a conversation still counts as at the top. */
export const LOAD_OLDER_SLACK_PX = 200;

/** Whether a scroller is at, or within `slack` of, the top of its content. */
export function isNearTop(el: ScrollBox, slack: number = LOAD_OLDER_SLACK_PX): boolean {
  return el.scrollTop <= slack;
}

/**
 * #6148: how close to the foot of a window a message link opened part-way
 * back (#2387) still counts as at its foot: the same allowance as the top.
 */
export const LOAD_NEWER_SLACK_PX = LOAD_OLDER_SLACK_PX;

/** Anything with a box on screen, as far as `isNearStart` reads one. */
export interface EdgeBox {
  getBoundingClientRect(): { top: number };
}

/**
 * #6148: whether the reader is at, or within `slack` of, the start of a list
 * that begins part-way down its scroller. A thread's replies start under the
 * message the thread hangs off, which can be taller than the allowance on
 * its own, so the top of the scroller is the wrong place to measure from.
 * `start` is the list's first row: the reader is near it while it is no more
 * than `slack` above the scroller's top edge, or anywhere below it.
 */
export function isNearStart(el: EdgeBox, start: EdgeBox, slack: number = LOAD_OLDER_SLACK_PX): boolean {
  return el.getBoundingClientRect().top - start.getBoundingClientRect().top <= slack;
}

/**
 * Whether the content drawn is shorter than the scroller needs to scroll:
 * nothing the reader can do reaches either end, so the next page is read in
 * without them (#5019 at a conversation's top; #6148 at a linked window's
 * foot and at the top of a thread's replies).
 */
export function needsMoreHistory(el: ScrollBox, slack: number = LOAD_OLDER_SLACK_PX): boolean {
  return el.scrollHeight - el.clientHeight <= slack;
}

/** A row and the scroller it sits in, as far as `centreInScroller` reads them. */
export interface CentreBox extends ScrollBox {
  getBoundingClientRect(): { top: number; height: number };
  scrollTo(options: { top: number; behavior: 'auto' | 'smooth' }): void;
}

/*
 * #5050: a message link centres its row by scrolling THIS scroller only.
 * `row.scrollIntoView({ block: 'center' })` scrolls every ancestor that can
 * scroll, `overflow: hidden` ones included. A row near the bottom of its
 * conversation cannot be centred by the transcript alone, so the browser
 * scrolled `#messages-screen` by the rest: opening a Homeroom bot row's
 * thread left the whole Messages layout 85px up, its top under the header
 * and a strip of empty page below it.
 */
export function centreInScroller(
  scroller: CentreBox,
  row: { getBoundingClientRect(): { top: number; height: number } },
  behavior: 'auto' | 'smooth' = 'auto',
): void {
  const box = scroller.getBoundingClientRect();
  const at = row.getBoundingClientRect();
  const top = scroller.scrollTop + (at.top - box.top) - (scroller.clientHeight - at.height) / 2;
  const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  scroller.scrollTo({ top: Math.max(0, Math.min(max, top)), behavior });
}

type Observer = { observe(target: Element, options?: { box: 'border-box' }): void; unobserve(target: Element): void; disconnect(): void };
type MutationLike = { observe(target: Node, options: { childList: boolean }): void; disconnect(): void };
type MutationRecordLike = { addedNodes: ArrayLike<Node>; removedNodes: ArrayLike<Node> };
const BORDER_BOX = { box: 'border-box' } as const;

/** The observers, and what the keyboard's hold listens to (the window, in a browser). */
export interface ObserverEnv extends HoldEnv {
  ResizeObserver?: new (callback: () => void) => Observer;
  MutationObserver?: new (callback: (records: MutationRecordLike[]) => void) => MutationLike;
}

/**
 * Keep `el` on its newest line while `pinned` holds, and keep `pinned` in
 * step with where the reader scrolls. `atPresent` says whether the bottom of
 * what is drawn is the newest message: at the bottom of a window a message
 * link opened part-way back (#2387), the reader is not following anything,
 * and the newer page scrolling down reads in there (#6148) must not jump
 * past what it just loaded: `pinned` waits until that window reaches the
 * present.
 * Returns the detach.
 */
export function attachStickToBottom(
  el: HTMLElement,
  pinned: { current: boolean },
  atPresent: { current: boolean } = { current: true },
  env: ObserverEnv = globalThis as unknown as ObserverEnv,
): () => void {
  // #6405: where our own follow last put the scroller. Its scroll event can
  // be measured after the card grew past that point; that is not the reader
  // leaving the bottom, and it used to stop the following for good.
  let followedAt: number | null = null;
  const follow = () => {
    if (!pinned.current) return;
    el.scrollTop = el.scrollHeight;
    followedAt = el.scrollTop;
  };
  // The keyboard arriving for the composer beside this transcript.
  const hold = attachKeyboardHold(el, {
    pinned: () => pinned.current && atPresent.current,
    follow,
  }, env);
  const onScroll = () => {
    const was = pinned.current;
    if (hold.holding()) {
      // The keyboard's, not the reader's: back to the newest line, still pinned.
      if (pinned.current && !isNearBottom(el, 1)) follow();
      return;
    }
    pinned.current = atPresent.current && isNearBottom(el);
    // Our own follow, delivered after the content grew past where it put the
    // reader: not the reader leaving the bottom, so it stays pinned. This
    // runs after the assignment above so the reader's own scroll, which is
    // always above that point, keeps un-pinning exactly as it did.
    // It only keeps a reader pinned who was: being further down than that
    // point does not mean being at the bottom. An older page drawn above
    // moves everything down past it, and a conversation that opened at its
    // first unread message was last followed while it was empty, at 0. Both
    // used to be pinned here, and the next change of size took them to the
    // newest message.
    if (was && !pinned.current && atPresent.current && followedAt !== null && el.scrollTop >= followedAt) pinned.current = true;
  };
  el.addEventListener('scroll', onScroll, { passive: true });
  const Sizes = env.ResizeObserver;
  const Rows = env.MutationObserver;
  // The scroller's own box (the composer growing, the keyboard), and every
  // row in it: the scroller's content height is the sum of its rows. Their
  // border boxes, so a row's padding or border changing counts as well.
  const sizes = typeof Sizes === 'function' ? new Sizes(follow) : null;
  let rows: MutationLike | null = null;
  if (sizes) {
    const watch = (target: Element) => sizes.observe(target, BORDER_BOX);
    watch(el);
    for (const child of Array.from(el.children)) watch(child);
    if (typeof Rows === 'function') {
      rows = new Rows((records) => {
        for (const record of records) {
          for (const node of Array.from(record.addedNodes)) if (node.nodeType === 1) watch(node as Element);
          for (const node of Array.from(record.removedNodes)) if (node.nodeType === 1) sizes.unobserve(node as Element);
        }
      });
      rows.observe(el, { childList: true });
    }
  }
  return () => {
    hold.detach();
    el.removeEventListener('scroll', onScroll);
    rows?.disconnect();
    sizes?.disconnect();
  };
}

/**
 * attachStickToBottom on whatever element `ref` holds, re-attached when the
 * pane draws a different scroller (a conversation, not the empty state).
 * Returns `pinned`, which the caller reads before scrolling for new messages
 * and sets when it moves the reader itself.
 */
export function useStickToBottom(ref: RefObject<HTMLElement | null>, atPresent: boolean): MutableRefObject<boolean> {
  const pinned = useRef(true);
  const present = useRef(atPresent);
  const attached = useRef<{ el: HTMLElement; detach: () => void } | null>(null);
  useIsomorphicLayoutEffect(() => {
    present.current = atPresent;
    const el = ref.current;
    if ((attached.current?.el || null) === el) return;
    attached.current?.detach();
    attached.current = el ? { el, detach: attachStickToBottom(el, pinned, present) } : null;
  });
  useEffect(() => () => {
    attached.current?.detach();
    attached.current = null;
  }, []);
  return pinned;
}
