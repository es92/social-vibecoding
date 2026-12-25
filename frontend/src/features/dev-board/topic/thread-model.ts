/**
 * #6019 (threads, stage 3): what a request's or a change's page says about
 * the thread it is in. Pure, so tests read it without a DOM; drawn by
 * ./thread-items.tsx.
 *
 * A thread is one piece of work: its requests, the changes built for them,
 * a vote to close, a decision (src/services/threads.js `threadPage`, read
 * from GET /api/apps/:slug/threads/:number). The page is one of those items;
 * this lists the others, oldest first, each with what it is and where it
 * stands in words, and the newest replies folded under a change's or a
 * vote's row. It also says which way the viewer's Notify me / Mute button
 * goes next.
 */

import { isSettled, lineWords, stageWords, type WorkState, type WorkWords } from '../../../lib/work-state';
import { pastTheVote, testsFailing, type ChangePhase } from './card-model';
import { lookOf, type Stage } from '../../../lib/work-stages';

export type ThreadItemType = 'request' | 'change' | 'close' | 'decision';

export interface FoldedReply {
  id: number;
  username: string;
  bot?: boolean;
  text: string;
  at?: string | null;
}

/**
 * #6225: one request a change closes when it merges, as its Votes card lists
 * it. `confirmed` is whether its requester agreed to it: the change was built
 * for that request, or its filer made the change. A number the change claims
 * that is not a request here has a null title and filer.
 */
export interface ClosesRequest {
  number: number;
  title: string | null;
  by: string | null;
  confirmed: boolean;
  /** #6605/#6606: the request is already closed, so its line says so. */
  closed?: boolean;
  /** #6606: its filer answered "This doesn't close it". */
  disputed?: boolean;
  /** #6606: its filer could still confirm it, so the line says it is waiting. */
  waiting?: boolean;
  /** #6606: the viewer filed it and may press Confirm here. */
  canConfirm?: boolean;
}

export interface ThreadItem {
  type: ThreadItemType;
  id: number;
  number: number | null;
  title: string | null;
  status: string;
  /** A change's place in its life (issue-proposal-ref.js `stateOf`). */
  state?: 'underway' | 'review' | 'merged';
  /**
   * A change: when production first ran it (chat_sessions.live_at), the fact
   * its own pill reads. Null from the merge until the rollout ends; a change
   * sent without it reads as live, as merge-status.js does.
   */
  liveAt?: string | null;
  /**
   * #6594: its votes are in, by its project's rule (the server's work state:
   * it is approved and waiting on checks, or going live). A review change
   * with this is not asked for a vote anywhere.
   */
  approved?: boolean;
  /**
   * T2.12 (19 Nov 2026), a change: whether it is open for votes now, off its
   * own stored row (work_states.vote_open). False while its screenshots are
   * taken, it syncs with main, an update is on its way or GitHub holds it;
   * null (or absent) where it has no row yet, when its review state decides.
   */
  voteOpen?: boolean | null;
  /** #6139, a change underway: built, with its checks passing on its current head and nothing working on it. */
  ready?: boolean;
  /** A change underway that is built and checked, whether its checks pass or fail: its author may put it up for a vote. */
  promotable?: boolean;
  at?: string | null;
  replies: number;
  folded?: FoldedReply[];
  /** Stage 6, a change: the approval epoch a vote is cast under, and the viewer's vote on it (a close's too). */
  epoch?: number | null;
  myVote?: 'yes' | 'no' | null;
  /** Who made it: the request's asker, the change's builder, the vote's proposer. */
  by?: string | null;
  /** That maker is Homeroom bot (an account the platform runs). */
  byBot?: boolean;
  /** The viewer made it. */
  mine?: boolean;
  /** A close vote: the proposer's reason, and the request it was filed on. */
  reason?: string | null;
  target?: number | null;
  /**
   * #6439, a close vote: how an ended vote ended, off the governance
   * machine's audit (src/services/threads.js). `closed` it passed; `kept` it
   * was withdrawn or could not be applied; `elsewhere` the request closed
   * another way. Null while it is open.
   */
  outcome?: 'closed' | 'kept' | 'elsewhere' | null;
  /** A change: the requests it closes when it merges (its linked_issues). */
  closes?: number[];
  /** #6420: among `closes`, the requests whose requester answered "This doesn't close it". */
  notConfirmed?: number[];
  /** #6225: the same requests with their titles and filers, for the Votes card. */
  closesRequests?: ClosesRequest[];
  /**
   * 1 Nov 2026 (C2.3), a change: the plan it was built from, by that plan's
   * session and version (a person's plan on the request, or the bot's own
   * its requester approved: src/services/threads.js builtFrom).
   */
  builtFrom?: {
    sessionId: number;
    version: number | null;
    /** #6406: a newer plan on the request than the one this change follows. */
    newer?: { version: number; author: string | null; sameAuthor: boolean } | null;
  } | null;
}

