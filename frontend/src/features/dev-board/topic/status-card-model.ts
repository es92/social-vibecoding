/**
 * THE STATUS CARD OVER THE REPLY BOX (10 Dec 2026). A request's page and a
 * change's own page said where the thread stands in up to four places: the
 * head's pill, a bold line at the foot of the request's card, the timeline's
 * current row with its sentence, and the same bold line again above the reply
 * box. Two of those were headings with nothing under them. The page now says
 * it once, in one card glued above the reply box in every state
 * (./status-card.tsx), as a private thread with Homeroom bot ends on the card
 * of the same work:
 *
 *   ┌ (icon)  Waiting for you to OK the plan              Number 1 in line ┐
 *   │         The plan is ready. It is built once a member presses Build it.│
 *   │ ▬▬▬▬▬  ▬▬▬▬▬  ▭▭▭▭▭  ▭▭▭▭▭  ▭▭▭▭▭                                    │
 *   │ Ask    Plan   Build  Vote   Live                                      │
 *   └ [Build it]  (Read plan)  (Give input on the plan)                     ┘
 *
 * Pure, so tests draw every state without a DOM: from the stored row (the
 * request's own, or the change's), the phase a change is in, and which of
 * the page's real actions this viewer has right now, it says
 *
 *   - which state it is (`key`), and so its icon: a spinner while the bot or
 *     the checks are at it, a hand while it waits on a person, a check once a
 *     step is done (green once live), a cross when something failed, a clock
 *     while it is queued or idle;
 *   - its words: the row's own stage words (lib/work-state.ts, THE RULE), a
 *     short fact at the title's end where there is one, and one sentence
 *     under it, the timeline's own note where it has one;
 *   - the five steps, as the head draws them (./request-steps.ts);
 *   - its buttons, in order, the one thing expected of this viewer first and
 *     marked `primary`; with nothing expected, every button is secondary.
 *
 * It decides nothing a server decides and starts nothing: every action it
 * names is one the page already has (the request's own next step, Build it on
 * the plan, the change's vote, its preview, its tests' layer, Fix it, the
 * reply box), and only the ones the caller says this viewer can press now
 * (`can`) are offered. A state none of them fits shows the card alone.
 */

import { lineWords, stageWords, waitsForAnswer, waitsForChoices, waitsForPlan, type Phrase, type WorkState } from '../../../lib/work-state';
import { FAILING_LINES, NOT_STARTED, READY, WAITING_LINES } from '../../../lib/work-stages';
import { SETTLED_PHASES, failedChecks, failedSentence, failedTitle, failingCount, pastTheVote, stageNote, type ChangePhase, type ChecksFailure, type FailedNext } from './card-model';
import { changeSteps, requestSteps, type RequestSteps } from './request-steps';

/** Every state the card draws. */
export type StatusKey =
  | 'notStarted' | 'reading' | 'planning' | 'question' | 'plan' | 'alreadyWorks' | 'waiting'
  | 'readyToBuild' | 'building' | 'checking' | 'shots' | 'fixing' | 'syncing' | 'waitingFix'
  | 'vote' | 'approved' | 'goingLive' | 'waitingToMerge' | 'stuck' | 'live' | 'stopped' | 'closed';

/** The round icon at the card's start. */
export type StatusIcon = 'working' | 'goingLive' | 'asks' | 'done' | 'live' | 'failed' | 'idle';

/**
 * Every button the card can draw. Each is a press the page already has
 * (./status-card.tsx says which handler); none is invented here.
 */
export type StatusActionId =
  /** A non-member's way in: the platform's Join prompt (lib/join-required.ts). */
  | 'join'
  /** The request's own next step, as its page always worked it out (AppView._requestStatusView `action`). */
  | 'next'
  /** Build it with your own Claude Code: opens its panel on the page (./own-agent-link.tsx). */
  | 'ownAgent'
  /** The reply box, focused. */
  | 'addDetail'
  /**
   * Stop the turn running on it now: Homeroom bot's read, plan, build or
   * fix, a sync with main, the screenshots (POST /api/sessions/:id/stop,
   * ./status-parts.tsx stopButton). The dev chat's Stop did it until #6700.
   */
  | 'stop'
  /**
   * Homeroom bot's progress card for the request (the timeline's layer,
   * ../../messages/bot-track.tsx TrackCard): its stage, its try, its steps
   * and its pictures as it works. A request's page only.
   */
  | 'watch'
  /** The bot's question in the replies, brought into view. */
  | 'readQuestion'
  /** The plan's own Build it (./request-plan.tsx useRequestPlan `build`). */
  | 'build'
  /** The plan, brought into view or opened in the reader. */
  | 'readPlan'
  /** A reply quoting the plan (./request-plan.tsx useRequestPlan `change`). */
  | 'changePlan'
  /**
   * The change's author puts it up for the group's vote: its card's Submit
   * for review (AppView.runChangeAction 'promote'), which the vote panel
   * under its summary offered until 10 Dec 2026.
   */
  | 'propose'
  /**
   * The Testing card's own presses, beside its tests: run them again
   * (AppView.castRecheck), start its preview again, sync it with main
   * (AppView.runChangeAction). The vote panel offered them until 10 Dec 2026.
   */
  | 'rerun'
  /** The change's tests, in the layer the timeline opens. */
  | 'seeChecks'
  | 'seeFailed'
  /** Fix it: Homeroom bot fixes the change's failed tests (./change-head.tsx askFix). */
  | 'fix'
  /**
   * Let it try again: Homeroom bot stopped fixing the change's tests at its
   * own limit, and the person who asked or an admin lets it try once more
   * (AppView.letBotTryAgain, its Testing card's own button).
   */
  | 'tryAgain'
  /** The change's preview (AppView.swapToStagingForSession). */
  | 'tryIt'
  /** The change's vote, opened on Yes or on No (../card/dev-card.tsx VoteButton). */
  | 'approve'
  | 'askChanges'
  /** AppView.retractVote. */
  | 'takeBack'
  /** The change's own page, from a request's page. */
  | 'openChange'
  /** Why it is stuck: the merge card, in the layer. */
  | 'seeMerge'
  /** The project's app, once its change is live. */
  | 'openApp';

