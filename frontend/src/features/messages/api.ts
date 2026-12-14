import { normalizeWorkState, wordsOf } from '../../lib/work-state';
import type {
  BotLiveWork,
  BotLineWords,
  BotOutcome,
  BotPlanOffer,
  BotPressed,
  DesignPin,
  PreviewPin,
  ShowingRef,
  ConversationDetail,
  ConversationMember,
  ConversationMessage,
  ConversationSummary,
  ConversationUser,
  HomeroomBotActivity,
  HomeroomBotActivityOutcome,
  HomeroomBotActivityRead,
  HomeroomBotDraftNow,
  HomeroomBotJob,
  HomeroomBotAction,
  HomeroomBotGoesLive,
  HomeroomBotMeta,
  HomeroomBotPlan,
  HomeroomBotPlanQuestion,
  HomeroomBotReadyNow,
  HomeroomBotWaits,
  HomeroomBotWork,
  BotFiledLimit,
  BotFiledNext,
  BotSlotEntry,
  BotSlotsView,
  BotTrack,
  BotTrackStep,
  MessageAttachment,
  DiscussionMessage,
  DiscussionState,
  MessageReaction,
  MessageThreadSummary,
  SharedObjectCard,
  SharedObjectReference,
  ThreadRootRef,
  UserSearchResult,
  HomeroomBotCard,
  HomeroomBotLooked,
} from './types';
import { t, errorText } from '../../lib/i18n/runtime';
import { countOf } from './approval-words';
import { forgetKept, keepCopy, keepRecent, keptCopy } from '../../lib/kept-copies';
import { releaseOf } from '../../lib/release-eta';
import type { HomeroomLink } from './homeroom-links';
import { botRowPreview, plainText } from './plain-text';
import { validAnchor } from '../artifact/frame-doc';

const MAX_ID = 2_147_483_647;

type JsonRecord = Record<string, unknown>;

export class MessagesApiError extends Error {
  readonly status: number;
  /** The server's code for a refusal, when it gave one (a bot card's tap: expired, retired, already_decided, ...). */
  readonly code: string | null;
  /** Why, for a code that has one (a retired card's reason). */
  readonly reason: string | null;
  constructor(status: number, message: string, code: string | null = null, reason: string | null = null) {
    super(message);
    this.name = 'MessagesApiError';
    this.status = status;
    this.code = code;
    this.reason = reason;
  }
}

function record(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function bool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function strictId(value: unknown): number | null {
  const raw = typeof value === 'string' ? value : String(value ?? '');
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id <= MAX_ID ? id : null;
}

/**
 * A read cursor: a message id, or 0 for "read nothing yet", which a strict
 * id refuses. Null when the server did not say (an invitation, an older
 * server), so the conversation opens at its newest message as it always did.
 */
function readCursor(value: unknown): number | null {
  if (value === 0 || value === '0') return 0;
  return strictId(value);
}

function dateText(value: unknown): string {
  const candidate = text(value);
  return candidate || new Date(0).toISOString();
}

function pick(source: JsonRecord, ...keys: string[]): unknown {
  for (const key of keys) {
    if (source[key] !== undefined) return source[key];
  }
  return undefined;
}

export function normalizeUser(input: unknown): ConversationUser {
  const row = record(input);
  const username = pick(row, 'username', 'name');
  return {
    id: strictId(pick(row, 'id', 'userId', 'user_id')) || 0,
    username: typeof username === 'string' ? username : t('messages:api.unknownUser'),
    // No username came with the row: `username` is a stand-in, never a name in a sentence.
    ...(typeof username === 'string' ? {} : { unnamed: true }),
    avatarUrl: text(pick(row, 'avatarUrl', 'avatar_url')) || null,
    // #3624: a platform account (the Homeroom bot). Named here, or dropped.
    ...(pick(row, 'bot') === true ? { bot: true } : {}),
    // B5: and the name it is shown by, for a platform account only.
    ...(pick(row, 'bot') === true && text(pick(row, 'displayName')) ? { displayName: text(pick(row, 'displayName')).slice(0, 80) } : {}),
  };
}

const BOT_QUESTION_STATES = new Set(['open', 'answered', 'closed']);
// B3: the kinds of button the client knows how to press (types.ts
// HomeroomBotAction). An unknown one is dropped, never drawn as a dead button.
// B7: a change's ready card adds three: its preview (Try it), the person's
// own Yes (Approve) and a reply quoting the card (Change something).
// #4231: and `invite`, under a new project's first version going live.
// 1 Nov 2026: `design` (the screen picker) retired: the bot draws a screen
// from words now, and an old Pick the screen button is no longer drawn.
// `make` opens the sheet that makes a project from a design (./bot-make.tsx).
// 4 Dec 2026 (one thread, every step): `nudge` reminds the people a change waits on.
const BOT_ACTION_TYPES = new Set(['server', 'open', 'prompt', 'preview', 'vote', 'reply', 'invite', 'make', 'nudge']);
const MAX_BOT_ACTIONS = 3;

/** B3: a bot message's buttons, as types.ts HomeroomBotAction: at most three, one primary. */
function normalizeBotActions(input: unknown): HomeroomBotAction[] {
  const out: HomeroomBotAction[] = [];
  let primary = false;
  for (const entry of array(input)) {
    if (out.length >= MAX_BOT_ACTIONS) break;
    const row = record(entry);
    const id = text(pick(row, 'id')).slice(0, 40);
    const label = text(pick(row, 'label')).slice(0, 60);
    const type = text(pick(row, 'type'));
    if (!id || !label || !BOT_ACTION_TYPES.has(type)) continue;
    const target = type === 'open' ? inAppHref(pick(row, 'target')) : null;
    if (type === 'open' && !target) continue;
    // B7: the change a preview or a vote is of, and the version a vote is for.
    const ofChange = type === 'preview' || type === 'vote' || type === 'nudge';
    const sessionId = ofChange ? strictId(pick(row, 'sessionId')) : null;
    if (ofChange && !sessionId) continue;
    const epoch = type === 'vote' && Number.isInteger(pick(row, 'epoch')) ? Number(pick(row, 'epoch')) : null;
    const style = pick(row, 'style') === 'primary' && !primary ? 'primary' : 'secondary';
    if (style === 'primary') primary = true;
    out.push({
      id, label, style, type: type as HomeroomBotAction['type'],
      ...(target ? { target } : {}),
      ...(sessionId ? { sessionId } : {}),
      ...(epoch !== null ? { epoch } : {}),
      ...(type === 'prompt' && pick(row, 'quote') === true ? { quote: true } : {}),
      // #5506: Try it for someone who does not build there: the look-only preview.
      ...(type === 'preview' && pick(row, 'readOnly') === true ? { readOnly: true } : {}),
    });
  }
  return out;
}

/** B6: a plan's choices, or two questions: each with two to four answers, the suggested one first. */
function normalizePlanQuestions(input: unknown): HomeroomBotPlanQuestion[] {
  const out: HomeroomBotPlanQuestion[] = [];
  for (const entry of array(input)) {
    if (out.length >= (out[0]?.contractVersion === 2 ? 3 : 2)) break;
    const row = record(entry);
    const question = text(pick(row, 'question')).slice(0, 300);
    const answers = array(pick(row, 'answers')).filter((a): a is string => typeof a === 'string' && !!a.trim()).slice(0, 4);
    const accessId = text(pick(row, 'accessId'));
    if (question && answers.length >= 2) out.push({ question, answers,
      ...(/^members:[a-f0-9-]{36}$/.test(accessId) ? {
        accessId, solo: pick(row, 'solo') === true,
        ...(pick(row, 'contractVersion') === 2 ? { contractVersion: 2 as const } : {}),
      } : {}),
    });
  }
  return out;
}

/**
 * B6: a first version's plan, or null: at most five bullets. #4488: or a
 * complicated change's, with the spec version it asks about. Until 20 Oct
 * 2026 both were dropped here, so the card's note never showed and it could
 * not show its plan (request #5580's card).
 */
function normalizePlan(input: unknown): HomeroomBotPlan | null {
  const row = record(input);
  const bullets = array(pick(row, 'bullets')).filter((b): b is string => typeof b === 'string' && !!b.trim()).slice(0, 5);
  if (!bullets.length) return null;
  const plan: HomeroomBotPlan = { bullets, questions: normalizePlanQuestions(pick(row, 'questions')) };
  if (pick(row, 'complicated') !== true) return plan;
  const spec = record(pick(row, 'spec'));
  const sessionId = strictId(pick(spec, 'sessionId'));
  const version = strictId(pick(spec, 'version'));
  // #6220: the card's own text, when the plan writer wrote it.
  const cardRow = record(pick(row, 'card'));
  const lines = array(pick(cardRow, 'lines')).map(record)
    .map((line) => ({ n: strictId(pick(line, 'n')), text: typeof pick(line, 'text') === 'string' ? String(pick(line, 'text')).trim() : '' }))
    .filter((line) => !!line.text).slice(0, 6);
  const summary = typeof pick(cardRow, 'summary') === 'string' ? String(pick(cardRow, 'summary')).trim() : '';
  return {
    ...plan, complicated: true, ...(sessionId && version ? { spec: { sessionId, version } } : {}),
    ...(lines.length ? { card: { summary, lines } } : {}),
    // 10 Dec 2026: Build it said already; only its choices are asked.
    ...(pick(row, 'choicesOnly') === true && plan.questions.length ? { choicesOnly: true } : {}),
  };
}

/**
 * B7: what happens next to a change its person approved, from a ready
 * card's metadata or the vote's own answer (services/homeroom-bot-dm.js
 * goesLiveAfterYes), or null for anything else.
 */
export function normalizeGoesLive(input: unknown): HomeroomBotGoesLive | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const row = record(input);
  if (pick(row, 'soon') === true) return { soon: true, at: null, missing: 0, waitingOn: [], more: 0 };
  if (pick(row, 'soon') !== false) return null;
  const at = text(pick(row, 'at'));
  const waits = waitsOf(pick(row, 'waits'));
  return {
    soon: false,
    at: at && Number.isFinite(Date.parse(at)) ? at : null,
    missing: Math.max(Math.floor(Number(pick(row, 'missing')) || 0), 0),
    waitingOn: array(pick(row, 'waitingOn')).filter((u): u is string => typeof u === 'string' && !!u).slice(0, 3),
    more: Math.max(Math.floor(Number(pick(row, 'more')) || 0), 0),
    ...(waits ? { waits } : {}),
  };
}

/**
 * Review A3: what an approved change's stored work state says it still
 * waits on (services/homeroom-bot-dm.js waitsBeforeLive): its stage, its
 * line's code and the row's own words. Null without a stage and words.
 */
function waitsOf(input: unknown): HomeroomBotWaits | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const row = record(input);
  const stage = text(pick(row, 'stage'));
  const words = wordsOf(pick(row, 'words'));
  if (!stage || !words) return null;
  const lineRow = pick(row, 'line');
  const code = lineRow && typeof lineRow === 'object' && !Array.isArray(lineRow) ? text(pick(record(lineRow), 'code')) : '';
  return { stage, line: code ? { code } : null, words };
}

/**
 * #3624: the Homeroom bot's structured part of a message (services/
 * conversations.js publicMetadata), field by field like everything else
 * here: its question, the answers to tap and their state. Null for any
 * message without one.
 */