export interface ThreadFollow {
  state: 'following' | 'muted' | 'none';
  chosen: boolean;
}

export interface ThreadPayload {
  thread: {
    id: number;
    number: number | null;
    kind: 'work' | 'decision';
    lead: 'request' | 'change' | 'decision';
    title: string | null;
    state: 'open' | 'closed';
    /** #6421: how many requests the thread holds. */
    requests?: number;
    /** #6421: the thread's name: its change's title while one lives there, else its first request's. */
    name?: string | null;
  };
  items: ThreadItem[];
  /** Null signed out: there is no one to notify. */
  follow: ThreadFollow | null;
  /** Stage 6: a merge or split waiting on this thread (services/thread-moves.js). */
  moves?: ThreadMove[];
  /**
   * 1 Nov 2026 (one page per thread, D4): changes for one of this thread's
   * requests that live on another request's page (services/threads.js
   * changesElsewhere): `request` is the one of ours it closes, `on` the
   * request whose page it is on.
   */
  elsewhere?: ThreadElsewhere[];
  /**
   * 1 Dec 2026 (services/thread-spin-out.js): on a change's own thread, the
   * request it was made for, which closed while it was still open; on a
   * request's thread, the changes that went on in threads of their own.
   */
  spunOutOf?: { number: number; title: string | null; closedAt: string | null; at: string | null } | null;
  spunOut?: { id: number; number: number | null; title: string | null; at: string | null }[];
}

export interface ThreadElsewhere {
  id: number;
  number: number | null;
  title: string | null;
  /** #6420: the first sentence of the change's summary, or null for none. */
  summary?: string | null;
  on: number;
  request: number;
  /** #6420: the requester answered "This doesn't close it". */
  disputed?: boolean;
  /** #6606: the requester confirmed that it does close their request. */
  confirmed?: boolean;
  /** #6420: the viewer is this request's requester, so "This doesn't close it" is theirs to press. */
  ask?: boolean;
  /** #6420: the viewer asked for this request, so the after-press line is theirs to read. */
  mine?: boolean;
  /** #6605: the request is already closed; the card says so and offers nothing to press. */
  closed?: boolean;
  /** #6605: this is the request whose thread the change belongs in, but votes kept it here. */
  stays?: boolean;
}

/** D4: the changes for request `number` that live on another request's page. Pure. */
export function elsewhereFor(payload: ThreadPayload | null, number: number): ThreadElsewhere[] {
  const list = payload && Array.isArray(payload.elsewhere) ? payload.elsewhere : [];
  return list.filter((e) => Number(e.request) === Number(number) && Number(e.on) !== Number(number));
}

/**
 * #6224: the other requests a change closes besides `request`, ascending and
 * without duplicates, read from its `closes` (its linked_issues, the set its
 * merge closes). Empty when it does not close this request at all, so a
 * change living on another request's page says nothing here. Pure.
 */
export function alsoCloses(item: ThreadItem, request: number): number[] {
  const closes = Array.isArray(item.closes) ? item.closes.map(Number) : [];
  const here = Number(request);
  if (!closes.includes(here)) return [];
  return [...new Set(closes)].filter((n) => Number.isInteger(n) && n > 0 && n !== here).sort((a, b) => a - b);
}

/**
 * #6225: what a change's Votes card lists under its tally, while it is up for
 * a vote: every request a yes would close, ascending. Nothing before it is
 * proposed or after it merges, because the list describes what a yes would
 * do, and nothing when it closes only the one request it was built for. Pure.
 */
export function closesList(item: ThreadItem): ClosesRequest[] {
  const list = Array.isArray(item.closesRequests) ? item.closesRequests : [];
  if (item.state !== 'review') return [];
  if (list.length === 1 && list[0] && list[0].confirmed) return [];
  return [...list].sort((a, b) => Number(a.number) - Number(b.number));
}