export interface StatusInput {
  kind: 'request' | 'change';
  /** The stored row: the request's on a request's page, the change's on its own. Null from an older server. */
  row: WorkState | null;
  /** The viewer asked for it: the row's words are theirs. */
  yours?: boolean;
  /** The request is closed (a request's page). */
  closed?: boolean;
  /**
   * The phase of the change the page is about: the change's own page, or a
   * request's one change. Its own status is newer than any row once it is
   * live, merging, stuck or (on its own page) closed.
   */
  phase?: ChangePhase | null;
  /** Homeroom bot is fixing the change's failed tests, or has stopped (card-model.ts fixStanding). */
  fix?: 'fixing' | 'stopped' | 'waiting' | null;
  /**
   * 11 Dec 2026: what the change's checks came to when they did not pass,
   * as its Testing card says (card-model.ts ChecksFailure): its preview
   * never started, its tests failed, or the run broke. The card then says
   * it in those words (card-model.ts failedChecks).
   */
  failure?: string | null;
  /** A request's page: its thread's changes, for its five steps (./request-steps.ts). */
  changes?: readonly { state?: 'underway' | 'review' | 'merged' | null; liveAt?: string | null }[];
  /** The vote, when it is up for one: the yes it has and the yes it needs. */
  tally?: { yes: number; needed: number } | null;
  /**
   * 11 Dec 2026: how many may still vote on it ("3 waiting"), as its Votes
   * card counts them, when that is known; for the vote at the foot of the
   * description card (`voteRow`).
   */
  waiting?: number | null;
  /** The viewer's own vote on it this round. */
  myVote?: 'yes' | 'no' | null;
  /** When it went live, for "Since Dec 4". */
  liveSince?: string | null;
  /**
   * A line of the page's own facts that the card's words do not say, in the
   * page's own words: a change's vote, how many said yes and no and who,
   * when its countdown ends, why it was closed, when Homeroom's own release
   * goes live. The vote panel under a change's summary said them until
   * 10 Dec 2026, when the card became the one place to vote.
   */
  detail?: string | null;
  /**
   * A request's page: which try Homeroom bot is on (its track's `try`), said
   * as the fact of a working state from the second try on ("Building · Try 2"),
   * as the request card's foot said it until 10 Dec 2026.
   */
  attempt?: number | null;
  /**
   * A request's page: its own sentence about who is on it ("You're working
   * on this.", "zura started this"), when no stored row speaks for it. Said
   * under "Not started yet" in place of the card's own sentence.
   */
  own?: string | null;
  /**
   * 25 Dec 2026: the card is about a group decision's vote, not a change: a
   * vote to close this request, or a decision's own page (./decision-vote.ts).
   * Its vote is drawn as a change's is; only what it is called and what it
   * does differ.
   */
  decision?: DecisionStanding | null;
  /** Who is looking: signed in, and a member of the project's community (null while unknown). */
  viewer: { signedIn: boolean; member: boolean | null };
  /** The actions this viewer can press now, by id: only these are offered. */
  can: Partial<Record<StatusActionId, boolean>>;
}

/** Where a group decision's vote stands, for the card (`StatusInput.decision`). */
export interface DecisionStanding {
  /** Closing the request the page is, or anything else the group decides. */
  about: 'close' | 'other';
  /** How it stands or ended (./governance-model.ts governanceOutcome). */
  outcome: 'open' | 'applying' | 'applied' | 'refused' | 'withdrawn' | 'superseded';
  /** It passed and is being carried out: what is happening, and what that waits on, in the page's own words. */
  applying?: { title: string; sentence: string | null; busy: boolean } | null;
}

export interface StatusAction {
  id: StatusActionId;
  primary: boolean;
}

