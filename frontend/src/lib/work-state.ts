/**
 * Where a request or a change stands: its standing, one per item, drawn the
 * same on every screen (docs/plans/bot-one-model.md, step 3; step 1 of the
 * one-model finish, 11 Nov 2026).
 *
 * The server decides it once (src/services/work-state.js), stores it and
 * words it: `words` holds the phrase ids its stage and second line are said
 * with, as the requester reads them and as anyone else does. The Homeroom bot
 * tab, the chat's drawer, a request's page and a project's chat draw what it
 * sent, and a `work_state` push carries the whole standing when it moves.
 * Nothing here decides a stage or picks words: the mapping from a stage, a
 * why, a reason and a line to its phrase exists once, on the server
 * (work-state.js phrasesOf), and the vocabulary it maps (the stages, whys,
 * reasons and line codes, and a stage's own word) is the one table both
 * sides read (./work-stages.ts, src/services/work-stages.json).
 *
 * Ten stages: reading, planning, waiting_for_you (always with a why),
 * building, checking, up_for_vote, going_live, live, stopped (with a
 * reason), closed. Beside them the standing carries the facts a screen draws
 * around its words: its change (checks, votes, whether its vote is open), what
 * it asks of people (a question, a plan, a vote to close, ...) and what the
 * bot last said about it.
 *
 * THE RULE (19 Nov 2026), for every surface that draws an item:
 *
 *   The stored row gives the stage word and the tone. Live gates (the vote
 *   count, the tests' figure, the merge card) may add detail under it. They
 *   never change the word.
 *
 * So a pill, a foot, a timeline's last step, a chip and a card read the
 * row's `words` for what they call the stage and its stage for how they tint
 * it, and what the page knows more freshly (how many said yes, what the
 * merge waits on, who can vote) goes on the line under that word. A surface
 * that words a stage from its own reading of the live facts is the bug this
 * rule names: it is how one screen said "Vote" while another said "Taking
 * screenshots". Two things stay the live facts': what a press does (a
 * button never depends on a row a few seconds old), and a change that has
 * since merged or closed, whose own status is newer than any row.
 */

import { FAILING_LINES, isStage, QUESTION_WORDS, stagePhrase, STAGES, type KnownReason, type KnownWhy, type Stage } from './work-stages';

export { isStage, STAGES, type Stage };

/**
 * Why it waits for its requester, and why it stopped. The ones this build
 * knows are the table's (./work-stages.ts); a newer server may send one it
 * does not, and that code is kept as it came (normalizeWorkState), since the
 * row's `words` already say it.
 */
export type Why = KnownWhy | (string & {});

export type Reason = KnownReason | (string & {});

export interface WorkLine {
  code: string;
  /** `queued`: its place in Homeroom bot's line (1 is next). */
  place?: number;
  /** `reviewing`: the round, of how many. */
  round?: number;
  of?: number;
  /** `checks_failing`: how many tests failed. */
  failing?: number;
  /** `checks_running`: about how many minutes are left. */
  minutes?: number;
  /** `earlier_yes`: how many yes votes a push retired. */
  count?: number;
  /** `claimed`: who pressed Claim. */
  by?: string;
  /** `reason`: Homeroom bot's own sentence. */
  text?: string;
  /** #6399: a hand-back reason a later release made out of date, by its code. */
  outdated?: string;
}

export interface Phrase {
  id: string;
  values?: Record<string, string | number>;
}

/** The standing's words: phrase ids into the core catalog, chosen by the server. */
export interface WorkWords {
  /** The stage as its requester reads it. */
  stage: Phrase;
  /** The stage as anyone else reads it. */
  stageOthers: Phrase;
  /** The second line, or null when it has none. */
  line: Phrase | null;
}

/** The change a standing draws (a request's lead change, or a change's own row). */
export interface StandingChange {
  id: number;
  number: number | null;
  status: string | null;
  checks: { state: string | null; phase: string | null; failing: number | null };
  votes: { yes: number; no: number };
  /** Open for votes now: the only time anything may say Vote on it. */
  voteOpen: boolean;
  firstVersion: boolean;
  githubHold: boolean;
  shotsHeld: boolean;
  conflict: boolean;
  /** An update on its way. */
  update: 'queued' | 'running' | null;
}