export interface ThreadMove {
  id: number;
  kind: 'merge' | 'split' | 'breakup';
  state: 'pending' | 'voting' | 'applied' | 'refused';
  input: {
    into?: number; intoNumber?: number | null; items?: Array<{ type: ThreadItemType; number?: number; id?: number }>;
    /** A break-up (#6019 follow-up): the request, and the smaller ones it becomes. */
    request?: number; parts?: Array<{ title: string; doneWhen?: string }>;
  };
  deadline: string;
  agreed: number[];
  governanceId: number | null;
  /**
   * #6421: a change's consent question, asked of the request's other
   * requesters (services/thread-moves.js gather). Yes gathers the thread
   * into the change's; Keep separate leaves it linked where it is.
   */
  forChange?: { id: number | null; number: number | null };
  /** #6421: the requesters still to answer, by username. */
  askOf?: string[];
  /** #6421: the viewer is one of them. */
  canAnswer?: boolean;
}

/** The page the list is drawn on: a request by its number, the rest by id. */
export interface ThreadHere {
  type: ThreadItemType;
  id: number;
}

/** One message id and what it is read with. */
export interface Phrase {
  id: string;
  values?: Record<string, string | number>;
}

export interface ThreadRowView {
  key: string;
  type: ThreadItemType;
  /** The row's subject: the item's own title, else what it is. */
  title: Phrase | string;
  /** What it is, where it stands, and its replies, joined with " · ". */
  facts: Phrase[];
  /** Where a tap goes, as AppView.openTopic takes it. */
  open: { kind: 'issue' | 'proposal' | 'gov'; id: number };
  folded: FoldedReply[];
}

/** Whether `item` is the page this list is drawn on. */
function isHere(item: ThreadItem, here: ThreadHere | null): boolean {
  if (!here || here.type !== item.type) return false;
  return item.type === 'request' ? item.number === here.id : item.id === here.id;
}

function what(item: ThreadItem): Phrase {
  if (item.type === 'request') return { id: 'project:topic.thread.item.request', values: { number: item.number ?? 0 } };
  if (item.type === 'change') {
    return item.number
      ? { id: 'project:topic.thread.item.change', values: { number: item.number } }
      : { id: 'project:topic.thread.item.changeUnnumbered' };
  }
  if (item.type === 'close') return { id: 'project:topic.thread.item.close' };
  return { id: 'project:topic.thread.item.decision' };
}

/**
 * A change that has merged but is not running yet: the same fact its own pill
 * reads (merge-status.js), so the header never says Live before it does. A
 * change sent without `liveAt` reads as live, as it always did.
 */
function goingLive(item: ThreadItem): boolean {
  return item.state === 'merged' && item.liveAt === null;
}

function standing(item: ThreadItem): Phrase | null {
  if (item.type === 'request') {
    return { id: item.status === 'closed' ? 'project:topic.thread.state.closed' : 'project:topic.thread.state.open' };
  }
  if (item.type === 'change') {
    return item.state === 'merged'
      ? { id: goingLive(item) ? 'project:topic.thread.state.goingLive' : 'project:topic.thread.state.live' }
      : item.state === 'review'
        ? { id: item.approved ? 'project:topic.thread.state.approved' : 'project:topic.thread.state.voting' }
        : { id: item.ready ? 'project:topic.thread.state.ready' : 'project:topic.thread.state.underway' };
  }
  return { id: item.status === 'open' ? 'project:topic.thread.state.voting' : 'project:topic.thread.state.settled' };
}

/** The other items in the thread, oldest first. */
export function threadRows(payload: ThreadPayload | null, here: ThreadHere | null): ThreadRowView[] {
  if (!payload || !Array.isArray(payload.items)) return [];
  return payload.items
    .filter((item) => !isHere(item, here))
    .map((item) => {
      const facts: Phrase[] = [what(item)];
      const stands = standing(item);
      if (stands) facts.push(stands);
      // Zero says nothing.
      if (item.replies > 0) facts.push({ id: 'project:topic.thread.replies', values: { count: item.replies } });
      const open = item.type === 'request'
        ? { kind: 'issue' as const, id: item.number ?? 0 }
        : item.type === 'change'
          ? { kind: 'proposal' as const, id: item.id }
          : { kind: 'gov' as const, id: item.id };
      return {
        key: `${item.type}:${item.id}`,
        type: item.type,
        title: item.title || what(item),
        facts,
        open,
        folded: item.type === 'request' ? [] : (item.folded || []),
      };
    });
}

