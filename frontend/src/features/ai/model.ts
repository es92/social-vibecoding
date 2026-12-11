/**
 * The AI tab's main view (#6019 follow-up), its pure part: what each list
 * holds and what each row says. ./index.tsx draws it.
 *
 *   Needs you   what waits on you: the Needs you feed for the threads you
 *               are in (GET /api/workshop/needs-feed?in=threads), each with
 *               one pill for what you owe; then Homeroom bot's plans waiting
 *               for your Build it; then (24 Nov 2026, mobile 04) the threads
 *               somebody named you in with @ that you have not answered or
 *               dismissed, with Reply and Dismiss; then your private
 *               threads, with a lock on the tile.
 *   In progress yours being worked on, soonest first: the bot reading it, a
 *               change being made or fixed, merging, going live.
 *   Waiting     yours with nothing to do on the row: other people's votes, a
 *               free builder or slot, the clock. Each says which, and where
 *               a vote you owe would move it, says that too (30 Oct 2026:
 *               "Up next" read as yours to do next). #6160: In progress and
 *               Waiting are one card of their own on the page, work under
 *               way first, then what waits.
 *   Live        yours that went live this week.
 *
 * The last four are GET /api/ai/work's. Each row carries its request's (or
 * change's) stored work state, the one every screen draws (lib/work-state.ts,
 * services/work-state.js: 5 Nov 2026), so its words are the same stage words
 * the chat's drawer, the request's page and Homeroom bot's answers use.
 *
 * A row's words are phrases (an id and its values), translated where they
 * are drawn, so this module needs no i18n runtime and its tests read it bare.
 */

import { lineWords, normalizeWorkState, stageWords, standingOfPush, waitsForChoices, waitsForPlan, withoutClosedVote } from '../../lib/work-state';
import type { WorkState, WorkStatePush } from '../../lib/work-state';
import { dayKeyOf } from '../../lib/time-zone';
import { FAILING_LINES, NOT_STARTED, READY } from '../../lib/work-stages';
import { GOING_LIVE_WORD, IDLE_WORDS, RELEASE_FAILED_WORD, STALL_DAYS, cardOf } from '../dev-board/list/task-model';
import type { PicturePair, RowPicture, TaskFacts } from '../dev-board/list/task-model';

export interface AiApp {
  slug: string;
  name: string;
  icon_url?: string | null;
  icon_emoji?: string | null;
  /**
   * Where the project's code is hosted (services/ai-work.js): true on
   * GitHub, where a change's pull request number is GitHub's own and reads
   * "PR 12"; false on Homeroom's git host, where requests and changes share
   * one counter and both read "#12". Absent from an older server.
   */
  changesOnGithub?: boolean;
}

export interface AiPrivate {
  rootId: number;
  title: string;
  kind: string;
  app: AiApp | null;
  at: string | null;
  /** 1 Nov 2026: what a thread opened from a request's or a change's page is about; its row carries the number. */
  about?: { kind: 'request' | 'change'; number: number } | null;
  /**
   * #6153: where it went: a design thread stays listed once it is filed as
   * a request, or posted on one as its plan (absent from an older server).
   */
  /** #6159: `done` once finished; #6271: a done thread is Live this week's for a week. */
  state?: 'open' | 'filed' | 'posted' | 'dropped' | 'done';
  /** #6153: the number of the request it was filed as, or posted on. */
  resultRef?: number | null;
  /** #6271: the day it was marked done, for Live this week (absent from an older server). */
  doneAt?: string | null;
  /**
   * Filed (or posted) as a request that has since finished, or about a change
   * that is live or closed (13 Nov 2026): History's, not Needs you's.
   */
  resultDone?: boolean;
  /**
   * 14 Nov 2026: how many of its messages are new to the viewer. A thread
   * carries its own count now that no Main Chat counts them for it. Absent
   * from an older server, which reads as none.
   */
  unread?: number;
  /**
   * 4 Dec 2026: where its head stands, one line a change still going, as
   * the thread's head lists them (src/services/private-thread-changes.js
   * headsFor). Absent with nothing going, for an older thread past the ones
   * read, and from an older server: the row stays as it was.
   */
  head?: PrivateHeadLine[];
}

/** One change going in a private thread, as the list reads its head: where it stands, never its title. */
export interface PrivateHeadLine {
  kind: 'plan' | 'request' | 'draft';
  step: 'plan' | 'build' | 'vote' | 'live';
  turn: 'you' | 'planning' | 'building' | 'waiting' | 'line' | 'paused' | 'posted' | 'editing' | 'live';
  busy?: boolean;
  needed?: number;
  missing?: number;
  waitingOn?: string[];
  more?: number;
}

export interface AiThread {
  threadId: number;
  number: number | null;
  kind: string;
  title: string | null;
  app: AiApp | null;
  change: { id: number; number: number | null } | null;
  /**
   * 1 Dec 2026 (release stalls): a merged change of Homeroom itself that the
   * running build does not carry yet: its release (services/ai-work.js
   * markReleases). Its row says "Going live". Absent for anything else.
   */
  release?: { state: string; etaAt: string | null } | null;
  /** 1 Dec 2026 (release stalls): merged, and its release failed past its one retry, or stuck: Done, "Release failed". */
  releaseFailed?: boolean;
  /**
   * #6421: how many requests the thread holds (a change for several requests
   * gathers their threads into one). Absent from an older server, which reads
   * as one.
   */
  requests?: number;
  href: string;
  group: 'needs' | 'next' | 'waiting' | 'live';
  /** #7683: a version of the viewer's own change an update landed without
   * building. The task list puts it in Needs you, tagged "Not built yet". */
  unbuilt?: boolean;
  /**
   * Where it stands: its request's stored work state, or its change's
   * (lib/work-state.ts). #6271: a private thread marked done this week is
   * `closed`.
   */
  work: WorkState;
  /**
   * Your own change (not Homeroom bot's) waits on your fix: its checks
   * failed, its preview did not build, or it conflicts. Needs you, with Fix
   * it; its stage stays the change's own (absent from an older server).
   */
  fixYours?: boolean;
  /**
   * #6600: that change's fix, taken over by Homeroom bot, whose last attempt
   * failed: it stays in Needs you, saying so, with Ask again. Absent from an
   * older server.
   */
  botFixFailed?: boolean;
  at: string | null;
  /** 11 Dec 2026: when its thread last had a message (thread-reads.js lastActivityFor); absent from an older server. */
  lastAt?: string | null;
  /**
   * #6233: on a Live row, when the change merged and its id, so the tab can
   * tell whether the build it loaded contains it (the "reload to get it"
   * wording). Absent on an older server.
   */
  mergedAt?: string | null;
  changeId?: number | null;
  quietDays?: number;
  /** #6282: what was asked for, on an Updating or Update queued row (one line, 80 characters at most). */
  ask?: string | null;
  /** Up for a vote (a change's, or a decision's): how you voted, if you have. */
  myVote?: 'yes' | 'no' | null;
  /** Being made: by Homeroom bot, by you, or by someone else (a claim's line names who). */
  by?: 'bot' | 'you' | 'someone';
  /** Held for a slot: how many of Homeroom bot's changes holding one wait on your vote (upNext). */
  yourVotes?: number;
  /**
   * #6153: the private thread its request was filed from (a design thread's
   * New request), which the row opens: the design and its story are there.
   */
  rootId?: number | null;
  /**
   * #6262: how many messages in the thread are new to the viewer (another
   * person's or Homeroom bot's, since they last opened it). Above zero, its
   * row gets a blue dot and a bold title. Absent from an older server, which
   * reads as 0.
   */
  unread?: number;
  /**
   * 18 Nov 2026: it came into In progress or Waiting, or changed its list or
   * its stage there, while the page was up (movedSince). Its row is not
   * folded away. Set by the page, never by the server.
   */
  moved?: boolean;
  /**
   * 24 Nov 2026 (mobile 04): a thread you only wrote in or were named in,
   * not one you asked for, built or follow (services/ai-work.js shapeThread).
   * In progress draws it below your own. Absent from an older server.
   */
  tookPart?: boolean;
  /**
   * 1 Dec 2026 (one task list): its row's picture, a same-origin address:
   * its change's after still, else its request's own screenshot
   * (services/ai-work.js pictureOf): the still as its light and dark pair,
   * the screenshot as one address. Null or absent: none.
   */
  pic?: RowPicture | null;
  /**
   * 1 Dec 2026 (one task list): up for a vote, its yes votes this round and
   * how many it needs (null when the server has not fixed that yet), for its
   * "Up for a vote · 2/3" tag (services/ai-work.js). Absent: not known.
   */
  votes?: { yes: number; need: number | null } | null;
  /**
   * 1 Dec 2026 (rule 15): approved, and its project's main is having its
   * tests run again after a first failure, so its merge waits a few minutes
   * (services/main-watch.js `confirming`). Absent from an older server.
   */
  mergeHeld?: boolean;
  /** 1 Dec 2026: who made it, for its row's "who · when": a username, Homeroom bot, or you. */
  who?: string | null;
  whoBot?: boolean;
  whoYou?: boolean;
}

/**
 * 24 Nov 2026 (mobile 04): a thread somebody named you in with @ in the last
 * week, which you have not answered (written in after it) or dismissed, and
 * which has not finished (services/thread-mentions.js). One a thread: the
 * newest @ that stands.
 */