export function normalizeBotMeta(input: unknown): { homeroomBot: HomeroomBotMeta } | null {
  const bot = record(pick(record(input), 'homeroomBot'));
  const kind = text(pick(bot, 'kind'));
  if (!kind) return null;
  const issueNumber = strictId(pick(bot, 'issueNumber'));
  const status = text(pick(bot, 'status'));
  const optional = (key: string) => text(pick(bot, key)) || undefined;
  const answers = array(pick(bot, 'answers')).filter((a): a is string => typeof a === 'string' && !!a.trim()).slice(0, 6);
  const actions = normalizeBotActions(pick(bot, 'actions'));
  const actionId = strictId(pick(bot, 'actionId'));
  const plan = normalizePlan(pick(bot, 'plan'));
  const questions = normalizePlanQuestions(pick(bot, 'questions'));
  const choices = array(pick(bot, 'choices')).filter((c): c is string => typeof c === 'string').slice(0, 2);
  const readyRow = pick(bot, 'ready');
  // What does not work yet, when its before & after shots showed a change failing.
  const broken = readyRow && typeof readyRow === 'object'
    ? array(pick(record(readyRow), 'broken')).filter((b): b is string => typeof b === 'string' && !!b.trim()).slice(0, 3)
    : [];
  // How many more approvals it needed, and in all, when it was sent: absent on older cards.
  const missing = readyRow && typeof readyRow === 'object' ? countOf(pick(record(readyRow), 'missing')) : null;
  const needed = readyRow && typeof readyRow === 'object' ? countOf(pick(record(readyRow), 'needed')) : null;
  const ready = readyRow && typeof readyRow === 'object' ? {
    group: pick(record(readyRow), 'group') === true,
    last: pick(record(readyRow), 'last') === true,
    waitingOn: array(pick(record(readyRow), 'waitingOn')).filter((u): u is string => typeof u === 'string' && !!u).slice(0, 3),
    more: Math.max(Number(pick(record(readyRow), 'more')) || 0, 0),
    ...(missing !== null ? { missing } : {}),
    ...(needed !== null ? { needed } : {}),
    ...(broken.length ? { broken } : {}),
  } : null;
  const goesLive = normalizeGoesLive(pick(bot, 'goesLive'));
  // C2.4: the project a design's card offers to make, and what it made.
  const makeRow = record(pick(bot, 'makeProject'));
  const makeRoot = strictId(pick(makeRow, 'rootId'));
  const makeName = text(pick(makeRow, 'name')).slice(0, 60);
  // #6783: a New project card carries what it will do, and needs no design
  // (nor a name: the sheet's own box asks for it then).
  const makeBrief = text(pick(makeRow, 'brief')).slice(0, 4000);
  const makeProject = makeRoot && (makeName || makeBrief)
    ? {
      name: makeName, rootId: makeRoot, version: strictId(pick(makeRow, 'version')),
      ...(makeBrief ? { brief: makeBrief } : {}),
      // K (20 Nov 2026): one of the thread's artifacts after its first; none is the first.
      ...(strictId(pick(makeRow, 'artifactId')) ? { artifactId: strictId(pick(makeRow, 'artifactId'))! } : {}),
    } : null;
  return {
    homeroomBot: {
      kind,
      appSlug: optional('appSlug'),
      appName: optional('appName'),
      ...(strictId(pick(bot, 'designVersion')) ? { designVersion: strictId(pick(bot, 'designVersion'))! } : {}),
      // 20 Nov 2026 (live-draft review, K): which of the thread's artifacts the version is of; none means its first.
      ...(strictId(pick(bot, 'artifactId')) ? { artifactId: strictId(pick(bot, 'artifactId'))! } : {}),
      designTitle: optional('designTitle'),
      // 1 Nov 2026: a thread about a request or a change is named by it.
      ...(['request', 'change'].includes(String(pick(bot, 'aboutKind'))) && strictId(pick(bot, 'aboutNumber'))
        ? { aboutKind: String(pick(bot, 'aboutKind')) as 'request' | 'change', aboutNumber: strictId(pick(bot, 'aboutNumber'))! }
        : {}),
      aboutTitle: optional('aboutTitle'),
      // B04, B08, B19 (audit 2 Nov 2026): what a new project's thread is for, and what a draft's thread drafts.
      projectIdea: optional('projectIdea'),
      // #6781: the name the bot suggested with its New project offer; the
      // make screen opens with it. Dropped here, the name field stays empty.
      projectName: optional('projectName'),
      draftTitle: optional('draftTitle'),
      ...(['fix', 'add', 'design', 'project'].includes(String(pick(bot, 'changeKind'))) ? { changeKind: String(pick(bot, 'changeKind')) as HomeroomBotMeta['changeKind'] } : {}),
      // #6523, #6763: the bot offered to make this idea a project, so the
      // thread's foot shows New project under this reply (private-thread-bar
      // newProjectInvited). Dropped here, the door never opened.
      ...(pick(bot, 'newProject') === true ? { newProject: true } : {}),
      ...(issueNumber ? { issueNumber } : {}),
      issueTitle: optional('issueTitle'),
      ...(pick(bot, 'firstVersion') === true ? { firstVersion: true } : {}),
      ...(pick(bot, 'mirrors') === true ? { mirrors: true } : {}),
      // 4 Dec 2026: a confirm that only tells (a vote against, who it still
      // waits on): its request line is drawn as the request's card (./bot-head-card.tsx).
      ...(pick(bot, 'inform') === true ? { inform: true } : {}),
      question: optional('question'),
      ...(answers.length ? { answers } : {}),
      ...(BOT_QUESTION_STATES.has(status) ? { status: status as HomeroomBotMeta['status'] } : {}),
      answer: optional('answer'),
      link: optional('link'),
      ...(actionId ? { actionId } : {}),
      ...(actions.length ? { actions } : {}),
      chosen: optional('chosen'),
      startedAt: optional('startedAt'),
      askedText: optional('askedText'),
      changeTitle: optional('changeTitle'),
      hello: optional('hello'),
      ...(pick(bot, 'live') === true ? { live: true } : {}),
      // B6: a plan, or two questions at once, and how its buttons went.
      ...(plan ? { plan } : {}),
      ...(questions.length > 1 ? { questions, lead: optional('lead') } : {}),
      ...(pick(bot, 'replaced') === true ? { replaced: true } : {}),
      ...(pick(bot, 'stopped') === true ? { stopped: true } : {}),
      ...(pick(bot, 'changing') === true ? { changing: true } : {}),
      ...(choices.length ? { choices } : {}),
      // B7: a change ready to try, drawn as its card.
      ...(ready ? { ready } : {}),
      ...(strictId(pick(bot, 'sessionId')) ? { sessionId: strictId(pick(bot, 'sessionId'))! } : {}),
      ...(Number.isInteger(pick(bot, 'epoch')) ? { epoch: Number(pick(bot, 'epoch')) } : {}),
      ...(pick(bot, 'updated') === true ? { updated: true } : {}),
      // B6: a card Build it moved under its plan.
      ...(strictId(pick(bot, 'movedTo')) ? { movedTo: strictId(pick(bot, 'movedTo'))! } : {}),
      ...(goesLive ? { goesLive } : {}),
      // Why its buttons were closed, said in their place.
      ...(text(pick(bot, 'closedWhy')) ? { closedWhy: text(pick(bot, 'closedWhy')).slice(0, 120) } : {}),
      // Step 3: an offer expired, or retired because what it was about moved on, and why.
      ...(pick(bot, 'expired') === true ? { expired: true } : {}),
      ...(text(pick(bot, 'retired')) ? { retired: text(pick(bot, 'retired')).slice(0, 40) } : {}),
      // One request, one story: the thread it is in, the moment it rings
      // as, and the names its label and its push use.
      ...(strictId(pick(bot, 'threadRootId')) ? { threadRootId: strictId(pick(bot, 'threadRootId'))! } : {}),
      moment: optional('moment'),
      said: optional('said'),
      requestTitle: optional('requestTitle'),
      waiting: optional('waiting'),
      ...(countOf(pick(bot, 'count')) !== null ? { count: countOf(pick(bot, 'count'))! } : {}),
      ...(makeProject ? { makeProject } : {}),
      madeSlug: optional('madeSlug'),
      madeName: optional('madeName'),
      // Homeroom bot parity (P1-P9): the reply's card, as the server stored it
      // (./bot-cards/ reads each type's own fields defensively).
      ...(normalizeBotCard(pick(bot, 'card')) ? { card: normalizeBotCard(pick(bot, 'card'))! } : {}),
      // Homeroom bot parity, P1: what the reply looked at (./bot-looked.tsx).
      ...(normalizeBotLooked(pick(bot, 'looked')) ? { looked: normalizeBotLooked(pick(bot, 'looked'))! } : {}),
      // #6151: what happens to a design filed as a request (./bot-track.tsx filedNextLine).
      ...(normalizeFiledNext(pick(bot, 'filedNext')) ? { filedNext: normalizeFiledNext(pick(bot, 'filedNext'))! } : {}),
      // Task 2020: a chat answer laid out, drawn in place of its words (./bot-html.tsx).
      ...(replyHtmlOf(pick(bot, 'html')) ? { html: replyHtmlOf(pick(bot, 'html'))! } : {}),
      // 18 Nov 2026: what came of an offer, on its card (./bot-question.tsx OfferOutcome).
      ...(normalizeBotOutcome(pick(bot, 'outcome')) ? { outcome: normalizeBotOutcome(pick(bot, 'outcome'))! } : {}),
      // 18 Nov 2026: the request a reply started work on (./bot-live-card.tsx).
      ...(normalizeLiveWork(pick(bot, 'liveWork')) ? { liveWork: normalizeLiveWork(pick(bot, 'liveWork'))! } : {}),
      // 4 Dec 2026: a fixed line's code, worded in the reader's language (./bot-words.ts).
      ...(normalizeLineWords(pick(bot, 'words')) ? { words: normalizeLineWords(pick(bot, 'words'))! } : {}),
      // 8 Dec 2026 (#7527): a request's new card in its private thread, filed from there (./bot-track.tsx).
      ...(normalizeFiledCard(pick(bot, 'filedCard')) ? { filedCard: normalizeFiledCard(pick(bot, 'filedCard'))! } : {}),
      // 4 Dec 2026 (one thread, every step): the request and its plan in one card, and words that pressed a button.
      ...(normalizePlanOffer(pick(bot, 'planOffer')) ? { planOffer: normalizePlanOffer(pick(bot, 'planOffer'))! } : {}),
      ...(normalizePressed(pick(bot, 'pressed')) ? { pressed: normalizePressed(pick(bot, 'pressed'))! } : {}),
    },
  };
}

/** 4 Dec 2026: a fixed line's code and values as the server stores them (services/bot-line-words.js), or null. */
export function normalizeLineWords(input: unknown): BotLineWords | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const row = record(input);
  const code = text(pick(row, 'code')).slice(0, 60);
  if (!/^[a-z][a-z_]*$/.test(code)) return null;
  const value = (key: string) => {
    const raw = pick(row, key);
    return (typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : text(raw)).slice(0, 240);
  };
  const project = value('project');
  const number = value('number');
  const title = value('title');
  return { code, ...(project ? { project } : {}), ...(number ? { number } : {}), ...(title ? { title } : {}) };
}

// 4 Dec 2026: a plan card's own three (types.ts BotOutcome).
const OUTCOME_STATES: ReadonlySet<string> = new Set(['done', 'declined', 'failed', 'filed', 'posted', 'editor']);

const PRESSED_BUTTONS: ReadonlySet<string> = new Set(['build', 'post', 'no', 'start', 'approve', 'editor']);

/** #7797: the plan card's answer words in the chat's language, as the server resolved them, or null. */
function normalizePlanLabels(input: unknown): BotPlanOffer['labels'] | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const row = record(input);
  const tag = text(pick(row, 'language')).trim().slice(0, 35);
  const labels: NonNullable<BotPlanOffer['labels']> = {
    ...(/^[A-Za-z]{2,8}(?:[-_][A-Za-z0-9]{1,8})*$/.test(tag) ? { language: tag } : {}),
  };
  for (const key of ['build', 'change', 'post', 'editor', 'joinBuild', 'joinPost', 'notNow'] as const) {
    const word = text(pick(row, key)).trim().slice(0, 120);
    if (word) labels[key] = word;
  }
  return Object.keys(labels).length ? labels : null;
}

/** 4 Dec 2026: what a plan card would build, as the server stores it, or null. */
export function normalizePlanOffer(input: unknown): BotPlanOffer | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const row = record(input);
  const title = text(pick(row, 'title')).trim().slice(0, 300);
  if (!title) return null;
  const steps = array(pick(row, 'steps'))
    .filter((step): step is string => typeof step === 'string' && !!step.trim())
    .map((step) => step.trim().slice(0, 300))
    .slice(0, 5);
  const labels = normalizePlanLabels(pick(row, 'labels'));
  return {
    title,
    ...(steps.length ? { steps } : {}),
    ...(labels ? { labels } : {}),
    ...(pick(row, 'join') === true ? { join: true } : {}),
    ...(pick(row, 'editor') === true ? { editor: true } : {}),
    ...(pick(row, 'guess') === true ? { guess: true } : {}),
    ...(pick(row, 'chosen') === true && pick(row, 'guess') !== true ? { chosen: true } : {}),
  };
}

/** 4 Dec 2026: the button a person's words pressed, or null for one this client does not know. */
export function normalizePressed(input: unknown): BotPressed | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const row = record(input);
  const button = text(pick(row, 'button'));
  // Only words press a button for somebody: a tap needs no line saying so.
  return pick(row, 'by') === 'words' && PRESSED_BUTTONS.has(button) ? { button: button as BotPressed['button'], by: 'words' } : null;
}

/** 18 Nov 2026: what came of an offer as the server stores it (homeroom-bot-mayor.js settleOnCard), or null. */
export function normalizeBotOutcome(input: unknown): BotOutcome | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const row = record(input);
  const words = text(pick(row, 'text')).slice(0, 600);
  const state = text(pick(row, 'state'));
  if (!words || !OUTCOME_STATES.has(state)) return null;
  const issueNumber = strictId(pick(row, 'issueNumber'));
  const kind = text(pick(row, 'kind')).slice(0, 40);
  const next = normalizeFiledNext(pick(row, 'filedNext'));
  const line = normalizeLineWords(pick(row, 'words'));
  return {
    text: words, state: state as BotOutcome['state'],
    ...(kind ? { kind } : {}), ...(issueNumber ? { issueNumber } : {}), ...(next ? { filedNext: next } : {}),
    ...(line ? { words: line } : {}),
  };
}

/** 8 Dec 2026 (#7527): a filed request's new card as the server marks it (homeroom-bot-activity.js sendCard), or null. */
export function normalizeFiledCard(input: unknown): 'builds' | 'waits' | null {
  return input === 'builds' || input === 'waits' ? input : null;
}

/** 18 Nov 2026: the request a reply started work on, as the server stores it (homeroom-bot-mayor.js liveWorkOf), or null. */
export function normalizeLiveWork(input: unknown): BotLiveWork | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const row = record(input);
  const appSlug = text(pick(row, 'appSlug')).slice(0, 120);
  const issueNumber = strictId(pick(row, 'issueNumber'));
  if (!appSlug || !issueNumber) return null;
  const appName = text(pick(row, 'appName')).slice(0, 120);
  const title = text(pick(row, 'title')).slice(0, 300);
  return { appSlug, issueNumber, ...(appName ? { appName } : {}), ...(title ? { title } : {}) };
}

/** Task 2020: a reply's laid-out copy as stored (homeroom-bot-html.js bounds it to 30000), or null. */
function replyHtmlOf(input: unknown): string | null {
  return typeof input === 'string' && input.trim() && input.length <= 60000 ? input : null;
}

const FILED_LIMITS: ReadonlySet<string> = new Set(['builds', 'slots', 'bot_wide', 'allowance']);

/** #6151: a filed design's next step as the server sends it (design-threads.js filedNext), or null for one this client does not know. */
export function normalizeFiledNext(input: unknown): BotFiledNext | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const row = record(input);
  const say = text(pick(row, 'say'));
  if (say === 'builds') {
    const version = strictId(pick(row, 'version'));
    return version ? { say, version } : null;
  }
  if (say === 'held') {
    const limit = text(pick(row, 'limit'));
    return FILED_LIMITS.has(limit) ? { say, limit: limit as BotFiledLimit } : null;
  }
  return say === 'person' ? { say } : null;
}

/**
 * Homeroom bot parity, P1: what a reply looked at, when it says: at most 20
 * things, each a line of words, and how long it took. Null for none.
 */
export function normalizeBotLooked(input: unknown): HomeroomBotLooked | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const items = array(pick(record(input), 'items'))
    .map((item) => text(pick(record(item), 'what')).replace(/\s+/g, ' ').trim().slice(0, 160))
    .filter(Boolean)
    .slice(0, 20)
    .map((what) => ({ what }));
  if (!items.length) return null;
  const ms = Number(pick(record(input), 'ms'));
  return { items, ms: Number.isFinite(ms) && ms >= 0 ? Math.round(ms) : null };
}

/** Homeroom bot parity (P1-P9): a card, when it is one: a plain object with a string type. */
export function normalizeBotCard(input: unknown): HomeroomBotCard | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const type = (input as { type?: unknown }).type;
  if (typeof type !== 'string' || !/^[a-z_]{1,40}$/.test(type)) return null;
  return input as HomeroomBotCard;
}