export interface FollowButtonView {
  label: string;
  hint: string;
  /** Muted is the pressed state, as a channel's Mute is. */
  pressed: boolean;
  /** What a press sends: Notify me (true), Mute (false), back to the rule (null). */
  next: boolean | null;
}

/**
 * The viewer's one button. Not following: Notify me. Following, for any
 * reason: Mute. Muted: pressing it again goes back to the rule, which
 * follows whoever asked, built, voted or posted.
 */
export function followButton(follow: ThreadFollow | null): FollowButtonView | null {
  if (!follow) return null;
  if (follow.state === 'muted') {
    return { label: 'project:topic.thread.follow.muted', hint: 'project:topic.thread.follow.mutedHint', pressed: true, next: null };
  }
  if (follow.state === 'following') {
    return { label: 'project:topic.thread.follow.mute', hint: 'project:topic.thread.follow.muteHint', pressed: false, next: false };
  }
  return { label: 'project:topic.thread.follow.notifyMe', hint: 'project:topic.thread.follow.notifyMeHint', pressed: false, next: true };
}

/**
 * Stage 6: what a waiting move says, in two phrases: what it would do, and
 * when it happens or why it waits. `now` is a clock in ms.
 */
export function moveLines(move: ThreadMove, now: number = Date.now()): { what: Phrase; when: Phrase } {
  const items = move.input.items || [];
  // #6421: a change's question to a request's other askers.
  if (move.forChange) {
    return {
      what: {
        id: 'project:topic.thread.move.consentAsk',
        values: { number: move.input.intoNumber ?? '?', change: move.forChange.number ?? '?' },
      },
      when: {
        id: 'project:topic.thread.move.consentWaiting',
        values: { names: (move.askOf || []).join(', ') },
      },
    };
  }
  const what: Phrase = move.kind === 'merge'
    ? { id: 'project:topic.thread.move.merge', values: { number: move.input.intoNumber ?? '?' } }
    : move.kind === 'breakup'
    ? { id: 'project:topic.thread.move.breakup', values: { number: move.input.request ?? '?', count: (move.input.parts || []).length } }
    : {
      id: 'project:topic.thread.move.split',
      values: { what: items.map((i) => (i.type === 'request' ? `#${i.number}` : i.type)).join(', ') },
    };
  if (move.state === 'voting') return { what, when: { id: 'project:topic.thread.move.voting' } };
  const hours = Math.max(1, Math.ceil((Date.parse(move.deadline) - now) / 3600000));
  return { what, when: { id: 'project:topic.thread.move.pending', values: { count: Number.isFinite(hours) ? hours : 24 } } };
}

/** Stage 6: the items a split may take, every one but the thread's lead. Pure. */
export function splittable(payload: ThreadPayload | null): ThreadItem[] {
  if (!payload) return [];
  const lead = payload.thread.number;
  return payload.items.filter((i) => !(lead != null && i.number === lead && (i.type === 'request' || i.type === 'change')));
}

/**
 * #6019, follow-up: what a request's page draws from its thread. Its
 * changes follow the request under a rule, each with its Votes and Tested
 * cards (or, when they compete, one ballot between them), then an open vote
 * to close it; the list under them (./thread-items.tsx) holds the rest:
 * other requests, decisions, and votes already settled. A change's own page
 * keeps the list as it was. Pure.
 */
export interface ThreadLayout {
  /** Every change in the thread, oldest first. */
  changes: ThreadItem[];
  /**
   * The vote to close the thread: the open one, else the latest one that
   * has ended (#6439: its card stays and says how it ended). Null when the
   * thread has never had one.
   */
  close: ThreadItem | null;
  /** The items the list under them still names. */
  listed: ThreadItem[];
}