export interface StatusView {
  key: StatusKey;
  icon: StatusIcon;
  /** The state, in the row's own words (or the page's, for a decision being carried out). */
  title: Phrase | string;
  /** A short fact said at the title's end ("Number 1 in line", "1 of 2 yes"), or null. */
  fact: Phrase | null;
  /** One sentence under the title (a phrase, or the page's own words), or null. */
  sentence: Phrase | string | null;
  /** The page's own facts under the sentence (`StatusInput.detail`), or null. */
  detail: string | null;
  /** The five steps, or null for none (not started, closed). */
  steps: RequestSteps | null;
  /** Its step failed: the lit bar is red. */
  failed: boolean;
  /** The buttons, in order; the primary one, if any, first. */
  actions: StatusAction[];
  /** The primary button's id, or null when nothing is expected of the viewer. */
  primary: StatusActionId | null;
  /** 11 Dec 2026: the vote, while it is open here and this page may cast it; else null (`voteRow`). */
  vote: StatusVote | null;
}

/** Where an open vote stands, for the vote at the foot of the description card. */
export interface StatusVote {
  /** The yes it has and the yes it needs ("1 of 2 yes"), when it counts them. */
  tally: { yes: number; needed: number } | null;
  /** How many may still vote ("3 waiting"), when known. */
  waiting: number | null;
  /** The viewer's own vote this round. */
  mine: 'yes' | 'no' | null;
}

const READ_LINES: ReadonlySet<string> = new Set(['syncing', 'sync_wait']);

/**
 * Pure: the state the card draws, from the stored row by THE RULE (its words
 * give the state), except where the change's own status is newer: once it is
 * live, merging or stuck, and on its own page once it is closed.
 */
export function statusKey(input: Pick<StatusInput, 'kind' | 'row' | 'closed' | 'phase' | 'fix' | 'failure'>): StatusKey {
  const { kind, row, closed = false, phase = null, fix = null } = input;
  if (closed) return 'closed';
  if (phase && SETTLED_PHASES.has(phase) && (phase !== 'closed' || kind === 'change')) {
    return phase === 'live' ? 'live' : phase === 'going' ? 'goingLive' : phase === 'stuck' ? 'stuck' : 'closed';
  }
  // 11 Dec 2026: a row that still says "Up for a vote" once the change's
  // yes votes are in is older than the change: it is Approved, as the
  // timeline says (card-model.ts pastTheVote).
  if (pastTheVote(row, phase)) return fromPhase(phase, fix);
  if (!row) return phase ? fromPhase(phase, fix) : 'notStarted';
  const code = row.line?.code || '';
  const said = row.words?.stage.id || '';
  switch (row.stage) {
    case 'reading':
      return NOT_STARTED.has(code) || said === 'core:work.stage.notStarted' ? 'notStarted' : 'reading';
    case 'planning': return 'planning';
    case 'waiting_for_you':
      // 10 Dec 2026: a plan whose choices are all it waits for asks an
      // answer, as its words say (waitsForAnswer), not the plan's OK.
      return waitsForAnswer(row) ? 'question' : waitsForPlan(row) ? 'plan' : row.why === 'already_works' ? 'alreadyWorks' : 'waiting';
    case 'building':
      return READY.has(code) || said === 'core:work.stage.readyToBuild' ? 'readyToBuild' : 'building';
    case 'checking':
      if (code === 'shots') return 'shots';
      if (code === 'fixing_check') return 'fixing';
      if (READ_LINES.has(code)) return 'syncing';
      if (FAILING_LINES.has(code)) return 'waitingFix';
      // 11 Dec 2026: its preview never started, so nothing is running,
      // whatever the row says is still to come (card-model.ts failedChecks).
      if (failedChecks({ phase, failure: input.failure, fix, row })) return 'waitingFix';
      return 'checking';
    case 'up_for_vote': return 'vote';
    case 'going_live':
      if (code === 'github_wait') return 'waitingToMerge';
      if (code === 'github_stuck') return 'stuck';
      return said === 'core:work.stage.approved' ? 'approved' : 'goingLive';
    case 'live': return 'live';
    case 'stopped': return 'stopped';
    case 'closed': return 'closed';
    default: return 'notStarted';
  }
}

/** A change's state with no stored row (an older server): its phase says it. */
function fromPhase(phase: ChangePhase, fix: StatusInput['fix']): StatusKey {
  switch (phase) {
    case 'vote': return 'vote';
    case 'approved': return 'approved';
    case 'testing': return 'checking';
    case 'failed': return fix === 'fixing' ? 'fixing' : fix === 'stopped' ? 'stopped' : 'waitingFix';
    case 'going': return 'goingLive';
    case 'stuck': return 'stuck';
    case 'live': return 'live';
    default: return 'closed';
  }
}

const WORKING: ReadonlySet<StatusKey> = new Set<StatusKey>(['reading', 'planning', 'building', 'checking', 'shots', 'fixing', 'syncing', 'goingLive']);
const ASKS: ReadonlySet<StatusKey> = new Set<StatusKey>(['question', 'plan', 'alreadyWorks', 'waiting']);
const FAILED: ReadonlySet<StatusKey> = new Set<StatusKey>(['waitingFix', 'stuck', 'stopped']);