/**
 * What the standing asks of people. What is its requester's alone (their
 * chat's question, the private thread holding their plan, their cards) is
 * named only to them: anybody else gets the question's and the thread's ids
 * as null, no cards, and how many are open (`openOffers`).
 */
export interface StandingAsks {
  question: { messageId: number | null; at: string | null } | null;
  plan: { version: number | null; sessionId: number | null; at: string | null; waitingGo: boolean } | null;
  closeVote: { issueId: number; yes: number; no: number } | null;
  draft: { threadId: number | null } | null;
  offers: { id: number; kind: string; expiresAt: string | null }[];
  /** Open cards, counted, for a viewer who is not its requester. */
  openOffers?: number;
  reports: number;
}

/** Homeroom bot's newest post about it. */
export interface StandingSaid {
  messageId: number | null;
  kind: string | null;
  at: string | null;
  text: string;
}

export interface WorkState {
  stage: Stage;
  why?: Why | null;
  reason?: Reason | null;
  line?: WorkLine | null;
  whoseMove?: 'bot' | 'requester' | 'group' | 'builder' | null;
  since?: string | null;
  /** Absent from an older server or a cached payload: then only the plain stage word is said. */
  words?: WorkWords | null;
  change?: StandingChange | null;
  asks?: StandingAsks | null;
  said?: StandingSaid | null;
  /**
   * T2.9, T2.10 (19 Nov 2026): why it stopped, or what its hand-back waits
   * on, as the one decoder stored it (services/bot-stop-cause.js): a stop's
   * cause ('plan', 'credit', 'stopped', 'look_failed', ...) or a hand-back's
   * ('requester', 'others', 'platform', 'other_project', 'wrong_project',
   * 'close', 'operator_work', 'destructive_db', 'blocked', 'empty').
   */
  cause?: string | null;
}

/**
 * The standing as a reader gets it: which item it is, and the facts that
 * are the viewer's own (added at read time, never stored): `mine` (they
 * asked for it, or decide on its project) and `voteOwed`.
 */
export interface Standing extends WorkState {
  kind?: 'request' | 'change';
  appId?: number | null;
  issueNumber?: number | null;
  sessionId?: number | null;
  mine?: boolean;
  voteOwed?: boolean;
  /**
   * #6821: the viewer's own vote on its change this round (pr_votes at the
   * change's approval epoch), at any stage: an approved change catching up
   * with main still says "You said yes".
   */
  myVote?: 'yes' | 'no' | null;
}

/**
 * Pure: the stage's words, as the server chose them: the requester's
 * (`yours`) or anyone else's. With no words (an older server, a copy kept
 * from before), the stage's own word from the table both sides read; this
 * is no mapping of whys, reasons or lines.
 */
export function stageWords(state: WorkState, { yours = true }: { yours?: boolean } = {}): Phrase {
  const words = state.words;
  const said = words ? (yours ? words.stage : words.stageOthers) : null;
  return said || { id: stagePhrase(state.stage) };
}

/** Pure: the second line's words, as the server chose them, or null. */
export function lineWords(state: WorkState): Phrase | null {
  return (state.words && state.words.line) || null;
}

/** Pure: whether the stage asks something of its requester. */
export function asksRequester(state: WorkState | null | undefined): boolean {
  return !!state && (state.stage === 'waiting_for_you' || state.stage === 'stopped');
}

/** Pure: whether its change is merged, or merging: nothing may say Vote on it again. */
export function isSettled(state: WorkState | null | undefined): boolean {
  return !!state && (state.stage === 'live' || state.stage === 'going_live');
}

/**
 * Pure: whether its change is open for votes now, as the server stored it
 * (work_states.vote_open). A settled one never is, whatever an older read
 * of it said.
 */
export function voteOpen(state: WorkState | null | undefined): boolean {
  return !!state && !isSettled(state) && !!(state.change && state.change.voteOpen);
}

/**
 * Pure (10 Dec 2026): whether its plan waits only for its requester's answers
 * to its choices: they said Build it already (#7617), so what it asks of them
 * is an answer, not an OK. Its row keeps `why: 'plan'` (the plan's Build with
 * these hangs off it) and the server says it with the question's words
 * (src/services/work-state.js stagePhrase), which every row carries, the tab's
 * compact ones included: so it is read off those words, as the server chose
 * them, never guessed from the code.
 */