export function threadLayout(payload: ThreadPayload | null, here: ThreadHere | null): ThreadLayout {
  const items = payload && Array.isArray(payload.items) ? payload.items : [];
  if (!here || here.type !== 'request') return { changes: [], close: null, listed: items };
  const changes = items.filter((i) => i.type === 'change');
  // #6439: an open vote to close leads; once every vote has ended, the
  // latest one keeps its card, so the request's page says how it ended.
  // Older ended votes stay in the list below, as they always have.
  const closes = items.filter((i) => i.type === 'close');
  const open = closes.find((i) => i.status === 'open') || null;
  const latest = closes.reduce<ThreadItem | null>(
    (best, i) => (!best || Number(i.id) > Number(best.id) ? i : best), null);
  const close = open || latest;
  const listed = items.filter((i) => i.type !== 'change' && i !== close);
  return { changes, close, listed };
}

/**
 * Stage 6: competing changes. Changes compete only when they would close the
 * same request (their `closes` overlap): being in one thread is not enough,
 * and a change that closes nothing, or closes another request of the thread,
 * is on no ballot (#5997 on prod, 29 Oct: it was "part of #5927" and closed
 * nothing, and #5995's merge closed it as superseded). The ballot is drawn
 * for `anchor`, the requests a page is about: the request's own number on its
 * page, a change's own `closes` on its page (the thread's number when none is
 * given). Two or more changes up for a vote that close one of them read as
 * one ballot: pick one, or Neither. An open vote to close, filed on one of
 * them, competes the same way, and Close it stands in for Neither.
 * Underneath each keeps its own vote, pinned to its own revision (a push
 * clears only that change's), and the first to pass its project's approval
 * rule goes in and closes the rest.
 *
 * The pick is only what the viewer voted: proposing a change is never its
 * author's yes (governance-rules.ts), so their own change is not their pick
 * until they choose it. Null when there is no ballot. Pure.
 */
export interface Ballot {
  options: ThreadItem[];
  /** The open vote to close it, standing in for Neither. */
  close: ThreadItem | null;
  pick: number | 'neither' | 'close' | null;
}

/** A change's vote as the gate counts it for the viewer: the one they cast. */
function counted(o: ThreadItem): 'yes' | 'no' | null {
  return o.myVote || null;
}

export function ballotOf(
  payload: ThreadPayload | null,
  anchor: readonly number[] | null = null,
): Ballot | null {
  if (!payload) return null;
  const lead = payload.thread.number;
  const on = new Set((anchor && anchor.length ? anchor : lead != null ? [lead] : []).map(Number));
  if (!on.size) return null;
  const closesHere = (i: ThreadItem) => (i.closes || []).some((n) => on.has(Number(n)));
  const options = payload.items.filter((i) => i.type === 'change' && i.state === 'review' && closesHere(i));
  const close = payload.items.find((i) => i.type === 'close' && i.status === 'open' && i.target != null && on.has(Number(i.target))) || null;
  if (options.length < (close ? 1 : 2)) return null;
  const votes = options.map((o) => counted(o));
  const yes = options.filter((_, i) => votes[i] === 'yes');
  const pick = close && close.myVote === 'yes' && !yes.length ? 'close'
    : yes.length === 1 ? yes[0].id
      : !close && votes.every((v) => v === 'no') ? 'neither' : null;
  return { options, close, pick };
}

/** One vote a pick casts: what it is on, and the side it leaves there (null: taken back). */
export interface BallotVote {
  on: 'change' | 'decision';
  id: number;
  vote: 'yes' | 'no' | null;
  /** The version of a change it is cast on. */
  epoch: number | null;
}

/**
 * The open vote to close the request `number`, when it is voted on by itself:
 * no change up for a vote competes with it (`ballotOf`). The request's status
 * card is then its one place to vote (./request-head.tsx), and its section
 * draws no bar of its own (./thread-changes.tsx). Pure.
 */
export function loneCloseVote(payload: ThreadPayload | null, close: ThreadItem | null, number: number): ThreadItem | null {
  if (!close || close.status !== 'open') return null;
  const ballot = ballotOf(payload, [number]);
  return ballot && ballot.close && ballot.close.id === close.id ? null : close;
}

/**
 * The votes a pick casts. A change: Yes on it, and its Yes taken back from
 * every other (a No would count against it). Neither, or Close it: No on
 * every change, and Close it is Yes on the close. Only what changes is cast.
 * Pure.
 */
