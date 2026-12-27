/**
 * Needs you as one run through everything that waits on you: look, act, move
 * on, with nothing else in the way.
 *
 * ── The run ─────────────────────────────────────────────────────────────
 * Needs you opens straight on the first thing waiting on you, across your
 * communities, in the feed's own order (GET
 * /api/workshop/needs-feed?cards=1, src/services/needs-cards.js): newest
 * first, a vote that decides nothing last. There is no list to pick from and
 * nothing to narrow it by. The page sits in the tab, below the shell's
 * header, above or beside its tab bar, as one card, and the card's own back
 * (the chevron at the start of its top row) leaves the run, for Home or the
 * project's hub; where the shell would draw a back of its own for the page,
 * that one steps aside (app.css), so there is one way out on screen. Next
 * PUSHES the next change in from the side; it goes only to a change you have
 * not voted on or skipped, and carries how many are left after this one. The
 * round step-back arrow at the start of the vote row goes back to the change
 * shown just before this one (#6919), sliding the page in the other
 * direction; Next and Skip then bring you forward to the change you came
 * back from before looking for a new one. Before you answer, Skip holds
 * Next's place: it turns the page at once and records nothing. With none
 * left the button says Done, and Done takes the page down onto the end.
 * When everything had your vote, the end says so. When you skipped some, it
 * is not done: the skipped changes wait as a small stack, with one way to
 * look at them again and a quiet way back.
 *
 * ── A card with one thing to do (26 Dec 2026) ───────────────────────────
 * Votes and answers are not all that waits. A plan, a request handed back, a
 * change of theirs that needs a fix, a mention and a plan in one of their own
 * private threads are cards in the same run (./task.ts). Each is the vote's
 * card with other contents: what is stored about it in the picture's place
 * (./task-box.tsx), and one link in place of Yes and No, to the page it waits
 * on. Nothing is answered on the card. Coming back finds the run where it was
 * (./run-place.ts); a card answered meanwhile is gone and the run is on the
 * next one, and one that goes away while it is being read stays until the
 * page is turned.
 *
 * ── A change's card (agreed redesign, Dec 2026) ─────────────────────────
 * One column, one gap between every part and as much padding round them:
 * the top row (back, the project's tile and name, "3 of 22", ⌄), the title
 * (two lines at most), the summary (two lines of the change's description),
 * the picture and its strip, and the vote pinned at the foot (the previous
 * change, Yes, No, Skip).
 * The card is as tall as the room read off the page (pageRoom, visibleBottom),
 * so it never scrolls at rest on any screen shape: a phone with its tab bar
 * underneath, the iPhone Duo held sideways with the bar a column at its side,
 * a short window, the panel from 768px. The picture takes what the other
 * parts leave and gives way first.
 * ⌄, the title or the summary open the change in full, in place: the summary
 * grows into the whole description (its height animated), and who made it and
 * the ways to look closer (Try it, Discussion, Ask privately, its page) fade in
 * under it as chips, while the picture shrinks to its least. Only then may the
 * card's middle scroll. ⌄ becomes ⌃ and folds it. The help opens as a sheet
 * over the card (./vote-sheet.tsx).
 *
 * Its picture is its sheet (model.ts composeSheet): every screen it shows,
 * one plate each, on the ground that says how much it changes. A tap on a
 * plate opens that screen IN PLACE: the screen grows out of its plate to
 * the picture's framing (model.ts openPlace) and becomes the before/after
 * slider (./compare.tsx), with everything but the change dimmed for a
 * moment round one hard-edged hole. Under the picture, its own row, the
 * strip: the sheet's glyph, then one tile per screen. The glyph goes back to
 * the sheet; a tile pushes its screen in beside the open one. A change with
 * one screen opens it by itself; a change with nothing to compare shows its
 * drawn picture.
 *
 * From 1280px what a change does is a card of its own beside it
 * (./project-needs.tsx useDescBeside), with no ⌄. A project's own Needs you
 * is the same run, under that project's header.
 *
 * ── Island rules ────────────────────────────────────────────────────────
 * Rendered only while the Needs you pane shows, from data the controller
 * loads in an effect; the page is drawn in place, inside the tab.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { reducedMotion } from '../../lib/reduced-motion';
import { CardBack, LoadingCard, type LoadingFace } from './loading-card';
import { ProjectNeedsEmpty, ProjectWaysIn, useDescBeside } from './project-needs';

import { Button } from '@/components/ui/button';
import { ArrowTopRightOnSquareIcon, ChatIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, PlayIcon, SparklesIcon, XIcon } from '@/components/ui/icons';

import { useMessages } from '../../lib/i18n/react';
import { watch } from '../../lib/live-reads';
import { usePageDark } from '../../lib/page-theme';
import { pushIsFor } from '../../lib/work-state';
import { pacedReads } from '../ai/live';
import { WORK_CHANGED_EVENT } from '../messages/bot-shared';
import { AppIconContent, appIconKind } from '../apps/app-card-view';
import { devWorkshopStore } from '../dev-board/card/cards-store';
import { callAppView } from '../dev-board/card/fold';
import { communityScopeStore } from '../workshop/community-scope';
import type { NeedsFeedItem } from '../workshop/needs-reel';
import { CompareSlider } from './compare';
import { Illustration } from './illustrations';
import { readInks, useInks } from './ink';
import {
  backInRun, composeSheet, glyphBars, groundInMode, itemHref, nextIndex, openPlace, orderForReview, pictoMarks, screenLine, takeRead, toReviewItems, trailIndex, voteTarget, votesHere,
  type AreaKind, type BenefitKind, type DecisionKind, type GlyphBar, type Ink, type Placement, type ReviewItem, type SheetPlate, type VoteTarget,
} from './model';
import { dropPlace, EVERY_PROJECT, keepPlace, keptPlace } from './run-place';
import { TaskBox } from './task-box';
import { postMentionDismiss } from '../ai/mention-dismiss';
import { VoteSheet, panelOpen, sheetOpen, type SheetState, type Vote } from './vote-sheet';
import { dirSign } from '../../lib/i18n/direction';
import { isDesktopWidth } from '../../lib/layout';
import { withVoteTitles } from '../../lib/vote-title';

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const OPEN_MS = 380;
const CLOSE_MS = OPEN_MS * 0.85;
const PUSH_MS = 440;
const MARKS_AFTER = 160;
/** How long the landing dim holds before it fades. */
const DIM_HOLD = 760;
/** A change with one screen opens it by itself, this long after it lands. */
const ONE_SCREEN_AFTER = 650;
/** The strip: 44pt tiles, 8 apart (app.css `.rf-strip`). */
const TILE = 44;
const TILE_GAP = 8;
/** A screen's pictogram inside its tile: a phone's outline, and its inside. */
const PICTO = { w: 20, h: 30, inset: 3 };
/**
 * The least the picture gives way to (app.css `.rf-picture`'s min-height).
 * The card is one column whose every other part keeps its height (the top
 * row, the title, the summary, the vote); the picture takes what the card has
 * left, so on a short window it is the picture that gives way, never the
 * vote, and only past this does the card's middle scroll.
 */
export const PICTURE_MIN = 140;
/**
 * The least picture that keeps the slider's caption and switch strips (30 and
 * 64, compare.tsx) with room for a screen between them. Shorter, while a Yes
 * or No panel takes its room, it is the screen alone.
 */
export const STRIPS_MIN = 180;
/** What the card keeps clear under its foot: on a phone, above the tab bar; from 768px, under the panel. */
const PHONE_CLEAR = 12;
const FOOT_CLEAR = 16;
/** The least room the card is given, whatever the window: past it its middle scrolls, the window never. */
const ROOM_FLOOR = 240;
/** The most a trailing padding or margin under the card can be, and still be taken off its room. */
const TRIM_MAX = 120;

/**
 * Pure: the card's room, from where its top is and where the space it can
 * use ends (both in the same coordinates), less the clearance under it, never
 * under ROOM_FLOOR.
 *
 * The card used to take a height app.css worked out from the window, less the
 * header and a tab bar it assumed was underneath. On the iPhone Duo held
 * sideways the tab bar is a column at the side and the pane starts lower than
 * the sum assumed, so the card ran past the window and the pane scrolled,
 * half the page header off the top and the vote low. Now the room is read
 * off the page as it is drawn (`visibleBottom`).
 */
export function pageRoom(top: number, bottom: number, clear: number): number {
  return Math.max(ROOM_FLOOR, Math.round(bottom - top - clear));
}

/** The nearest ancestor that scrolls: the pane the card is drawn in. */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const oy = getComputedStyle(node).overflowY;
    if (oy === 'auto' || oy === 'scroll') return node;
  }
  return null;
}

/**
 * Where the space the card can use ends on screen: the foot of its pane's
 * visible box (less the pane's own bottom padding, which keeps a bar's room),
 * a tab bar drawn across the foot under the card (never the Duo's side column,
 * nor the sidebar), and the home indicator's strip.
 */