/**
 * Pure: the card's icon. A vote asks only a viewer who still has one to cast
 * (`owed`); a viewer who voted, or may not, waits with everyone else. A
 * working stage whose row says it waits (its turn, a limit, credit) is idle.
 */
export function statusIcon(key: StatusKey, { owed = false, waits = false }: { owed?: boolean; waits?: boolean } = {}): StatusIcon {
  if (ASKS.has(key)) return 'asks';
  if (key === 'vote') return owed ? 'asks' : 'idle';
  if (FAILED.has(key)) return 'failed';
  if (key === 'live') return 'live';
  if (key === 'approved') return 'done';
  // 11 Dec 2026: going live is publishing, not still working: its own mark.
  if (key === 'goingLive') return waits ? 'idle' : 'goingLive';
  if (WORKING.has(key)) return waits ? 'idle' : 'working';
  return 'idle';
}

/** The words of a state with no row to say them (a change's phase, or nothing stored yet). */
const KEY_WORDS: Readonly<Record<StatusKey, string>> = Object.freeze({
  notStarted: 'core:work.stage.notStarted',
  reading: 'core:work.stage.reading',
  planning: 'core:work.stage.planning',
  question: 'core:work.why.question',
  plan: 'core:work.why.plan',
  alreadyWorks: 'core:work.why.alreadyWorks',
  waiting: 'core:work.stage.waitingForYou',
  readyToBuild: 'core:work.stage.readyToBuild',
  building: 'core:work.stage.building',
  checking: 'core:work.stage.checking',
  shots: 'core:work.stage.shots',
  fixing: 'core:work.stage.fixing',
  syncing: 'core:work.stage.syncing',
  waitingFix: 'project:topic.rail.waitingFix',
  vote: 'core:work.stage.upForVote',
  approved: 'core:work.stage.approved',
  goingLive: 'core:work.stage.goingLive',
  waitingToMerge: 'core:work.stage.waitingToMerge',
  stuck: 'core:work.stage.stuck',
  live: 'core:work.stage.live',
  stopped: 'core:work.stage.stopped',
  closed: 'core:work.stage.closed',
});

/**
 * The sentence of a state the row has no note for: the four the timeline
 * never explained (not started, syncing, waiting to merge, stuck), and a
 * change's phases from the timeline's own notes. Each id is written whole so
 * the language inventory finds it.
 */
const KEY_NOTES: Readonly<Partial<Record<StatusKey, string>>> = Object.freeze({
  notStarted: 'project:topic.status.note.notStarted',
  syncing: 'project:topic.status.note.syncing',
  waitingToMerge: 'project:topic.status.note.waitingToMerge',
  stuck: 'project:topic.status.note.stuck',
  reading: 'project:topic.rail.note.reading',
  planning: 'project:topic.rail.note.planning',
  question: 'project:topic.rail.note.question',
  plan: 'project:topic.rail.note.plan',
  waiting: 'project:topic.rail.note.waiting',
  alreadyWorks: 'project:topic.rail.note.waiting',
  readyToBuild: 'project:topic.rail.note.building',
  building: 'project:topic.rail.note.building',
  checking: 'project:topic.rail.note.checking',
  shots: 'project:topic.rail.note.shots',
  fixing: 'project:topic.rail.note.fixing',
  waitingFix: 'project:topic.rail.note.waitingFix',
  vote: 'project:topic.rail.note.vote',
  approved: 'project:topic.rail.note.approved',
  goingLive: 'project:topic.rail.note.goingLive',
  live: 'project:topic.rail.note.live',
  stopped: 'project:topic.rail.note.stopped',
  closed: 'project:topic.rail.note.closed',
});

/** The states whose own sentence says more than the row's stage note would. */
const OWN_NOTE: ReadonlySet<StatusKey> = new Set<StatusKey>(['notStarted', 'syncing', 'waitingToMerge', 'stuck']);

/**
 * Pure: the short fact at the title's end. Its place in line; the votes it
 * has of those it needs; how many tests failed, or about how long they have
 * left; since when it is live. Null where there is none.
 */
export function statusFact(key: StatusKey, input: Pick<StatusInput, 'row' | 'tally' | 'liveSince' | 'attempt'>, sinceText?: string | null): Phrase | null {
  const line = input.row?.line || null;
  if (line?.code === 'queued' && line.place) return { id: 'core:work.line.queuedAt', values: { place: line.place } };
  if (key === 'vote' && input.tally && input.tally.needed > 0) {
    return { id: 'project:topic.status.fact.tally', values: { yes: Math.max(0, input.tally.yes), needed: input.tally.needed } };
  }
  if (line?.code === 'checks_failing' && line.failing) return { id: 'core:work.line.checksFailingCount', values: { count: line.failing } };
  if (line?.code === 'checks_running' && line.minutes) return { id: 'core:work.line.checksRunning', values: { count: line.minutes } };
  if (WORKING.has(key) && input.attempt && input.attempt > 1) return { id: 'messages:bot.track.try', values: { number: String(input.attempt) } };
  if (key === 'live' && sinceText) return { id: 'project:topic.card.foot.since', values: { when: sinceText } };
  return null;
}