export function ballotVotes(ballot: Ballot, pick: number | 'neither' | 'close'): BallotVote[] {
  const out: BallotVote[] = [];
  for (const o of ballot.options) {
    const now = counted(o);
    let want: 'yes' | 'no' | null;
    if (pick === 'neither' || pick === 'close') want = 'no';
    else if (o.id === pick) want = 'yes';
    else want = now === 'yes' ? null : now;
    if (want === now) continue;
    out.push({ on: 'change', id: o.id, vote: want, epoch: o.epoch ?? null });
  }
  if (ballot.close) {
    const want = pick === 'close' ? 'yes' : null;
    const now = ballot.close.myVote === 'yes' ? 'yes' : null;
    if (want !== now) out.push({ on: 'decision', id: ballot.close.id, vote: want, epoch: null });
  }
  return out;
}

/**
 * #6019, follow-up: the pill beside a request's number in its page's bar,
 * in the status pill's own shape and tones (../card/model.ts
 * StatusPillState): where the work in its thread stands. Nothing once it is
 * closed (the bar's own line says how it ended) or before anything moved.
 * `stand` is 'closed', or the request's standing (lib/work-state.ts), or
 * null; `say` words a message id. Pure.
 *
 * 11 Nov 2026 (one model): the standing is what was decided, on the server.
 * One whose change is merged or merging is Going live or Live, never a vote,
 * whatever an older read of the thread still lists as up for one; its change
 * is drawn as up for a vote only while the standing says its vote is open;
 * and a build waiting its turn is the server's Ready to build.
 *
 * 19 Nov 2026, the one rule (lib/work-state.ts): with a stored row, the
 * pill's word and tone are the row's, always (`rowPill`). What the thread's
 * own items say (`threadPill`: a change underway, one up for a vote, a
 * ballot) decides only whether the header names the work at all, and adds
 * its detail on hover. It used to be the other way round wherever the row
 * had no case here: a request whose row said "Stopped: its tests still
 * fail" or "Taking screenshots" had no pill, and one whose row said Homeroom
 * bot was reading it said "Being built" because a change in its thread was
 * underway. With no row (an older server), the thread's items as before.
 */
export type RequestPill = {
  tier: number; key: string; label: string; tone: string; yes: number; no: number; majority: number; advisory: number; lock: boolean;
  spinner?: boolean; title?: string;
};

export function requestPill(
  layout: ThreadLayout,
  stand: 'closed' | WorkState | null,
  say: (id: string, values?: Record<string, string | number>) => string = (id) => id,
  yours = true,
  /**
   * 11 Dec 2026: the live phase of the request's one change (./card-model.ts
   * changePhase), when the page has it. A row that still says "Up for a
   * vote" once that phase says the vote is over gives way to it
   * (`pastTheVote`), as the timeline's last step does.
   */
  phase: ChangePhase | null = null,
  /**
   * 11 Dec 2026: what happened to the one change's checks, when they did
   * not pass and the page knows how (./card-model.ts failedChecks,
   * failedTitle): said in place of the row's "Checking", as the status card
   * and the timeline say it.
   */
  failed: Phrase | null = null,
): RequestPill | null {
  // 10 Dec 2026 (one status card): the head ALWAYS says where the request
  // stands once a row says it, closed included, Reading it included; the
  // card over the reply box explains it. Only a page with no row at all (an
  // older server) is left to its thread's items.
  if (stand === 'closed') return { tier: 1, yes: 0, no: 0, majority: 1, advisory: 0, lock: false, key: 'closed', label: say('core:work.stage.closed'), tone: 'neutral' };
  const stored = stand && typeof stand === 'object' ? stand : null;
  const work = stored && pastTheVote(stored, phase) ? PAST_VOTE_ROWS[phase as keyof typeof PAST_VOTE_ROWS] || stored : stored;
  const items = threadPill(layout, work, say);
  if (!work) return items;
  // The header names the work once its row says it is built or being built,
  // or once the thread has a change in it (what its items said, which a
  // change whose vote is not open yet leaves out). A vote to close it while
  // nothing is built is the request's own vote, no stage of its work: it
  // keeps its pill. Which stages say so is the stage's look
  // (lib/work-stages.ts STAGE_LOOK `named`).
  const named = lookOf(work.stage).named
    || (!!items && items.key !== 'close')
    || layout.changes.some((c) => c.state === 'review');
  // A vote to close it while nothing is built keeps its own pill; any other
  // stage the header used to leave unnamed (reading, planning, waiting for
  // its requester) says the row's own words now.
  if (!named) return items || rowPill(work, say, yours, null);
  const pill = rowPill(work, say, yours, items && items.key === 'choosing' ? say('project:topic.thread.pill.choosing') : null);
  if (!failed || work.stage !== 'checking') return pill;
  const said: RequestPill = { ...pill, label: say(failed.id, failed.values), tone: 'blocked' };
  delete said.spinner;
  return said;
}