export interface AiNamed {
  threadId: number;
  number: number | null;
  kind: string;
  title: string | null;
  app: AiApp | null;
  change: { id: number; number: number | null } | null;
  /** The thread's page: its request's, its change's or its decision's. */
  href: string;
  /** When you were named. */
  at: string | null;
  /** Who named you, by username; null when it was Homeroom bot (`byBot`) or an account since removed. */
  by: string | null;
  byBot?: boolean;
  /** The message that named you, which Reply opens the thread at; null for an @ in a request's own text. */
  messageId: number | null;
  unread?: number;
  /** 11 Dec 2026: when its thread last had a message (thread-reads.js lastActivityFor). */
  lastAt?: string | null;
}

export interface AiWork {
  private: AiPrivate[];
  /** The bot's plans waiting for your Build it (absent from an older server). */
  needs?: AiThread[];
  next: AiThread[];
  waiting: AiThread[];
  live: AiThread[];
  /** 24 Nov 2026 (mobile 04): the threads somebody named you in (absent from an older server). */
  named?: AiNamed[];
}

/** One card of the Needs you feed, as much of it as a row needs. */
export interface NeedItem {
  kind: string;
  id: number;
  number?: number | null;
  title?: string | null;
  app?: AiApp | null;
  href?: string | null;
  /** A pick between competing changes: the request they compete for. */
  ballot?: { number?: number | null; title?: string | null } | null;
  /**
   * A change for a request: the request it closes (absent from an older
   * server). 1 Dec 2026: on the bot's question, the request it asks about,
   * whose own title its row carries (the title its page's head shows).
   */
  request?: { number?: number | null; title?: string | null } | null;
  /**
   * A group decision's facts (routes/workshop-overview.js decisionFacts): what
   * kind it is, and for a vote to close a request, the request's number.
   */
  decision?: { kind?: string | null; issueNumber?: number | null } | null;
  /** Who proposed it, by username: Homeroom bot's own changes hold its slots. */
  author?: string | null;
  /** 1 Dec 2026: a change's before & after shots, as the feed serializes them (shotsPicture reads its after still). */
  shots?: unknown;
  /**
   * B17: the change is on a project that is just this person's, so their
   * yes alone approves it (workshop-overview.js approvedAlone). Its row says
   * Approve, as its card and the project's own Needs you do; Vote elsewhere.
   */
  approve?: boolean;
  /**
   * #6389: a change the viewer made through a coding agent whose votes are
   * in but which waits on their fix (`checks` and/or `conflict`). Its row
   * says what it waits on instead of Vote.
   */
  waitingOn?: string[];
  /**
   * #6531: a conflicting change that only a yes can move. Its Vote row names
   * the conflict ("Homeroom resolves it once you approve"), so it does not
   * read as a plain vote.
   */
  conflictOnYes?: boolean;
  /** #6389: the coding tool the change was made in, such as `claude-code`. */
  agent?: string | null;
  /** #6262: the thread its page is, and how many messages in it are new. */
  threadId?: number | null;
  unread?: number;
  /** When it started needing the viewer: the day its row is grouped under. */
  at?: string | null;
  /** 11 Dec 2026: when its thread last had a message (thread-reads.js lastActivityFor). */
  lastAt?: string | null;
}

/** Homeroom bot's account: its changes up for a vote hold a project's build slots. */
const BOT_USERNAME = 'homeroom_bot';

/** Pure: whether a Needs you card is a vote on one of Homeroom bot's changes, which holds a build slot until decided. */
function holdsSlot(item: NeedItem): boolean {
  return item.kind === 'proposal' && String(item.author || '').toLowerCase() === BOT_USERNAME;
}

/** Pure: the projects where a request of yours waits for one of those slots. */
function heldProjects(work: AiWork | null): Set<string> {
  const held = new Set<string>();
  for (const t of work?.waiting || []) {
    if (t.work.line?.code === 'held_waiting' && t.app) held.add(t.app.slug);
  }
  return held;
}

/** Pure: the request or change number a Needs you card is about, as its page is addressed. */
function needNumber(item: NeedItem): number | null {
  if (item.kind === 'ballot') return item.ballot?.number || item.number || null;
  return item.number || null;
}

/**
 * Pure: the number a Needs you row shows. A change for a request goes by the
 * request's, as Homeroom bot names it in its threads and as the request's own rows
 * here do (30 Oct 2026: the tab said #6032 where the bot said #6038).
 */
function shownNumber(item: NeedItem): number | null {
  if (item.kind === 'proposal' && item.request?.number) return item.request.number;
  return needNumber(item);
}

export interface Phrase {
  id: string;
  values?: Record<string, string | number>;
  /** Values that are phrases themselves (a stage's words inside a row's line), translated first. */
  nested?: Record<string, Phrase>;
}

/** Who is in a thread, drawn on its tile: everyone in its community, only you inside one, or only you. */
export type Who = 'all' | 'me' | 'solo';

export interface WorkRow {
  key: string;
  title: string;
  app: AiApp | null;
  who: Who;
  sub: Phrase;
  /** What you owe, on the row's one pill. */
  pill: Phrase | null;
  /** The row's second line, where it is news (whyOf): a hand-back's reason, said by its stage. */
  why?: Phrase | null;
  /** Where the row goes: a page, or a private thread. */
  href: string | null;
  rootId: number | null;
  /**
   * #6262: the thread whose page the row opens, where it has one (a private
   * thread has none: it is known by `rootId`), and how many messages in it
   * are new. Above zero, the row draws a blue dot and a bold title.
   */
  threadId: number | null;
  unread: number;
  /**
   * When it first needed the viewer: the day its row is grouped under (6 Nov
   * 2026, Needs you and Waiting & in progress split each project's rows by
   * day). A private thread's last activity; absent from an older server.
   */
  at: string | null;
  /**
   * 11 Dec 2026: when its thread last had a message (the server's `lastAt`,
   * thread-reads.js lastActivityFor), where it has a thread; a private
   * thread's `at` already is its last activity. Show more folds early on
   * the later of the two (../dev-board/list/task-model.ts settledRow).
   */
  lastAt?: string | null;
  /**
   * 24 Nov 2026 (mobile 04): a thread somebody named you in: the message
   * Reply opens it at (null for an @ in a request's own text), and Dismiss.
   */
  named?: { messageId: number | null } | null;
  /**
   * 4 Dec 2026: a private thread's facts, read off its head (privateTask),
   * which place it by the one set of rules; absent, its key decides
   * (./lines.ts needTask).
   */
  task?: TaskFacts;
  /** 1 Dec 2026 (one task list): its picture (a change's after still, light and dark; a request's screenshot), or none. */
  pic?: RowPicture | null;
  /** 1 Dec 2026: who made it, for its row's "who · when"; absent when not known. */
  maker?: Maker | null;
  /**
   * Fix it on your own change whose checks failed: the change, whose page
   * opens with a ready message to Homeroom bot in its reply box (`?fix=<id>`,
   * ../dev-board/topic/failed-checks.ts).
   */
  fixChange?: number | null;
  /**
   * 1 Dec 2026 (one row, both lists): a row whose action is on a change (a
   * Vote on it, Fix it): that change's number and the requests it is for,
   * which its row names as the Workshop's does ("PR 7315 · for #7329",
   * ../dev-board/list/task-model.ts rowNumbers). Absent on any other row.
   */
  change?: { number: number | null; for: number[] } | null;
  /**
   * 2 Dec 2026 (request #7388): a vote to close a request names the request it
   * would close. Its row is tinted and says "Closes #{{number}}" in place of
   * "Up for a vote"; absent on every other row.
   */
  closes?: number | null;
}

/** 1 Dec 2026 (one task list): who made a row's thing: a person by username, Homeroom bot, or you. */
export interface Maker {
  name?: string | null;
  bot?: boolean;
  you?: boolean;
}

/** Pure: a thread's maker, as services/ai-work.js whoOf says it. */
export function makerOf(t: Pick<AiThread, 'who' | 'whoBot' | 'whoYou'>): Maker | null {
  if (t.whoBot) return { bot: true };
  if (t.whoYou) return { you: true };
  return t.who ? { name: t.who } : null;
}