function visibleBottom(page: HTMLElement, scroller: HTMLElement | null, safe: number): number {
  let bottom = window.innerHeight - safe;
  if (scroller) {
    const box = scroller.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
    bottom = Math.min(bottom, box.top + scroller.clientTop + scroller.clientHeight - pad);
  }
  const tabs = document.getElementById('platform-tabs');
  if (tabs && tabs.getClientRects().length) {
    const bar = tabs.getBoundingClientRect();
    const card = page.getBoundingClientRect();
    if (bar.height > 0 && bar.top > card.top && bar.left <= card.left + 1 && bar.right >= card.right - 1) bottom = Math.min(bottom, bar.top);
  }
  return bottom;
}

/**
 * What stands in the page while the first read is on its way, by what is
 * likely to come: a card, or the page that says nothing waits (without its
 * words).
 */
export type Placeholder = 'card' | 'empty';

/** The change page is never wider than this (app.css `.rf-page`). */
const COLUMN = 520;

function shape(visuals: unknown, shots: unknown) {
  const out = callAppView('_workshopVisuals', visuals, shots);
  return out && typeof out === 'object' ? (out as never) : null;
}

const cam = (p: Placement) => `translate(${p.tx}px, ${p.ty}px) scale(${p.scale})`;
const clipOf = (p: SheetPlate, w: number, h: number) =>
  `inset(${p.y}px ${w - p.x - p.w}px ${h - p.y - p.h}px ${p.x}px round ${p.r}px)`;
const OPEN_CLIP = 'inset(0px 0px 0px 0px round 16px)';

/* ── Drawn pictures ──────────────────────────────────────────────────── */

// Each label is a whole message id, so the language tools can find it.
const BENEFIT_LABEL: Record<BenefitKind, string> = {
  fixed: 'communities:review.benefit.fixed',
  stability: 'communities:review.benefit.stability',
  clarity: 'communities:review.benefit.clarity',
  more: 'communities:review.benefit.more',
  results: 'communities:review.benefit.results',
  speed: 'communities:review.benefit.speed',
  effort: 'communities:review.benefit.effort',
  security: 'communities:review.benefit.security',
  behind: 'communities:review.benefit.behind',
};
const AREA_LABEL: Record<Exclude<AreaKind, 'app'>, string> = {
  agents: 'communities:review.area.agents',
  proposals: 'communities:review.area.proposals',
  platform: 'communities:review.area.platform',
  projects: 'communities:review.area.projects',
  accounts: 'communities:review.area.accounts',
  admin: 'communities:review.area.admin',
  messages: 'communities:review.area.messages',
  challenges: 'communities:review.area.challenges',
};
const DECISION_LABEL: Record<DecisionKind, string> = {
  close_issue: 'communities:review.decision.closeIssue',
  rename: 'communities:review.decision.rename',
  secret_change: 'communities:review.decision.secret',
  decision: 'communities:review.decision.other',
};
/**
 * A drawn picture: a benefit object for a change with nothing (yet) to show,
 * a decision object for a group decision. Every card has a picture.
 */
function Drawn({ item, width, height, play }: { item: ReviewItem; width: number; height: number; play?: boolean }): ReactNode {
  const t = useMessages('communities');
  const p = item.picture;
  if (p.kind !== 'benefit' && p.kind !== 'decision') return null;
  const area = p.kind === 'benefit' && p.area !== 'app' ? t(AREA_LABEL[p.area]) : item.app?.name || null;
  return (
    <Illustration
      kind={p.kind === 'benefit' ? { benefit: p.benefit } : { decision: p.decision }}
      label={{ main: p.kind === 'benefit' ? t(BENEFIT_LABEL[p.benefit]) : t(DECISION_LABEL[p.decision]), area }}
      token={p.kind === 'benefit' ? p.token : null}
      ground={item.ground}
      width={width}
      height={height}
      play={play}
    />
  );
}

/* ── The strip ────────────────────────────────────────────────────────── */

/**
 * Its own row under the picture: the sheet's glyph, then one pictogram per
 * screen, each on a 44pt grey tile 8 apart, never stretched to fill the
 * row. A pictogram is the screen's outline with a bar on every place it
 * changed (model.ts pictoMarks): no screenshots here, so the picture above
 * stays the one thing with pixels in it. The glyph is the overview and
 * stays as it is whichever screen is open; where you are is the tile in the
 * lit tint and ink. When a change arrives its tiles start folded on the
 * glyph's bars and unfold once into their places.
 */