/** The lines the fact already says, which the sentence does not say again. */
const FACT_LINES: ReadonlySet<string> = new Set(['queued', 'checks_failing', 'checks_running']);

/**
 * Pure: the one sentence under the title. Nobody's bot on it, the page's own
 * words for who is (`own`); after the viewer's own vote, that they voted;
 * else the row's own second line, unless the fact already says it; else the
 * timeline's note for the stage, or the card's own for the four states the
 * timeline never explained.
 */
export function statusSentence(key: StatusKey, input: Pick<StatusInput, 'row' | 'myVote' | 'own'>): Phrase | string | null {
  if (key === 'notStarted' && input.own) return input.own;
  if (key === 'vote' && input.myVote === 'yes') return { id: 'project:topic.status.note.youApproved' };
  if (key === 'vote' && input.myVote === 'no') return { id: 'project:topic.status.note.youAskedChanges' };
  const row = input.row;
  if (OWN_NOTE.has(key)) return { id: KEY_NOTES[key] as string };
  if (row && !FACT_LINES.has(row.line?.code || '')) {
    const line = lineWords(row);
    if (line) return line;
  }
  if (row) {
    const note = stageNote(row);
    if (note) return note;
  }
  const own = KEY_NOTES[key];
  return own ? { id: own } : null;
}

/**
 * Each state's buttons, in the order the card draws them: the one the state
 * expects of the viewer first (`EXPECTED`), then the presses that change
 * something, then the ones that only read. Only those the viewer can press
 * now (`can`) are drawn.
 *
 * 10 Dec 2026, the card as the one place to act:
 *   - A change's vote is cast here in every state its vote is open in
 *     (Approve, Take back my vote), as the vote panel under its summary
 *     allowed until then, tests running or failed included. Ask for changes
 *     is here too, but it opens the private chat with Homeroom bot and casts
 *     no vote (AppView.askBotForChanges).
 *   - Its author's Submit for review (`propose`) and its Testing card's own
 *     presses (`rerun`) are here too, for the same reason.
 *   - The presses PR #7620 left out: Stop while a turn runs on it, Watch it
 *     work while Homeroom bot reads, plans or builds a request, and Let it
 *     try again once the bot stopped fixing its tests.
 */
export const STATE_ACTIONS: Readonly<Record<StatusKey, readonly StatusActionId[]>> = Object.freeze({
  // Read plan stays on offer before a change is built whenever a plan was
  // posted (the request card's foot offered it, until 10 Dec 2026).
  notStarted: ['next', 'ownAgent', 'readPlan'],
  reading: ['stop', 'addDetail', 'watch', 'readPlan'],
  planning: ['stop', 'addDetail', 'watch', 'readPlan'],
  // `build` and `changePlan` only for a plan's choices (statusActions):
  // picked in the plan's card, Build with these sends them.
  question: ['next', 'build', 'readQuestion', 'readPlan', 'changePlan'],
  plan: ['build', 'readPlan', 'changePlan'],
  alreadyWorks: ['next', 'readPlan'],
  waiting: ['next', 'readPlan'],
  readyToBuild: ['watch', 'readPlan'],
  building: ['stop', 'propose', 'watch', 'readPlan'],
  checking: ['approve', 'askChanges', 'takeBack', 'propose', 'rerun', 'seeChecks', 'tryIt'],
  shots: ['approve', 'askChanges', 'takeBack', 'stop', 'propose', 'rerun', 'seeChecks', 'tryIt'],
  // Its re-run is drawn while Homeroom bot fixes it, disabled with the
  // reason (a re-run would restart the fix), as the vote panel drew it.
  fixing: ['approve', 'askChanges', 'takeBack', 'stop', 'rerun', 'seeFailed'],
  syncing: ['approve', 'askChanges', 'takeBack', 'stop', 'propose', 'rerun', 'openChange'],
  waitingFix: ['fix', 'tryAgain', 'approve', 'askChanges', 'takeBack', 'rerun', 'seeFailed'],
  // Read plan last: a request whose row is up for a vote before its thread
  // shows the change still offers the plan it was voted on.
  vote: ['approve', 'askChanges', 'takeBack', 'propose', 'rerun', 'tryIt', 'readPlan'],
  approved: ['rerun', 'tryIt', 'openChange'],
  goingLive: ['openChange'],
  waitingToMerge: ['openChange'],
  stuck: ['seeMerge', 'openChange'],
  live: ['openApp'],
  stopped: ['next', 'tryAgain', 'approve', 'askChanges', 'takeBack', 'rerun', 'seeFailed', 'readPlan'],
  closed: ['next'],
});

/**
 * The one thing each state expects of the viewer, when it expects anything:
 * the first of these they can press is the card's primary button, filled
 * and first. A vote expects one only until they have voted
 * (`statusActions`). States missing here expect nothing of anybody reading:
 * every button is secondary.
 */