const wordsOf = (id: string): WorkWords => ({ stage: { id }, stageOthers: { id }, line: null });

/**
 * 11 Dec 2026: a change's live phase past its vote, as the row the server
 * stores for it once it reads it again (services/work-state.js
 * promotedChange, deriveChange): its yes votes in is Approved and going
 * live, merging is going live, merged and running is live, and a release
 * that stalled is stuck. The pill is drawn from it as from any row
 * (`rowPill`), so its key and look are the ones that row will have.
 */
const PAST_VOTE_ROWS: Readonly<Record<'approved' | 'going' | 'live' | 'stuck', WorkState>> = Object.freeze({
  approved: { stage: 'going_live', words: wordsOf('core:work.stage.approved') },
  going: { stage: 'going_live', words: wordsOf('core:work.stage.goingLive') },
  live: { stage: 'live', words: wordsOf('core:work.stage.live') },
  stuck: { stage: 'going_live', line: { code: 'github_stuck' }, words: wordsOf('core:work.stage.stuck') },
});

/**
 * Each stage's pill in a request's header: its `data-request-status` key,
 * its tone and whether it spins. One entry for every stage of the one table
 * (lib/work-stages.ts), so a new stage is drawn on purpose
 * (tests/work-stages-client.test.js holds the keys to the table's); the
 * row's words refine three of them (`rowPill`).
 */
export const STAGE_PILLS: Readonly<Record<Stage, { key: string; tone: string; spinner: boolean }>> = Object.freeze({
  reading: { key: 'reading', tone: 'neutral', spinner: false },
  planning: { key: 'planning', tone: 'neutral', spinner: false },
  waiting_for_you: { key: 'waiting_for_you', tone: 'neutral', spinner: false },
  building: { key: 'building', tone: 'progress', spinner: true },
  checking: { key: 'checking', tone: 'progress', spinner: true },
  up_for_vote: { key: 'vote', tone: 'neutral', spinner: false },
  going_live: { key: 'going_live', tone: 'progress', spinner: true },
  live: { key: 'live', tone: 'ok', spinner: false },
  stopped: { key: 'stopped', tone: 'blocked', spinner: false },
  closed: { key: 'closed', tone: 'neutral', spinner: false },
});

/**
 * Pure: the request's pill from its stored row: the row's own words (as its
 * requester reads them, or anyone else) and a tone from its stage, with the
 * row's second line on hover. The keys are the ones the thread's items give
 * the same stages, so what reads `data-request-status` reads one vocabulary.
 * `choosing`: a ballot between changes is open, which the row (up for a
 * vote) says nothing more about; its words go on hover.
 */
function rowPill(
  work: WorkState,
  say: (id: string, values?: Record<string, string | number>) => string,
  yours: boolean,
  choosing: string | null,
): RequestPill {
  const base = { tier: 1, yes: 0, no: 0, majority: 1, advisory: 0, lock: false };
  const phrase = stageWords(work, { yours });
  const said = work.words?.stage.id || '';
  const line = lineWords(work);
  const own = Object.prototype.hasOwnProperty.call(STAGE_PILLS, work.stage) ? STAGE_PILLS[work.stage] : null;
  let key: string = own ? own.key : work.stage;
  let tone = own ? own.tone : 'neutral';
  let spinner = own ? own.spinner : false;
  // What the row's words say more than its stage, by the words the server
  // chose: Approved, held by GitHub, is still going live; a build that
  // waits is Ready to build and does not spin; failing tests do not spin.
  if (work.stage === 'going_live' && said === 'core:work.stage.approved') key = 'approved';
  if (work.stage === 'building' && said === 'core:work.stage.readyToBuild') { key = 'ready_to_build'; tone = 'neutral'; spinner = false; }
  if (work.stage === 'checking' && testsFailing(work)) { tone = 'blocked'; spinner = false; }
  if (work.stage === 'up_for_vote' && choosing) key = 'choosing';
  // Two whole facts, joined as the catalog joins them.
  const facts = [line ? say(line.id, line.values) : '', choosing || ''].filter(Boolean);
  const title = facts.length > 1 ? say('project:facts.pair', { first: facts[0], second: facts[1] }) : facts[0] || '';
  return {
    ...base, key, label: say(phrase.id, phrase.values), tone,
    ...(spinner ? { spinner: true } : {}),
    ...(title ? { title } : {}),
  };
}