function Strip({ item, plates, shot, folded, ready, onAll, onTile }: {
  item: ReviewItem;
  plates: SheetPlate[];
  /** The open screen, or null on the sheet. */
  shot: number | null;
  folded: boolean;
  /** Whether a tap does anything yet (not while the picture moves). */
  ready: boolean;
  onAll: () => void;
  onTile: (k: number) => void;
}): ReactNode {
  const t = useMessages('communities');
  const n = item.screens.length;
  const bars = glyphBars(plates, 24, 10);
  const barOf = (k: number): GlyphBar | undefined => bars.find((b) => b.screen === k);
  const slot = (k: number) => (k + 1) * (TILE + TILE_GAP);
  const inW = PICTO.w - PICTO.inset * 2;
  const inH = PICTO.h - PICTO.inset * 2;
  return (
    <div className="rf-strip" role="group" aria-label={t('communities:review.thumbs.label')} data-rf-strip="">
      <button
        type="button"
        className="rf-strip-all"
        aria-current={shot == null ? 'true' : undefined}
        aria-label={t('communities:review.strip.all', { count: n })}
        onClick={ready ? onAll : undefined}
        data-rf-all=""
      >
        <span className="rf-gbox" aria-hidden="true" />
        {bars.map((b) => (
          <span key={b.screen} className="rf-gbar" aria-hidden="true" style={{ left: b.x, top: b.y, width: b.w, height: b.h }} />
        ))}
      </button>
      {item.screens.map((s, k) => {
        const bar = barOf(k);
        const box = folded && bar ? { x: bar.x, y: bar.y, w: bar.w, h: bar.h, r: 2 } : { x: slot(k), y: 0, w: TILE, h: TILE, r: 14 };
        const marks = pictoMarks(s, inW, inH);
        return (
          <button
            key={`${s.viewport}-${k}`}
            type="button"
            className="rf-tile"
            aria-current={shot === k ? 'true' : undefined}
            aria-label={t('communities:review.thumbs.one', { n: k + 1, total: n })}
            aria-hidden={folded ? true : undefined}
            tabIndex={folded ? -1 : 0}
            data-rf-tile={k}
            data-folded={folded ? '' : undefined}
            style={{ left: box.x, top: box.y, width: box.w, height: box.h, borderRadius: box.r }}
            onClick={ready ? () => onTile(k) : undefined}
          >
            <span className="rf-picto" aria-hidden="true">
              {marks.map((m, i) => (
                <span key={i} className="rf-picto-mark" style={{ left: PICTO.inset + m.x, top: PICTO.inset + m.y, width: m.w, height: m.h }} />
              ))}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** A card's sentence: a change's own summary, or what a card that is not a vote needs from the person. */
function wordsOf(item: ReviewItem, t: (id: string, values?: Record<string, string | number>) => string): string {
  if (item.summary || !item.task) return item.summary || item.line;
  return t(item.task.summary.id, item.task.summary.values);
}

/* ── One change's page body (title, summary, picture, strip) ─────────── */

/** What a change shows: its sheet, or one screen opening, open or closing. */
type View = { shot: number | null; phase: 'sheet' | 'opening' | 'live' | 'closing' };
const SHEET_VIEW: View = { shot: null, phase: 'sheet' };
/** The picture's box, in CSS pixels. */
type PictureBox = { w: number; h: number };
/** How long the summary takes to grow into the whole description, and back. */
const GROW_MS = 300;

/** One way to look closer, in the open details: a chip, or a link drawn as one. */
function HelpChip({ icon: Icon, label, href, onClick, ...data }: {
  icon: typeof ChatIcon;
  label: string;
  /** A link's page; without one it is a button. */
  href?: string;
  onClick?: () => void;
  title?: string;
} & Record<`data-${string}`, string>): ReactNode {
  const body = <><Icon aria-hidden="true" width={16} height={16} /><span>{label}</span></>;
  return href
    ? <a className="rf-help-chip" href={href} {...data}>{body}</a>
    : <button type="button" className="rf-help-chip" onClick={onClick} {...data}>{body}</button>;
}

/** The same in the card beside, from 1280px: a row, with an arrow where it opens something. */
function HelpRow({ icon: Icon, label, opens = true, onClick, ...data }: {
  icon: typeof ChatIcon;
  label: string;
  opens?: boolean;
  onClick: () => void;
  title?: string;
} & Record<`data-${string}`, string>): ReactNode {
  return (
    <button type="button" className="rf-help-row" onClick={onClick} {...data}>
      <Icon aria-hidden="true" width={20} height={20} />
      <span>{label}</span>
      {opens ? <ChevronRightIcon aria-hidden="true" width={18} height={18} /> : null}
    </button>
  );
}

/**
 * Under the summary once the card is open in full: who made it, or which
 * request or change it is about, then the ways to look closer as chips (Try
 * it, Discussion, Ask privately, and its own page). Each but the last opens
 * its sheet over the card. A mention can be taken out of Needs you here.
 */
function Details({ item, onHelp, onDismiss }: { item: ReviewItem; onHelp?: (to: SheetState) => void; onDismiss?: () => void }): ReactNode {
  const t = useMessages('communities');
  const help = (to: SheetState) => () => onHelp?.(to);
  const task = item.task;
  const by = task ? (task.about ? t(task.about.id, task.about.values) : null)
    : item.author ? t(item.request ? 'communities:review.desc.byClosing' : 'communities:review.desc.by', { name: item.author }) : null;
  // A plan in a private thread has no discussion but the thread itself.
  const talks = !task || !!task.talk;
  return (
    <div className="rf-details" data-rf-details="">
      {by ? <p className="rf-desc-by">{by}</p> : null}
      <nav
        className="rf-help-chips"
        aria-label={t('communities:review.help.label')}
        data-rf-desc-help=""
      >
        {/* Only a change can be tried: not a vote to close a request, nor a card answered on its page. */}
        {item.request || task ? null : <HelpChip data-rf-help="try" icon={PlayIcon} label={t('communities:review.help.try')} onClick={help('try')} />}
        {talks ? <HelpChip data-rf-help="talk" icon={ChatIcon} label={t('communities:review.help.talk')} onClick={help('talk')} /> : null}
        {talks ? <HelpChip data-rf-help="askq" icon={SparklesIcon} label={t('communities:review.help.ask')} onClick={help('askq')} /> : null}
        {item.app ? <HelpChip data-rf-help="open" icon={ArrowTopRightOnSquareIcon} label={t(task ? task.open : item.request ? 'communities:review.help.openRequest' : 'communities:review.help.open')} href={task ? task.href : itemHref(item)} /> : null}
        {task?.dismiss ? <HelpChip data-rf-dismiss="" icon={XIcon} label={t('messages:ai.named.dismiss')} title={t('messages:ai.named.dismissTitle')} onClick={onDismiss} /> : null}
      </nav>
    </div>
  );
}

function ChangeBody({ item, seed, arrive, still = null, onView, about = true, open = false, onToggle, onHelp, onDismiss, onSize }: {
  item: ReviewItem;
  /**
   * The picture's last known box, so a change that arrives is drawn at once
   * at the size it will have; its own box, read as it is laid out, wins.
   */
  seed: PictureBox;
  /**
   * How it came: 'enter' (the run opened on it: its plates are dealt),
   * 'push' (Next brought it), or 'still', the copy Next leaves behind,
   * drawn as it was seen (`still`) and deaf to taps.
   */
  arrive: 'enter' | 'push' | 'still';
  still?: View | null;
  onView?: (v: View) => void;
  /** Whether the summary is drawn under the title (not beside the change, where its own card says it all). */
  about?: boolean;
  /** Open in full: the summary grows in place into the whole description, with who made it and the ways to look closer. */
  open?: boolean;
  /** A tap on the title or the summary: open it in full (the title also folds it). */
  onToggle?: () => void;
  /** A way to look closer, from the open details: its sheet over the card. */
  onHelp?: (to: SheetState) => void;
  /** Take a mention out of Needs you without answering it. */
  onDismiss?: () => void;
  /** The picture's box, each time it is laid out again. */
  onSize?: (box: PictureBox) => void;
}): ReactNode {
  const t = useMessages('communities');
  const live = arrive !== 'still';
  const multi = item.screens.length > 1;
  const rm = reducedMotion();
  // The picture is a flexible part of the card's column: it takes what the
  // card has left once every other part has its height, and gives way first.
  // Its box is read as it is laid out, and everything in it is drawn to it.
  const pictureRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<PictureBox>(seed);
  useLayoutEffect(() => {
    const el = pictureRef.current;
    if (!el) return undefined;
    const read = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      if (w > 0 && h > 0) setBox((b) => (b.w === w && b.h === h ? b : { w, h }));
    };
    read();
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(read) : null;
    watch?.observe(el);
    return () => watch?.disconnect();
  }, []);
  useEffect(() => { if (live) onSize?.(box); }, [box]); // eslint-disable-line react-hooks/exhaustive-deps
  const inner = Math.max(1, box.w);
  const height = Math.max(1, box.h);
  // Too short to keep the slider's caption and switch strips (a Yes or No
  // panel open on a short window): the screen alone, edge to edge.
  const strips = height >= STRIPS_MIN;
  // The change lands once its stills are read, so its crops can end on blank rows.
  const { inks, settled } = useInks(item.screens);
  const plates = useMemo(() => composeSheet(item.screens, { w: inner, h: height }, undefined, inks), [item.screens, inner, height, inks]);
  const opens = useMemo(() => item.screens.map((s) => openPlace(s, { w: inner, h: height }, undefined, strips)), [item.screens, inner, height, strips]);

  const [view, setView] = useState<View>(still || SHEET_VIEW);
  const [dim, setDim] = useState(false);
  const [marks, setMarks] = useState(!!still && still.phase === 'live');
  const [folded, setFolded] = useState(live && multi && !rm);
  const [deal, setDeal] = useState(arrive === 'enter' && !rm);
  const [switching, setSwitching] = useState<{ from: number; dir: 1 | -1 } | null>(null);
  const timers = useRef<number[]>([]);
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); };
  const whenDone = (anim: Animation | undefined, fn: () => void, ms: number) => {
    let ran = false;
    const once = () => { if (!ran) { ran = true; fn(); } };
    anim?.finished.then(once, once);
    later(once, ms + 1500);
  };
  useEffect(() => () => { timers.current.forEach(clearTimeout); }, []);
  useEffect(() => { onView?.(view); }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  // The summary grows into the whole description in place, and back: its
  // height is animated from what it was to what it is, and the picture, which
  // takes what is left, gives way with it. Read before the change is drawn.
  const aboutRef = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(open);
  const grewFrom = useRef<number | null>(null);
  if (wasOpen.current !== open) {
    grewFrom.current = aboutRef.current ? aboutRef.current.getBoundingClientRect().height : null;
    wasOpen.current = open;
  }
  useLayoutEffect(() => {
    const el = aboutRef.current;
    const from = grewFrom.current;
    grewFrom.current = null;
    if (!el || from == null || rm) return;
    const to = el.getBoundingClientRect().height;
    if (Math.abs(to - from) < 1) return;
    el.animate([{ height: `${from}px`, overflow: 'hidden' }, { height: `${to}px`, overflow: 'hidden' }], { duration: GROW_MS, easing: EASE });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const viewRef = useRef(view);
  viewRef.current = view;
  const openShot = (k: number) => {
    if (viewRef.current.phase !== 'sheet') return;
    setDim(true);
    setMarks(false);
    setFolded(false);
    setView({ shot: k, phase: 'opening' });
  };

  // It arrives, once its stills are read: the plates are dealt (only when the
  // run opens on it), the strip unfolds once the page has landed, and a lone
  // screen opens itself.
  const arrived = useRef(false);
  useEffect(() => {
    if (!live || !settled || arrived.current) return;
    arrived.current = true;
    const landed = arrive === 'enter' ? OPEN_MS : PUSH_MS;
    if (folded) later(() => setFolded(false), landed + 40);
    if (deal) later(() => setDeal(false), 60 + 70 * (plates.length - 1) + 460 + 20);
    if (item.screens.length === 1) later(() => openShot(0), landed + ONE_SCREEN_AFTER);
  }, [settled]); // eslint-disable-line react-hooks/exhaustive-deps

  // The screen grows out of its plate: the window opens from the plate's
  // rectangle to the picture's corners while the screen moves from the
  // plate's crop to its framing, both on one curve. The dim is on from the
  // first frame and rides the screen.
  const settle = (k: number) => {
    setView({ shot: k, phase: 'live' });
    later(() => setMarks(true), MARKS_AFTER);
    later(() => setDim(false), DIM_HOLD);
  };
  useLayoutEffect(() => {
    if (view.phase !== 'opening' || view.shot == null) return;
    const k = view.shot;
    const wrap = pictureRef.current?.querySelector<HTMLElement>(`[data-rf-open="${k}"]`);
    const plate = plates.find((p) => p.screen === k);
    if (!wrap || !plate || rm) {
      const fade = wrap?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 190, easing: EASE });
      whenDone(fade, () => settle(k), 190);
      return;
    }
    const opts = { duration: OPEN_MS, easing: EASE };
    const from = { scale: plate.s, tx: plate.x - plate.box.x * plate.s, ty: plate.y - plate.box.y * plate.s };
    const opening = wrap.animate([{ clipPath: clipOf(plate, inner, height) }, { clipPath: OPEN_CLIP }], opts);
    wrap.querySelectorAll<HTMLElement>('[data-rf-cam]').forEach((el) => {
      el.animate([{ transform: cam(from) }, { transform: cam(opens[k].place) }], opts);
    });
    whenDone(opening, () => settle(k), OPEN_MS);
  }, [view.phase, view.shot]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back to the sheet: the same move in reverse, a little quicker.
  const closeShot = () => {
    if (view.phase !== 'live' || view.shot == null || switching) return;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setMarks(false);
    setDim(false);
    setView({ shot: view.shot, phase: 'closing' });
  };
  useLayoutEffect(() => {
    if (view.phase !== 'closing' || view.shot == null) return;
    const k = view.shot;
    const wrap = pictureRef.current?.querySelector<HTMLElement>(`[data-rf-open="${k}"]`);
    const plate = plates.find((p) => p.screen === k);
    const done = () => setView(SHEET_VIEW);
    if (!wrap || !plate || rm) {
      const fade = wrap?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 190, easing: EASE, fill: 'forwards' });
      whenDone(fade, done, 190);
      return;
    }
    const opts = { duration: CLOSE_MS, easing: EASE, fill: 'forwards' as FillMode };
    const to = { scale: plate.s, tx: plate.x - plate.box.x * plate.s, ty: plate.y - plate.box.y * plate.s };
    const closing = wrap.animate([{ clipPath: OPEN_CLIP }, { clipPath: clipOf(plate, inner, height) }], opts);
    wrap.querySelectorAll<HTMLElement>('[data-rf-cam]').forEach((el) => {
      el.animate([{ transform: cam(opens[k].place) }, { transform: cam(to) }], opts);
    });
    whenDone(closing, done, CLOSE_MS);
  }, [view.phase, view.shot]); // eslint-disable-line react-hooks/exhaustive-deps

  // From tile to tile: the new screen is pushed in from its tile's side and
  // the open one goes the other way, side by side, never blended. Both are
  // dimmed round their own change from the tap. The open tile again shows
  // its change again.
  const pick = (k: number) => {
    if (view.phase === 'sheet') { openShot(k); return; }
    if (view.phase !== 'live' || view.shot == null || switching) return;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setDim(true);
    if (k === view.shot) { later(() => setDim(false), DIM_HOLD); return; }
    setSwitching({ from: view.shot, dir: k > view.shot ? 1 : -1 });
    setView({ shot: k, phase: 'live' });
  };
  useLayoutEffect(() => {
    if (!switching || view.shot == null) return;
    const root = pictureRef.current;
    const arriving = root?.querySelector<HTMLElement>(`[data-rf-open="${view.shot}"]`);
    const leaving = root?.querySelector<HTMLElement>(`[data-rf-open="${switching.from}"]`);
    const end = () => { setSwitching(null); later(() => setDim(false), DIM_HOLD); };
    if (!arriving || rm) { end(); return; }
    const opts = { duration: OPEN_MS, easing: EASE };
    const sign = dirSign();
    const sliding = arriving.animate([{ transform: `translateX(${sign * switching.dir * inner}px)` }, { transform: 'none' }], opts);
    leaving?.animate([{ transform: 'none' }, { transform: `translateX(${sign * -switching.dir * inner}px)` }], { ...opts, fill: 'forwards' });
    whenDone(sliding, end, OPEN_MS);
  }, [switching]); // eslint-disable-line react-hooks/exhaustive-deps

  const visual = item.screens.length > 0 || !!(item.pair && (item.pair.after || item.pair.before));
  const shown = [switching ? switching.from : null, view.shot].filter((k): k is number => k != null);
  // The summary is the change's own description, two lines of it at rest and
  // all of it open; the project's name is in the card's top row, not here.
  const text = wordsOf(item, t);
  const ready = live && !switching && (view.phase === 'sheet' || view.phase === 'live');
  const pills = { before: t('communities:review.compare.pillBefore'), after: t('communities:review.compare.pillAfter') };
  return (
    <div className="rf-page-body" data-rf-body={item.key} data-rf-view={view.shot == null ? 'sheet' : `screen-${view.shot}`} data-rf-open={open ? '' : undefined}>
      {/* The title: two lines at most; a tap opens the change in full, and folds it again. */}
      <h2 className="rf-title">
        {onToggle ? (
          <button type="button" className="rf-title-btn" onClick={onToggle} aria-expanded={open} aria-controls="rf-about">{item.title}</button>
        ) : item.title}
      </h2>
      {/* The summary, then (open) who made it and the ways to look closer. The copy Next leaves behind is still. */}
      {about ? (
      <div ref={aboutRef} className="rf-about" id={onToggle ? 'rf-about' : undefined} data-open={open ? '' : undefined}>
        {onToggle && !open ? (
          <button type="button" className="rf-summary" onClick={onToggle} aria-expanded={false} aria-controls="rf-about" data-rf-more="">
            <span className="rf-claim">{text}</span>
            <span className="sr-only">{t(item.task ? 'communities:review.task.show' : item.request ? 'communities:review.desc.showClosing' : 'communities:review.desc.show')}</span>
          </button>
        ) : (
          <div className="rf-summary"><p className="rf-claim">{text}</p></div>
        )}
        {open ? <Details item={item} onHelp={onHelp} onDismiss={onDismiss} /> : null}
      </div>
      ) : null}
      {item.picture.kind === 'none' ? (item.task?.box ? <TaskBox box={item.task.box} /> : null) : (
      <div ref={pictureRef} className="rf-picture" style={{ background: item.ground }} data-rf-picture="">
        {item.screens.length ? (
          <>
            <div className="rf-plates" role="group" aria-label={t('communities:review.thumbs.label')} style={settled ? undefined : { visibility: 'hidden' }}>
              {plates.map((p) => (
                <button
                  key={p.screen}
                  type="button"
                  className="rf-plate-btn"
                  data-rf-plate={p.screen}
                  aria-label={t('communities:review.thumbs.one', { n: p.screen + 1, total: item.screens.length })}
                  tabIndex={view.shot == null && live ? 0 : -1}
                  style={{
                    left: p.x, top: p.y, width: p.w, height: p.h, borderRadius: p.r,
                    animation: deal ? `rf-deal .46s ${EASE} ${60 + 70 * p.screen}ms backwards` : undefined,
                  }}
                  onClick={ready && view.phase === 'sheet' ? () => openShot(p.screen) : undefined}
                >
                  {p.img ? <img src={p.img.url} srcSet={p.img.srcSet} sizes={p.img.sizes} alt="" draggable={false} style={{ left: p.img.left, top: p.img.top, width: p.img.width, height: p.img.height }} /> : null}
                </button>
              ))}
            </div>
            {shown.map((k) => (
              <div
                key={k}
                className="rf-open"
                data-rf-open={k}
                // At rest it is open: an opening starts from the plate before the
                // first paint, and its last frame is what is left behind.
                style={{ zIndex: k === view.shot ? 3 : 2, clipPath: OPEN_CLIP }}
              >
                <CompareSlider
                  screen={item.screens[k]}
                  ground={item.ground}
                  width={inner}
                  height={height}
                  marks={marks && k === view.shot && view.phase === 'live'}
                  place={opens[k].place}
                  veil={{ cut: opens[k].cut, on: dim }}
                  onTouch={() => { if (dim) { setDim(false); } }}
                  pills={pills}
                  strips={strips}
                />
              </div>
            ))}
          </>
        ) : visual ? (
          <CompareSlider screen={null} pair={item.pair} ground={item.ground} width={inner} height={height} marks={live} pills={pills} strips={strips} />
        ) : (
          <div className="rf-hero-drawn" style={{ width: inner, height, background: item.ground }}>
            <Drawn item={item} width={inner} height={height} play={live} />
          </div>
        )}
      </div>
      )}
      {multi ? (
        <Strip
          item={item}
          plates={plates}
          shot={view.phase === 'closing' ? null : view.shot}
          folded={folded}
          ready={ready}
          onAll={closeShot}
          onTile={pick}
        />
      ) : null}
    </div>
  );
}

/* ── The run ──────────────────────────────────────────────────────────── */

export function ReviewFlow({ items, error, onRetry, capped, onDone, doneLabel, onAnswered, onRetracted, onSettled, onDismissed, slug, placeholder = 'card', face = null, header = 'communities', project, grows = false }: {
  items: NeedsFeedItem[] | null;
  /** The votes could not be read: the page says so, over a button that calls `onRetry`. */
  error: boolean;
  onRetry: () => void;
  capped: boolean;
  onDone: () => void;
  /** The end's way on; "Back to Home" when not given. */
  doneLabel?: string;
  /**
   * A project's own Needs you: its name, which the empty line says nothing
   * waits in. Without it the line speaks for every project, as Needs you's
   * own page does.
   */
  project?: string;
  /** That project's slug: under Standard (WIP) its empty page offers the project's other places. */
  slug?: string;
  /**
   * The run takes in what a later read of `items` adds (a project's own
   * Needs you, which reads again when a change's state moves): see the
   * effect under `list`. Off, the run is what the first read with a change
   * to vote on held.
   */
  grows?: boolean;
  /** What stands here while `items` is null. */
  placeholder?: Placeholder;
  /** The project a loading card names, when it can only be one. */
  face?: LoadingFace | null;
  /**
   * Whose header the run sits under: Needs you's (#needs, the page left of
   * the Communities screen, One Home #6361), whose way back is Home, or a
   * project's, which already names the community and the place.
   */
  header?: 'communities' | 'project';
  onAnswered?: (target: VoteTarget) => void;
  onRetracted?: (target: VoteTarget) => void;
  /**
   * #6101: a vote refused because the change is not up for a vote any more
   * (it merged while this run was open). The controller drops it from every
   * copy of the feed and reads again.
   */
  onSettled?: (target: VoteTarget) => void;
  /** A mention was taken out of Needs you without an answer. */
  onDismissed?: () => void;
}) {
  const t = useMessages('communities');
  useMessages('messages');
  const anchorRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  // The card's room, read off the page as it is drawn (pageRoom), and the
  // picture's last box, which a change that arrives is first drawn at.
  const [room, setRoom] = useState<number | null>(null);
  const pictureBox = useRef<PictureBox | null>(null);
  const safeRef = useRef<HTMLDivElement>(null);
  // The change in full: its summary grown in place into the whole
  // description, with who made it and the ways to look closer (⌄).
  const [desc, setDesc] = useState(false);
  // On a large screen a project's own Needs you keeps that card open beside the change instead of under the arrow
  // (./project-needs.tsx useDescBeside, asked 20 Nov 2026). Needs you's own page (#needs, every project's) draws it
  // the same way (asked 2 Dec 2026), so the two pages read alike.
  const beside = useDescBeside(slug, project, header === 'communities');
  // The run is fixed once it starts: a vote takes its change out of the
  // controller's feed, and the run must not move under you.
  const [list, setList] = useState<ReviewItem[] | null>(null);
  const [index, setIndex] = useState(0);
  const [from, setFrom] = useState<{ index: number; view: View; dir: 1 | -1 } | null>(null);
  // #6919: the changes this run has shown, as item keys, behind and ahead of
  // the one on show. Back walks the first; Next and Skip take the second
  // before looking for a new change, so back then forward lands where it was.
  const [behind, setBehind] = useState<string[]>([]);
  const [ahead, setAhead] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  const [votes, setVotes] = useState<Record<string, Vote>>({});
  const [skipped, setSkipped] = useState<Record<string, true>>({});
  // Mentions taken out of Needs you from their card.
  const [dismissed, setDismissed] = useState<Record<string, true>>({});
  const [sheet, setSheet] = useState<SheetState>('ask');
  // Which Needs you this is, and where the person was in it if they left it
  // by a card's button. Used once: the next visit starts at the top.
  const where = slug || EVERY_PROJECT;
  const came = useRef(keptPlace(where));
  useEffect(() => { dropPlace(where); }, [where]);
  // The card whose page they went to. Back here, it goes on by itself if it
  // no longer waits (below `moveOn`).
  const opened = useRef<string | null>(came.current ? came.current.at : null);
  const views = useRef<Record<string, View>>({});
  const busy = useRef(false);
  // #6919: which way the next move slides the page. Back sets it just before
  // it moves; every other move slides forward.
  const slide = useRef<1 | -1>(1);
  const timers = useRef<number[]>([]);
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); };
  const whenDone = (anim: Animation | undefined, fn: () => void, ms: number) => {
    let ran = false;
    const once = () => { if (!ran) { ran = true; fn(); } };
    anim?.finished.then(once, once);
    later(once, ms + 1500);
  };
  useEffect(() => () => { timers.current.forEach(clearTimeout); }, []);

  // Shaped again when the page's mode flips: `shape` runs
  // AppView._workshopVisuals, which picks each picture for the mode the page
  // is in, so `dark` changes what the run's stills are (#6820).
  const dark = usePageDark();
  // #65: in dark a screenshot's quiet cream ground is the card's dark one.
  const shaped = useMemo(() => (items ? orderForReview(toReviewItems(items, shape)).map((it) => {
    const named = it.title || !it.task?.untitled ? it : { ...it, title: t(it.task.untitled.id, it.task.untitled.values) };
    return groundInMode(named, dark);
  }) : null), [items, dark, t]);
  // The first read fixes the run in the render that has it, so the page goes
  // from its placeholder to the votes with nothing drawn in between. It was
  // an effect after the paint, and "You're all caught up" showed for a moment
  // before the votes. A read that failed fixes nothing.
  if (shaped && !list && !error) {
    // Back from a card's page: the run goes on from that card (./run-place.ts).
    const back = backInRun(shaped, came.current);
    setList(shaped);
    setIndex(back.index);
    setSkipped(Object.fromEntries(back.skipped.map((key) => [key, true as const])));
  }
  useLayoutEffect(() => {
    if (!shaped || !list || error) return;
    // A LATER READ ADDS, AND NOTHING ELSE (model.ts takeRead). A vote that
    // opened while the page was up joins the end of the run; what the run
    // holds stays where it is, so a change you voted on or skipped is not
    // dealt again and the one on show does not move. With nothing on show
    // (the empty line, the end) the page opens on the first card that
    // arrived. A run that held nothing takes it in wherever it is drawn: a
    // page must not go on saying nothing waits once a read has found
    // something.
    if (!grows && list.length) return;
    const took = takeRead({ list, index, done, votes, skipped }, shaped);
    if (took.list === list) return;
    setList(took.list);
    if (took.open == null) return;
    setSheet('ask');
    setIndex(took.open);
    setDone(false);
  }, [shaped, list, error]); // eslint-disable-line react-hooks/exhaustive-deps

  // A mode switch re-picks every picture the run already holds, without
  // dealing it again: its order, the change on show and your votes stay, and
  // only the stills come from the new look. Laid out before the paint, so a
  // card never stays in the other mode.
  const modeShown = useRef(dark);
  useLayoutEffect(() => {
    if (modeShown.current === dark) return;
    modeShown.current = dark;
    if (!items || !list) return;
    const fresh = new Map(toReviewItems(items, shape).map((it) => [it.key, it]));
    setList(list.map((it) => fresh.get(it.key) || it));
  }, [dark, items]);

  // The run is the feed as it came, the votes that decide first (#6199: the
  // vote-type chips that narrowed it are gone, Dec 2026).
  const run = list || [];
  // What a later read no longer holds: answered elsewhere, or not asked any
  // more. The run keeps its cards and its count, so nothing moves under the
  // one on show; going on passes these over.
  const gone = useMemo(() => {
    const held = shaped ? new Set(shaped.map((it) => it.key)) : null;
    return held && list ? Object.fromEntries(list.filter((it) => !held.has(it.key)).map((it) => [it.key, true as const])) : {};
  }, [shaped, list]);
  const passed = useMemo(() => ({ ...skipped, ...dismissed, ...gone, ...votes }), [skipped, dismissed, gone, votes]);
  const item = run[index] || null;
  const leaving = from ? run[from.index] : null;
  // #6919: a change left behind, and a change ahead (where Next goes first).
  // A vote that is in is looked at again; a card with one thing to do that is
  // done has nothing left on it, so neither way stops there.
  const over = (key: string) => (gone[key] || dismissed[key]) && !!run.find((it) => it.key === key)?.task;
  const prev = trailIndex(run, behind.filter((key) => !over(key)));
  const forward = trailIndex(run, ahead.filter((key) => !over(key)));
  const next = item ? nextIndex(run, index, passed) : -1;
  // What the next press leads to first: the change this run came back from,
  // else the next one waiting. The button says Done only when both run out.
  const onward = forward.index >= 0 ? forward.index : next;
  const hasPrev = prev.index >= 0;
  const open = !!item && !done;
  // Nothing read yet: the placeholder stands in.
  const loading = !error && !list && !items;
  const placed = open || (loading && placeholder === 'card');

  // The card's room once it is up; again if the window or the pane changes.
  // It is read off the page as drawn, not assumed: where the card's top is,
  // and where the room it can use ends (visibleBottom), on a phone with its
  // tab bar underneath, on the iPhone Duo held sideways with the bar a column
  // at the side, in a short window and in the panel from 768px alike. The
  // card fills it; the picture takes what its other parts leave. A loading
  // card is measured the same way, so the vote arrives at its height.
  useLayoutEffect(() => {
    const page = pageRef.current;
    if (!placed || !page) return undefined;
    let watched: HTMLElement | null = null;
    const resized = typeof ResizeObserver === 'function' ? new ResizeObserver(() => measure()) : null;
    // WHICH PANE SCROLLS IS ASKED EACH TIME. A project's page scrolls in
    // another element under 768px than over it. Held from the first measure,
    // the one it no longer scrolls in was only as tall as the card: each
    // measure took the clearance off it, it shrank, and the card went down to
    // its floor and stayed there until the window was wide again.
    const pane = () => {
      const now = scrollerOf(page);
      if (now !== watched) {
        if (resized && watched) resized.unobserve(watched);
        watched = now;
        if (resized && now) resized.observe(now);
      }
      return now;
    };
    const measure = () => {
      // A hidden pane (the Communities screen keeps it mounted) has no top to
      // measure from: keep the last room, and measure again once it shows.
      if (!page.getClientRects().length) return;
      const scroller = pane();
      const wide = isDesktopWidth();
      const safe = safeRef.current ? safeRef.current.offsetHeight : 0;
      // Where the card's top would be with its pane scrolled to the top.
      const top = page.getBoundingClientRect().top + (scroller ? scroller.scrollTop : 0);
      let next = pageRoom(top, visibleBottom(page, scroller, safe), wide ? FOOT_CLEAR : PHONE_CLEAR);
      page.style.setProperty('--rf-room', `${next}px`);
      // A margin or padding the pane keeps under the card must fit too: what
      // still overflows is taken off the room, once.
      if (scroller) {
        const over = scroller.scrollHeight - scroller.clientHeight;
        if (over > 0 && over <= TRIM_MAX) {
          next = Math.max(ROOM_FLOOR, next - over);
          page.style.setProperty('--rf-room', `${next}px`);
        }
      }
      setRoom(next);
    };
    measure();
    // Again once what is above it has settled (a project's header and tabs
    // can land a frame later and move the card's top), and on every resize,
    // of the window or the pane (a keyboard, a banner).
    const frame = window.requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    // And when a hidden pane comes back into view.
    const seen = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) measure(); })
      : null;
    if (seen) seen.observe(page);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', measure);
      if (resized) resized.disconnect();
      if (seen) seen.disconnect();
    };
  }, [placed, loading, beside]);

  // The run comes up in the pane: the page fades in. Not over its own
  // placeholder, whose place it takes: the card would blink out first.
  const stoodIn = useRef(false);
  // The placeholder a link was opened on (window.PagePlaceholder,
  // ../../head.html) is this card's shape, so it goes as this is drawn.
  useLayoutEffect(() => {
    if ((window as any).PagePlaceholder?.drop?.('needs project-needs')) stoodIn.current = true;
  }, []);
  useLayoutEffect(() => {
    if (loading) { stoodIn.current = true; return; }
    if (!open || !pageRef.current) return;
    const over = stoodIn.current;
    stoodIn.current = false;
    if (over || reducedMotion()) return;
    pageRef.current.animate([{ opacity: 0 }, { opacity: 1 }], { duration: OPEN_MS, easing: EASE });
  }, [open, loading]);

  /* ── Swipe down: the next change, without a vote ── */
  // A downward drag on the page, never on the picture or a control, moves on
  // as Skip does before a vote and as Next does after one. Touch and pen
  // only: with a mouse people use the buttons. Nothing is preventDefaulted,
  // so native scrolling still works.
  const swipe = useRef<{ id: number; x: number; y: number; x0: number; y0: number } | null>(null);
  const swipeStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    const stage = stageRef.current;
    if (!item || !stage || stage.scrollTop > 0 || sheetOpen(sheet) || panelOpen(sheet) || desc || busy.current) return;
    const el = e.target as Element | null;
    if (el?.closest('[data-rf-picture], .rf-sheet, .rf-desc-wrap, button, a, input, textarea')) return;
    swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY };
  };
  const swipeMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = swipe.current;
    if (!s || s.id !== e.pointerId) return;
    s.x = e.clientX;
    s.y = e.clientY;
  };
  const swipeEnd = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const s = swipe.current;
    if (!s || s.id !== e.pointerId) return;
    swipe.current = null;
    if (cancelled || !item) return;
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;
    if (dy >= 72 && dy > 2 * Math.abs(dx)) {
      if (votes[item.key]) goNext(); else skip();
    }
  };

  /* ── Push: this change → the next ── */
  // #6919: `slide` says which way the page moves. Forward slides the next
  // change in from the far side; back slides the one behind in from the near
  // side.
  const goTo = (n: number) => {
    if (busy.current || !item) return;
    opened.current = null;
    dropPlace(where);
    const dir = slide.current;
    slide.current = 1;
    // Forward goes to the change it came back from before it looks for a new
    // one; Skip comes through here too, so the trail decides the target.
    if (dir === 1 && forward.index >= 0) n = forward.index;
    if (n < 0) { finishAll(); return; }
    busy.current = true;
    setSheet(votes[run[n].key] ? 'voted' : 'ask');
    setFrom({ index, view: views.current[item.key] || SHEET_VIEW, dir });
    // Moving forward leaves this change on the trail back; a back move left
    // it on the trail ahead, where goBack put it.
    if (dir === 1) {
      setBehind((cur) => [...cur, item.key]);
      if (forward.index >= 0) setAhead(forward.rest);
    }
    setIndex(n);
  };
  const goNext = () => goTo(next);
  // #6919: back to the change shown just before this one. A vote it already
  // has shows as the sheet opens on it; nothing is taken back.
  const goBack = () => {
    if (busy.current || !item || prev.index < 0) return;
    setAhead((cur) => [...cur, item.key]);
    setBehind(prev.rest);
    slide.current = -1;
    goTo(prev.index);
  };
  // MOVE ON FROM A CARD THEY ANSWERED ON ITS PAGE. A card that stops waiting
  // while it is read stays where it is; the one whose page they just came back
  // from has been dealt with, so the run goes on to the next.
  useEffect(() => {
    if (item && opened.current === item.key && gone[item.key]) goNext();
  }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps
  const skip = () => {
    if (!item) return;
    const now = { ...passed, [item.key]: true };
    setSkipped((cur) => ({ ...cur, [item.key]: true }));
    setSheet('ask');
    goTo(nextIndex(run, index, now));
  };

  useLayoutEffect(() => {
    if (!from) return;
    const stage = stageRef.current;
    const w = pageRef.current ? pageRef.current.getBoundingClientRect().width : 390;
    const settle = () => { setFrom(null); busy.current = false; };
    if (!stage || reducedMotion()) { settle(); return; }
    const arriving = stage.querySelector<HTMLElement>('[data-rf-arriving]');
    const gone = stage.querySelector<HTMLElement>('[data-rf-leaving]');
    const opts = { duration: PUSH_MS, easing: EASE };
    const sign = dirSign() * from.dir;
    const sliding = arriving?.animate([{ transform: `translateX(${sign * w}px)`, boxShadow: `${sign * -12}px 0 32px rgba(0,0,0,.4)` }, { transform: 'none', boxShadow: `${sign * -12}px 0 32px rgba(0,0,0,0)` }], opts);
    gone?.animate([{ transform: 'none', filter: 'none' }, { transform: `translateX(${sign * -0.3 * w}px)`, filter: 'brightness(0.55)' }], { ...opts, fill: 'forwards' });
    whenDone(sliding, settle, PUSH_MS);
  }, [from && from.index, index]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Out of Needs you by its own way back: the next visit starts at the top. */
  const leave = () => { dropPlace(where); onDone(); };

  /* ── A link on the card, followed ── */
  // The way back is this run (./run-place.ts), and a mention's page opens at
  // the message that named the person (group-chat.js revealInThread). On a
  // project's own page the places share one address, so the entry being left
  // is told this was its Needs you, as App.openAppTab tells it: opened by its
  // address, it named none, and Back drew the Workshop.
  const follow = (e: ReactMouseEvent) => {
    const link = (e.target as Element | null)?.closest?.('a[href]');
    if (!item || !link || link.getAttribute('target') || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    opened.current = item.key;
    keepPlace(where, { at: item.key, order: run.map((it) => it.key), skipped: Object.keys({ ...skipped, ...dismissed }) });
    if (slug) callAppView('_stampWorkshopTab', slug, 'needs');
    if (item.task?.reveal && item.app) {
      (window as unknown as { GroupChat?: { revealInThread?: (slug: string, id: number) => void } }).GroupChat?.revealInThread?.(item.app.slug, item.task.reveal);
    }
  };
  // Dismiss takes the mention out at once and goes on. If the server did not
  // take it, it waits again, and a line says so.
  const dismiss = () => {
    const thread = item?.task?.dismiss;
    if (!item || !thread || busy.current) return;
    const key = item.key;
    setDismissed((cur) => ({ ...cur, [key]: true }));
    goTo(nextIndex(run, index, { ...passed, [key]: true }));
    void postMentionDismiss(item.app.slug, thread).then((ok) => {
      if (ok) { onDismissed?.(); return; }
      setDismissed((cur) => { const copy = { ...cur }; delete copy[key]; return copy; });
      (window as unknown as { PlatformUI?: { toast?: (text: string) => void } }).PlatformUI?.toast?.(t('messages:ai.named.dismissFailed'));
    });
  };

  /* ── Votes ── */
  const vote = async (v: Vote, reason?: string): Promise<boolean> => {
    if (!item) return false;
    const key = item.key;
    const target = voteTarget(item);
    setVotes((cur) => ({ ...cur, [key]: v }));
    setSheet('voted');
    // #6101: the vote calls this when the refusal means the change is no
    // longer up for a vote, so the run drops it instead of asking again.
    let settled = false;
    // The line goes with either answer (a No's always leads with its
    // answer), as the change page's vote sends it: the reason the server
    // keeps beside the vote. None written is none sent.
    const opts = {
      reason: reason || null,
      onSettled: () => { settled = true; },
    };
    let ok = false;
    try {
      ok = (await callAppView('voteOn', target, v, opts)) === true;
    } catch { ok = false; }
    if (!ok) {
      setVotes((cur) => { const copy = { ...cur }; delete copy[key]; return copy; });
      setSheet('ask');
      if (settled) onSettled?.(target);
      return false;
    }
    onAnswered?.(target);
    return true;
  };
  const undo = async (): Promise<boolean> => {
    if (!item) return false;
    const key = item.key;
    const target = voteTarget(item);
    let ok = false;
    try {
      ok = (await callAppView('voteOn', target, null)) === true;
    } catch { ok = false; }
    if (!ok) return false;
    setVotes((cur) => { const copy = { ...cur }; delete copy[key]; return copy; });
    setSheet('ask');
    onRetracted?.(target);
    return true;
  };

  // Nothing left running behind the page.
  const stop = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    busy.current = false;
    setFrom(null);
    setSheet('ask');
  };
  // Done on the last change: the page comes down onto the end.
  const finishAll = () => { stop(); setDone(true); };
  // From the end: the skipped changes again, from the first one waiting.
  const again = () => {
    const first = run.findIndex((it) => !votes[it.key] && !dismissed[it.key] && !gone[it.key]);
    if (first < 0) return;
    setSkipped({});
    setIndex(first);
    setDone(false);
    setBehind([]);
    setAhead([]);
  };
  // A help sheet over the card, from its open details. The details stay
  // open under it, so closing the sheet comes back to them.
  const help = (to: SheetState) => { setSheet(to); };
  // The change in full, and back: folded, its middle scrolls back to the top.
  const toggleDesc = () => {
    setDesc((d) => {
      if (d && stageRef.current) stageRef.current.scrollTop = 0;
      return !d;
    });
  };

  // The page is drawn in the tab now, so going anywhere else (a tab, another
  // place, Back) unmounts the pane and the run with it. Nothing to take down
  // from here.

  // Escape closes what is open first (a help sheet, a Yes or No panel, the
  // change in full), then leaves the run.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const rest = item && votes[item.key] ? 'voted' : 'ask';
      if (sheetOpen(sheet) || panelOpen(sheet)) setSheet(rest);
      else if (desc) toggleDesc();
      else leave();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, desc, sheet, item, votes, onDone]); // eslint-disable-line react-hooks/exhaustive-deps
  // The change folds again when the run moves on.
  const itemKey = item ? item.key : '';
  useEffect(() => { setDesc(false); }, [itemKey]);

  const nextItem = onward >= 0 ? run[onward] : null;
  // Where a change that arrives is first drawn: the last picture's box, or a
  // guess from the window until there has been one.
  const seed: PictureBox = pictureBox.current || {
    w: Math.max(1, Math.min(COLUMN, typeof window !== 'undefined' ? window.innerWidth : 390) - 56),
    h: Math.max(PICTURE_MIN, (room || (typeof window !== 'undefined' ? window.innerHeight - 160 : 640)) - 300),
  };
  // The next change's stills are read ahead, so it lands at once.
  useEffect(() => { if (nextItem) readInks(nextItem.screens); }, [nextItem]);
  // How far the run is: the cards still waiting after this one (Next's
  // number), and where this one stands in it.
  const after = item ? run.filter((it) => it.key !== item.key && !passed[it.key]).length : 0;
  const position = item ? index + 1 : 0;
  // The card's back says where it goes: Home from Needs you, the project from
  // a project's own Needs you (its hub).
  const backName = t('communities:review.back.label', {
    place: header === 'project' && item && item.app ? item.app.name : t('core:tabs.home'),
  });

  /* ── Drawing ── */
  if (error) {
    return (
      <div role="alert" className="rf-feed-note px-4 py-8 text-center text-sm text-zinc-500 dark:text-zinc-400" data-needs-error="">
        <p>{t('communities:reel.error')}</p>
        <Button type="button" variant="neutral" size="sm" ink="neutral" className="mt-3" onClick={onRetry} data-needs-retry="">
          {t('core:common.tryAgain')}
        </Button>
      </div>
    );
  }
  if (loading) {
    const goesTo = header === 'project' && project ? t('communities:review.back.label', { place: project }) : backName;
    return (
      <div ref={anchorRef} className="rf-run rf-loading" data-review-flow="" aria-busy="true" aria-label={t('communities:reel.loading')}>
        {placeholder === 'card' ? <LoadingCard pageRef={pageRef} safeRef={safeRef} beside={beside} app={face} backName={goesTo} onBack={onDone} /> : null}
        {placeholder === 'empty' ? <ProjectNeedsEmpty slug={slug} project={project} anchorRef={anchorRef} loading /> : null}
      </div>
    );
  }
  const waiting = run.filter((it) => skipped[it.key] && !votes[it.key] && !dismissed[it.key] && !gone[it.key]);
  if (done || (list && !item && Object.keys(votes).length)) {
    // Everything here had your vote or was skipped: the end, where the run
    // was. Skipped changes still wait, so then it is not done: they show as
    // a small stack, with one way to look at them again.
    return (
      <div ref={anchorRef} className="rf-run rf-feed-done" data-review-flow="">
        {waiting.length ? (
          <div className="rf-end rf-end-alone" data-rf-end="" data-rf-end-waiting={waiting.length}>
            {/* A picture of the brand's, for a look that draws the end as a page of its own (app.css `.rf-end-art`); hidden elsewhere. */}
            <img className="rf-end-art" src="/brand/people.png" alt="" aria-hidden="true" />
            <span className="rf-end-stack" aria-hidden="true">
              {waiting.slice(0, 3).map((it, i, all) => (
                <span key={it.key} className="rf-end-tile" data-n={all.length > 1 ? i - (all.length - 1) / 2 : 0} style={{ background: it.ground }}><i /></span>
              ))}
            </span>
            <p className="rf-end-title">{t('communities:review.end.throughAll')}</p>
            <p className="rf-end-line rf-end-line-tight">{t('communities:review.end.waiting', { count: waiting.length })}</p>
            <button type="button" className="rf-end-btn rf-end-btn-go" onClick={again} data-rf-again="">{t('communities:review.end.again', { count: waiting.length })}</button>
            <button type="button" className="rf-end-back" onClick={onDone}>{doneLabel || t('communities:reel.done')}</button>
            {/* The ways on into the project, on its own Needs you under the look that draws them (./project-needs.tsx). */}
            <ProjectWaysIn slug={slug} project={project} />
          </div>
        ) : (
          <div className="rf-end rf-end-alone" data-rf-end="">
            {/* A picture of the brand's, for a look that draws the end as a page of its own (app.css `.rf-end-art`); hidden elsewhere. */}
            <img className="rf-end-art" src="/brand/people.png" alt="" aria-hidden="true" />
            <span className="rf-end-mark" aria-hidden="true">
<CheckIcon width={24} height={24} strokeWidth="2.2" />
            </span>
            <p className="rf-end-line">{t('communities:review.end.line')}</p>
            <button type="button" className="rf-end-btn" onClick={onDone}>{doneLabel || t('communities:reel.done')}</button>
            <ProjectWaysIn slug={slug} project={project} />
          </div>
        )}
        {capped ? <p className="rf-capped" data-needs-capped="">{t('communities:reel.capped', { count: run.length })}</p> : null}
      </div>
    );
  }
  if (!item) {
    // One look draws this as good news with the ways on under it (./project-needs.tsx); every other, this line.
    return (
      <ProjectNeedsEmpty slug={slug} project={project} anchorRef={anchorRef}>
        <p ref={anchorRef as never} className="rf-feed-note px-4 pt-3 text-sm text-zinc-500 dark:text-zinc-400" data-needs-empty="" data-review-flow="">{project ? t('communities:reel.emptyProject', { project }) : t('communities:reel.empty')}</p>
      </ProjectNeedsEmpty>
    );
  }

  const page = open ? (
    <div className="rf-page-wrap" data-rf-page="" data-rf-beside={beside ? '' : undefined} onClick={follow}>
      <div
        ref={pageRef}
        className="rf-page"
        role="region"
        aria-label={item.title}
        onPointerDown={swipeStart}
        onPointerMove={swipeMove}
        onPointerUp={(e) => swipeEnd(e, false)}
        onPointerCancel={(e) => swipeEnd(e, true)}
      >
        <div ref={safeRef} className="rf-safe-probe" aria-hidden="true" />
        {/* The top row: back out of Needs you, the project and where this change stands in the run, and ⌄. */}
        <div className="rf-top" data-rf-top="">
          {/* The page's way back (the chevron the shell's back disc draws): Home, or the project's hub. Its name says which. */}
          <CardBack label={backName} onBack={leave} />
          <p className="rf-top-where" data-rf-where="">
            {item.app ? (
              <span className="app-icon-tile rf-top-tile" data-icon={appIconKind(item.app as never)} aria-hidden="true">
                <AppIconContent app={item.app as never} />
              </span>
            ) : null}
            {/* Name text, not interface text: the project as its people named it. */}
            {item.app ? <span className="rf-top-name">{item.app.name}</span> : null}
            <span className="rf-top-pos" data-rf-pos={position}>
              <span aria-hidden="true">{'· '}</span>
              {t('communities:review.top.position', { n: position, total: run.length })}
            </span>
          </p>
          <button
            type="button"
            className="rf-round rf-bar-toggle"
            aria-expanded={desc}
            aria-controls="rf-about"
            aria-label={item.task ? (desc ? t('communities:review.task.hide') : t('communities:review.task.show')) : item.request
              ? (desc ? t('communities:review.desc.hideClosing') : t('communities:review.desc.showClosing'))
              : (desc ? t('communities:review.desc.hide') : t('communities:review.desc.show'))}
            onClick={toggleDesc}
            data-rf-desc-toggle=""
          >
            <ChevronDownIcon aria-hidden="true" width={18} height={18} strokeWidth="2.4" />
          </button>
        </div>
        {beside ? (
          // From 1280px what the change does is a card of its own beside it
          // (app.css `[data-rf-beside]`), with no ⌄ to open it. While a sheet is
          // up on the change it is dimmed too, and a tap puts the sheet away.
          <div className="rf-desc-wrap">
            <div className="rf-desc-dim" onClick={() => setSheet(votes[item.key] ? 'voted' : 'ask')} />
            <div className="rf-desc" id="rf-desc" data-rf-desc="">
              <p className="rf-desc-text">{wordsOf(item, t)}</p>
              {item.task?.about ? <p className="rf-desc-by">{t(item.task.about.id, item.task.about.values)}</p> : null}
              {item.author ? <p className="rf-desc-by">{t(item.request ? 'communities:review.desc.byClosing' : 'communities:review.desc.by', { name: item.author })}</p> : null}
              <div
                className="rf-desc-foot"
              >
                {item.task ? <a className="rf-desc-go" href={item.task.href}>{t(item.task.open)}</a> : item.app ? (
                  <a className="rf-desc-go" href={itemHref(item)}>{t(item.request ? 'communities:review.help.openRequest' : 'communities:review.more.open')}</a>
                ) : null}
              </div>
              {item.task && !item.task.talk ? null : (
                <nav className="rf-desc-help" aria-label={t('communities:review.help.label')} data-rf-desc-help="">
                  <HelpRow data-rf-help="askq" icon={SparklesIcon} label={t('communities:review.help.ask')} onClick={() => help('askq')} />
                  <HelpRow data-rf-help="talk" icon={ChatIcon} label={t('communities:review.help.talk')} onClick={() => help('talk')} />
                  {item.request || item.task ? null : <HelpRow data-rf-help="try" icon={PlayIcon} label={t('communities:review.help.try')} onClick={() => help('try')} />}
                  {item.task?.dismiss ? <HelpRow data-rf-dismiss="" icon={XIcon} label={t('messages:ai.named.dismiss')} title={t('messages:ai.named.dismissTitle')} opens={false} onClick={dismiss} /> : null}
                </nav>
              )}
            </div>
          </div>
        ) : null}
        <div ref={stageRef} className="rf-stage" data-open={desc ? '' : undefined}>
          {leaving && from ? (
            <div className="rf-stage-layer rf-stage-leaving" data-rf-leaving="" aria-hidden="true" inert>
              <ChangeBody item={leaving} seed={seed} arrive="still" still={from.view} about={!beside} />
            </div>
          ) : null}
          <div className={leaving ? 'rf-stage-layer rf-stage-arriving' : 'rf-stage-layer'} data-rf-arriving="">
            <ChangeBody
              key={item.key}
              item={item}
              seed={seed}
              arrive={from ? 'push' : 'enter'}
              about={!beside}
              open={desc && !beside}
              onToggle={toggleDesc}
              onHelp={help}
              onDismiss={dismiss}
              onView={(v) => { views.current[item.key] = v; }}
              onSize={(b) => { pictureBox.current = b; }}
            />
          </div>
        </div>
        <div className={sheetOpen(sheet) ? 'rf-scrim rf-scrim-on' : 'rf-scrim'} onClick={() => setSheet(votes[item.key] ? 'voted' : 'ask')} aria-hidden="true" />
        <VoteSheet
          item={item}
          vote={votes[item.key] || null}
          state={sheet}
          setState={setSheet}
          onVote={vote}
          onUndo={undo}
          onNext={goNext}
          hasNext={onward >= 0}
          maxHeight={Math.max(200, (room || (typeof window !== 'undefined' ? window.innerHeight * 0.82 : 640)) - 24)}
          left={after}
          onSkip={skip}
          onPrev={goBack}
          hasPrev={hasPrev}
        />
      </div>
    </div>
  ) : null;

  return (
    <>
      <div ref={anchorRef} className="rf-run" data-review-flow="" hidden={open} />
      {page}
    </>
  );
}