/**
 * Homeroom bot parity (P1-P9): a tap on a card the bot put under a reply,
 * decided on the server (services/homeroom-bot-cards/). Throws with the
 * server's words when it was refused.
 */
export async function cardAction(messageId: number, action: string, value?: unknown): Promise<Record<string, unknown>> {
  return record(await request<unknown>(`/api/conversations/homeroom-bot/cards/${messageId}`, {
    method: 'POST', body: JSON.stringify(value === undefined ? { action } : { action, value }),
  }));
}

/**
 * Task 2148: Stop, while Homeroom bot is working on the viewer's message
 * `messageId` in their chat with it (the message its typing event named).
 * Resolves whether an answer is being stopped: false when it had already
 * ended. Throws when the server could not be asked.
 */
export async function stopBotAnswer(conversationId: number, messageId: number): Promise<boolean> {
  const data = record(await request<unknown>(`/api/conversations/${conversationId}/bot-stop`, {
    method: 'POST', body: JSON.stringify({ messageId }),
  }));
  return pick(data, 'stopping') === true;
}

/**
 * A saved draft in the chat with Homeroom bot (./bot-drafts.ts): words typed
 * while the bot was working, kept on the server until their writer sends,
 * edits or deletes them.
 */
export interface SavedDraft {
  id: string;
  text: string;
  savedAt: string | null;
}

function normalizeDrafts(data: unknown): SavedDraft[] {
  return array(pick(record(data), 'drafts')).map((item) => {
    const row = record(item);
    return { id: text(pick(row, 'id')), text: text(pick(row, 'text')), savedAt: text(pick(row, 'savedAt', 'saved_at')) || null };
  }).filter((draft) => draft.id && draft.text);
}

function botDraftsPath(conversationId: number, threadRootId: number | null, draftId?: string): string {
  const base = `/api/conversations/${conversationId}/bot-drafts${draftId ? `/${encodeURIComponent(draftId)}` : ''}`;
  return threadRootId ? `${base}?threadRootId=${threadRootId}` : base;
}

/** The viewer's saved drafts for their chat with Homeroom bot, or one of its threads, oldest first. */
export async function listBotDrafts(conversationId: number, threadRootId: number | null = null): Promise<SavedDraft[]> {
  // The server's list is the truth, never the worker's copy of it.
  return normalizeDrafts(await request<unknown>(botDraftsPath(conversationId, threadRootId), { cache: 'no-store' }));
}

/** Save one draft there. Resolves the list as the server now has it. */
export async function saveBotDraft(conversationId: number, threadRootId: number | null, draft: SavedDraft): Promise<SavedDraft[]> {
  return normalizeDrafts(await request<unknown>(`/api/conversations/${conversationId}/bot-drafts`, {
    method: 'POST', body: JSON.stringify({ ...draft, ...(threadRootId ? { threadRootId } : {}) }),
  }));
}

/** Delete one draft there. Resolves the list as the server now has it. */
export async function deleteBotDraft(conversationId: number, threadRootId: number | null, draftId: string): Promise<SavedDraft[]> {
  return normalizeDrafts(await request<unknown>(botDraftsPath(conversationId, threadRootId, draftId), { method: 'DELETE' }));
}

export function normalizeMember(input: unknown): ConversationMember {
  const row = record(input);
  const user = normalizeUser(record(pick(row, 'user') ?? row));
  const status = text(pick(row, 'status', 'membershipStatus', 'membership_status'));
  const role = text(pick(row, 'role', 'memberRole', 'member_role'));
  return {
    ...user,
    role: role === 'owner' ? 'owner' : 'member',
    status: ['invited', 'declined', 'left', 'removed'].includes(status)
      ? status as ConversationMember['status']
      : 'member',
    joinedAt: text(pick(row, 'joinedAt', 'joined_at')) || null,
  };
}

function normalizeReaction(input: unknown): MessageReaction {
  const row = record(input);
  return {
    emoji: text(pick(row, 'emoji', 'reaction')),
    count: Number(pick(row, 'count', 'total')) || 0,
    reacted: bool(pick(row, 'reacted', 'mine', 'hasReacted', 'has_reacted')),
    users: array(pick(row, 'users', 'usernames')).map((name) => text(name)).filter(Boolean),
  };
}

function normalizeAttachment(input: unknown, conversationId: number): MessageAttachment {
  const row = record(input);
  const rawId = text(pick(row, 'id', 'attachmentId', 'attachment_id')).toLowerCase();
  const id = /^[a-f0-9]{32}$/.test(rawId) ? rawId : '';
  const base = `/api/conversations/${conversationId}/attachments/${id}`;
  const rawViewUrl = pick(row, 'viewUrl', 'view_url');
  return {
    id,
    name: text(pick(row, 'name', 'filename', 'originalName', 'original_name'), 'attachment'),
    size: Number(pick(row, 'size', 'sizeBytes', 'size_bytes')) || 0,
    contentType: text(pick(row, 'contentType', 'content_type', 'mimeType', 'mime_type'), 'application/octet-stream'),
    kind: text(pick(row, 'kind', 'fileKind', 'file_kind')) || null,
    url: text(pick(row, 'url', 'downloadUrl', 'download_url'), base),
    // A deliberate null means the backend judged this attachment unsafe to
    // render inline. Never fabricate a preview URL in that case.
    viewUrl: rawViewUrl === null ? null : text(rawViewUrl) || `${base}/view`,
  };
}

function normalizeObject(input: unknown): SharedObjectCard {
  const row = record(input);
  const ref = record(pick(row, 'reference', 'ref') ?? row);
  const type = text(pick(ref, 'type', 'kind')) as SharedObjectCard['type'];
  return {
    type: ['app', 'issue', 'proposal', 'governance', 'spec', 'hub', 'discussion'].includes(type) ? type : 'app',
    appId: strictId(pick(ref, 'appId', 'app_id')) || undefined,
    appSlug: text(pick(ref, 'appSlug', 'app_slug')) || undefined,
    issueNumber: strictId(pick(ref, 'issueNumber', 'issue_number')) || undefined,
    sessionId: strictId(pick(ref, 'sessionId', 'session_id')) || undefined,
    prNumber: strictId(pick(ref, 'prNumber', 'pr_number')) || undefined,
    proposalId: strictId(pick(ref, 'proposalId', 'proposal_id', 'governanceId', 'governance_id')) || undefined,
    version: strictId(pick(ref, 'version', 'specVersion', 'spec_version')) || undefined,
    available: pick(row, 'available') !== false && !bool(pick(row, 'unavailable')),
    title: text(pick(row, 'title', 'name')) || null,
    subtitle: text(pick(row, 'subtitle', 'appName', 'app_name')) || null,
    state: text(pick(row, 'state', 'status')) || null,
    author: text(pick(row, 'author', 'username')) || null,
    href: text(pick(row, 'href', 'url', 'webPath', 'web_path')) || null,
    // An app's or a community's own icon (services/shared-objects.js appIcon).
    iconUrl: appIconUrl(pick(row, 'iconUrl')),
    iconEmoji: text(pick(row, 'iconEmoji')) || null,
  };
}

/** A thread's summary on the message it hangs off, or null when it has no replies. */
export function normalizeThreadSummary(input: unknown): MessageThreadSummary | null {
  if (!input || typeof input !== 'object') return null;
  const row = record(input);
  const replyCount = Number(pick(row, 'replyCount', 'reply_count')) || 0;
  if (replyCount < 1) return null;
  const last = pick(row, 'lastReply', 'last_reply');
  const lastRow = last && typeof last === 'object' ? record(last) : null;
  const lastId = lastRow ? strictId(pick(lastRow, 'id')) : null;
  return {
    replyCount,
    lastReplyAt: dateText(pick(row, 'lastReplyAt', 'last_reply_at')),
    participants: array(pick(row, 'participants')).map(normalizeUser).filter((user) => user.id).slice(0, 3),
    lastReply: lastRow && lastId ? {
      id: lastId,
      sender: normalizeUser(pick(lastRow, 'sender') ?? {
        id: pick(lastRow, 'userId', 'user_id'), username: pick(lastRow, 'username'),
      }),
      content: text(pick(lastRow, 'content')),
      createdAt: dateText(pick(lastRow, 'createdAt', 'created_at')),
    } : null,
  };
}

/** A reply's thread root, as the main stream's line names it (#2387 follow-up). */
export function normalizeThreadRoot(input: unknown): ThreadRootRef | null {
  if (!input || typeof input !== 'object') return null;
  const row = record(input);
  const id = strictId(pick(row, 'id'));
  if (!id) return null;
  return {
    id,
    senderUsername: text(pick(row, 'senderUsername', 'sender_username', 'username')) || t('messages:api.deletedUser'),
    content: text(pick(row, 'content')),
    deleted: pick(row, 'deleted') === true,
  };
}

export function normalizeMessage(input: unknown, fallbackConversationId = 0): ConversationMessage {
  const row = record(input);
  const conversationId = strictId(pick(row, 'conversationId', 'conversation_id')) || fallbackConversationId;
  const senderSource = pick(row, 'sender', 'user', 'author') ?? {
    id: pick(row, 'senderId', 'sender_id', 'userId', 'user_id'),
    username: pick(row, 'senderUsername', 'sender_username', 'username'),
    avatarUrl: pick(row, 'senderAvatarUrl', 'sender_avatar_url', 'avatar_url'),
  };
  const replyRow = record(pick(row, 'reply', 'replyTo', 'reply_to'));
  const replyId = strictId(pick(replyRow, 'id', 'messageId', 'message_id'));
  const botMeta = normalizeBotMeta(pick(row, 'metadata'));
  const designPin = normalizeDesignPin(pick(record(pick(row, 'metadata')), 'designPin'));
  // 20 Nov 2026 (live-draft review, J): a comment pinned on a live draft's preview.
  const previewPin = normalizePreviewPin(pick(record(pick(row, 'metadata')), 'previewPin'));
  return {
    id: strictId(pick(row, 'id', 'messageId', 'message_id')) || 0,
    conversationId,
    sender: normalizeUser(senderSource),
    content: text(pick(row, 'content', 'text')),
    createdAt: dateText(pick(row, 'createdAt', 'created_at')),
    editedAt: text(pick(row, 'editedAt', 'edited_at')) || null,
    reply: replyId ? {
      id: replyId,
      sender: normalizeUser(pick(replyRow, 'sender', 'user', 'author') ?? replyRow),
      content: text(pick(replyRow, 'content', 'text')),
      deleted: pick(replyRow, 'deleted') === true,
    } : null,
    deleted: pick(row, 'deleted') === true,
    threadRootId: strictId(pick(row, 'threadRootId', 'thread_root_id')),
    threadRoot: normalizeThreadRoot(pick(row, 'threadRoot', 'thread_root')),
    thread: normalizeThreadSummary(pick(row, 'thread')),
    reactions: array(pick(row, 'reactions')).map(normalizeReaction).filter((reaction) => reaction.emoji),
    attachments: array(pick(row, 'attachments')).map((attachment) => normalizeAttachment(attachment, conversationId)),
    objects: array(pick(row, 'objects', 'objectCards', 'object_cards', 'sharedObjects', 'shared_objects')).map(normalizeObject),
    // This normalizer builds an explicit object rather than spreading the row,
    // so a field the server adds is DROPPED until it is named here — which is
    // exactly what happened to `saved` the first time: the API returned it,
    // the star rendered empty, and nothing anywhere errored.
    saved: pick(row, 'saved', 'bookmarked') === true,
    // #3624: the Homeroom bot's question and its answers, when it has one.
    // #6071: a person's comment pinned on a design carries its point.
    ...(botMeta || designPin || previewPin
      ? { metadata: { ...(botMeta || {}), ...(designPin ? { designPin } : {}), ...(previewPin ? { previewPin } : {}) } }
      : {}),
  };
}

/** #6071: a design pin as the server sends it, or null. */
export function normalizeDesignPin(input: unknown): DesignPin | null {
  const row = record(input);
  const version = strictId(pick(row, 'version'));
  const x = Number(pick(row, 'x'));
  const y = Number(pick(row, 'y'));
  if (!version || !(x >= 0 && x <= 1) || !(y >= 0 && y <= 1)) return null;
  const el = record(pick(row, 'element'));
  const element = { tag: text(pick(el, 'tag')).slice(0, 30), id: text(pick(el, 'id')).slice(0, 60), text: text(pick(el, 'text')).slice(0, 80) };
  // K: the artifact it was pinned on; none means the thread's first.
  const artifactId = strictId(pick(row, 'artifactId'));
  // 7 Dec 2026: the element it is on, so a page that reflows keeps the pin
  // on the same part of it.
  const anchor = validAnchor(pick(row, 'anchor'));
  return { version, x, y, ...(artifactId ? { artifactId } : {}), ...(anchor ? { anchor } : {}), ...(element.tag || element.text ? { element } : {}) };
}

/** 20 Nov 2026 (live-draft review, J): a pin on a live draft's preview as the server sends it, or null. */
export function normalizePreviewPin(input: unknown): PreviewPin | null {
  const row = record(input);
  const draftId = strictId(pick(row, 'draftId'));
  const x = Number(pick(row, 'x'));
  const y = Number(pick(row, 'y'));
  if (!draftId || !(x >= 0 && x <= 1) || !(y >= 0 && y <= 1)) return null;
  const route = text(pick(row, 'route')).slice(0, 300);
  const view = record(pick(row, 'viewport'));
  const width = Number(pick(view, 'width'));
  const height = Number(pick(view, 'height'));
  const el = record(pick(row, 'element'));
  const element = { tag: text(pick(el, 'tag')).slice(0, 30), id: text(pick(el, 'id')).slice(0, 60), text: text(pick(el, 'text')).slice(0, 80) };
  return {
    draftId, x, y,
    ...(route.startsWith('/') ? { route } : {}),
    ...(width > 0 && height > 0 ? { viewport: { width, height } } : {}),
    ...(element.tag || element.text ? { element } : {}),
  };
}