export function waitsForChoices(state: WorkState | null | undefined): boolean {
  if (!state || state.stage !== 'waiting_for_you' || state.why !== 'plan' || !state.words) return false;
  const { stage, stageOthers } = state.words;
  return (!!stage && QUESTION_WORDS.has(stage.id)) || (!!stageOthers && QUESTION_WORDS.has(stageOthers.id));
}

/**
 * Pure: whether it waits for its plan to be OK'd ("Review plan"): only a
 * standing waiting for its requester because of the plan, never one being
 * built, and never a plan they said Build it to that waits only for the
 * answers to its choices (waitsForChoices).
 */
export function waitsForPlan(state: WorkState | null | undefined): boolean {
  return !!state && state.stage === 'waiting_for_you' && state.why === 'plan' && !waitsForChoices(state);
}

/**
 * Pure (10 Dec 2026): whether it waits for its requester's answer: the bot's
 * question, or a plan's choices (waitsForChoices). Said "Waiting for your
 * answer", with Needs reply.
 */
export function waitsForAnswer(state: WorkState | null | undefined): boolean {
  return !!state && state.stage === 'waiting_for_you' && (state.why === 'question' || waitsForChoices(state));
}

const MOVES: ReadonlySet<string> = new Set(['bot', 'requester', 'group', 'builder']);
const CODE = /^[a-z_]{1,40}$/;
const PHRASE_ID = /^[a-z][A-Za-z-]*:[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)+$/;

const recordOf = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const count = (v: unknown) => (Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);
const idOf = (v: unknown) => (v == null ? null : (Number.isSafeInteger(Number(v)) && Number(v) !== 0 ? Number(v) : null));
const flag = (v: unknown) => v === true;

/** Pure: one phrase as the server sent it, or null. */
function phraseOf(input: unknown): Phrase | null {
  const row = recordOf(input);
  if (!row || !PHRASE_ID.test(text(row.id))) return null;
  const valuesIn = recordOf(row.values);
  const values: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(valuesIn || {})) {
    if (typeof value === 'number' && Number.isFinite(value)) values[key] = value;
    else if (typeof value === 'string') values[key] = value.slice(0, 200);
  }
  return Object.keys(values).length ? { id: text(row.id), values } : { id: text(row.id) };
}

/** Pure: a row's words as the server sent them (phrasesOf), or null; also read by a card that carries them. */
export function wordsOf(input: unknown): WorkWords | null {
  const row = recordOf(input);
  const stage = row ? phraseOf(row.stage) : null;
  if (!row || !stage) return null;
  return { stage, stageOthers: phraseOf(row.stageOthers) || stage, line: phraseOf(row.line) };
}

function changeOf(input: unknown): StandingChange | null {
  const row = recordOf(input);
  const id = row ? idOf(row.id) : null;
  if (!row || !id) return null;
  const checks = recordOf(row.checks) || {};
  const votes = recordOf(row.votes) || {};
  const update = text(row.update);
  return {
    id,
    number: idOf(row.number),
    status: text(row.status) || null,
    checks: {
      state: text(checks.state) || null,
      phase: text(checks.phase) || null,
      failing: checks.failing == null ? null : count(checks.failing),
    },
    votes: { yes: count(votes.yes), no: count(votes.no) },
    voteOpen: flag(row.voteOpen),
    firstVersion: flag(row.firstVersion),
    githubHold: flag(row.githubHold),
    shotsHeld: flag(row.shotsHeld),
    conflict: flag(row.conflict),
    update: update === 'queued' || update === 'running' ? update : null,
  };
}