/** Pure: whether a read lib/live-reads.ts corrects is the Needs you feed's own. */
export function isNeedsFeedRead(url: URL): boolean {
  return url.pathname === '/api/workshop/needs-feed' && !url.searchParams.get('in');
}

/** Where a project's Needs you hands what it read. */
export interface ProjectFeedSink {
  /** A read landed: the feed's items for this project. */
  items(list: NeedsFeedItem[]): void;
  /** The first read failed. A later read that fails says nothing: the page keeps what it has. */
  failed(): void;
}

/**
 * A project's Needs you feed, read now and READ AGAIN WHEN A CHANGE'S STATE
 * MOVES, until the returned function is called.
 *
 * The page used to read once, as it opened. A change is listed only once its
 * vote is open (its checks passed on its head, it merges cleanly, its before
 * & after shots are taken, no update on its way), so a vote that opened a
 * minute later was on the project's count and not on the page until the
 * person left and came back. A change's state moving is a `work_state` push
 * (services/work-state.js), which app.js relays as WORK_CHANGED_EVENT with
 * the push as its detail: one about this project asks for the feed again, at
 * the Homeroom bot tab's pace (../ai/live.ts pacedReads: a burst is one read,
 * reads are seconds apart, none while the browser tab is hidden). So do the
 * gaps a push can fall into (lib/live-reads.ts: the socket reconnected, the
 * tab came back after a while).
 *
 * A later read is quiet: nothing is cleared before it lands, a failed one
 * leaves the page as it was, and an answer that a newer read overtook is
 * dropped.
 *
 * `beside` names the community's other apps (docs/plans/community-apps.md):
 * its Needs you is what every one of them asks, as its count is.
 */