export const EXPECTED: Readonly<Partial<Record<StatusKey, readonly StatusActionId[]>>> = Object.freeze({
  notStarted: ['next'],
  question: ['next'],
  plan: ['build'],
  alreadyWorks: ['next'],
  waiting: ['next'],
  // Its author fixes it; Homeroom bot's change that stopped, its requester
  // or an admin lets it try again.
  waitingFix: ['fix', 'tryAgain'],
  vote: ['approve'],
  stuck: ['seeMerge'],
  live: ['openApp'],
  stopped: ['next', 'tryAgain'],
});

/**
 * 25 Dec 2026: the buttons while the card is about a group decision's vote:
 * the vote first, as a change's, then, on a request being voted closed, what
 * its page offers all the same until it is. Once the vote has ended there is
 * nothing left to press.
 */
export const DECISION_ACTIONS: readonly StatusActionId[] = Object.freeze(['approve', 'takeBack', 'next', 'stop', 'ownAgent', 'readQuestion', 'readPlan'] as const);

/** What a non-member may still press: everything that only reads or moves the page. */
const READS: ReadonlySet<StatusActionId> = new Set<StatusActionId>(['readQuestion', 'readPlan', 'seeChecks', 'seeFailed', 'tryIt', 'openChange', 'seeMerge', 'openApp', 'watch']);

/** Pure: whether an action takes part (a write a non-member is refused) rather than reads. */
export function takesPart(id: StatusActionId): boolean {
  return !READS.has(id) && id !== 'join';
}

/**
 * Pure: the card's buttons for a state and a viewer, primary first.
 *
 *   - A signed-out visitor gets none.
 *   - A non-member keeps the ones that only read; the ones that take part
 *     (answering, building, voting, a reply) give way to one Join, which is
 *     the primary button when the state expected one of them.
 *   - A member gets each of the state's actions they can press now (`can`);
 *     the one the state expects of them is primary.
 */
export function statusActions(key: StatusKey, input: Pick<StatusInput, 'viewer' | 'can' | 'myVote' | 'decision'> & { row?: WorkState | null }): StatusAction[] {
  const { viewer, can } = input;
  if (!viewer.signedIn) return [];
  // Once they voted, Take back my vote stands where Approve and Ask for
  // changes were, in every state the vote is open in.
  const voted = !!input.myVote;
  // 10 Dec 2026: the question a plan's choices ask is answered in the plan's
  // own card, and its Build with these is the answer (lib/work-state.ts
  // waitsForChoices). A question of the bot's is answered in the replies,
  // whatever plan waits beside it (#6219).
  const choices = key === 'question' && waitsForChoices(input.row);
  const offered = !input.decision ? STATE_ACTIONS[key] : input.decision.outcome === 'open' ? DECISION_ACTIONS : [];
  const wanted = offered.filter((id) => {
    if (voted && (id === 'approve' || id === 'askChanges')) return false;
    if (!voted && id === 'takeBack') return false;
    if (key === 'question' && (id === 'build' || id === 'changePlan') && !choices) return false;
    return !!can[id];
  });
  const outsider = viewer.member === false;
  const kept = outsider ? wanted.filter((id) => !takesPart(id)) : wanted;
  const joins = outsider && wanted.some(takesPart) && !!can.join;
  const expected: StatusActionId | null = key === 'vote' && voted ? null : choices ? 'build' : (EXPECTED[key] || []).find((id) => wanted.includes(id)) || null;
  let primary: StatusActionId | null = null;
  if (expected && wanted.includes(expected)) primary = outsider && takesPart(expected) ? (joins ? 'join' : null) : expected;
  const ids: StatusActionId[] = joins ? ['join', ...kept] : kept;
  const ordered = primary ? [primary, ...ids.filter((id) => id !== primary)] : ids;
  return ordered.map((id) => ({ id, primary: id === primary }));
}

/**
 * Pure (11 Dec 2026): the short fact beside a failure's title: the row's own
 * line where it says more than that its tests fail ("Homeroom bot couldn't
 * fix it"); never the count of failed tests, which the sentence says.
 */
function failedFact(row: WorkState | null): Phrase | null {
  const code = row?.line?.code || '';
  if (!row || !code || FACT_LINES.has(code)) return null;
  return lineWords(row);
}

/** Pure: what the viewer can press about a failure, as the card offers it: Fix it, else the re-run. */
function failedNext(actions: readonly StatusAction[]): FailedNext {
  if (actions.some((a) => a.id === 'fix')) return 'fix';
  if (actions.some((a) => a.id === 'rerun')) return 'rerun';
  return null;
}

/** The state a decision's vote draws as, and its icon where the state's own would be wrong. */
const DECISION_STATES: Readonly<Record<DecisionStanding['outcome'], { key: StatusKey; icon?: StatusIcon }>> = Object.freeze({
  open: { key: 'vote' },
  applying: { key: 'goingLive', icon: 'working' },
  applied: { key: 'closed', icon: 'done' },
  refused: { key: 'closed' },
  withdrawn: { key: 'closed' },
  superseded: { key: 'closed' },
});