const SHOT_URL = /^\/api\/apps\/[^/?#]+\/proposals\/-?\d+\/shots\/[0-9a-f]{32}(?:\?size=(?:thumb|screen))?$/;

/**
 * Pure (1 Dec 2026, one task list): a change's after still from its
 * verified before & after shots, as a Needs you card carries them
 * (routes/workshop-overview.js pictureFields): the first declared change's
 * after screen at its first screen size, light, in its small copy where the
 * run saved one. Null for anything else. AppView._briefPicture chooses the
 * same still for the Workshop's rows.
 */
export function shotsPicture(shots: unknown): PicturePair | null {
  if (!shots || typeof shots !== 'object') return null;
  const s = shots as { state?: unknown; claims?: unknown; artifacts?: unknown };
  if (s.state !== 'verified' || !Array.isArray(s.claims) || !Array.isArray(s.artifacts)) return null;
  for (const claim of s.claims as { id?: unknown; viewports?: unknown }[]) {
    if (!claim || typeof claim !== 'object') continue;
    const viewport = Array.isArray(claim.viewports) && claim.viewports[0] ? String(claim.viewports[0]) : 'desktop';
    // 1 Dec 2026: the same screen in each mode, its dark copy where the run took one.
    const still = (theme: 'light' | 'dark'): string | null => {
      const art = (s.artifacts as Record<string, unknown>[]).find((a) => !!a && a.storyId === claim.id && a.viewport === viewport
        && a.side === 'head' && a.variant === 'context' && a.media === 'png' && (a.theme || 'light') === theme
        && SHOT_URL.test(String(a.url || '')));
      if (!art) return null;
      const sizes = Array.isArray(art.sizes) ? art.sizes as { size?: unknown; url?: unknown }[] : [];
      const thumb = sizes.find((copy) => !!copy && copy.size === 'thumb' && SHOT_URL.test(String(copy.url || '')));
      return thumb ? String(thumb.url) : String(art.url);
    };
    const light = still('light');
    if (!light) continue;
    return { light, dark: still('dark') };
  }
  return null;
}

/** Homeroom bot's account, as a Needs you card names its author. */
const BOT_LOGIN = 'homeroom_bot';

/** Pure: a Needs you card's maker: its author, Homeroom bot by its account. */
export function cardMaker(author: string | null | undefined): Maker | null {
  if (!author) return null;
  return String(author).toLowerCase() === BOT_LOGIN ? { bot: true } : { name: String(author) };
}

/** Pure: rows under their project, once each, in the order the projects first come. */
export function byProject<T extends { app: AiApp | null }>(rows: T[]): { app: AiApp | null; items: T[] }[] {
  const groups: { app: AiApp | null; items: T[] }[] = [];
  const at = new Map<string, number>();
  for (const row of rows) {
    const key = row.app?.slug || '';
    if (!at.has(key)) { at.set(key, groups.length); groups.push({ app: row.app, items: [] }); }
    groups[at.get(key)!].items.push(row);
  }
  return groups;
}

/**
 * Pure (6 Nov 2026): the reader's own calendar day a row belongs to, as
 * `YYYY-MM-DD`, or '' when its moment is missing or unreadable. Needs you and
 * Waiting & in progress split each project's rows by it (./lists.tsx), so a
 * row joins the day it first needed the viewer, read in their own time zone.
 */
export function dayKey(at: string | null | undefined): string {
  const d = new Date(String(at || ''));
  if (!Number.isFinite(d.getTime())) return '';
  // #6479: the zone picked in Settings › Language, else the device's.
  return dayKeyOf(d);
}

/**
 * Pure (6 Nov 2026): rows by their day, the newest day first and each day's
 * rows in the order they came in, so a project's day headings are one run
 * each rather than Today, Yesterday, Today. A row with no day goes last.
 */
export function byDay<T extends { at?: string | null }>(rows: readonly T[]): T[] {
  return rows
    .map((row, i) => ({ row, i, key: dayKey(row.at) }))
    .sort((a, b) => {
      if (!a.key || !b.key) {
        if (a.key) return -1;
        if (b.key) return 1;
        return a.i - b.i;
      }
      return a.key === b.key ? a.i - b.i : (a.key < b.key ? 1 : -1);
    })
    .map(({ row }) => row);
}

/**
 * Pure (#6245): the order a list was drawn in, kept while the person is
 * using it. Rows still present keep their drawn place; rows that arrived
 * since follow in their incoming order; rows that left drop out at once.
 * So a live refresh never slides a row out from under the pointer or the
 * keyboard, and the list settles into its new order when they move away.
 */
export function holdOrder<T extends { key: string }>(rows: T[], drawn: readonly string[]): T[] {
  const seen = new Set(drawn);
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const kept = drawn.map((key) => byKey.get(key)).filter((row) => row !== undefined) as T[];
  return [...kept, ...rows.filter((row) => !seen.has(row.key))];
}

/**
 * Pure (#6245): a group's rows as it draws them. Folded, the row you are on
 * is lifted to just below the first few, so where you are is never hidden.
 * Opened, every row keeps its own place: pressing one past the fold no
 * longer slides it up under the pointer.
 *
 * #6262: a row with something new is never folded either. Show more is for
 * what you have already seen; hiding a new row behind it is what the dot was
 * meant to stop. That fits Needs you, where new means it wants you.
 *
 * #6408: Live this week calls it with `liftFresh` false. There, new only
 * means a change went live since the viewer last looked, which is most of the
 * list on a busy day, so it folds after its first few whatever is new.
 *
 * 18 Nov 2026: nor is a row that moved while the page was up (`moved`,
 * movedSince). PR 6792 was promoted with the tab open, went from In progress
 * to Waiting under three changes going live, and was folded behind Show more
 * until its checks failed: a change of yours that just moved read as gone.
 *
 * Mobile polish 05 (24 Nov 2026): nor is a row that is new since your last
 * visit (`isNew`, ./visit.ts), in the same bands.
 *
 * #7138: In progress folds new rows after its first few, and lifts only the
 * row you are on and one that moved (`liftFresh` `'moved'`). A new row is
 * still marked and counted, but it no longer grows the band above Show more.
 */
export function groupRows<T extends { lit?: boolean; fresh?: boolean; moved?: boolean; isNew?: boolean }>(items: T[], first: number, open: boolean, liftFresh: boolean | 'moved' = true): { items: T[]; shown: number; hidden: number } {
  const litAt = open ? -1 : items.findIndex((row) => row.lit);
  // Which rows past the first few must still be shown: the fresh ones, the
  // ones that just moved and the one you are on. They keep their order; the
  // rest folds away. In `'moved'` mode only a row that just moved is lifted.
  const lifted = new Set<number>();
  if (!open) {
    if (litAt >= first) lifted.add(litAt);
    if (liftFresh === 'moved') items.forEach((row, i) => { if (row.moved && i >= first) lifted.add(i); });
    else if (liftFresh) items.forEach((row, i) => { if ((row.fresh || row.moved || row.isNew) && i >= first) lifted.add(i); });
  }
  const rest = items.slice(first);
  const drawn = open
    ? items
    : [...items.slice(0, first), ...rest.filter((_, k) => lifted.has(first + k)), ...rest.filter((_, k) => !lifted.has(first + k))];
  const shown = open ? first : first + lifted.size;
  return { items: drawn, shown, hidden: Math.max(0, drawn.length - shown) };
}

/**
 * Pure (19 Nov 2026): a group's rows while its Show more is open, as the
 * standard list draws them. `kept` is the rows that were in sight when it
 * was opened (groupRows folded, by key, in their drawn order). They stay
 * where they were, and the rest open under them in their own order.
 *
 * Opening used to draw every row in its own place (groupRows open), so a
 * row lifted above the fold (the one you are on, a new one, one that just
 * moved) went back down into the folding part. That part opens from no
 * height and no opacity, so the row vanished, the list jumped up by its
 * height and it faded in again as the rest grew; shutting did the reverse.
 * #6245 still holds: a row pressed while the group is open is not in
 * `kept`, so it does not slide up under the pointer.
 */
export function openRows<T extends { key: string }>(items: T[], kept: readonly string[]): { items: T[]; shown: number; hidden: number } {
  const byKey = new Map(items.map((row) => [row.key, row]));
  const top = kept.map((key) => byKey.get(key)).filter((row): row is T => !!row);
  const inTop = new Set(top.map((row) => row.key));
  const rest = items.filter((row) => !inTop.has(row.key));
  return { items: [...top, ...rest], shown: top.length, hidden: rest.length };
}

/**
 * Pure (18 Nov 2026): where each thread of In progress and Waiting stands,
 * its list and its stage, by thread. A new line (a few minutes left) is not
 * a move.
 */
export function standingsOf(threads: readonly AiThread[]): Map<number, string> {
  return new Map(threads.map((t) => [t.threadId, `${t.group}:${t.work.stage}`]));
}

/**
 * Pure (18 Nov 2026): the threads, each marked `moved` when it was not there
 * when `seen` was taken (standingsOf) or stands elsewhere now. With nothing
 * seen yet (the page's first read) none has moved. Hands back the same
 * threads when none moved.
 */
export function movedSince(seen: ReadonlyMap<number, string> | null, threads: AiThread[]): AiThread[] {
  if (!seen) return threads;
  const now = standingsOf(threads);
  let any = false;
  const out = threads.map((t) => {
    if (seen.get(t.threadId) === now.get(t.threadId)) return t;
    any = true;
    return { ...t, moved: true };
  });
  return any ? out : threads;
}

// ── #6262: what is new in a thread ───────────────────────────────────────

/** Pure: rows with something new, for a heading's or the hero's count. */
export function freshCount(rows: { unread?: number }[]): number {
  return (rows || []).filter((row) => (Number(row.unread) || 0) > 0).length;
}

/** Pure: how many new rows each project has, by slug, for its chip. */
export function freshByProject(rows: { app: AiApp | null; unread?: number }[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows || []) {
    if (!row.app || (Number(row.unread) || 0) <= 0) continue;
    counts[row.app.slug] = (counts[row.app.slug] || 0) + 1;
  }
  return counts;
}

/** How many projects the filter shows as chips before its More (./lists.tsx). */
export const RAIL_PROJECTS = 3;

/** A project in any list, with how many of its rows each list holds: what the filter says about it. */
export interface ProjectTally {
  app: AiApp;
  needs: number;
  progress: number;
  waiting: number;
  live: number;
}

/**
 * Pure: the projects in any list, once each, the ones that need you most
 * first: by Needs you, then In progress, then Waiting, then name. The
 * filter's chips are the first few and its More lists them all (30 Oct 2026,
 * Evan: a chip a project, in the order they first came, was a rail nobody
 * could use with dozens of projects).
 */
export function rankProjects(rows: WorkRow[], progress: AiThread[], waiting: AiThread[], live: AiThread[]): ProjectTally[] {
  const at = new Map<string, ProjectTally>();
  const count = (app: AiApp | null, list: 'needs' | 'progress' | 'waiting' | 'live') => {
    if (!app) return;
    let tally = at.get(app.slug);
    if (!tally) { tally = { app, needs: 0, progress: 0, waiting: 0, live: 0 }; at.set(app.slug, tally); }
    tally[list] += 1;
  };
  rows.forEach((r) => count(r.app, 'needs'));
  progress.forEach((t) => count(t.app, 'progress'));
  waiting.forEach((t) => count(t.app, 'waiting'));
  live.forEach((t) => count(t.app, 'live'));
  const name = (p: ProjectTally) => p.app.name || p.app.slug;
  return [...at.values()].sort((a, b) => (b.needs - a.needs) || (b.progress - a.progress) || (b.waiting - a.waiting)
    || name(a).localeCompare(name(b)));
}

/**
 * Pure (5 Nov 2026): the ranking, then any project it does not name, once
 * each and in their order, needing nothing: History's projects, and one a
 * link picked (#workshop?project=…) that no list names yet. Their chips
 * come after the rest, under More; a picked one leads the rail (railProjects).
 */
export function withProjects(ranked: ProjectTally[], apps: readonly (AiApp | null | undefined)[]): ProjectTally[] {
  const out = [...ranked];
  const seen = new Set(ranked.map((p) => p.app.slug));
  for (const app of apps) {
    if (!app || !app.slug || seen.has(app.slug)) continue;
    seen.add(app.slug);
    out.push({ app, needs: 0, progress: 0, waiting: 0, live: 0 });
  }
  return out;
}

/**
 * Pure: the projects the rail shows as chips: any picked from More, then the
 * first few of the ranking. A pick from More comes first, beside All, so
 * what the lists are narrowed to is on screen even where a phone's rail
 * shows two chips; the first few keep their places, so a chip pressed there
 * does not move.
 */
export function railProjects(ranked: ProjectTally[], picked: string[]): AiApp[] {
  const past = ranked.slice(RAIL_PROJECTS).filter((p) => picked.includes(p.app.slug));
  return [...past, ...ranked.slice(0, RAIL_PROJECTS)].map((p) => p.app);
}

/**
 * 24 Nov 2026 (mobile 04): the pill of a thread somebody named you in. Its
 * verb, at the end of a row on the three bands, is Reply (./lines.ts VERBS).
 */
export const NAMED_PILL = 'messages:ai.pill.named';

const PILLS: Record<string, string> = {
  proposal: 'messages:ai.pill.vote',
  governance: 'messages:ai.pill.vote',
  ballot: 'messages:ai.pill.pick',
  question: 'messages:ai.pill.answer',
  bot_question: 'messages:ai.pill.answer',
};

/**
 * #6389: what a change the viewer made through a coding agent waits on once
 * its votes are in: its pill, its tooltip, and the phone's second line. The
 * pill says one reason (tests first); the tooltip and second line say both
 * when both are true, so the row still fits on a phone.
 */
function waitingRow(reasons: string[]) {
  const checks = reasons.includes('checks');
  const conflict = reasons.includes('conflict');
  if (checks) {
    return {
      pill: 'messages:ai.pill.testsFailing',
      sub: conflict ? 'messages:ai.row.waitsOnFixBoth' : 'messages:ai.row.waitsOnFixTests',
    };
  }
  return { pill: 'messages:ai.pill.conflicts', sub: 'messages:ai.row.waitsOnFixConflict' };
}

/**
 * Pure: which hand-back a Needs you row of the bot's is, by its standing: the
 * row's key and pill. A plan waits for Build it; a decision, for a person;
 * #6306: one already there only needs closing; a stopped build, for a
 * restart; #6284: failing checks it stopped fixing, for one more try. Only a
 * standing waiting for its requester has a why: one that is anything else
 * (being built, say) is never "Review plan", whatever an older read said.
 */
function needKind(work: WorkState): string {
  if (work.stage === 'stopped') return work.reason === 'fix_stopped' ? 'fix_stopped' : 'stopped';
  if (work.stage !== 'waiting_for_you') return 'needs';
  // 10 Dec 2026: a plan its requester said Build it to already waits for
  // their answers to its choices alone: Needs reply, never "Review plan".
  if (waitsForChoices(work)) return 'question';
  if (waitsForPlan(work)) return 'plan';
  if (work.why === 'already_works') return 'works';
  if (work.why === 'needs_detail') return 'detail';
  // T2.10 (19 Nov 2026): a person verdict says what it waits on, from the
  // cause the server stored (services/bot-stop-cause.js handBackOf): never
  // "Needs reply" to a requester whose decision it is not.
  if (work.why === 'decide' && work.cause && DECIDE_KINDS[work.cause]) return DECIDE_KINDS[work.cause];
  return 'decide';
}

// T2.10: each hand-back that is not its requester's own decision, by the
// pill its row wears: every hand-back cause the one decoder stores
// (services/bot-stop-cause.js HAND_BACKS) but `requester`, whose row is the
// plain decide. tests/work-stages-client.test.js holds the keys to it.
export const DECIDE_KINDS: Readonly<Record<string, string>> = {
  others: 'others_decide',
  operator_work: 'detail',
  destructive_db: 'detail',
  platform: 'move',
  other_project: 'move',
  wrong_project: 'close',
  close: 'close',
};

/**
 * The pill of each kind of Needs you row (needKind). Every why and every
 * reason of the one table (src/services/work-stages.json), and every
 * hand-back cause, lands on one of these kinds, which
 * tests/work-stages-client.test.js holds to; a row in any other stage
 * (none is listed under Needs you) wears the plain "Take a look".
 */
export const NEED_PILLS: Readonly<Record<string, string>> = {
  plan: 'messages:ai.pill.buildIt',
  // A plan's choices left to answer (needKind): its answer, as a question's is.
  question: 'messages:ai.pill.answer',
  decide: 'messages:ai.pill.decide',
  // T2.10: who decides it, a move offered, a close vote offered.
  others_decide: 'messages:ai.pill.othersDecide',
  move: 'messages:ai.pill.moveIt',
  close: 'messages:ai.pill.closeIt',
  works: 'messages:ai.pill.proposeClose',
  stopped: 'messages:ai.pill.tryAgain',
  fix_stopped: 'messages:ai.pill.letTryAgain',
  detail: 'messages:ai.pill.needsYou',
  fix_yours: 'messages:ai.pill.fixIt',
  bot_fix_failed: 'messages:ai.pill.askAgain',
};

/**
 * Pure: the page a Needs you card is decided on. A change built for a
 * request has no page of its own (one page per thread): its address lands on
 * the request's page, so a Vote row links there too, and the row it lights is
 * that page's (3 Nov 2026, #6227: the numbers can differ, so matching the
 * change's own route never lit it).
 */
export function needHref(item: NeedItem): string | null {
  if (item.href) return item.href;
  const slug = item.app?.slug;
  if (!slug) return null;
  const app = encodeURIComponent(slug);
  if (item.kind === 'governance') {
    // 6 Nov 2026 (#6439): a vote to close a request is decided on the
    // request's page, where it already draws, not on the old governance
    // page. Every other decision keeps its own page.
    const closing = item.decision && item.decision.kind === 'close_issue'
      ? Number(item.decision.issueNumber) : 0;
    if (closing > 0) return `#app/${app}/dev/issues/${closing}`;
    return `#app/${app}/dev/governance/${Number(item.id)}`;
  }
  const closes = item.kind === 'proposal' ? Number(item.request?.number) : 0;
  if (closes > 0) return `#app/${app}/dev/issues/${closes}`;
  const number = needNumber(item);
  if (number) {
    // A ballot is decided on its request's page, where its changes are.
    return item.kind === 'proposal'
      ? `#app/${app}/dev/changes/${number}`
      : `#app/${app}/dev/issues/${number}`;
  }
  return `#app/${app}/workshop`;
}

function where(app: AiApp | null, number: number | null | undefined): Record<string, string | number> {
  return { project: app?.name || app?.slug || '', number: number || '' };
}

/** Pure: a row's project and number, or its project alone when it has none (a decision). */
function whereLine(app: AiApp | null, number: number | null | undefined): Phrase {
  return number
    ? { id: 'messages:ai.row.where', values: where(app, number) }
    : { id: 'messages:ai.row.project', values: where(app, null) };
}

/**
 * Pure: a request's key, `slug#number`, and a change's, `slug#change:number`.
 * 18 Nov 2026: on a project still on GitHub a change's number is GitHub's
 * and a request's is Homeroom's, two counters that meet. With one key for
 * both, PR 6792 read as request #6792: while its author owed a vote on the
 * change built for #6792, PR 6792 was on none of these lists.
 */
const requestKey = (slug: string, number: number) => `${slug}#${Number(number)}`;
const changeKey = (slug: string, number: number) => `${slug}#change:${Number(number)}`;

/** Pure: the request a Needs you card is about: a vote on its change, a pick between its changes, the bot's question. */
function needRequest(item: NeedItem): number | null {
  if (item.kind === 'ballot') return item.ballot?.number || null;
  if (item.kind === 'proposal') return item.request?.number || null;
  if (item.kind === 'question') return item.number || null;
  return null;
}

/** Pure: the change a Needs you card is about, by its number (a ballot's is its first change's). */
function needChange(item: NeedItem): number | null {
  return item.kind === 'proposal' || item.kind === 'ballot' ? item.number || null : null;
}

/** Pure: what the feed's cards are about, by request and by change, so a thread already owed there is not listed twice. */
export function owedKeys(needs: NeedItem[] | null): Set<string> {
  const owed = new Set<string>();
  for (const item of needs || []) {
    if (!item.app) continue;
    const request = needRequest(item);
    const change = needChange(item);
    if (request) owed.add(requestKey(item.app.slug, request));
    if (change) owed.add(changeKey(item.app.slug, change));
  }
  return owed;
}

/** What a thread is keyed by against the feed: an In progress row's, or an @ row's (AiNamed). */
type Keyed = Pick<AiThread, 'app' | 'kind' | 'number' | 'change'>;

/** Pure: the request a thread's row is numbered by, or null for a change's own thread, which is numbered by its change. */
function threadRequest(t: Keyed): number | null {
  return t.kind === 'change' ? null : t.number || null;
}

/** Pure: whether a thread is one the feed already lists, by its request's number or its change's. */
function isOwed(owed: Set<string>, t: Keyed): boolean {
  if (!t.app) return false;
  const request = threadRequest(t);
  const change = t.change?.number || (t.kind === 'change' ? t.number : null);
  return (!!request && owed.has(requestKey(t.app.slug, request)))
    || (!!change && owed.has(changeKey(t.app.slug, change)));
}

/**
 * Pure (#6153): the request a private thread was filed as, or posted its
 * plan on, on a project, as `slug#number`; null for any other thread.
 */
export function filedKey(p: AiPrivate): string | null {
  if ((p.state !== 'filed' && p.state !== 'posted') || !p.app || !(Number(p.resultRef) > 0)) return null;
  return requestKey(p.app.slug, Number(p.resultRef));
}

/**
 * Pure (#6153): each request's private thread, by `slug#number`: the newest
 * thread filed as it or posted on it (the list comes newest first).
 */
function filedThreads(work: AiWork | null): Map<string, number> {
  const filed = new Map<string, number>();
  for (const p of work?.private || []) {
    if (p.state === 'done') continue;
    const key = filedKey(p);
    if (key && !filed.has(key)) filed.set(key, p.rootId);
  }
  return filed;
}

/** Pure (#6153): a request's row, carrying the private thread it was filed from, which it opens. */
function withThread(filed: Map<string, number>, t: AiThread): AiThread {
  const request = threadRequest(t);
  const rootId = t.app && request ? filed.get(requestKey(t.app.slug, request)) : undefined;
  return rootId ? { ...t, rootId } : t;
}

/** Pure (#6153): every request with a row in any list, as `slug#number` (a change's own row is no request's). */
function listedKeys(needs: NeedItem[] | null, work: AiWork | null): Set<string> {
  const listed = owedKeys(needs);
  for (const t of [...(work?.needs || []), ...(work?.next || []), ...(work?.waiting || []), ...(work?.live || [])]) {
    const request = threadRequest(t);
    if (t.app && request) listed.add(requestKey(t.app.slug, request));
  }
  return listed;
}

/**
 * Pure (24 Nov 2026, mobile 04): the threads somebody named you in that get
 * a Needs you row of their own. One row a thread: a thread that already has
 * one (a vote it owes you, the bot's question, a plan waiting for Build it, a
 * fix of yours) keeps that row, which opens the same thread.
 */
export function namedRows(needs: NeedItem[] | null, work: AiWork | null): AiNamed[] {
  const owed = owedKeys(needs);
  const taken = new Set<number>();
  for (const item of needs || []) if (Number(item.threadId) > 0) taken.add(Number(item.threadId));
  for (const t of work?.needs || []) if (!isOwed(owed, t)) taken.add(t.threadId);
  // 1 Dec 2026: a thread its own facts put in Needs you anyway (your change
  // whose tests failed, with no turn running on it) keeps its own row
  // there: an @ row with Dismiss beside it would only hand the row back to
  // Needs you when dismissed, so it is not offered.
  for (const t of [...(work?.next || []), ...(work?.waiting || [])]) if (cardOf(threadTask(t)) === 'needs') taken.add(t.threadId);
  return (work?.named || []).filter((n) => !taken.has(n.threadId) && !isOwed(owed, n));
}

/** Pure (mobile 04): the threads Needs you holds for an @, by id, which no other list draws while it stands. */
function namedThreads(needs: NeedItem[] | null, work: AiWork | null): Set<number> {
  return new Set(namedRows(needs, work).map((n) => n.threadId));
}

/**
 * Pure (mobile 04): the lists less the @ rows dismissed on this page (by
 * thread, with the moment of the @ that was dismissed), so a row leaves at
 * once and a read already on its way cannot bring it back. A newer @ in the
 * same thread is not dismissed. Hands back the same lists when nothing is.
 */
export function withoutDismissed(work: AiWork | null, dismissed: ReadonlyMap<number, string | null>): AiWork | null {
  if (!work?.named?.length || !dismissed.size) return work;
  const kept = work.named.filter((n) => {
    if (!dismissed.has(n.threadId)) return true;
    const at = new Date(String(dismissed.get(n.threadId) || '')).getTime();
    const now = new Date(String(n.at || '')).getTime();
    return Number.isFinite(at) && Number.isFinite(now) && now > at;
  });
  return kept.length === work.named.length ? work : { ...work, named: kept };
}

/** Pure (mobile 04): who named you, as a row's words take it: a username, Homeroom bot, or somebody. */
function namedWho(n: AiNamed): { values: Record<string, string>; nested?: Record<string, Phrase> } {
  if (n.byBot) return { values: {}, nested: { who: { id: 'messages:ai.named.bot' } } };
  if (n.by) return { values: { who: n.by } };
  return { values: {}, nested: { who: { id: 'messages:ai.named.somebody' } } };
}

/**
 * Pure: Needs you, in order: the feed's cards, the bot's plans waiting for
 * Build it, then the threads somebody named you in (mobile 04), then your
 * private threads. #6680 (15 Nov 2026): a design thread
 * filed as a request, or posted as its plan, keeps its own "Only you" row
 * even when that request also has a row in a list (a vote in Needs you, In
 * progress, Waiting, Live this week). The two are separate things: the
 * thread is where the design is worked on, the request is what the group
 * decides. A request's row may still open the thread (inProgress, upNext,
 * liveThisWeek), but never stands in for the thread's own row. A thread
 * marked done, or whose request has finished (`resultDone`), is left out.
 */
export function needsYou(needs: NeedItem[] | null, work: AiWork | null): WorkRow[] {
  const rows: WorkRow[] = [];
  const owed = owedKeys(needs);
  const held = heldProjects(work);
  for (const item of needs || []) {
    const app = item.app || null;
    // #6389: your own change made through a coding agent, its votes in and
    // its fix still owed. It keeps its row because you are the one to act,
    // and says what it waits on in place of Vote.
    const waiting = item.waitingOn && item.waitingOn.length ? waitingRow(item.waitingOn) : null;
    // #6531: a conflicting change only a yes can move says so on its Vote row.
    const conflicted = item.kind === 'proposal' && item.conflictOnYes === true;
    // 2 Dec 2026 (request #7388): a vote to close a request, and which one.
    const closing = item.kind === 'governance' && item.decision?.kind === 'close_issue'
      ? Number(item.decision.issueNumber) : 0;
    rows.push({
      key: `need:${item.kind}:${item.id}`,
      // 1 Dec 2026: a row is called what its thread's page calls it in its
      // head: the bot's question by its request's own title (the question
      // is its page's last message, not its name).
      title: (item.kind === 'ballot' && item.ballot?.title)
        || (item.kind === 'question' && item.request?.title)
        || item.title || '',
      app,
      who: 'all',
      // A vote on a change of Homeroom bot's, where a request of yours waits
      // for one of its slots: deciding it lets that request be built.
      sub: conflicted
        ? { id: 'messages:ai.row.voteConflict', values: where(app, shownNumber(item)) }
        : waiting
          ? { id: waiting.sub, values: where(app, shownNumber(item)) }
          : app && held.has(app.slug) && holdsSlot(item)
            ? { id: 'messages:ai.row.voteFreesSlot', values: where(app, shownNumber(item)) }
            : whereLine(app, shownNumber(item)),
      // A phone shows it under the title where nothing hovers.
      ...(conflicted ? { why: { id: 'messages:ai.why.voteConflict' } } : {}),
      pill: waiting
        ? { id: waiting.pill }
        : item.kind === 'proposal' && item.approve === true
          ? { id: 'messages:ai.pill.approve' }
          : { id: PILLS[item.kind] || 'messages:ai.pill.needsYou' },
      href: needHref(item),
      rootId: null,
      // #6262: a feed item's thread, and what is new in it.
      threadId: item.threadId ?? null,
      unread: Math.max(0, Number(item.unread) || 0),
      at: item.at || null,
      lastAt: item.lastAt || null,
      pic: item.kind === 'proposal' ? shotsPicture(item.shots) : null,
      maker: item.kind === 'proposal' || item.kind === 'ballot' ? cardMaker(item.author) : null,
      // A vote on a change: its number, and the request it is for.
      ...(item.kind === 'proposal' && Number(item.number) > 0
        ? { change: { number: Number(item.number), for: Number(item.request?.number) > 0 ? [Number(item.request!.number)] : [] } }
        : {}),
      ...(closing > 0 ? { closes: closing } : {}),
    });
  }
  for (const t of work?.needs || []) {
    if (isOwed(owed, t)) continue;
    const kind = t.botFixFailed ? 'bot_fix_failed' : t.fixYours ? 'fix_yours' : needKind(t.work);
    rows.push({
      key: `${kind}:${t.threadId}`,
      title: t.title || '',
      app: t.app,
      who: 'all',
      // Homeroom bot handed it back (a plan, a decision, already there, more
      // detail), or stopped: nothing moves until a person does, so it is
      // Needs you's, and says so in its stage's words.
      // Your own change waiting on your fix says so, in the change's words
      // ("PR 12" on GitHub). #6600: once Homeroom bot's own try failed, it
      // says that instead.
      sub: t.botFixFailed
        ? { id: prWord('messages:ai.row.botCouldntFix', changeOnGithub(t)), values: where(t.app, t.number) }
        : t.fixYours
          ? { id: prWord('messages:ai.row.fixYours', changeOnGithub(t)), values: where(t.app, t.number) }
          : stageLine(t),
      pill: { id: NEED_PILLS[kind] || 'messages:ai.pill.needsYou' },
      // A phone shows it under the title, where nothing hovers: its second
      // line where it has one (the bot's own reason), else its stage.
      why: t.botFixFailed
        ? { id: 'messages:ai.why.botCouldntFix' }
        : t.fixYours
          ? { id: 'messages:ai.why.fixYours' }
          : lineWords(t.work) || stageWords(t.work, { yours: true }),
      href: t.href,
      rootId: null,
      threadId: t.threadId,
      unread: Math.max(0, Number(t.unread) || 0),
      at: t.at,
      lastAt: t.lastAt ?? null,
      pic: t.pic ?? null,
      maker: makerOf(t),
      ...(kind === 'fix_yours' && Number(t.change?.id) > 0 ? { fixChange: Number(t.change!.id) } : {}),
      // Fix it on a change: its number, and the request its thread is for.
      ...((kind === 'fix_yours' || kind === 'bot_fix_failed') && Number(t.change?.number) > 0
        ? { change: { number: Number(t.change!.number), for: t.kind !== 'change' && Number(t.number) > 0 ? [Number(t.number)] : [] } }
        : {}),
    });
  }
  // 24 Nov 2026 (mobile 04): somebody named you with @ and you have not
  // answered or dismissed it. A courtesy rather than a decision, so the one
  // Needs you row that can be waved off (Dismiss); Reply opens the thread at
  // the message that named you. "Sam named you · Homeroom · #6994".
  for (const n of namedRows(needs, work)) {
    const who = namedWho(n);
    const onGithub = n.kind === 'change' && !!n.app?.changesOnGithub;
    const project = n.app?.name || n.app?.slug || '';
    rows.push({
      key: `named:${n.threadId}`,
      title: n.title || '',
      app: n.app,
      who: 'all',
      sub: n.number
        ? { id: onGithub ? 'messages:ai.row.namedPr' : 'messages:ai.row.named', values: { ...who.values, project, number: n.number }, ...(who.nested ? { nested: who.nested } : {}) }
        : { id: 'messages:ai.row.namedBare', values: { ...who.values, project }, ...(who.nested ? { nested: who.nested } : {}) },
      pill: { id: NAMED_PILL },
      // A phone shows who named you under the title.
      why: { id: 'messages:ai.why.named', values: who.values, ...(who.nested ? { nested: who.nested } : {}) },
      href: n.href,
      rootId: null,
      threadId: n.threadId,
      unread: Math.max(0, Number(n.unread) || 0),
      at: n.at,
      lastAt: n.lastAt ?? null,
      named: { messageId: n.messageId ?? null },
    });
  }
  for (const p of work?.private || []) {
    // #6159: a done thread is the only one left out (the server leaves it out too).
    if (p.state === 'done') continue;
    // 5 Nov 2026: and one filed as a request that has finished: History's.
    // 13 Nov 2026: as is one about a change that is live or closed, which
    // was listed here and, as the change, under Live this week.
    if (p.resultDone) continue;
    // 1 Nov 2026: a thread about a request or a change is drawn by it, its
    // number before its title as a request's row is ("#18 Dark mode").
    const about = p.about && p.about.number > 0 && p.app ? p.about : null;
    // #6250: a filed, posted or put-away thread stays listed and says where
    // it went. #6680: it keeps that row beside its request's own, never
    // folded behind it.
    const project = p.app ? p.app.name || p.app.slug : '';
    const went: Phrase | null = !p.app
      ? null
      : p.state === 'filed' && p.resultRef
        ? { id: 'messages:ai.row.privateFiled', values: { project, number: p.resultRef } }
        : p.state === 'posted' && p.resultRef
          ? { id: 'messages:ai.row.privatePosted', values: { project, number: p.resultRef } }
          : p.state === 'dropped'
            ? { id: 'messages:ai.row.privatePutAway', values: { project } }
            : null;
    const task = privateTask(p.head);
    rows.push({
      key: `private:${p.rootId}`,
      title: p.title,
      app: p.app,
      who: p.app ? 'me' : 'solo',
      sub: about
        ? {
          id: about.kind === 'change'
            ? (p.app?.changesOnGithub ? 'messages:ai.row.privateAboutChangePr' : 'messages:ai.row.privateAboutChange')
            : 'messages:ai.row.privateAbout',
          values: { project: p.app!.name || p.app!.slug, number: about.number },
        }
        : went || (p.app
          ? { id: 'messages:ai.row.privateDraft', values: { project } }
          : { id: 'messages:ai.row.privateIdea' }),
      pill: null,
      href: null,
      rootId: p.rootId,
      // 4 Dec 2026: where its head stands places it (privateTask): under
      // way, it is In progress's, though it is listed here.
      ...(task ? { task } : {}),
      // A private thread is not a `threads` row; its new mark is its own
      // (14 Nov 2026: no Main Chat counts it).
      threadId: null,
      unread: Math.max(0, Number(p.unread) || 0),
      at: p.at || null,
    });
  }
  return rows;
}

/** Pure: how many rows of Needs you ask something of you (a pill): the heading's and the hero's count. */
export function owedCount(rows: WorkRow[]): number {
  return rows.filter((row) => row.pill).length;
}

/** The phone's second line for a Needs you row, by the reason its tooltip gives. */
const WHY: Record<string, string> = {
  'messages:ai.row.voteFreesSlot': 'messages:ai.why.voteFreesSlot',
  // #6389: the phone's second line for a change waiting on its author's fix.
  'messages:ai.row.waitsOnFixTests': 'messages:ai.why.fixTests',
  'messages:ai.row.waitsOnFixConflict': 'messages:ai.why.fixConflict',
  'messages:ai.row.waitsOnFixBoth': 'messages:ai.why.fixBoth',
};

/**
 * Pure: a Needs you row's reason, where it is news: a phone shows it under
 * the title, where nothing hovers to show the tooltip. A plain vote or a
 * plan says nothing more than its pill does, so it has none.
 */
export function whyOf(row: WorkRow): Phrase | null {
  // A hand-back of the bot's says its stage's second line (#6306: an
  // already-done row's reason is the bot's own sentence).
  if (row.why) return row.why;
  const id = WHY[row.sub.id];
  return id ? { id } : null;
}

/** Pure: the same for an In progress or Waiting row: a slot your votes can free. */
export function threadWhy(t: AiThread): Phrase | null {
  if (t.work.line?.code === 'held_waiting' && t.yourVotes) return { id: 'messages:ai.why.heldYours', values: { count: t.yourVotes } };
  if (t.myVote === 'yes') return { id: 'messages:ai.why.votedYes' };
  if (t.myVote === 'no') return { id: 'messages:ai.why.votedNo' };
  // #6282: what was asked for, on an update on its way.
  if (t.ask) return { id: 'messages:ai.why.asked', values: { ask: t.ask } };
  if (t.quietDays) return { id: 'messages:ai.why.quiet', values: { count: t.quietDays } };
  if (t.by === 'bot' && t.work.stage === 'building' && !t.work.line) return { id: 'messages:ai.why.botBuilding' };
  if (t.by === 'you' && t.work.stage === 'building' && !t.work.line) return { id: 'messages:ai.why.youBuilding' };
  return lineWords(t.work);
}

/**
 * Pure: In progress, less any thread the feed already lists. #6153: a
 * request filed from a private thread of yours carries that thread
 * (`rootId`), which its row opens.
 */
export function inProgress(needs: NeedItem[] | null, work: AiWork | null): AiThread[] {
  const owed = owedKeys(needs);
  const filed = filedThreads(work);
  // Mobile 04: a thread Needs you holds for an @ is there alone until you
  // answer or dismiss it; then it is back here.
  const named = namedThreads(needs, work);
  return (work?.next || []).filter((t) => !isOwed(owed, t) && !named.has(t.threadId)).map((t) => withThread(filed, t));
}

/**
 * Pure: Waiting, less any thread the feed already lists. A request held for
 * one of Homeroom bot's slots counts the bot's changes on its project that
 * wait on your vote: those votes are what frees one. #6153: and a request
 * filed from a private thread carries it, as In progress does.
 */
export function upNext(needs: NeedItem[] | null, work: AiWork | null): AiThread[] {
  const owed = owedKeys(needs);
  const filed = filedThreads(work);
  const named = namedThreads(needs, work);
  return (work?.waiting || []).filter((t) => !isOwed(owed, t) && !named.has(t.threadId)).map((t) => {
    const row = withThread(filed, t);
    if (row.work.line?.code !== 'held_waiting' || !row.app) return row;
    const yourVotes = (needs || []).filter((item) => item.app?.slug === row.app!.slug && holdsSlot(item)).length;
    return yourVotes ? { ...row, yourVotes } : row;
  });
}

/**
 * Pure (11 Nov 2026): the lists with a `work_state` push applied where they
 * hold its item, so a row says where it stands now rather than after the
 * next read. Its request's row (or its change's own, for a change with no
 * request) takes the standing the push carries; a row of Needs you that no
 * longer asks its requester anything (a plan OK'd and now being built) leaves
 * Needs you; and a Vote card of the feed whose change the push says is not
 * open for votes (merged, merging, held, closed) leaves at once. Which list a
 * row belongs in is the server's to say: the read that follows the push puts
 * it there. Hands back the same lists when nothing matched.
 */
export function applyWorkState(
  work: AiWork | null,
  needs: NeedItem[] | null,
  push: WorkStatePush,
): { work: AiWork | null; needs: NeedItem[] | null } {
  const standing = standingOfPush(push);
  const state = normalizeWorkState(push.state);
  if (!standing || !state) return { work, needs };
  const { kind, issueNumber, sessionId } = standing;
  const slug = push.appSlug || null;
  const holds = (t: AiThread) => !!slug && t.app?.slug === slug && (kind === 'change'
    ? t.kind === 'change' && !!sessionId && t.change?.id === sessionId
    : t.kind !== 'change' && t.kind !== 'decision' && !!issueNumber && t.number === issueNumber);
  let moved = false;
  const take = (list: AiThread[] | undefined, group: AiThread['group']) => {
    if (!list) return list;
    let changed = false;
    const out: AiThread[] = [];
    for (const t of list) {
      if (!holds(t)) { out.push(t); continue; }
      changed = true;
      // Needs you is what asks the person something: a row that asks
      // nothing any more waits for the read to say where it went.
      if (group === 'needs' && !t.fixYours && state.stage !== 'waiting_for_you' && state.stage !== 'stopped') continue;
      out.push({ ...t, work: state });
    }
    if (changed) moved = true;
    return changed ? out : list;
  };
  const nextWork = work ? {
    ...work,
    needs: take(work.needs, 'needs'),
    next: take(work.next, 'next') || [],
    waiting: take(work.waiting, 'waiting') || [],
    live: take(work.live, 'live') || [],
  } : work;
  return { work: moved ? nextWork : work, needs: withoutClosedVote(needs, push) };
}

/** How long a done private thread stays under Live this week. */
const CLOSED_DAYS = 7;

/**
 * Pure: Live this week; #6153: a request filed from a private thread carries
 * it, as In progress does. #6271: then the private threads marked done in the
 * last seven days (newest closed first), each with the thread it opens. One
 * whose filed request already has a row in any list stays that row, never a
 * second one (#6153).
 */
export function liveThisWeek(work: AiWork | null, now = Date.now()): AiThread[] {
  const filed = filedThreads(work);
  const rows = (work?.live || []).map((t) => withThread(filed, t));
  const listed = listedKeys(null, work);
  const closed: AiThread[] = [];
  for (const p of work?.private || []) {
    if (p.state !== 'done' || !p.doneAt) continue;
    const done = new Date(p.doneAt).getTime();
    if (!Number.isFinite(done) || now - done > CLOSED_DAYS * 86400000) continue;
    if (p.app && Number(p.resultRef) > 0 && listed.has(`${p.app.slug}#${Number(p.resultRef)}`)) continue;
    closed.push({
      threadId: 0,
      number: null,
      kind: 'private',
      title: p.title,
      app: p.app,
      change: null,
      href: '',
      group: 'live',
      work: { stage: 'closed', since: p.doneAt },
      at: p.doneAt,
      rootId: p.rootId,
    });
  }
  closed.sort((a, b) => new Date(b.at as string).getTime() - new Date(a.at as string).getTime());
  return [...rows, ...closed];
}

/**
 * The twin of a row's wording on a GitHub-hosted project, where a change's
 * number is written "PR 12" and never "#12" (lib/change-ref.ts). One literal
 * table, so every id stays a whole literal for the language inventory. Ids
 * not in the table are unaffected.
 */
const PR_TWIN: Record<string, string> = {
  'messages:ai.row.stage': 'messages:ai.row.stagePr',
  'messages:ai.row.stageLine': 'messages:ai.row.stageLinePr',
  'messages:ai.live.row': 'messages:ai.live.rowPr',
  'messages:ai.row.fixYours': 'messages:ai.row.fixYoursPr',
  'messages:ai.row.botCouldntFix': 'messages:ai.row.botCouldntFixPr',
};

/** Whether a row names a change on a project whose code is on GitHub. */
export function changeOnGithub(t: AiThread): boolean {
  return t.kind === 'change' && !!t.app?.changesOnGithub;
}

/** Pure: `id`'s twin where a change on GitHub is written "PR N", else `id`. */
export function prWord(id: string, onGithub: boolean): string {
  return onGithub ? (PR_TWIN[id] || id) : id;
}

/** Pure: whether the viewer reads a row as its requester (Needs you's rows are theirs). */
const yours = (t: AiThread) => t.group === 'needs';

/**
 * Pure: who is building a row that has no line of its own (#6596): the
 * bot's build or the viewer's own. A claim already says it through
 * `lineWords`; anybody else says nothing extra.
 */
function builderLine(t: AiThread): Phrase | null {
  if (t.work.stage !== 'building') return null;
  if (t.by === 'bot') return { id: 'messages:ai.why.botBuilding' };
  if (t.by === 'you') return { id: 'messages:ai.why.youBuilding' };
  return null;
}

/**
 * Pure: a row's whole line: its project and number, its stage, and the
 * stage's second line when it has one ("Seed swap · #12 · Ready to build ·
 * Number 2 in line"). A decision has no number.
 */
function stageLine(t: AiThread): Phrase {
  const values = where(t.app, t.number);
  const stage = stageWords(t.work, { yours: yours(t) });
  const line = lineWords(t.work) || builderLine(t);
  if (!t.number) {
    return line
      ? { id: 'messages:ai.row.stageLineBare', values: { project: values.project }, nested: { stage, line } }
      : { id: 'messages:ai.row.stageBare', values: { project: values.project }, nested: { stage } };
  }
  return line
    ? { id: 'messages:ai.row.stageLine', values, nested: { stage, line } }
    : { id: 'messages:ai.row.stage', values, nested: { stage } };
}

/** Pure: one In progress or Waiting row's whole line (its tooltip): its project, and where it stands. */
export function nextWords(t: AiThread): Phrase {
  const words = stageLine(t);
  return changeOnGithub(t) ? { ...words, id: prWord(words.id, true) } : words;
}

/**
 * Pure (1 Dec 2026, one task list): a thread of In progress or Waiting as
 * the one set of rules reads it (../dev-board/list/task-model.ts): where it
 * stands, whether it is yours (you filed it, or you are building it), and,
 * up for a vote, its tally. Which card, which tag and which order are the
 * rules', so the tab and the Workshop's List say the same of the same row.
 * The server's own grouping (`group`: next or waiting) is NOT read: a change
 * the machine is working on (syncing with main, building, checking, its
 * preview) waits on nobody, so it is In progress whichever list the server
 * put it in, and Waiting on someone is only what waits on a person.
 *
 *   reading, line `waiting`   nobody has started it         notStarted
 *   stopped                   it began and stalled          stalled
 *   waiting_for_you           waits on its requester's answer   answer
 *   up_for_vote               the group's vote (yours is cast, or not yours)   approval
 *   checking                  being checked (Checking, or its own word); failing:
 *                             stalled, "Tests are failing"; approved: almost live
 *   going_live                almost live; held while main is re-run: merging
 *   queued for the bot        being made, "Waiting its turn"; waiting (idle)
 *   ready to build            being made, its own words; waiting (idle)
 *   stuck going live          almost live, its own words; waiting (idle)
 *   anything else             being made                    making
 */
export function threadTask(t: AiThread): TaskFacts {
  const stage = t.work.stage;
  const yours = t.whoYou === true || t.by === 'you';
  const code = t.work.line?.code || '';
  // #7683: a version of your own change that was never built waits on you to
  // build it: Needs you, "Not built yet", until it is.
  if (t.unbuilt) return { stage: 'stalled', yours, yourMove: true, word: { id: 'project:boardList.notBuilt' } };
  if (stage === 'reading' && code === 'waiting') return { stage: 'notStarted', yours };
  if (stage === 'stopped') return { stage: 'stalled', yours };
  // 1 Dec 2026: a turn running on its change (Homeroom bot fixing what its
  // tests found, services/work-state.js withUpdate) is running, whatever its
  // checks say: In progress, "Fixing". Never Needs you while it runs.
  if (code === 'fixing' || code === 'fixing_check') return { stage: 'checking', yours, word: { id: 'core:work.stage.fixing' } };
  // It waits on its requester: when that is you (you filed it), the move is yours (rule 2b).
  // 10 Dec 2026: a plan's choices wait for an answer, not for the plan's OK (waitsForChoices).
  if (stage === 'waiting_for_you') {
    const waitsFor = waitsForChoices(t.work) ? 'question' : t.work.why || null;
    return { stage: 'answer', yours, yourMove: t.whoYou === true, waitsOn: t.whoYou ? null : t.who || null, waitsFor };
  }
  if (stage === 'up_for_vote') {
    const v = t.votes || null;
    return { stage: 'approval', yours, vote: v ? { yes: v.yes, need: v.need, mine: t.myVote || null } : null };
  }
  if (t.mergeHeld) return { stage: 'merging', yours };
  // 1 Dec 2026: checks, the preview build or the shots still running are
  // being checked, not up for a vote yet: "Checking", or the stage's own
  // more specific word ("Syncing with main", "Taking screenshots",
  // "Fixing"). Failed checks wait on their author's fix (theirs is Needs
  // you's Fix it, by the server's fixYours): Not moving, "Tests are
  // failing". Approved, its checks run again on the way in: almost live.
  if (stage === 'checking') {
    if (FAILING_LINES.has(code)) return { stage: 'stalled', yours, word: { id: 'core:work.line.checksFailing' } };
    if (code === 'approved_checking') return { stage: 'almost', yours };
    const said = stageWords(t.work, { yours: true });
    return { stage: 'checking', yours, word: said.id === 'core:work.stage.checking' ? null : said };
  }
  // 1 Dec 2026 (release stalls): merged, and its release failed: Done.
  if (t.releaseFailed) return { stage: 'done', yours, word: RELEASE_FAILED_WORD };
  // Stuck going live: approved, but nothing runs on it now (runningOf). A
  // merged change of Homeroom itself waiting for its release: "Going live".
  if (stage === 'going_live') {
    const going = t.release ? { word: GOING_LIVE_WORD } : {};
    return idleWord(t) ? { stage: 'almost', yours, idle: true, ...going } : { stage: 'almost', yours, ...going };
  }
  // An open change or session of a person's with no activity for a week
  // (the server's quietDays, services/ai-work.js): Not moving.
  if ((stage === 'building' || stage === 'planning') && (t.quietDays || 0) >= STALL_DAYS && t.by !== 'bot') return { stage: 'stalled', yours };
  // Queued for Homeroom bot (its turn, a hold, a pause): being made, so never
  // "Not started yet" under being made: "Waiting its turn".
  const word = stageWords(t.work, { yours: true }).id;
  if (word === 'core:work.stage.notStarted') return { stage: 'making', yours, word: { id: 'core:work.line.queued' }, idle: true };
  // Ready to build (held for a build slot) keeps its own words, and waits.
  if (idleWord(t)) return { stage: 'making', yours, idle: true };
  return { stage: 'making', yours };
}

/** The order the cards come in, for the card a private thread takes (privateTask). */
const CARD_RANK: Readonly<Record<ReturnType<typeof cardOf>, number>> = { needs: 0, others: 1, progress: 2, done: 3 };

/** Pure: one change of a private thread's head, read as its own row would be (privateTask). */
function headTask(c: PrivateHeadLine): TaskFacts {
  switch (c.turn) {
    // Theirs to answer (a plan, a question, their approval, a vote against,
    // a build that stopped), or live and news to read: Read, as it was.
    case 'you':
    case 'live':
      return { stage: 'making', asks: 'other', yours: true };
    // Posted, and nobody has started it: theirs (rule 2b).
    case 'posted':
      return { stage: 'notStarted', yours: true };
    case 'waiting': {
      // Up for a vote, waiting on other people's: "Up for a vote · 1/2".
      if (c.step === 'vote') {
        const need = Number(c.needed) || 0;
        return { stage: 'approval', yours: true, vote: need > 0 ? { yes: Math.max(0, need - (Number(c.missing) || 0)), need, mine: null } : null };
      }
      // Somebody else took it on: being made, by them.
      const names = c.waitingOn || [];
      const others = names.length - 1 + Math.max(0, Number(c.more) || 0);
      return {
        stage: 'making',
        yours: true,
        word: !names.length
          ? { id: 'messages:threadChanges.turn.waitingVotes' }
          : others > 0
            ? { id: 'messages:threadChanges.turn.waitingOnMore', values: { name: names[0], count: others } }
            : { id: 'messages:threadChanges.turn.waitingOn', values: { name: names[0] } },
      };
    }
    case 'planning': return { stage: 'making', yours: true, word: { id: 'messages:threadChanges.turn.planning' } };
    case 'building': return { stage: 'making', yours: true, word: { id: 'messages:threadChanges.turn.building' } };
    case 'editing': return { stage: 'making', yours: true, word: { id: 'messages:threadChanges.turn.editing' } };
    // Queued for Homeroom bot: "Waiting its turn", as any row queued for it says.
    case 'line': return { stage: 'making', yours: true, idle: true, word: { id: 'core:work.line.queued' } };
    case 'paused': return { stage: 'making', yours: true, idle: true, word: { id: 'messages:threadChanges.turn.paused' } };
    default: return { stage: 'making', asks: 'other', yours: true };
  }
}

/**
 * Pure (4 Dec 2026): a private thread's facts, read off its head
 * (AiPrivate.head), or null with nothing going in it, whose row stays Needs
 * you's Read. All workshop threads used to list every open private thread
 * under Needs you, even one whose head said it waited on somebody's vote or
 * was being built. Each change is read as its own row would be, and the
 * thread takes the one whose card comes first (Needs you, Waiting on
 * someone, In progress): a change to answer, one that went live (news to
 * read) or one posted that nobody started keeps it in Needs you; else it is
 * In progress, tagged as its head says ("Up for a vote · 1/2", "Bot is
 * building", "Waiting its turn"). The rules are task-model.ts's; this only
 * says the facts.
 */
export function privateTask(head: readonly PrivateHeadLine[] | null | undefined): TaskFacts | null {
  if (!head || !head.length) return null;
  return head.map(headTask).reduce((best, f) => (CARD_RANK[cardOf(f)] < CARD_RANK[cardOf(best)] ? f : best));
}

/**
 * Pure: whether nothing runs on the thread now although its stage usually
 * runs (task-model.ts IDLE_WORDS): its stage word says so, or, where the
 * server sent no words, its line does (queued for a read, ready to build,
 * stuck going live: src/services/work-stages.json).
 */
function idleWord(t: AiThread): boolean {
  const code = t.work.line?.code || '';
  if (code === 'github_stuck') return true;
  if (t.work.stage === 'reading' && NOT_STARTED.has(code)) return true;
  if (t.work.stage === 'building' && READY.has(code)) return true;
  return IDLE_WORDS.has(stageWords(t.work, { yours: true }).id);
}

/**
 * #6158: the Waiting rows nobody is moving, which the tab folds under one
 * "Not moving" head: not started on, or waiting on somebody else's move.
 */
export function notMoving(t: AiThread): boolean {
  return (t.work.stage === 'reading' && t.work.line?.code === 'waiting')
    || t.work.stage === 'waiting_for_you' || t.work.stage === 'stopped';
}

/**
 * Pure: the word on the right of an In progress or Waiting row (./lists.tsx):
 * its stage (#6596). Who is building it is said in the line under the row
 * (nextWords), which is its tooltip.
 */
export function shortWords(t: AiThread): Phrase {
  return stageWords(t.work, { yours: yours(t) });
}

/**
 * Pure: the hero's line under the bot's name: what needs you, what is in
 * progress. A zero says nothing (Y03, audit 2 Nov 2026): each half is said
 * only above zero, and with neither there is no line ("In progress: 0" was).
 * #6262: `fresh` is how many of those threads have something new, said
 * between the two, and only when there is any.
 */
export function heroWords(needs: number, next: number, fresh = 0): Phrase | null {
  const anyFresh = fresh > 0;
  // Phone review #22: "Needs you: 24" here beside "10 to vote" on a hub and
  // "17 decisions" in the menu read as one count disagreeing with itself. It
  // is the threads that ask something of you across every project, and says
  // so ("24 threads need you"); the plural form follows that number.
  if (needs > 0 && anyFresh && next > 0) return { id: 'messages:ai.hero.threadsBothFresh', values: { needs, fresh, next, count: needs } };
  if (needs > 0 && anyFresh) return { id: 'messages:ai.hero.threadsNeedsFresh', values: { needs, fresh, count: needs } };
  if (needs > 0 && next > 0) return { id: 'messages:ai.hero.threadsBoth', values: { needs, next, count: needs } };
  if (needs > 0) return { id: 'messages:ai.hero.threadsNeeds', values: { needs, count: needs } };
  if (next > 0) return { id: 'messages:ai.hero.next', values: { next } };
  return null;
}

/**
 * Pure: whether `href` opens a topic page (a request, a change, a decision),
 * whose back chip can name this page as where it was opened from
 * (Improve.enterTopicFrom). A Workshop address is not one: the origin would
 * wait there for the next topic opened from anywhere.
 */
export function isTopicHref(href: string | null | undefined): boolean {
  return /^#?app\/[^/]+\/dev\/(issues|changes|proposals|governance|shared)\/\d+(?:\/\d+)?(?:\?[^#]*)?$/.test(String(href || ''));
}