export function watchProjectFeed(slug: string, sink: ProjectFeedSink, beside: readonly string[] = []): () => void {
  const slugs = [slug, ...beside];
  let live = true;
  let asked = 0;
  let landed = false;
  let demo = '';
  try { demo = new URLSearchParams(location.search).get('demo') === '1' ? '?demo=1' : ''; } catch { /* no query */ }
  const read = () => {
    const mine = ++asked;
    fetch(`/api/workshop/needs-feed${demo ? `${demo}&cards=1` : '?cards=1'}`, { cache: 'no-cache', credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data) => {
        if (!live || mine !== asked) return;
        landed = true;
        // A vote to close or reopen a request is titled from its data (lib/vote-title.ts).
        const all: NeedsFeedItem[] = Array.isArray(data?.items) ? withVoteTitles(data.items as NeedsFeedItem[]) : [];
        sink.items(all.filter((it) => it.app && slugs.includes(it.app.slug)));
      })
      .catch(() => { if (live && mine === asked && !landed) sink.failed(); });
  };
  read();
  const reads = pacedReads(read);
  const onPush = (event: Event) => {
    if (slugs.some((s) => pushIsFor((event as CustomEvent).detail, s))) reads.ask();
  };
  window.addEventListener(WORK_CHANGED_EVENT, onPush);
  document.addEventListener('visibilitychange', reads.seen);
  const unwatch = watch(reads.ask, { reads: isNeedsFeedRead });
  return () => {
    live = false;
    reads.stop();
    window.removeEventListener(WORK_CHANGED_EVENT, onPush);
    document.removeEventListener('visibilitychange', reads.seen);
    unwatch();
  };
}