/** What a decision's vote is called while it is open, and what a vote on it does, by what it is about. */
const DECISION_WORDS: Readonly<Record<DecisionStanding['about'], { title: string; open: string; yes: string; no: string }>> = Object.freeze({
  close: Object.freeze({
    title: 'project:topic.thread.pill.close',
    open: 'project:topic.thread.close.note',
    yes: 'project:topic.status.note.closeYes',
    no: 'project:topic.status.note.closeNo',
  }),
  other: Object.freeze({
    title: 'core:work.stage.upForVote',
    open: 'project:topic.status.note.decision',
    yes: 'project:topic.status.note.decisionYes',
    no: 'project:topic.status.note.decisionNo',
  }),
});

/** How a decision's vote ended, said as the card's title. */
const DECISION_ENDINGS: Readonly<Record<DecisionStanding['about'], Readonly<Record<Exclude<DecisionStanding['outcome'], 'open'>, string>>>> = Object.freeze({
  close: Object.freeze({
    applying: 'project:topic.decision.outcome.applying',
    applied: 'project:topic.thread.close.closedByVote',
    refused: 'project:topic.thread.close.keptOpen',
    withdrawn: 'project:topic.thread.close.keptOpen',
    superseded: 'project:topic.thread.close.closedElsewhere',
  }),
  other: Object.freeze({
    applying: 'project:topic.decision.outcome.applying',
    applied: 'project:topic.decision.outcome.applied',
    refused: 'project:topic.decision.outcome.refused',
    withdrawn: 'project:topic.decision.outcome.withdrawn',
    superseded: 'project:topic.decision.outcome.superseded',
  }),
});

/**
 * Pure: the vote, while this page may still cast one or take one back
 * (`open`: the state offers it). Ask for changes casts no vote since #7681:
 * it opens the chat with Homeroom bot, and is offered only beside a vote
 * that can be cast.
 */
function voteOfCard(input: StatusInput, open: boolean): StatusVote | null {
  if (!open || !(input.can.approve || input.can.takeBack)) return null;
  return {
    tally: input.tally && input.tally.needed > 0 ? { yes: Math.max(0, input.tally.yes), needed: input.tally.needed } : null,
    waiting: input.waiting && input.waiting > 0 ? Math.floor(input.waiting) : null,
    mine: input.myVote || null,
  };
}

const detailOf = (input: StatusInput): string | null => (input.detail && input.detail.trim() ? input.detail.trim() : null);

/**
 * Pure: the card while it is about a group decision's vote. Its buttons, its
 * tally, its icon and its vote are read as a change's are (`statusActions`,
 * `statusFact`, `statusIcon`, `voteOfCard`); its words say what is decided,
 * and it draws no five steps: a decision is never planned or built.
 */
function decisionView(input: StatusInput, decision: DecisionStanding): StatusView {
  const { key, icon } = DECISION_STATES[decision.outcome];
  const open = decision.outcome === 'open';
  const words = DECISION_WORDS[decision.about];
  const actions = statusActions(key, input);
  const owed = open && !input.myVote && actions.some((a) => a.id === 'approve');
  const applying = decision.outcome === 'applying' ? decision.applying || null : null;
  const ending = open ? null : DECISION_ENDINGS[decision.about][decision.outcome as Exclude<DecisionStanding['outcome'], 'open'>];
  return {
    key,
    icon: applying && !applying.busy ? 'idle' : icon || statusIcon(key, { owed }),
    title: applying ? applying.title : { id: ending || words.title },
    fact: input.tally && input.tally.needed > 0 ? statusFact('vote', { row: null, tally: input.tally }) : null,
    sentence: applying ? applying.sentence
      : open ? { id: input.myVote === 'yes' ? words.yes : input.myVote === 'no' ? words.no : words.open } : null,
    detail: detailOf(input),
    steps: null,
    failed: false,
    actions,
    primary: actions.find((a) => a.primary)?.id || null,
    vote: voteOfCard(input, open),
  };
}

/** Pure: the card for one thread, whole. */
export function statusView(input: StatusInput, sinceText: string | null = null): StatusView {
  if (input.decision) return decisionView(input, input.decision);
  const key = statusKey(input);
  // 11 Dec 2026: a row the change's vote has overtaken says nothing more
  // (card-model.ts pastTheVote): its words, its line and its note are the
  // phase's own, as the timeline's are.
  const over = pastTheVote(input.row, input.phase);
  const said: StatusInput = over ? { ...input, row: null } : input;
  const row = said.row;
  const code = row?.line?.code || '';
  // 11 Dec 2026 (PR 7721's page): checks that did not pass say what
  // happened ("Preview didn't start", "Tests failed") and what to press,
  // never "Checking" and "Its tests are running" beside a red cross.
  const failure: ChecksFailure | null = failedChecks({ phase: input.phase, failure: input.failure, fix: input.fix, row });
  // The row gives the words, unless the change's own status is newer, or
  // nothing is stored yet.
  const settled = !!input.phase && SETTLED_PHASES.has(input.phase) && (input.phase !== 'closed' || input.kind === 'change');
  const rowSays = !!row && !settled && !input.closed;
  const title: Phrase = failure ? failedTitle(failure)
    : rowSays ? stageWords(row!, { yours: input.yours !== false }) : { id: KEY_WORDS[key] };
  const actions = statusActions(key, said);
  const owed = key === 'vote' && !input.myVote && actions.some((a) => a.id === 'approve');
  const steps = key === 'notStarted' || key === 'closed' ? null
    : input.kind === 'change' || over ? (input.phase ? changeSteps(input.phase) : null)
      : requestSteps({ standing: row, changes: input.changes || [], closed: !!input.closed });
  return {
    key,
    icon: statusIcon(key, { owed, waits: rowSays && WAITING_LINES.has(code) }),
    title,
    fact: failure ? failedFact(row) : statusFact(key, said, sinceText),
    sentence: failure ? failedSentence(failure, { count: failingCount(row), next: failedNext(actions) }) : statusSentence(key, said),
    detail: detailOf(input),
    steps,
    failed: FAILED.has(key),
    actions,
    primary: actions.find((a) => a.primary)?.id || null,
    vote: voteOfCard(input, STATE_ACTIONS[key].includes('approve')),
  };
}