/** The pill from what the thread's items say, read with the row where it already led (an approved, settled or building row). */
function threadPill(
  layout: ThreadLayout,
  work: WorkState | null,
  say: (id: string) => string,
): RequestPill | null {
  const base = { tier: 1, yes: 0, no: 0, majority: 1, advisory: 0, lock: false };
  const goingLivePill = { ...base, key: 'going_live', label: say('project:topic.thread.pill.goingLive'), tone: 'progress', spinner: true };
  const livePill = { ...base, key: 'live', label: say('project:topic.thread.pill.live'), tone: 'ok' };
  // #6594: its votes are in: it is approved and waits on its checks (or
  // GitHub's), so the header does not ask for a vote it no longer needs.
  // Approved takes Going live's look (the progress tone), as a work in
  // flight. The standing says so in its own words (Approved), here before
  // the settled stages, since waiting on GitHub's checks is still Approved.
  const approvedPill = { ...base, key: 'approved', label: say('project:topic.thread.pill.approved'), tone: 'progress', spinner: true };
  // #6695: its votes are in but its own tests are still running, so the pill
  // says Checking, not Approved. Its change is not open for votes (voteOpen
  // is false), so it would otherwise fall through the review counting below.
  const checkingPill = { ...base, key: 'checking', label: say('project:topic.thread.pill.checking'), tone: 'progress', spinner: true };
  if (work && work.stage === 'checking' && work.line?.code === 'approved_checking') return checkingPill;
  if (work && work.words?.stage.id === 'core:work.stage.approved') return approvedPill;
  if (work && isSettled(work)) return work.stage === 'live' ? livePill : goingLivePill;
  // #6439: an ended vote to close still draws its card, but the header only
  // says a vote is on while one is open.
  const close = layout.close && layout.close.status === 'open' ? layout.close : null;
  // The standing's change while it is not open for votes (its checks, an
  // update on its way, a hold) is not drawn as up for one.
  const shut = work && work.change && !work.change.voteOpen ? work.change.id : null;
  // T2.12: and any other change whose own row says it is not open for votes
  // (a rival in its screenshots, say) is no vote either.
  const voting = (c: ThreadItem) => c.state === 'review' && c.id !== shut && c.voteOpen !== false;
  const review = layout.changes.filter(voting).length;
  if (review >= 2 || (review >= 1 && close)) return { ...base, key: 'choosing', label: say('project:topic.thread.pill.choosing'), tone: 'neutral' };
  // #6594: a thread read with no standing says the same of its one change
  // in review, from the change's own row (threads.js `approved`).
  if (review === 1) {
    const only = layout.changes.find(voting);
    if (only && only.approved) return approvedPill;
    return { ...base, key: 'vote', label: say('project:topic.thread.pill.vote'), tone: 'neutral' };
  }
  if (close) return { ...base, key: 'close', label: say('project:topic.thread.pill.close'), tone: 'neutral' };
  const underway = layout.changes.filter((c) => c.state === 'underway');
  // #6532: a build waiting its turn is the server's Ready to build, not
  // being built.
  const building = !!work && work.stage === 'building';
  const readyToBuild = building && work.words?.stage.id === 'core:work.stage.readyToBuild';
  if (underway.some((c) => !c.ready) || (building && !readyToBuild)) {
    return { ...base, key: 'building', label: say('project:topic.thread.pill.building'), tone: 'progress', spinner: true };
  }
  if (readyToBuild) {
    return { ...base, key: 'ready_to_build', label: say('project:topic.thread.pill.readyToBuild'), tone: 'neutral' };
  }
  // #6139: every change underway has finished; only putting one up is left.
  if (underway.length) return { ...base, key: 'ready', label: say('project:topic.thread.pill.ready'), tone: 'neutral' };
  // Merged is live only once production runs it, the fact each change's own
  // pill reads: until then the header says Going live, never Live.
  if (layout.changes.some(goingLive)) return goingLivePill;
  if (layout.changes.some((c) => c.state === 'merged')) return livePill;
  return null;
}