/**
 * A project's own Needs you, drawn by the same flow: the cross-project feed
 * (GET /api/workshop/needs-feed) narrowed to this project, so the two never
 * draw a change differently. Read in an effect, as every island does, and
 * read again while it is up (watchProjectFeed), so a vote that opens is
 * listed without leaving the page: the run takes it in at its end (`grows`).
 * `project` is the project's name, for the line that says nothing waits here,
 * and `beside` the community's other apps, whose votes are in the run too.
 */
export function ProjectReviewFlow({ slug, onDone, project, beside = [] }: {
  slug: string;
  onDone: () => void;
  project?: string;
  beside?: readonly string[];
}) {
  const others = beside.join();
  const t = useMessages('communities');
  // What was read, with whose it is: another project's answer is never drawn
  // as this one's while its own first read is on its way.
  const [feed, setFeed] = useState<{ slug: string; items: NeedsFeedItem[] } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // Try again starts the watch over, so its read is a first read again: the
  // placeholder while it is on its way, and the failure said if it fails.
  const [attempt, setAttempt] = useState(0);
  const retry = () => { setFailed(null); setAttempt((n) => n + 1); };
  useEffect(() => watchProjectFeed(slug, {
    items: (list) => { setFeed({ slug, items: list }); setFailed(null); },
    failed: () => setFailed(slug),
  }, others ? others.split(',') : []), [slug, others, attempt]);
  // What to stand in while the first read is on its way, settled as the page
  // opens: the page that says nothing waits when the project's own page, read
  // just before, has nothing waiting on you and its community's other apps
  // are counted at none; anything else is a vote's card. The card names the
  // project, unless there are other apps, whose vote may be the first.
  const ahead = useMemo(() => {
    const known = communityScopeStore.get().info;
    const page = devWorkshopStore.get();
    const waiting = page.slug === slug && !page.loading ? (page.queue || []).length : known[slug]?.owedCount;
    const none = waiting === 0 && beside.every((s) => known[s]?.owedCount === 0);
    const here = known[slug];
    return {
      placeholder: (none ? 'empty' : 'card') as Placeholder,
      face: beside.length ? null : {
        slug,
        name: here?.name || project || slug,
        ...(here ? { icon_url: here.iconUrl || null, icon_emoji: here.iconEmoji || null } : null),
      },
    };
  }, [slug, others]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="rf-project" data-rf-project={slug}>
      <ReviewFlow
        key={slug}
        items={feed && feed.slug === slug ? feed.items : null}
        error={failed === slug}
        onRetry={retry}
        capped={false}
        onDone={onDone}
        doneLabel={t('communities:review.end.backToProject')}
        header="project"
        slug={slug}
        placeholder={ahead.placeholder}
        face={ahead.face}
        project={project}
        grows
      />
    </div>
  );
}