export function normalizeConversation(input: unknown): ConversationDetail {
  const row = record(input);
  const id = strictId(pick(row, 'id', 'conversationId', 'conversation_id')) || 0;
  const members = array(pick(row, 'members', 'participants')).map(normalizeMember);
  const rawKind = text(pick(row, 'kind', 'type'));
  // #2783: `channel` is #general — a room everybody is in.
  const kind = rawKind === 'group' ? 'group' : rawKind === 'channel' ? 'channel' : 'direct';
  const peerRaw = pick(row, 'peer', 'otherUser', 'other_user', 'recipient');
  const peer = peerRaw ? normalizeUser(peerRaw) : null;
  const membershipStatus = text(pick(row, 'membershipStatus', 'membership_status', 'myStatus', 'my_status', 'status'));
  const latestRaw = pick(row, 'latestMessage', 'latest_message', 'lastMessage', 'last_message');
  const latestMessage = latestRaw ? normalizeMessage(latestRaw, id) : null;
  // What it is called: its own title, or in a direct conversation the other
  // person. With neither, `title` is a stand-in to show where a name would be,
  // and `untitled` tells a sentence to use its own wording, not that word.
  const named = text(pick(row, 'title', 'name'))
    || (kind === 'direct' ? peer?.username || members.find((member) => member.status === 'member')?.username : '')
    || '';
  const title = named || t('messages:api.conversationTitle');
  const canSendValue = pick(row, 'canSend', 'can_send');
  const homeroomBot = kind === 'direct' && pick(row, 'homeroomBot') === true;
  const summary = plainText(text(pick(row, 'latestSummary', 'latest_summary', 'preview')) || latestMessage?.content || '');
  return {
    id,
    kind,
    title,
    untitled: !named,
    avatarUrl: text(pick(row, 'avatarUrl', 'avatar_url')) || peer?.avatarUrl || null,
    members,
    memberCount: Number(pick(row, 'memberCount', 'member_count')) || members.filter((member) => member.status === 'member').length,
    membershipStatus: ['invited', 'declined', 'left', 'removed'].includes(membershipStatus)
      ? membershipStatus as ConversationDetail['membershipStatus']
      : 'member',
    myRole: text(pick(row, 'myRole', 'my_role', 'role')) === 'owner' ? 'owner' : 'member',
    requester: pick(row, 'requester', 'inviter') ? normalizeUser(pick(row, 'requester', 'inviter')) : null,
    // #3228: the inviter's note, on the invitation only (the server returns
    // null everywhere else).
    inviteNote: text(pick(row, 'inviteNote', 'invite_note')) || null,
    peer,
    latestMessage,
    // One line of plain text: the row is a preview, not the message, and a
    // bot message's `**Project**` should not show its asterisks. The
    // Homeroom bot's row leaves out the request's number (botRowPreview).
    latestSummary: homeroomBot ? botRowPreview(summary) : summary,
    lastActivityAt: dateText(pick(row, 'lastActivityAt', 'last_activity_at', 'updatedAt', 'updated_at', 'createdAt', 'created_at')),
    unreadCount: Number(pick(row, 'unreadCount', 'unread_count')) || 0,
    lastReadMessageId: readCursor(pick(row, 'lastReadMessageId', 'last_read_message_id')),
    awaitingAcceptance: kind === 'direct' && pick(row, 'awaitingAcceptance', 'awaiting_acceptance') === true,
    canSend: typeof canSendValue === 'boolean' ? canSendValue : membershipStatus !== 'invited',
    canInvite: bool(pick(row, 'canInvite', 'can_invite'), kind === 'group' && membershipStatus !== 'invited'),
    canManage: bool(pick(row, 'canManage', 'can_manage'), text(pick(row, 'myRole', 'my_role', 'role')) === 'owner'),
    archived: bool(pick(row, 'archived')) || text(pick(row, 'status')) === 'archived',
    channelKey: kind === 'channel' ? text(pick(row, 'channelKey', 'channel_key')) || null : null,
    ...(homeroomBot ? { homeroomBot: true } : {}),
  };
}

function demoQuery(path: string): string {
  if (typeof window === 'undefined') return path;
  if (new URLSearchParams(window.location.search).get('demo') !== '1') return path;
  return `${path}${path.includes('?') ? '&' : '?'}demo=1`;
}

/**
 * How a read is asked for (#3705, #3706). `fresh` is a read made because
 * something CHANGED — a realtime event, a send settling, a reconnect — and it
 * needs the server's answer, not the service worker's.
 *
 * The worker answers an ordinary GET /api/* from its offline copy once the
 * network has taken a second (public/sw.js, API_TIMEOUT_MS). For a read like
 * this one that copy is the transcript from BEFORE the change: the message the
 * event announced is missing, and the store, taking the page as the server's
 * word, dropped the sender's own just-confirmed row with it. The Homeroom
 * bot's DM is where it showed, because its page is the slowest to answer.
 *
 * `cache: 'no-store'` is the worker's existing "leave this to the network"
 * signal: its fetch handler returns before classifying such a request.
 *
 * Opening a conversation reads fresh too while the browser is online
 * (#4243): its offline copy was the last visit's transcript, drawn for a
 * moment before the newest messages snapped in. The open takes the ordinary
 * read only when the browser is offline.
 *
 * The worker keeps no offline copy of these reads any more: they answer
 * `private, no-store` (routes/conversations.js), which the worker honours
 * (#5860). What an open with no answer draws is the copy this device kept
 * (keptConversation below; store.ts loadThread).
 */
export interface ReadOptions {
  fresh?: boolean;
}

function readInit(options?: ReadOptions): RequestInit {
  return options?.fresh ? { cache: 'no-store' } : {};
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !(init.body instanceof Blob)) {
    headers.set('Content-Type', headers.get('Content-Type') || 'application/json');
  }
  headers.set('Accept', 'application/json');
  const response = await fetch(demoQuery(path), { credentials: 'same-origin', ...init, headers });
  let data: unknown = null;
  try { data = await response.json(); } catch { data = null; }
  if (!response.ok) {
    const body = record(data);
    // #5104: the person takes new conversations and invitations only from
    // people in projects with them. Said in the screen's own words.
    if (pick(body, 'code') === 'contact_restricted') {
      throw new MessagesApiError(response.status, t('messages:api.contactRestricted'));
    }
    throw new MessagesApiError(
      response.status,
      errorText(body) || text(pick(body, 'message'), t('messages:api.requestFailed', { status: response.status })),
      text(pick(body, 'code')) || null,
      text(pick(body, 'reason')) || null,
    );
  }
  return data as T;
}

// ── What this device keeps to draw offline (../../lib/kept-copies.ts) ───
//
// Offline, with nothing kept, Messages and a conversation opened minutes
// before had nothing to draw (offline test, 2 Nov 2026): these reads answer
// `private, no-store`, so the service worker keeps no copy of them. The list,
// and the newest page and detail of the few conversations opened last, are
// kept here as the server sent them, and normalized again when drawn, so a
// copy kept by an older build reads like a fresh answer. The store draws one
// only when its read had no answer (store.ts loadConversations, loadThread).

/** The conversations whose copies are kept: the ones opened most recently. */
const KEPT_CONVERSATIONS = 6;
/** The newest messages kept of each: a page, not the history. */
const KEPT_MESSAGES = 50;

function keepConversation(id: number, part: 'detail' | 'page', data: unknown): void {
  keepCopy(`conversation:${id}:${part}`, data);
  keepRecent('conversation', id, KEPT_CONVERSATIONS);
}

function conversationsOf(data: JsonRecord): ConversationSummary[] {
  return array(pick(data, 'conversations', 'items')).map(normalizeConversation).filter((item) => item.id);
}

/** The newest page as kept: at most KEPT_MESSAGES of it, oldest first, and where older messages start. */
function keptPage(data: JsonRecord): JsonRecord {
  const rows = array(pick(data, 'messages', 'items'));
  if (rows.length <= KEPT_MESSAGES) return { messages: rows, nextBefore: pick(data, 'nextBefore', 'next_before') ?? null };
  const idOf = (row: unknown) => strictId(pick(record(row), 'id', 'messageId', 'message_id')) || 0;
  const newest = [...rows].sort((a, b) => idOf(a) - idOf(b)).slice(-KEPT_MESSAGES);
  return { messages: newest, nextBefore: idOf(newest[0]) || null };
}

/** The inbox as this device last read it, for the person signed in; null when none is kept. */
export function keptConversations(): ConversationSummary[] | null {
  const data = keptCopy('conversations');
  return data ? conversationsOf(record(data)) : null;
}

/**
 * A conversation as this device last read it: its detail, and its newest
 * page when that was kept too (an invitation's never is: it has none).
 */
export function keptConversation(id: number): { detail: ConversationDetail; page: { messages: ConversationMessage[]; nextBefore: number | null } | null } | null {
  const raw = keptCopy(`conversation:${id}:detail`);
  if (!raw) return null;
  const data = record(raw);
  const detail = normalizeConversation(pick(data, 'conversation') ?? data);
  if (detail.id !== id) return null;
  const kept = keptCopy(`conversation:${id}:page`);
  const page = kept ? {
    messages: array(pick(record(kept), 'messages')).map((message) => normalizeMessage(message, id)),
    nextBefore: strictId(pick(record(kept), 'nextBefore')),
  } : null;
  return { detail, page };
}

/**
 * A conversation that is no longer the viewer's (left, or a block that took
 * it away): its copies go, and its row leaves the kept list.
 */
export function forgetKeptConversation(id: number): void {
  forgetKept(`conversation:${id}:`);
  const list = keptCopy('conversations');
  if (!list) return;
  const rows = array(pick(record(list), 'conversations', 'items'));
  keepCopy('conversations', { conversations: rows.filter((row) => strictId(pick(record(row), 'id', 'conversationId', 'conversation_id')) !== id) });
}

export async function listConversations(options?: ReadOptions): Promise<ConversationSummary[]> {
  const data = record(await request<unknown>('/api/conversations', readInit(options)));
  keepCopy('conversations', data);
  return conversationsOf(data);
}

export async function getConversation(id: number, options?: ReadOptions): Promise<ConversationDetail> {
  const data = record(await request<unknown>(`/api/conversations/${id}`, readInit(options)));
  keepConversation(id, 'detail', data);
  return normalizeConversation(pick(data, 'conversation') ?? data);
}

// #3361: the `@` list for a conversation whose roster the client does not
// hold — a channel, whose members the server counts rather than loads. A
// username prefix in, at most `limit` people out (friends first, then whoever
// spoke there last), from exactly the people who can read the room.
export async function getMentionCandidates(id: number, prefix: string, limit = 8): Promise<ConversationUser[]> {
  const q = encodeURIComponent(prefix.slice(0, 64));
  const data = record(await request<unknown>(`/api/conversations/${id}/mention-candidates?q=${q}&limit=${limit}`));
  return array(pick(data, 'users')).map(normalizeUser).filter((user) => user.id);
}

export async function createConversation(body: { kind: 'direct'; userId: number } | { kind: 'group'; title: string; memberIds: number[]; inviteNote?: string }): Promise<ConversationDetail> {
  const payload = body.kind === 'direct'
    ? { kind: 'direct', user_id: body.userId }
    : { kind: 'group', title: body.title, member_ids: body.memberIds, invite_note: body.inviteNote };
  const data = record(await request<unknown>('/api/conversations', { method: 'POST', body: JSON.stringify(payload) }));
  return normalizeConversation(pick(data, 'conversation') ?? data);
}

export async function updateConversation(id: number, body: { title: string }): Promise<ConversationDetail> {
  const data = record(await request<unknown>(`/api/conversations/${id}`, { method: 'PATCH', body: JSON.stringify(body) }));
  return normalizeConversation(pick(data, 'conversation') ?? data);
}

export async function respondToInvitation(id: number, action: 'accept' | 'decline'): Promise<ConversationDetail | null> {
  const data = record(await request<unknown>(`/api/conversations/${id}/respond`, { method: 'POST', body: JSON.stringify({ action }) }));
  const raw = pick(data, 'conversation');
  if (raw === null || (action === 'decline' && raw === undefined)) return null;
  const conversation = normalizeConversation(raw ?? data);
  return conversation.id ? conversation : null;
}

export async function addMembers(id: number, userIds: number[], inviteNote?: string): Promise<ConversationDetail> {
  const data = record(await request<unknown>(`/api/conversations/${id}/members`, { method: 'POST', body: JSON.stringify({ user_ids: userIds, invite_note: inviteNote }) }));
  return normalizeConversation(pick(data, 'conversation') ?? data);
}

export async function removeMember(id: number, userId: number): Promise<void> {
  await request<unknown>(`/api/conversations/${id}/members/${userId}`, { method: 'DELETE' });
}

export async function leaveConversation(id: number): Promise<void> {
  await request<unknown>(`/api/conversations/${id}/leave`, { method: 'POST', body: '{}' });
}

export async function listMessages(id: number, before?: number | null, options?: ReadOptions): Promise<{ messages: ConversationMessage[]; nextBefore: number | null }> {
  const params = new URLSearchParams({ limit: '50' });
  if (before) params.set('before', String(before));
  const data = record(await request<unknown>(`/api/conversations/${id}/messages?${params}`, readInit(options)));
  // The newest page is the one an offline open draws.
  if (!before) keepConversation(id, 'page', keptPage(data));
  return {
    messages: array(pick(data, 'messages', 'items')).map((message) => normalizeMessage(message, id)),
    nextBefore: strictId(pick(data, 'nextBefore', 'next_before')),
  };
}

/**
 * A send given up after its time (offline test, 2 Nov 2026, finding 1): on a
 * network that connects but passes nothing the request never fails, and the
 * message looked sent for as long as the web view let it wait. Not an answer
 * from the server, so the store asks whether the connection is gone.
 */
export class MessagesTimeoutError extends Error {
  constructor() {
    super(t('messages:api.sendTimedOut'));
    this.name = 'TimeoutError';
  }
}

/**
 * `timeoutMs` gives up on the request, body included, once it has gone that
 * long unanswered, and rejects with MessagesTimeoutError. The idempotency key
 * is what makes that safe: a message the server did store is returned, not
 * stored again, when it is sent again under the same key.
 */