// ── The vote at the foot of the description card ─────────────────────────

/**
 * The card's presses the description card repeats while a vote is open: the
 * vote itself (Join in its place for a non-member), Take back my vote once
 * cast, and Try it beside them. Nothing else of the card's.
 */
export const VOTE_ROW_ACTIONS: ReadonlySet<StatusActionId> = new Set<StatusActionId>(['join', 'approve', 'askChanges', 'takeBack', 'tryIt']);

export interface VoteRow {
  /** The card's own buttons for the vote, in the card's order, its primary kept. */
  actions: StatusAction[];
  /** Where the vote stands, as short facts: "1 of 2 yes", "3 waiting", the viewer's own vote. */
  facts: Phrase[];
}

/**
 * Pure (11 Dec 2026): what the description card says and offers of an open
 * vote, from the status card's own view, so its buttons are the card's
 * (same actions, same words, same primary) and never a second vote. Null
 * when the card offers no vote to this viewer: nothing to cast, take back or
 * join for, or no vote open. Ask for changes rides with the vote where the
 * card offers it, but is no vote of its own. Whether it is drawn at all is the page's
 * layout's to say (./status-card.tsx StatusVoteRow): only while the card
 * itself is out of view with the thread scrolled to its top. While the vote
 * is the state's main action, or the viewer's vote is cast, always instead
 * (`actionRow`, ./action-places.ts).
 */
export function voteRow(view: StatusView): VoteRow | null {
  const vote = view.vote;
  if (!vote) return null;
  const actions = view.actions.filter((a) => VOTE_ROW_ACTIONS.has(a.id));
  if (!actions.some((a) => a.id === 'approve' || a.id === 'takeBack' || a.id === 'join')) return null;
  const facts: Phrase[] = [];
  if (vote.tally) facts.push({ id: 'project:topic.status.fact.tally', values: { yes: vote.tally.yes, needed: vote.tally.needed } });
  if (vote.waiting) facts.push({ id: 'changes:page.votes.facts.waiting', values: { count: vote.waiting } });
  // The viewer's own vote, said only to one who can cast it (a non-member is offered Join).
  if (actions.some((a) => a.id === 'approve' || a.id === 'takeBack')) {
    facts.push({
      id: vote.mine === 'yes' ? 'changes:page.votes.facts.youSaidYes'
        : vote.mine === 'no' ? 'changes:page.votes.facts.youSaidNo' : 'changes:page.votes.facts.notVoted',
    });
  }
  return { actions, facts };
}

/**
 * 11 Dec 2026, later: the buttons that belong beside a main action in the
 * description card, as Try it sits beside Vote. Each is one of the card's
 * own, drawn only where the card offers it; the rest of the card's buttons
 * (Stop, Watch it work, the tests' own presses) stay in the card.
 */
export const ROW_COMPANIONS: Readonly<Partial<Record<StatusActionId, readonly StatusActionId[]>>> = Object.freeze({
  next: ['readQuestion', 'readPlan'],
  build: ['readPlan', 'changePlan'],
  fix: ['seeFailed'],
  tryAgain: ['seeFailed'],
  join: ['tryIt', 'readPlan'],
});

/**
 * Pure (11 Dec 2026, later): the description card's action row. Where the
 * vote is what the row is about (the vote is open and its own buttons hold
 * the card's main one, or there is no main one), the vote's row
 * (`voteRow`). Otherwise, for a state that expects something of the viewer,
 * its main button first and the ones that belong beside it
 * (`ROW_COMPANIONS`), in the card's order, with no facts: where the thread
 * stands is said once, by the card. Null when there is neither.
 */
export function actionRow(view: StatusView): VoteRow | null {
  const vote = voteRow(view);
  const main = view.primary;
  if (!main || (vote && vote.actions.some((a) => a.id === main))) return vote;
  const beside = ROW_COMPANIONS[main] || [];
  const actions = view.actions.filter((a) => a.id === main || beside.includes(a.id));
  return { actions: [...actions.filter((a) => a.id === main), ...actions.filter((a) => a.id !== main)], facts: [] };
}