function asksOf(input: unknown): StandingAsks | null {
  const row = recordOf(input);
  if (!row) return null;
  const question = recordOf(row.question);
  const plan = recordOf(row.plan);
  const closeVote = recordOf(row.closeVote);
  const draft = recordOf(row.draft);
  const offers = Array.isArray(row.offers) ? row.offers : [];
  return {
    question: question ? { messageId: idOf(question.messageId), at: text(question.at) || null } : null,
    plan: plan ? {
      version: idOf(plan.version), sessionId: idOf(plan.sessionId), at: text(plan.at) || null, waitingGo: flag(plan.waitingGo),
    } : null,
    closeVote: closeVote && idOf(closeVote.issueId)
      ? { issueId: idOf(closeVote.issueId) as number, yes: count(closeVote.yes), no: count(closeVote.no) }
      : null,
    draft: draft ? { threadId: idOf(draft.threadId) } : null,
    offers: offers.map(recordOf).filter((o): o is Record<string, unknown> => !!o && !!idOf(o.id)).slice(0, 20)
      .map((o) => ({ id: idOf(o.id) as number, kind: text(o.kind).slice(0, 40), expiresAt: text(o.expiresAt) || null })),
    ...(count(row.openOffers) ? { openOffers: count(row.openOffers) } : {}),
    reports: count(row.reports),
  };
}

function saidOf(input: unknown): StandingSaid | null {
  const row = recordOf(input);
  if (!row) return null;
  return {
    messageId: idOf(row.messageId),
    kind: text(row.kind).slice(0, 40) || null,
    at: text(row.at) || null,
    text: text(row.text).slice(0, 200),
  };
}

/**
 * Pure: a standing as the server sent it, field by field, or null for a
 * stage this client does not know (drawn nowhere rather than guessed at).
 *
 * A `why` or a `reason` this build has no name for is kept, as long as it is
 * shaped like a code. It used to be dropped, and with it went what the row
 * meant: a stop for a reason added on the server read here as a stop with no
 * reason at all, so a screen that looks at the code (the plan card, the bot
 * tab's pill) took it for a different state while the row's own words, which
 * the server sends with it, said the new one.
 */
export function normalizeWorkState(input: unknown): WorkState | null {
  const row = recordOf(input);
  if (!row || !isStage(row.stage)) return null;
  const num = (v: unknown) => count(v) || undefined;
  const lineIn = recordOf(row.line);
  const code = text(lineIn?.code);
  const line: WorkLine | null = lineIn && CODE.test(code) ? {
    code,
    ...(num(lineIn.place) ? { place: num(lineIn.place) } : {}),
    ...(num(lineIn.round) ? { round: num(lineIn.round) } : {}),
    ...(num(lineIn.of) ? { of: num(lineIn.of) } : {}),
    ...(num(lineIn.failing) ? { failing: num(lineIn.failing) } : {}),
    ...(num(lineIn.minutes) ? { minutes: num(lineIn.minutes) } : {}),
    ...(num(lineIn.count) ? { count: num(lineIn.count) } : {}),
    ...(text(lineIn.by) ? { by: text(lineIn.by).slice(0, 64) } : {}),
    ...(text(lineIn.text) ? { text: text(lineIn.text).slice(0, 200) } : {}),
    ...(CODE.test(text(lineIn.outdated)) ? { outdated: text(lineIn.outdated) } : {}),
  } : null;
  const words = wordsOf(row.words);
  const change = changeOf(row.change);
  const asks = asksOf(row.asks);
  const said = saidOf(row.said);
  return {
    stage: row.stage,
    why: CODE.test(text(row.why)) ? text(row.why) : null,
    reason: CODE.test(text(row.reason)) ? text(row.reason) : null,
    line,
    whoseMove: MOVES.has(text(row.whoseMove)) ? text(row.whoseMove) as WorkState['whoseMove'] : null,
    since: text(row.since) || null,
    ...(words ? { words } : {}),
    ...(change ? { change } : {}),
    ...(asks ? { asks } : {}),
    ...(said ? { said } : {}),
    ...(CODE.test(text(row.cause)) ? { cause: text(row.cause) } : {}),
  };
}

/** A `work_state` push (services/work-state.js pushOf), as the socket delivers it. */
export interface WorkStatePush {
  type: 'work_state';
  appId: number;
  appSlug: string | null;
  item: { kind: 'request' | 'change'; ref: number; issueNumber: number | null; sessionId: number | null };
  /** The whole standing, as every reader gets it. */
  state: WorkState;
}

/** Pure: whether an events-socket message is a work_state push. */
export function isWorkStatePush(event: unknown): event is WorkStatePush {
  const e = event as WorkStatePush | null;
  return !!e && e.type === 'work_state' && !!e.item && !!e.state && isStage(e.state.stage);
}