export async function sendMessage(id: number, input: {
  content: string; replyToId?: number; threadRootId?: number; attachmentIds?: string[]; object?: SharedObjectReference; idempotencyKey: string;
  designPin?: DesignPin; previewPin?: PreviewPin; showing?: ShowingRef | null;
}, options: { timeoutMs?: number } = {}): Promise<ConversationMessage> {
  const payload: JsonRecord = { content: input.content, idempotency_key: input.idempotencyKey };
  if (input.designPin) payload.design_pin = input.designPin as unknown as JsonRecord;
  // 20 Nov 2026 (live-draft review, J; C and I): a pin on a live draft's
  // preview, and what the column beside the thread shows, so the bot reads
  // "this" as that one.
  if (input.previewPin) payload.preview_pin = input.previewPin as unknown as JsonRecord;
  if (input.showing) payload.showing = input.showing as unknown as JsonRecord;
  if (input.replyToId) payload.reply_to_id = input.replyToId;
  if (input.threadRootId) payload.thread_root_id = input.threadRootId;
  if (input.attachmentIds?.length) payload.attachment_ids = input.attachmentIds;
  if (input.object) payload.object = input.object;
  const init: RequestInit = { method: 'POST', body: JSON.stringify(payload) };
  const timeoutMs = options.timeoutMs;
  if (!timeoutMs || typeof AbortController !== 'function') {
    const data = record(await request<unknown>(`/api/conversations/${id}/messages`, init));
    return normalizeMessage(pick(data, 'message') ?? data, id);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const answer = await request<unknown>(`/api/conversations/${id}/messages`, { ...init, signal: controller.signal });
    // A body cut off by the deadline reads as no body (request): not the message.
    if (controller.signal.aborted) throw new MessagesTimeoutError();
    const data = record(answer);
    return normalizeMessage(pick(data, 'message') ?? data, id);
  } catch (error) {
    if (controller.signal.aborted && !(error instanceof MessagesApiError)) throw new MessagesTimeoutError();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// ── #6071: design threads ─────────────────────────────────────────────────

/** A design thread as its pane reads it (routes/conversations.js). */
/**
 * 20 Nov 2026 (live-draft review, K): one of the artifacts a thread holds, as
 * the column's picker lists them (creation order; the first is the one a
 * message from before means).
 */
export interface ArtifactSummary {
  artifactId: number;
  title: string;
  kind: 'design' | 'page';
  latest: number;
  viewport: 'phone' | 'desktop' | null;
}

export interface DesignThread {
  /** K: this artifact's own id (null from a server from before, which holds one per thread). */
  artifactId: number | null;
  /** K: every artifact the thread holds, this one among them. */
  artifacts: ArtifactSummary[];
  /**
   * Artifacts (docs/plans/artifacts.md): what the thread's artifact is. A
   * design is drawn with its project's stylesheets and can be requested as a
   * plan; a plain page is self-contained and stays in its thread.
   */
  kind: 'design' | 'page';
  rootId: number;
  conversationId: number;
  state: string;
  number: number | null;
  app: { slug: string; name: string } | null;
  title: string;
  /** 1 Nov 2026: 'new', a screen of a project not made yet, drawn with the native kit. */
  surface: 'platform' | 'app' | 'new';
  route: string | null;
  width: number;
  height: number;
  latest: number;
  versions: Array<{ version: number; author: string; note: string | null; messageId: number | null; at?: string | null }>;
  /** 1 Nov 2026 (C2.2): the open request Request it posts the plan on (the thread's), or null for a new one. */
  planOn?: number | null;
}

export interface DesignCapture {
  html: string;
  surface: 'platform' | 'app';
  title: string;
  route: string | null;
  appSlug: string | null;
  width: number;
  height: number;
}

const DESIGNS = '/api/conversations/homeroom-bot/designs';

/**
 * #6071 follow-up: make the thread a blank one from Homeroom bot's "+" is
 * about to be, with what its welcome block picked (the project, by slug, or
 * any; the kind of change). Its first message is then sent into it.
 */
export async function startBotThread(input: { project: string | null; kind: string }): Promise<{ conversationId: number; rootId: number }> {
  const data = record(await request<unknown>('/api/conversations/homeroom-bot/new-thread', { method: 'POST', body: JSON.stringify(input) }));
  const rootId = strictId(pick(data, 'rootId'));
  if (!rootId) throw new Error(text(pick(data, 'error')) || 'The thread could not be started');
  return { conversationId: strictId(pick(data, 'conversationId')) || 0, rootId };
}

/**
 * The chat products this account has connected Homeroom to, as Settings ›
 * Connectors lists them, for a new thread's "who works on it"
 * (./thread-builder.tsx). Each is the name its client chose and whether its
 * sign-in still holds. A staging copy has none unless the page carries one of
 * Settings' own `?demo=connectors-…` flags, which rides along here the way it
 * does there (`?demo=1` already rides on every read, in `request`).
 */
export async function listConnectors(): Promise<Array<{ clientName: string; live: boolean }>> {
  let flag = '';
  try { flag = new URLSearchParams(window.location.search).get('demo') || ''; } catch { flag = ''; }
  const path = flag.startsWith('connectors-') ? `/api/me/connectors?demo=${encodeURIComponent(flag)}` : '/api/me/connectors';
  const data = record(await request<unknown>(path, { cache: 'no-store' }));
  const rows = pick(data, 'connectors');
  return (Array.isArray(rows) ? rows : []).map((row) => {
    const one = record(row);
    return { clientName: text(pick(one, 'client_name')), live: pick(one, 'status') !== 'expired' };
  });
}

/** Open a design thread for a captured screen: where it is, to open it. */
export async function startDesign(capture: DesignCapture): Promise<{ conversationId: number; rootId: number; href: string }> {
  const data = record(await request<unknown>(DESIGNS, { method: 'POST', body: JSON.stringify(capture) }));
  return {
    conversationId: strictId(pick(data, 'conversationId')) || 0,
    rootId: strictId(pick(data, 'rootId')) || 0,
    href: text(pick(data, 'href')),
  };
}

/** K: an artifact's own address under its thread, or the thread's first (the address from before). */
function artifactPath(rootId: number, artifactId?: number | null): string {
  return artifactId ? `${DESIGNS}/${rootId}/artifacts/${artifactId}` : `${DESIGNS}/${rootId}`;
}

export async function getDesign(rootId: number, artifactId: number | null = null): Promise<DesignThread> {
  const data = record(await request<unknown>(artifactPath(rootId, artifactId)));
  const app = record(pick(data, 'app'));
  const listed = array(pick(data, 'artifacts')).map((a): ArtifactSummary => {
    const row = record(a);
    const viewport = text(pick(row, 'viewport'));
    return {
      artifactId: strictId(pick(row, 'artifactId')) || 0,
      title: text(pick(row, 'title')),
      kind: pick(row, 'artifactKind') === 'page' ? 'page' as const : 'design' as const,
      latest: Number(pick(row, 'latest')) || 0,
      viewport: viewport === 'phone' || viewport === 'desktop' ? viewport : null,
    };
  }).filter((a) => a.artifactId > 0);
  return {
    artifactId: strictId(pick(data, 'artifactId')),
    artifacts: listed,
    kind: pick(data, 'artifactKind') === 'page' ? 'page' : 'design',
    rootId: strictId(pick(data, 'rootId')) || rootId,
    conversationId: strictId(pick(data, 'conversationId')) || 0,
    state: text(pick(data, 'state')) || 'open',
    number: strictId(pick(data, 'number')),
    app: text(pick(app, 'slug')) ? { slug: text(pick(app, 'slug')), name: text(pick(app, 'name')) || text(pick(app, 'slug')) } : null,
    title: text(pick(data, 'title')),
    surface: pick(data, 'surface') === 'app' ? 'app' : pick(data, 'surface') === 'new' ? 'new' : 'platform',
    route: text(pick(data, 'route')) || null,
    width: Number(pick(data, 'width')) || 1280,
    height: Number(pick(data, 'height')) || 800,
    latest: Number(pick(data, 'latest')) || 0,
    planOn: strictId(pick(data, 'planOn')),
    versions: array(pick(data, 'versions')).map((v) => {
      const row = record(v);
      return {
        version: Number(pick(row, 'version')) || 0,
        author: text(pick(row, 'author')),
        note: text(pick(row, 'note')) || null,
        messageId: strictId(pick(row, 'messageId')),
        // Phone review #132: when it was made, said where it has no note.
        at: text(pick(row, 'at')) || null,
      };
    }).filter((v) => v.version > 0),
  };
}

export async function getDesignVersion(rootId: number, version: number, artifactId: number | null = null): Promise<{ version: number; html: string }> {
  const data = record(await request<unknown>(`${artifactPath(rootId, artifactId)}/versions/${version}`));
  return { version: Number(pick(data, 'version')) || version, html: typeof pick(data, 'html') === 'string' ? String(pick(data, 'html')) : '' };
}

export async function proposeDesign(rootId: number, input: { version: number; title: string; notes: string }, artifactId: number | null = null): Promise<{ number: number | null; href: string; plan: boolean }> {
  const data = record(await request<unknown>(`${artifactPath(rootId, artifactId)}/propose`, { method: 'POST', body: JSON.stringify(input) }));
  return { number: strictId(pick(data, 'number')), href: text(pick(data, 'href')), plan: pick(data, 'plan') !== false };
}

/**
 * The page a message link opens on (#2387): the messages around one, with a
 * cursor each way. When the linked message is a reply inside a thread, the
 * window is around the thread's first message and `focus.threadRootId` names
 * it, so the thread opens beside it.
 */
export async function listMessagesAround(id: number, messageId: number, options?: ReadOptions): Promise<{
  messages: ConversationMessage[];
  nextBefore: number | null;
  nextAfter: number | null;
  focus: { messageId: number; threadRootId: number | null };
}> {
  const params = new URLSearchParams({ limit: '50', around: String(messageId) });
  const data = record(await request<unknown>(`/api/conversations/${id}/messages?${params}`, readInit(options)));
  const focus = record(pick(data, 'focus'));
  return {
    messages: array(pick(data, 'messages', 'items')).map((message) => normalizeMessage(message, id)),
    nextBefore: strictId(pick(data, 'nextBefore', 'next_before')),
    nextAfter: strictId(pick(data, 'nextAfter', 'next_after')),
    focus: {
      messageId: strictId(pick(focus, 'messageId', 'message_id')) || messageId,
      threadRootId: strictId(pick(focus, 'threadRootId', 'thread_root_id')),
    },
  };
}

/** The newer half of a linked page: messages after one, oldest first. */
export async function listMessagesAfter(id: number, after: number): Promise<{ messages: ConversationMessage[]; nextAfter: number | null }> {
  const params = new URLSearchParams({ limit: '50', after: String(after) });
  const data = record(await request<unknown>(`/api/conversations/${id}/messages?${params}`));
  return {
    messages: array(pick(data, 'messages', 'items')).map((message) => normalizeMessage(message, id)),
    nextAfter: strictId(pick(data, 'nextAfter', 'next_after')),
  };
}

/** #5219: one discussion message the thread pane draws beside the DM replies. */
function normalizeDiscussionMessage(input: unknown): DiscussionMessage | null {
  const row = record(input);
  const id = strictId(pick(row, 'id', 'message_id'));
  if (!id) return null;
  return {
    id,
    source: 'discussion',
    sender: normalizeUser(record(pick(row, 'sender'))),
    content: text(pick(row, 'content')),
    createdAt: dateText(pick(row, 'createdAt', 'created_at')),
    ...(text(pick(row, 'editedAt', 'edited_at')) ? { editedAt: text(pick(row, 'editedAt', 'edited_at')) } : {}),
  };
}

/** #5219: a request's public discussion riding its bot-card thread, or null. */
function normalizeDiscussion(input: unknown): DiscussionState | null {
  const row = record(input);
  const appSlug = text(pick(row, 'appSlug', 'app_slug'));
  const issueNumber = strictId(pick(row, 'issueNumber', 'issue_number'));
  if (!appSlug || !issueNumber) return null;
  return {
    appSlug,
    issueNumber,
    more: pick(row, 'more') === true,
    messages: array(pick(row, 'messages')).map(normalizeDiscussionMessage).filter((m): m is DiscussionMessage => !!m),
  };
}

/** A thread: the message it hangs off, and its replies oldest first (#2387). */
export async function listThread(id: number, rootId: number, before?: number | null, options?: ReadOptions): Promise<{
  root: ConversationMessage | null;
  messages: ConversationMessage[];
  nextBefore: number | null;
  discussion: DiscussionState | null;
  /** B19 follow-up: the first reply this reader has not read, on the first page; null when none. */
  firstUnreadId: number | null;
}> {
  const params = new URLSearchParams({ limit: '50' });
  if (before) params.set('before', String(before));
  const data = record(await request<unknown>(`/api/conversations/${id}/threads/${rootId}?${params}`, readInit(options)));
  const root = pick(data, 'root');
  const discussion = pick(data, 'discussion') === undefined || pick(data, 'discussion') === null
    ? null
    : normalizeDiscussion(pick(data, 'discussion'));
  return {
    root: root ? normalizeMessage(root, id) : null,
    messages: array(pick(data, 'messages', 'items')).map((message) => normalizeMessage(message, id)),
    nextBefore: strictId(pick(data, 'nextBefore', 'next_before')),
    discussion,
    firstUnreadId: strictId(pick(record(pick(data, 'read')), 'firstUnreadId', 'first_unread_id')),
  };
}

/** Delete your own message (#2387). The server keeps a "deleted" placeholder. */
export async function deleteMessage(conversationId: number, messageId: number): Promise<ConversationMessage | null> {
  const data = record(await request<unknown>(`/api/conversations/${conversationId}/messages/${messageId}`, { method: 'DELETE' }));
  const raw = pick(data, 'message');
  return raw ? normalizeMessage(raw, conversationId) : null;
}

/** Make this message, and everything after it, unread again (#2387). */
export async function markUnread(conversationId: number, messageId: number): Promise<{ unreadCount: number }> {
  const data = record(await request<unknown>(`/api/conversations/${conversationId}/unread`, {
    method: 'POST', body: JSON.stringify({ message_id: messageId }),
  }));
  return { unreadCount: Number(pick(data, 'unreadCount', 'unread_count')) || 0 };
}

export async function editMessage(conversationId: number, messageId: number, content: string): Promise<ConversationMessage> {
  const data = record(await request<unknown>(`/api/conversations/${conversationId}/messages/${messageId}`, { method: 'PATCH', body: JSON.stringify({ content }) }));
  return normalizeMessage(pick(data, 'message') ?? data, conversationId);
}

/** How long a reaction waits for its answer before it counts as none (store.ts react keeps it then). */
export const REACTION_SEND_TIMEOUT_MS = 15_000;

/** Where a reaction is sent; the offline outbox sends it there too. */
export function reactionPath(conversationId: number, messageId: number): string {
  return `/api/conversations/${conversationId}/messages/${messageId}/reactions`;
}

/**
 * Set the viewer's reaction: `on` names the state it should end in, so the
 * same request sent again (from the offline outbox, after an answer was
 * lost) changes nothing twice. Without `on` it flips, as it always did.
 */
export async function toggleReaction(conversationId: number, messageId: number, emoji: string, on?: boolean): Promise<MessageReaction[]> {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REACTION_SEND_TIMEOUT_MS) : null;
  try {
    const data = record(await request<unknown>(reactionPath(conversationId, messageId), {
      method: 'POST',
      body: JSON.stringify(typeof on === 'boolean' ? { emoji, on } : { emoji }),
      ...(controller ? { signal: controller.signal } : {}),
    }));
    return reactionsOf(data);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** The reactions in a reaction POST's answer, normalized. */
export function reactionsOf(data: unknown): MessageReaction[] {
  return array(pick(record(data), 'reactions')).map(normalizeReaction);
}

export async function markRead(conversationId: number, messageId: number): Promise<void> {
  await request<unknown>(`/api/conversations/${conversationId}/read`, { method: 'POST', body: JSON.stringify({ message_id: messageId }) });
}

export async function setTyping(conversationId: number, typing: boolean, threadRootId: number | null = null): Promise<void> {
  await request<unknown>(`/api/conversations/${conversationId}/typing`, {
    method: 'POST', body: JSON.stringify({ typing, ...(threadRootId ? { thread_root_id: threadRootId } : {}) }),
  });
}

/**
 * 14 Nov 2026 (#6674): what Homeroom bot is doing in one conversation or one
 * of its threads now, so a page coming back from the background draws its
 * working card at once (services/homeroom-bot-dm.js botWorkingNow). Live
 * state only, and never served from a cached copy.
 */
export interface BotWorking {
  typing: boolean;
  doing: { kind: string; number?: number; project?: string } | null;
  answering: number | null;
  botId: number | null;
}

function botWorkingDoing(raw: unknown): BotWorking['doing'] {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as JsonRecord;
  const kind = typeof value.kind === 'string' && /^[a-z_]{1,32}$/.test(value.kind) ? value.kind : null;
  if (!kind) return null;
  const number = Number(value.number);
  const project = typeof value.project === 'string' ? value.project.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  return {
    kind,
    ...(Number.isSafeInteger(number) && number > 0 ? { number } : {}),
    ...(project ? { project } : {}),
  };
}

export async function getBotWorking(conversationId: number, threadRootId: number | null = null): Promise<BotWorking> {
  const query = threadRootId ? `?thread_root_id=${threadRootId}` : '';
  const data = record(await request<unknown>(`/api/conversations/${conversationId}/bot-working${query}`, readInit({ fresh: true })));
  return {
    typing: pick(data, 'typing') === true,
    doing: botWorkingDoing(pick(data, 'doing')),
    answering: strictId(pick(data, 'answering')),
    botId: strictId(pick(data, 'botId')),
  };
}

export async function uploadAttachment(conversationId: number, file: File): Promise<MessageAttachment> {
  const response = await fetch(`/api/conversations/${conversationId}/attachments?filename=${encodeURIComponent(file.name)}`, {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': file.type || 'application/octet-stream', Accept: 'application/json' }, body: file,
  });
  let data: unknown = null;
  try { data = await response.json(); } catch { data = null; }
  if (!response.ok) throw new MessagesApiError(response.status, errorText(data) || text(pick(record(data), 'message'), t('messages:api.uploadFailed', { status: response.status })));
  return normalizeAttachment(pick(record(data), 'attachment') ?? data, conversationId);
}

export async function searchUsers(query: string): Promise<UserSearchResult[]> {
  const data = record(await request<unknown>(`/api/users/search?q=${encodeURIComponent(query.trim().slice(0, 255))}&scope=messages`));
  return array(pick(data, 'users')).map(normalizeUser).filter((user) => user.id);
}

/**
 * The apps the viewer can see, for the Share item dialog. `mine` is a
 * project they are in (its community, or building it), which the dialog
 * lists first.
 */
export async function listApps(): Promise<Array<{ id: number; slug: string; name: string; mine: boolean }>> {
  const data = record(await request<unknown>('/api/apps'));
  return array(pick(data, 'apps')).map((item) => {
    const row = record(item);
    return {
      id: strictId(row.id) || 0, slug: text(row.slug), name: text(row.name, text(row.slug)),
      mine: row.is_member === true || row.is_collaborator === true,
    };
  }).filter((app) => app.id && app.slug);
}

export async function listAppItems(slug: string, type: 'issue' | 'proposal' | 'governance'): Promise<Array<{ id: number; title: string; status?: string }>> {
  const endpoint = type === 'proposal' ? 'promoted' : 'issues';
  const data = record(await request<unknown>(`/api/apps/${encodeURIComponent(slug)}/${endpoint}`));
  const candidates = type === 'proposal'
    ? array(pick(data, 'proposals', 'sessions', 'items'))
    : array(pick(data, 'issues', 'items'));
  return candidates.map((item) => {
    const row = record(item);
    return {
      id: strictId(pick(row, 'number', 'id')) || 0,
      title: text(pick(row, 'title', 'pr_title', 'session_title'), t('messages:api.untitledItem')),
      status: text(pick(row, 'status')) || undefined,
    };
  }).filter((item) => item.id);
}

/**
 * #3660: the cards a message's Homeroom links stand for, as the server
 * resolves them for THIS viewer — one answer per link, in order, and an
 * unavailable one for a page they cannot see. Only the parsed page goes up
 * (./homeroom-links.ts), never the link itself.
 */
/** #6041: one outside link's preview, as the server read it. */
export interface LinkPreview {
  url: string;
  available: boolean;
  title?: string | null;
  description?: string | null;
  siteName?: string | null;
  host?: string | null;
  /** The stored picture, served from this app's own origin. */
  imageUrl?: string | null;
}

/**
 * #6041: what the pages behind a message's outside links are, read once by
 * this app's server and cached there. The browser never asks the other site.
 */
export async function resolveLinkPreviews(urls: readonly string[]): Promise<LinkPreview[]> {
  const data = record(await request<unknown>('/api/link-previews', {
    method: 'POST',
    body: JSON.stringify({ urls: [...urls] }),
  }));
  return array(pick(data, 'previews')).map((raw: any) => ({
    url: String(raw?.url || ''),
    available: raw?.available === true,
    title: raw?.title ?? null,
    description: raw?.description ?? null,
    siteName: raw?.siteName ?? null,
    host: raw?.host ?? null,
    imageUrl: raw?.imageUrl ?? null,
  }));
}

export async function resolveLinkCards(links: ReadonlyArray<Pick<HomeroomLink, 'type' | 'appSlug' | 'issueNumber' | 'sessionId' | 'proposalId'> & { prNumber?: number }>): Promise<SharedObjectCard[]> {
  const refs = links.map((link) => ({
    type: link.type,
    app_slug: link.appSlug,
    ...(link.issueNumber ? { issue_number: link.issueNumber } : {}),
    ...(link.sessionId ? { session_id: link.sessionId } : {}),
    ...(link.prNumber ? { pr_number: link.prNumber } : {}),
    ...(link.proposalId ? { proposal_id: link.proposalId } : {}),
  }));
  const data = record(await request<unknown>('/api/link-cards', { method: 'POST', body: JSON.stringify({ refs }) }));
  return array(pick(data, 'cards')).map(normalizeObject);
}

/**
 * #3660: post a message to an app's discussion (its general stream) over
 * the REST twin of the chat socket — the same canonical write
 * (routes/chat.js), for a page that has no socket open to that app.
 */
export async function postAppMessage(slug: string, content: string): Promise<void> {
  await request<unknown>(`/api/apps/${encodeURIComponent(slug)}/messages`, {
    method: 'POST',
    body: JSON.stringify({ content: content.slice(0, 8000) }),
  });
}

export async function reportMessage(
  conversationId: number,
  messageId: number,
  reason: 'harassment' | 'spam' | 'threats' | 'hate' | 'sexual_content' | 'other',
  detail?: string,
): Promise<void> {
  await request<unknown>(`/api/conversations/${conversationId}/messages/${messageId}/report`, {
    method: 'POST', body: JSON.stringify({ reason, ...(detail ? { detail: detail.slice(0, 500) } : {}) }),
  });
}

/**
 * Save or unsave one message — the Messages half of the bookmark app group
 * chat has carried since #1280. PUT saves, DELETE unsaves, matching that
 * surface's verbs so the two behave identically.
 */
export async function setMessageSaved(
  conversationId: number,
  messageId: number,
  saved: boolean,
): Promise<void> {
  await request<unknown>(`/api/conversations/${conversationId}/messages/${messageId}/bookmark`, {
    method: saved ? 'PUT' : 'DELETE', ...(saved ? { body: '{}' } : {}),
  });
}

/**
 * B3: press one of a bot message's `server` buttons. Decided once, by the
 * person it was offered to: a 409 means it was decided already (on another
 * device, say), and the message's own update shows how.
 */
/**
 * B7: Approve, from a change's ready card: the person's own Yes, cast from
 * their own browser on the version the card was sent for, as the change
 * page's vote is. `stale` when that version was replaced (a 409 that says
 * so), with the version it is at now.
 */
/**
 * #5452: a saved Yes belongs in the Kudos My history tab. It listens on the
 * window bridge, so this says the vote landed without this chunk importing
 * that screen. Optional: the listener need not be up for the Yes itself to
 * be counted.
 */
function announceApprovalVote() {
  (window as any).Leaderboard?.invalidateHistory?.();
}

export async function approveChange(sessionId: number, epoch: number | null): Promise<{
  ok: boolean; stale: boolean; epoch: number | null; error: string | null;
  /** B7: what happens next, when the Yes settled a ready card of theirs. */
  goesLive?: HomeroomBotGoesLive | null;
}> {
  let response: Response;
  try {
    response = await fetch(`/api/sessions/${sessionId}/vote`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(epoch === null ? { vote: 'yes' } : { vote: 'yes', expectedEpoch: epoch }),
    });
  } catch {
    return { ok: false, stale: false, epoch: null, error: t('messages:api.approve.unreachable') };
  }
  const data = record(await response.json().catch(() => ({})));
  // #5452: the Yes now belongs in Your votes and the Kudos My history tab,
  // so tell both through the window bridge, the way the kudos give path
  // does, so this chunk does not pull in the profile screen. Never
  // optimistic: only on the server's yes. Announced ahead of the return so
  // the one-line ok return keeps the shape the B7 check pins.
  if (response.ok) announceApprovalVote();
  if (response.ok) return { ok: true, stale: false, epoch, error: null, goesLive: normalizeGoesLive(pick(data, 'goesLive')) };
  const stale = response.status === 409 && pick(data, 'headChanged') === true;
  const next = Number.isInteger(pick(data, 'approvalEpoch')) ? Number(pick(data, 'approvalEpoch')) : null;
  // #5506: a Yes from someone who does not build on the project, said in
  // words of the card's own, not the guard's.
  if (response.status === 403 && pick(data, 'code') === 'collab_required') {
    return { ok: false, stale: false, epoch: null, error: t('messages:api.approve.notBuilder') };
  }
  return { ok: false, stale, epoch: next, error: stale ? null : (text(pick(data, 'message')) || text(pick(data, 'error')) || t('messages:api.approve.failed')) };
}

/**
 * #5506: Withdraw it, from a ready card: the bot withdraws its change, if
 * the reader asked for it or owns its project and it is still up for a vote
 * (routes/conversations.js). `error` is what to say when it was not.
 */
export async function withdrawChange(sessionId: number): Promise<{ ok: boolean; error: string | null }> {
  let response: Response;
  try {
    response = await fetch(`/api/conversations/homeroom-bot/withdraw/${sessionId}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
  } catch {
    return { ok: false, error: t('messages:api.withdraw.unreachable') };
  }
  if (response.ok) return { ok: true, error: null };
  const data = record(await response.json().catch(() => ({})));
  return { ok: false, error: errorText(data) || t('messages:api.withdraw.failed') };
}

/**
 * What a tap on a bot card's button came to. 4 Dec 2026 (one thread, every
 * step): a plan card's "Work on it in the editor first" also answers the
 * draft it started (`draft`, as /api/live-drafts sends one) and the words to
 * send as the person's own message (`say`).
 */
export interface BotDecision {
  label: string | null;
  choice: string | null;
  draft: unknown;
  say: string | null;
}

export async function decideBotAction(actionId: number, choice: string, answers?: string[]): Promise<BotDecision> {
  // B6: Build it under a plan carries the answers tapped, in order.
  const data = record(await request<unknown>(`/api/conversations/homeroom-bot/actions/${actionId}`, {
    method: 'POST', body: JSON.stringify(answers ? { choice, answers } : { choice }),
  }));
  const draft = pick(data, 'draft');
  return {
    label: text(pick(data, 'label')) || null,
    choice: text(pick(data, 'choice')) || null,
    draft: draft && typeof draft === 'object' && !Array.isArray(draft) ? draft : null,
    say: text(pick(data, 'say')).trim().slice(0, 4000) || null,
  };
}

/**
 * 4 Dec 2026 (one thread, every step): remind the people a change still
 * waits on. The server allows one a day for a change: `tooSoon` is its 409.
 */
export async function nudgeChange(sessionId: number): Promise<{ ok: boolean; tooSoon: boolean; count: number; error: string | null }> {
  let response: Response;
  try {
    response = await fetch(`/api/conversations/homeroom-bot/nudge/${sessionId}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
  } catch {
    return { ok: false, tooSoon: false, count: 0, error: t('messages:ready.nudgeUnreachable') };
  }
  const data = record(await response.json().catch(() => ({})));
  if (response.ok) return { ok: true, tooSoon: false, count: countOf(pick(data, 'count')) || 0, error: null };
  if (response.status === 409 && pick(data, 'code') === 'too_soon') {
    return { ok: false, tooSoon: true, count: 0, error: t('messages:ready.nudgeTooSoon') };
  }
  if (response.status === 409 && pick(data, 'code') === 'nothing_to_nudge') {
    return { ok: false, tooSoon: false, count: 0, error: t('messages:ready.nudgeNobody') };
  }
  return { ok: false, tooSoon: false, count: 0, error: t('messages:ready.nudgeFailed') };
}

/** An open request a draft overlaps, as the draft says it. `relation` is null for one this client does not know. */
export interface DraftRelated {
  number: number;
  title: string;
  relation: 'same' | 'part_of' | 'depends_on' | 'build_together' | null;
  why: string | null;
}

/**
 * What a draft carries besides its words (homeroom-bot-mayor.js
 * draftExtrasView): what it leaves undecided, its Done when checks, the open
 * requests it overlaps and where it happened. Every list is there, empty
 * when the draft has none.
 */
/** #7136: a file a draft carries onto the request, as its pane lists it. */
export interface RequestDraftFile {
  name: string;
  size: number;
}

export interface RequestDraftExtras {
  /** One entry per file it carries, with its size in bytes. */
  files: RequestDraftFile[];
  undecided: string[];
  doneWhen: string[];
  related: DraftRelated[];
  where: { request: { number: number; name: string; slug: string | null } | null; saw: string | null };
}

/** #6248: a drafted request, as it will be filed: its whole description, its project, what it carries besides, and the line it ends with. */
export interface RequestDraft {
  title: string;
  details: string;
  app: { slug: string; name: string };
  footer: string;
  extras: RequestDraftExtras;
}

const DRAFT_RELATIONS: ReadonlySet<string> = new Set(['same', 'part_of', 'depends_on', 'build_together']);

/** Pure: a draft's extras as the server sent them, with anything malformed left out. */
export function draftExtras(value: unknown): RequestDraftExtras {
  const data = record(value);
  const lines = (list: unknown): string[] => (Array.isArray(list) ? list.map((line) => text(line).trim()).filter(Boolean) : []);
  const where = record(pick(data, 'where'));
  const req = record(pick(where, 'request'));
  const reqNumber = Number(pick(req, 'number'));
  const related: DraftRelated[] = [];
  const listed = pick(data, 'related');
  for (const item of Array.isArray(listed) ? listed : []) {
    const row = record(item);
    const number = Number(pick(row, 'number'));
    if (!Number.isSafeInteger(number) || number <= 0) continue;
    const relation = text(pick(row, 'relation'));
    related.push({
      number,
      title: text(pick(row, 'title')),
      relation: DRAFT_RELATIONS.has(relation) ? relation as DraftRelated['relation'] : null,
      why: text(pick(row, 'why')) || null,
    });
  }
  return {
    files: array(pick(data, 'files'))
      .map((item) => record(item))
      .map((item) => ({ name: text(pick(item, 'name')).trim(), size: Number(pick(item, 'size')) || 0 }))
      .filter((item) => item.name !== ''),
    undecided: lines(pick(data, 'undecided')),
    doneWhen: lines(pick(data, 'doneWhen')),
    related,
    where: {
      request: Number.isSafeInteger(reqNumber) && reqNumber > 0
        ? { number: reqNumber, name: text(pick(req, 'name')), slug: text(pick(req, 'slug')) || null }
        : null,
      saw: text(pick(where, 'saw')) || null,
    },
  };
}

/**
 * #6248: the saved draft an offer waits on, for the pane that previews it
 * before it is filed. The message clips a long description; this reads the
 * row's own words. 404 once it is decided, or is not the viewer's.
 */
export async function readRequestDraft(actionId: number): Promise<RequestDraft> {
  const data = record(await request<unknown>(`/api/conversations/homeroom-bot/actions/${actionId}/draft`));
  const app = record(pick(data, 'app'));
  return {
    title: text(pick(data, 'title')),
    details: text(pick(data, 'details')),
    app: { slug: text(pick(app, 'slug')), name: text(pick(app, 'name')) },
    footer: text(pick(data, 'footer')),
    extras: draftExtras(pick(data, 'extras')),
  };
}

/**
 * Run six: whether the signed-in person is told when their first version of
 * `slug` is ready and live (on from Make it), and turning it on or off.
 * Null when it is not their first version.
 */
export async function getFirstVersionNotify(slug: string): Promise<boolean | null> {
  try {
    const data = record(await request<unknown>(`/api/conversations/homeroom-bot/first-versions/${encodeURIComponent(slug)}/notify`));
    return bool(pick(data, 'on'), true);
  } catch (err) {
    if (err instanceof MessagesApiError && err.status === 404) return null;
    throw err;
  }
}

export async function setFirstVersionNotify(slug: string, on: boolean): Promise<boolean> {
  const data = record(await request<unknown>(`/api/conversations/homeroom-bot/first-versions/${encodeURIComponent(slug)}/notify`, {
    method: 'PUT', body: JSON.stringify({ on }),
  }));
  return bool(pick(data, 'on'), on);
}

/** #6264: the plan card's "Notify me when it's ready" stores the same promise the bot makes in words. */
export async function addFollowUp(input: {
  appSlug: string; issueNumber: number; event: 'update' | 'checks' | 'vote' | 'merged' | 'live';
  conversationId?: number | null; threadRootId?: number | null;
}): Promise<boolean> {
  await request<unknown>('/api/conversations/homeroom-bot/followups', {
    method: 'POST',
    body: JSON.stringify({
      appSlug: input.appSlug,
      issueNumber: input.issueNumber,
      event: input.event,
      conversationId: input.conversationId ?? null,
      threadRootId: input.threadRootId ?? null,
    }),
  });
  return true;
}

/** B8: the signed-in person's chat with Homeroom bot, made the first time. */
export async function openBotConversation(): Promise<number | null> {
  const data = record(await request<unknown>('/api/conversations/homeroom-bot', { method: 'POST', body: '{}' }));
  return strictId(pick(data, 'conversationId')) || null;
}

export async function setBlock(userId: number, blocked: boolean): Promise<void> {
  await request<unknown>(`/api/me/blocks/${userId}`, { method: blocked ? 'PUT' : 'DELETE', ...(blocked ? { body: '{}' } : {}) });
}

export async function listBlocks(): Promise<ConversationUser[]> {
  const data = record(await request<unknown>('/api/me/blocks'));
  return array(pick(data, 'blocks', 'users')).map((entry) => {
    const row = record(entry);
    return normalizeUser(pick(row, 'user', 'blockedUser', 'blocked_user') ?? row);
  }).filter((user) => user.id);
}

// What an activity card can come to: the server's endings
// (services/homeroom-bot-activity.js OUTCOME_LABELS, which
// tests/work-stages-client.test.js holds this to). Any other reads as stopped.
export const ACTIVITY_OUTCOMES: ReadonlySet<HomeroomBotActivityOutcome> = new Set<HomeroomBotActivityOutcome>([
  'question', 'proposed', 'live', 'closed', 'blocked', 'build_failed',
  'person', 'empty', 'failed', 'held', 'stopped', 'answer', 'revise',
  'checking', 'needs_look', 'going_live',
]);

/** An in-app address (`#app/…`), or null: a card's link never leaves the shell. */
function inAppHref(value: unknown): string | null {
  const href = text(value);
  return href.startsWith('#app/') ? href : null;
}

/** #4201: an app's icon as the platform serves it (`/app-icons/<id>`), or null. */
function appIconUrl(value: unknown): string | null {
  const src = text(value);
  return /^\/app-icons\/[\w-]+$/.test(src) ? src : null;
}


/**
 * #3692: who one of the Homeroom bot's tray entries is about, and where it
 * opens, field by field. Every address is kept only when it is one of the
 * platform's own in-app addresses (`#app/…`): the tray draws them as links,
 * and a link it draws never leaves the shell. An earlier run with an
 * unknown ending reads as one that stopped, as a card's does.
 */
function normalizeBotJob(row: JsonRecord): HomeroomBotJob {
  const links = record(pick(row, 'links'));
  const appSlug = text(pick(row, 'appSlug')) || null;
  const issueNumber = strictId(pick(row, 'issueNumber'));
  const firstVersion = pick(row, 'firstVersion') === true;
  const named = text(pick(row, 'appName')) || appSlug;
  return {
    key: text(pick(row, 'key')) || `${appSlug || ''}#${issueNumber || 'first'}`,
    appSlug,
    appName: named || t('messages:bot.job.unnamedProject'),
    // A slug is the project's own address and names it; only the stand-in is unnamed.
    appUnnamed: !named,
    iconUrl: appIconUrl(pick(row, 'iconUrl')),
    iconEmoji: text(pick(row, 'iconEmoji')) || null,
    issueNumber,
    title: text(pick(row, 'title')) || null,
    firstVersion,
    href: inAppHref(pick(row, 'href')),
    links: {
      request: inAppHref(pick(links, 'request')),
      proposal: inAppHref(pick(links, 'proposal')),
      project: inAppHref(pick(links, 'project')),
    },
    earlier: array(pick(row, 'earlier')).map((entry) => {
      const run = record(entry);
      const outcome = text(pick(run, 'outcome')) as HomeroomBotActivityOutcome;
      return {
        id: strictId(pick(run, 'id')) || 0,
        outcome: ACTIVITY_OUTCOMES.has(outcome) ? outcome : 'stopped',
        at: text(pick(run, 'at')) || null,
      };
    }).filter((run) => run.id),
    ...threadFieldsOf(row),
  };
}

const ASK_KINDS = new Set([
  'question', 'followup_ask', 'plan', 'person', 'blocked', 'empty', 'build_failed', 'checks', 'needs_look', 'first_version_failed',
]);
// T2.9: every cause the one decoder names a stop by (services/bot-stop-cause.js
// BUILD_CAUSES, which tests/work-stages-client.test.js holds this to). A
// stop for building credit was dropped here, and its card said only that
// the build didn't finish.
export const JOB_STOP_CAUSES: ReadonlySet<string> = new Set([
  'time', 'restart', 'restarts', 'no_change', 'unproposed', 'no_start', 'other', 'plan', 'push', 'push_permanent', 'push_gave_up', 'stopped',
  'credit',
]);

/**
 * One request, one story: where a tray entry's request is in the chat with
 * the bot (services/homeroom-bot-tray.js threadsOf), field by field: its
 * card (`cardId`), its newest message waiting on the person (`ask`, a known
 * kind only) and its newest ready card (`ready`).
 */
function threadFieldsOf(row: JsonRecord): Pick<HomeroomBotJob, 'cardId' | 'ask' | 'ready' | 'stopCause'> {
  const cardId = strictId(pick(row, 'cardId'));
  const askRow = pick(row, 'ask');
  const ask = askRow && typeof askRow === 'object' ? record(askRow) : null;
  const askKind = ask ? text(pick(ask, 'kind')) : '';
  const readyRow = pick(row, 'ready');
  const ready = readyRow && typeof readyRow === 'object' ? record(readyRow) : null;
  const stopCause = text(pick(row, 'stopCause'));
  return {
    ...(cardId ? { cardId } : {}),
    ...(ask && ASK_KINDS.has(askKind) ? {
      ask: {
        messageId: strictId(pick(ask, 'messageId')),
        kind: askKind,
        ...(text(pick(ask, 'said')) ? { said: text(pick(ask, 'said')).slice(0, 40) } : {}),
        ...(text(pick(ask, 'question')) ? { question: text(pick(ask, 'question')).slice(0, 300) } : {}),
      },
    } : {}),
    ...(ready ? {
      ready: {
        messageId: strictId(pick(ready, 'messageId')),
        sessionId: strictId(pick(ready, 'sessionId')),
        epoch: Number.isInteger(pick(ready, 'epoch')) ? Number(pick(ready, 'epoch')) : 0,
        open: pick(ready, 'open') === true,
        approve: pick(ready, 'approve') === true,
        waiting: text(pick(ready, 'waiting')).slice(0, 120) || null,
      },
    } : {}),
    ...(JOB_STOP_CAUSES.has(stopCause) ? { stopCause: stopCause as HomeroomBotJob['stopCause'] } : {}),
  };
}


export function normalizeBotWork(input: unknown): HomeroomBotWork {
  const tracks = pick(record(input), 'tracks');
  // 18 Nov 2026: the requests a live card follows that are not the viewer's own (services/ai-work.js tracksFor).
  const watched = pick(record(input), 'watched');
  const list = (value: unknown) => (Array.isArray(value) ? value.map(normalizeBotTrack).filter((track): track is BotTrack => !!track) : []);
  const followed = list(watched);
  return { tracks: list(tracks), ...(followed.length ? { watched: followed } : {}) };
}

const TRACK_STEPS = new Set<BotTrackStep>(['plan', 'build', 'checks', 'vote', 'live']);
const CODE = /^[a-z_]{1,40}$/;

/**
 * 16 Oct 2026: one request's track (services/homeroom-bot-track.js), field
 * by field. Null for one whose work state the client does not know, which
 * it then draws nowhere rather than guessing at.
 */
export function normalizeBotTrack(input: unknown): BotTrack | null {
  const row = record(input);
  const work = normalizeWorkState(pick(row, 'work'));
  if (!work) return null;
  const job = normalizeBotJob(row);
  const step = text(pick(row, 'step')) as BotTrackStep;
  const cause = text(pick(row, 'cause'));
  const waitingOn = text(pick(row, 'waitingOn'));
  const held = record(pick(row, 'held'));
  const queue = record(pick(row, 'queue'));
  const doneBy = record(pick(row, 'doneBy'));
  const tries = strictId(pick(row, 'try')) || 1;
  const release = work.stage === 'going_live' ? releaseOf(pick(row, 'release')) : null;
  return {
    key: job.key,
    appSlug: job.appSlug,
    appName: job.appName,
    ...(job.appUnnamed ? { appUnnamed: true } : {}),
    iconUrl: job.iconUrl,
    iconEmoji: job.iconEmoji,
    issueNumber: job.issueNumber,
    title: job.title,
    firstVersion: job.firstVersion,
    work,
    step: TRACK_STEPS.has(step) ? step : null,
    ...(CODE.test(cause) ? { cause } : {}),
    ...(/^[A-Za-z0-9_.-]{1,64}$/.test(text(pick(row, 'causeBy'))) ? { causeBy: text(pick(row, 'causeBy')) } : {}),
    waitingOn: waitingOn === 'you' || waitingOn === 'group' ? waitingOn : null,
    ...(waitingOn === 'you' && text(pick(row, 'waitingFor')) ? { waitingFor: text(pick(row, 'waitingFor')).slice(0, 64) } : {}),
    busy: bool(pick(row, 'busy')),
    try: Math.min(tries, 99),
    tryStartedAt: text(pick(row, 'tryStartedAt')) || null,
    tryStarts: array(pick(row, 'tryStarts')).map((at) => text(at)).filter(Boolean).slice(0, 20),
    since: text(pick(row, 'since')) || null,
    rootId: strictId(pick(row, 'rootId')),
    askId: strictId(pick(row, 'askId')),
    proposalId: strictId(pick(row, 'proposalId')),
    sessionId: strictId(pick(row, 'sessionId')),
    links: job.links,
    ...(pick(row, 'held') ? {
      held: {
        limit: CODE.test(text(pick(held, 'limit'))) ? text(pick(held, 'limit')) : 'slots',
        position: strictId(pick(held, 'position')),
        until: text(pick(held, 'until')) || null,
        ...(text(pick(held, 'limit')) === 'taken' ? { by: text(pick(held, 'by')) || null } : {}),
      },
    } : {}),
    ...(text(pick(row, 'retryAt')) ? { retryAt: text(pick(row, 'retryAt')) } : {}),
    ...(pick(queue, 'ahead') !== undefined ? { queue: { ahead: Math.max(0, Number(pick(queue, 'ahead')) || 0) } } : {}),
    ...(work.stage === 'closed' && pick(row, 'doneBy') ? {
      doneBy: { username: text(pick(doneBy, 'username')) || null, prNumber: strictId(pick(doneBy, 'prNumber')) },
    } : {}),
    ...(release ? { release } : {}),
  };
}

function normalizeSlotEntry(input: unknown): BotSlotEntry {
  const row = record(input);
  const kind = text(pick(row, 'kind'));
  const trial = text(pick(row, 'trial'));
  return {
    ...(kind === 'proposal' || kind === 'build' || kind === 'queued' || kind === 'older' ? { kind } : {}),
    ...(CODE.test(trial) ? { trial } : {}),
    issueNumber: strictId(pick(row, 'issueNumber')),
    title: text(pick(row, 'title')) || null,
    askedBy: text(pick(row, 'askedBy')) || null,
    excerpt: text(pick(row, 'excerpt')).slice(0, 200) || null,
    by: text(pick(row, 'by')) || null,
    position: strictId(pick(row, 'position')),
    limit: CODE.test(text(pick(row, 'limit'))) ? text(pick(row, 'limit')) : null,
    since: text(pick(row, 'since')) || null,
    until: text(pick(row, 'until')) || null,
    track: pick(row, 'track') ? normalizeBotTrack(pick(row, 'track')) : null,
  };
}

/** A project's bot slots view, field by field (services/homeroom-bot-track.js slotsView). */
export function normalizeBotSlots(input: unknown): BotSlotsView | null {
  const view = record(pick(record(input), 'slots'));
  const app = record(pick(view, 'app'));
  const slug = text(pick(app, 'slug'));
  if (!slug) return null;
  const week = record(pick(view, 'week'));
  const share = Number(pick(week, 'usedShare'));
  return {
    app: { slug, name: text(pick(app, 'name')) || slug },
    botOn: bool(pick(view, 'botOn')),
    acts: bool(pick(view, 'acts')),
    paused: bool(pick(view, 'paused')),
    buildCap: strictId(pick(view, 'buildCap')),
    waitCap: strictId(pick(view, 'waitCap')),
    buildsAtOnce: strictId(pick(view, 'buildsAtOnce')),
    slots: array(pick(view, 'slots')).map(normalizeSlotEntry).slice(0, 50),
    waiting: array(pick(view, 'waiting')).map(normalizeSlotEntry).slice(0, 100),
    taken: array(pick(view, 'taken')).map(normalizeSlotEntry).slice(0, 100),
    onHold: array(pick(view, 'onHold')).map(normalizeSlotEntry).slice(0, 100),
    waitingOn: array(pick(view, 'waitingOn')).map(normalizeSlotEntry).slice(0, 100),
    upNext: array(pick(view, 'upNext')).map(normalizeSlotEntry).slice(0, 100),
    stopped: array(pick(view, 'stopped')).map(normalizeSlotEntry).slice(0, 100),
    leftToPeople: array(pick(view, 'leftToPeople')).map(normalizeSlotEntry).slice(0, 100),
    withPeople: Math.max(0, Math.floor(Number(pick(view, 'withPeople')) || 0)),
    reading: Math.max(0, Number(pick(view, 'reading')) || 0),
    week: pick(view, 'week') ? {
      limited: bool(pick(week, 'limited')),
      usedShare: Number.isFinite(share) ? Math.max(0, Math.min(1, share)) : null,
      usedUp: bool(pick(week, 'usedUp')),
      resetsAt: text(pick(week, 'resetsAt')) || null,
    } : null,
  };
}

/**
 * 16 Oct 2026: a project's bot slots, for the page under its Workshop. The
 * staging demo's `?demo=1` rides on every read already (demoQuery); adding
 * it here too sent it twice, which the server reads as a list, not '1'.
 */
export async function getBotSlots(slug: string): Promise<BotSlotsView | null> {
  const path = `/api/apps/${encodeURIComponent(slug)}/homeroom-bot/slots`;
  return normalizeBotSlots(await request<unknown>(path, readInit({ fresh: true })));
}

/**
 * #3692: what the Homeroom bot is doing for the signed-in person, what waits
 * on them, and what it did before. #8 (WP3): a re-read after news passes
 * `fresh`, as the activity cards' does: it was the one read of the bot's
 * that never did, so a slow answer was the worker's offline copy, and the
 * header said "Working on…" for work long finished (see ReadOptions).
 */
export async function getHomeroomBotWork(options?: ReadOptions & { also?: readonly string[] }): Promise<HomeroomBotWork> {
  // 18 Nov 2026: and the requests the live cards on screen follow that are
  // not the viewer's own, as `slug:number` (services/ai-work.js parseAlso).
  const also = (options?.also || []).filter((key) => /^[a-z0-9][a-z0-9-]*:[1-9][0-9]*$/.test(key)).slice(0, 10);
  const path = also.length ? `/api/ai/tracks?also=${encodeURIComponent(also.join(','))}` : '/api/ai/tracks';
  return normalizeBotWork(await request<unknown>(path, readInit(options)));
}

/**
 * #3736: the state of the activity cards in the bot's DM, field by field.
 * A card without a message id is dropped; a step is kept only as a whole
 * "N of M"; an unknown state or outcome reads as a piece of work that
 * stopped, never as one still going.
 */
const STOP_CAUSES = JOB_STOP_CAUSES;
const HELD_BY = new Set(['builds_per_app', 'proposals_per_app', 'proposals_total']);

export function normalizeBotActivity(input: unknown): HomeroomBotActivity[] {
  return array(pick(record(input), 'cards')).map((entry): HomeroomBotActivity | null => {
    const row = record(entry);
    const messageId = strictId(pick(row, 'messageId'));
    if (!messageId) return null;
    const links = record(pick(row, 'links'));
    const step = strictId(pick(row, 'step'));
    const of = strictId(pick(row, 'of'));
    const whole = !!step && !!of && step <= of && of <= 12;
    const working = text(pick(row, 'state')) === 'working';
    const outcome = text(pick(row, 'outcome')) as HomeroomBotActivityOutcome;
    const typical = record(pick(row, 'typicalMinutes'));
    const from = strictId(pick(typical, 'from'));
    const to = strictId(pick(typical, 'to'));
    const workedFrom = text(pick(row, 'workedFrom'));
    const waitedFor = text(pick(row, 'waitedFor'));
    // A merge of Homeroom itself going live: when its release comes.
    const release = !working && outcome === 'going_live' ? releaseOf(pick(row, 'release')) : null;
    return {
      messageId,
      state: working ? 'working' : 'done',
      startedAt: text(pick(row, 'startedAt')) || null,
      // The work's own start, never a date that does not read as one.
      workedFrom: workedFrom && Number.isFinite(Date.parse(workedFrom)) ? workedFrom : null,
      ...(waitedFor === 'first_version' || waitedFor === 'turn' ? { waitedFor } : {}),
      links: { request: inAppHref(pick(links, 'request')), proposal: inAppHref(pick(links, 'proposal')) },
      step: working && whole ? step : null,
      of: working && whole ? of : null,
      stepName: working ? text(pick(row, 'stepName')) || null : null,
      doing: working ? text(pick(row, 'doing')) || null : null,
      outcome: working ? null : (ACTIVITY_OUTCOMES.has(outcome) ? outcome : 'stopped'),
      endedAt: working ? null : text(pick(row, 'endedAt')) || null,
      // Whole minutes, the shorter first, and under two hours.
      ...(working && from && to && from <= to && to <= 120 ? { typicalMinutes: { from, to } } : {}),
      // Who the work waits on while it waits (`them`: the viewer), so the card can say it needs them.
      ...(working && text(pick(row, 'waitingOn')) ? { waitingOn: text(pick(row, 'waitingOn')).slice(0, 40) } : {}),
      // The stage it is at while it works (`on_hold`: until Monday; `cooldown`:
      // paused after repeated errors), a short word.
      ...(working && /^[a-z_]{1,40}$/.test(text(pick(row, 'stage'))) ? { stage: text(pick(row, 'stage')) } : {}),
      // Why a build stopped, and which limit holds a request back: known words only.
      ...(!working && outcome === 'build_failed' && STOP_CAUSES.has(text(pick(row, 'stopCause')))
        ? { stopCause: text(pick(row, 'stopCause')) as HomeroomBotActivity['stopCause'] } : {}),
      ...(!working && outcome === 'held' && HELD_BY.has(text(pick(row, 'heldBy')))
        ? { heldBy: text(pick(row, 'heldBy')) as HomeroomBotActivity['heldBy'] } : {}),
      ...(release ? { release } : {}),
    };
  }).filter((card): card is HomeroomBotActivity => !!card);
}

const READY_NOW_STATES = new Set<HomeroomBotReadyNow['state']>(['open', 'going_live', 'live', 'closed']);

/**
 * 5 October: the bot DM's ready cards as their changes stand now (services/
 * homeroom-bot-dm.js readyStates), field by field. One without a message id
 * or with a state not known here is dropped: its card says what it was sent
 * with. Counts are whole and not below zero; names are strings.
 */
function normalizeBotNowEntry(row: JsonRecord): Omit<HomeroomBotReadyNow, 'messageId'> | null {
  const state = text(pick(row, 'state')) as HomeroomBotReadyNow['state'];
  if (!READY_NOW_STATES.has(state)) return null;
  const approvalRow = pick(row, 'approval');
  const approval = approvalRow && typeof approvalRow === 'object' && !Array.isArray(approvalRow) ? record(approvalRow) : null;
  const missing = approval ? countOf(pick(approval, 'missing')) : null;
  const needed = approval ? countOf(pick(approval, 'needed')) : null;
  const goesLive = normalizeGoesLive(pick(row, 'goesLive'));
  // A merge of Homeroom itself going live: when its release comes.
  const release = state === 'going_live' ? releaseOf(pick(row, 'release')) : null;
  return {
    state,
    // Only the live card's button, which opens the app.
    actions: state === 'live' ? normalizeBotActions(pick(row, 'actions')).filter((action) => action.type === 'open') : [],
    ...(state === 'open' && approval && missing !== null && needed !== null ? {
      approval: {
        missing,
        needed,
        last: pick(approval, 'last') === true,
        approved: pick(approval, 'approved') === true,
        waitingOn: array(pick(approval, 'waitingOn')).filter((u): u is string => typeof u === 'string' && !!u).slice(0, 3),
        more: Math.max(Math.floor(Number(pick(approval, 'more')) || 0), 0),
      },
    } : {}),
    ...(state === 'open' && goesLive ? { goesLive } : {}),
    ...(release ? { release } : {}),
    // #5506: what the reader can do on a card still up for approval.
    ...(state === 'open' && typeof pick(row, 'canBuild') === 'boolean' ? { canBuild: pick(row, 'canBuild') === true } : {}),
    ...(state === 'open' && pick(row, 'canWithdraw') === true ? { canWithdraw: true } : {}),
  };
}

export function normalizeBotReadyNow(input: unknown): HomeroomBotReadyNow[] {
  return array(pick(record(input), 'ready')).map((entry): HomeroomBotReadyNow | null => {
    const row = record(entry);
    const messageId = strictId(pick(row, 'messageId'));
    const body = normalizeBotNowEntry(row);
    if (!messageId || !body) return null;
    return { messageId, ...body };
  }).filter((entry): entry is HomeroomBotReadyNow => !!entry);
}

/**
 * 7 Dec 2026: the draft cards' proposals as they stand now (services/
 * homeroom-bot-dm.js draftStates), field by field as a ready card's own
 * change, keyed by the proposal's session id. A draft's entry also says
 * whether Approve may be pressed (`approve`) and, while its checks run,
 * what it waits on (`checking`). One without a session id, or with a state
 * not known here, is dropped: its card draws today's.
 */
export function normalizeBotDraftNow(input: unknown): HomeroomBotDraftNow[] {
  return array(pick(record(input), 'drafts')).map((entry): HomeroomBotDraftNow | null => {
    const row = record(entry);
    const sessionId = strictId(pick(row, 'sessionId'));
    const body = normalizeBotNowEntry(row);
    if (!sessionId || !body) return null;
    const epoch = typeof pick(row, 'epoch') === 'number' && Number.isInteger(pick(row, 'epoch'))
      ? Number(pick(row, 'epoch')) : null;
    const checking = waitsOf(pick(row, 'checking'));
    return {
      sessionId,
      epoch,
      approve: pick(row, 'approve') === true,
      ...body,
      ...(checking ? { checking } : {}),
    };
  }).filter((entry): entry is HomeroomBotDraftNow => !!entry);
}

/**
 * #3736: how far along each activity card in the signed-in person's bot DM
 * is, and (5 October) where each of its ready cards' changes stands now. A
 * re-read after news passes `fresh`, so the worker's offline copy of an
 * older state never stands in for it (see ReadOptions).
 */
export async function getHomeroomBotActivity(options?: ReadOptions): Promise<HomeroomBotActivityRead> {
  const data = await request<unknown>('/api/conversations/homeroom-bot/activity', readInit(options));
  return { cards: normalizeBotActivity(data), ready: normalizeBotReadyNow(data), drafts: normalizeBotDraftNow(data) };
}

/**
 * The bot's DM opened: any of the signed-in person's work the bot has under
 * way without an activity card gets one, sent by the server at the end of
 * the DM (services/homeroom-bot-activity.js catchUpCards). The request names
 * nothing. How many cards it added.
 */
export async function catchUpHomeroomBotActivity(): Promise<number> {
  const data = record(await request<unknown>('/api/conversations/homeroom-bot/activity', { method: 'POST', body: '{}' }));
  const added = Number(pick(data, 'added'));
  return Number.isSafeInteger(added) && added > 0 ? added : 0;
}