/**
 * Pure: whether an events-socket message is a work_state push about one
 * project (by its slug). A push that names no project could be about any of
 * them, so it counts. A project's own Needs you reads its feed again on one
 * (features/review-flow/review-flow.tsx ProjectReviewFlow): a vote that
 * opened is listed without leaving the page.
 */
export function pushIsFor(event: unknown, slug: string): boolean {
  if (!isWorkStatePush(event)) return false;
  return !event.appSlug || event.appSlug === slug;
}

/** Pure: the standing a push carries, with which item it is, or null. */
export function standingOfPush(push: WorkStatePush): Standing | null {
  const state = normalizeWorkState(push.state);
  if (!state) return null;
  return {
    ...state,
    kind: push.item.kind === 'change' ? 'change' : 'request',
    appId: idOf(push.appId),
    issueNumber: idOf(push.item.issueNumber),
    sessionId: idOf(push.item.sessionId),
  };
}

/**
 * Pure: what a push says about a change's vote: its change (by its session
 * id) and whether its vote is open now, or null when it names no change.
 * Read off the stored `voteOpen`; a payload without one (an older server)
 * reads a change row that is not up for a vote as closed to votes.
 */
export function voteNews(push: WorkStatePush): { sessionId: number; open: boolean } | null {
  const standing = standingOfPush(push);
  if (!standing) return null;
  const sessionId = standing.change?.id
    || (standing.kind === 'change' ? idOf(push.item.sessionId) || idOf(push.item.ref) : null);
  if (!sessionId) return null;
  if (standing.change) return { sessionId, open: voteOpen(standing) };
  return standing.kind === 'change' ? { sessionId, open: standing.stage === 'up_for_vote' && !isSettled(standing) } : null;
}

/**
 * T2.12 (19 Nov 2026): whether a push MOVED a change's vote, opened or
 * closed, against `seen` (the caller's own Map of session id to whether its
 * vote was open, which this updates). A change first heard of counts as
 * moved; a push that only moves its line ("About 3 min left") does not, so a
 * screen that reads itself again on vote news reads once per move, not once
 * per push.
 */
export function voteMoved(push: unknown, seen: Map<number, boolean>): boolean {
  if (!isWorkStatePush(push)) return false;
  const news = voteNews(push);
  if (!news) return false;
  const before = seen.get(news.sessionId);
  seen.set(news.sessionId, news.open);
  return before !== news.open;
}

/**
 * 26 Dec 2026: the same for everything else that can wait on a person: whether
 * a push says a request or a change BEGAN or CEASED to wait on somebody (a
 * plan, a hand-back, a build that stopped, checks that failed), against `seen`
 * (the caller's own Map of the item to whether it did). An item first heard of
 * counts as moved, so a plan answered on another device is news here too.
 */
export function asksMoved(push: unknown, seen: Map<string, boolean>): boolean {
  if (!isWorkStatePush(push)) return false;
  const standing = standingOfPush(push);
  if (!standing) return false;
  const asks = standing.stage === 'waiting_for_you' || standing.stage === 'stopped'
    || (standing.stage === 'checking' && FAILING_LINES.has(standing.line?.code || ''));
  const key = `${push.item.kind}:${push.appId}:${push.item.ref}`;
  const before = seen.get(key);
  seen.set(key, asks);
  return before !== asks;
}

/**
 * Pure: the Needs you feed's cards (GET /api/workshop/needs-feed, the
 * server's vote rows) less the Vote card of a change a push says is no
 * longer open for votes (merged, merging, held by GitHub or its shots,
 * closed, an update on its way), or the same list when it holds none.
 * Nothing is remembered: the read that follows brings the card back if its
 * vote opens again.
 */
export function withoutClosedVote<T extends { kind?: string; id?: number | null }>(feed: T[] | null, push: unknown): T[] | null {
  if (!feed || !isWorkStatePush(push)) return feed;
  const news = voteNews(push);
  if (!news || news.open) return feed;
  const kept = feed.filter((item) => !(item.kind === 'proposal' && Number(item.id) === news.sessionId));
  return kept.length === feed.length ? feed : kept;
}
