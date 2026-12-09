/**
 * ONE TASK LIST, ONE SET OF RULES (1 Dec 2026). The Homeroom bot tab's cards
 * (../../ai/lists.tsx AiCards: your threads across projects) and the new
 * Workshop's List (./board-list.tsx: everything in one project) used to work
 * out their sections, facts, tags and order each on its own, so they drifted.
 * Both now hand every open row to this module, as the facts below, and draw
 * what it decides through one component (./task-cards.tsx TaskCards).
 *
 * Each list maps its own data into the facts (../../ai/model.ts threadTask
 * for a thread, ./model.ts entryTask for a board row); nothing here knows
 * where a row came from.
 *
 *   WHICH CARD (cardOf)
 *     Needs you          it asks you for something its source already
 *                        decided (a vote you can still cast, a plan, a
 *                        reply, a fix); or it is yours (you filed or claimed
 *                        it) and nobody has started it, or it stalled with
 *                        the next move yours
 *     Waiting on someone it waits on a person who is not you: an answer,
 *                        nobody has started it, or it began and stalled
 *     In progress        being made, or being checked before its vote (its
 *                        checks, preview or shots still running); up for a
 *                        vote you have voted on or that is not yours to vote
 *                        on (your own change); going live; merging once
 *                        main is green
 *     Done               it went live, or was marked done
 *
 *   ITS FACTS (factsOf), each said only above zero
 *     Needs you          N votes · N plans · N replies · N more to look at
 *     Waiting on someone N waiting on @jo (or for an answer) · N not started
 *                        · N not moving
 *     In progress        N running · N waiting (runningOf, below)
 *
 *   A ROW'S TAG (tagOf), by what it means; null keeps the list's own words
 *     Take a look        yours, in Needs you by the rule above
 *     Not started        nobody has begun it
 *     Not moving         it began and stalled: an open change or session
 *                        with no activity for STALL_DAYS (7) or more
 *     Checking           its checks, preview build or shots are still
 *                        running (a working tag, in its source's own word
 *                        where that is more specific: Syncing with main,
 *                        Taking screenshots, Fixing); once they pass it is
 *                        up for a vote. Failed checks are Needs you's Fix it
 *                        for its author, and for anyone else Waiting on
 *                        someone, "Tests are failing" (stalled)
 *     Waiting on @jo     an answer it waits on, in its card fact's words
 *     Waiting its turn   being made, queued for Homeroom bot (never "Not
 *                        started yet" under being made)
 *     Up for a vote · 2/3  waiting for approval (You said yes · 2/3 once you
 *                        have)
 *     Merging in a few minutes  approved, while main's tests are run again
 *                        after a first failure (a working tag)
 *     Going live         a merged change of Homeroom itself that the running
 *                        build does not carry yet (a working tag; a state
 *                        while nothing runs on it)
 *     Release failed     in Done: merged, and its release failed or stuck
 *                        past the one retry (services/release-watch.js)
 *   Only being made and almost live keep the list's own words (null): every
 *   stage that could contradict them (not started, stalled, an answer,
 *   checking, up for a vote, merging) is said by the tag, so a row's tag and
 *   its card's fact always agree. A row's `word` is its source's own, more
 *   specific word, said where it is true of the stage.
 *
 *   RUNNING OR WAITING (runningOf, 1 Dec 2026): In progress's two counts.
 *     Running            something works on it right now: being made by
 *                        Homeroom bot, or by a person active within
 *                        STALL_DAYS (older is stalled, above); checking (its
 *                        checks, preview or shots, syncing with main, a
 *                        fix); merging; almost live (going live, or approved
 *                        while its checks run again)
 *     Waiting            in the pipeline, but nothing runs on it now: up for
 *                        a vote (yours cast, or yours to make, not to cast);
 *                        being made but `idle`: waiting its turn in the
 *                        bot's queue, or ready to build (held for a build
 *                        slot); almost live but `idle`: stuck going live
 *   It is read off the same facts as the tag, so the two agree: a `work` tag
 *   (the turning mark) is only ever on a running row, and a waiting row's
 *   tag is a state (Up for a vote, Waiting its turn) or the list's own
 *   words, which never turn. `idle` is said by each list's adapter from its
 *   source's stage word (IDLE_WORDS) and moves no row to another card.
 *
 *   ARCHIVED: an archived session or change is done, in Done by the week it
 *   was archived. Its row opens the change; Unarchive is its own button, the
 *   row's one action (2 Dec 2026, #7377); never In progress.
 *
 *   BEING MADE is live work only (1 Dec 2026): an open change or session
 *   that is not stalled, a claim younger than STALL_DAYS, or Homeroom bot on
 *   it. An old claim, an assignee alone, or only closed or stalled sessions
 *   is not started.
 *
 *   WHICH CARDS ARE DRAWN (cardShown)
 *     Needs you, In progress and Done are always drawn, a zero included: a
 *     zero there says something. Waiting on someone is drawn only with
 *     something in it (a row, or a Show more that reads further): once its
 *     rows are read and it is empty, whether nothing waits or a search or
 *     filter left nothing, it is gone. While they are read it stands, its
 *     number to come, as the prerendered page draws it.
 *
 *   THE ORDER (orderOf)
 *     Needs you          new since your visit first, then newest first
 *     Waiting on someone what waits on an answer, then what stalled, then
 *                        what nobody has started; new since your visit first
 *     In progress        a row that moved since your visit at the top, then
 *                        the list's own order
 *
 * Pure; no React, no catalog: a fact or a tag is a message id and its values.
 */

import type { CardKey } from './open-cards';

/**
 * Days with no activity after which an open change, a session or a claim
 * stops counting as being made: the same 7 days as the Homeroom bot's own
 * claim (src/services/work-state.js CLAIM_DAYS, homeroom-bot.js
 * CLAIM_TTL_DAYS) and a paused session's window (issue-progress.js).
 */
export const STALL_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Pure: whether something last active at `at` (epoch ms or a date string) has been quiet for STALL_DAYS or more at `now`. Unknown is not quiet. */
export function quietSince(at: number | string | null | undefined, now: number = Date.now()): boolean {
  const t = typeof at === 'number' ? at : Date.parse(String(at || ''));
  if (!Number.isFinite(t) || t <= 0) return false;
  return now - t >= STALL_DAYS * DAY_MS;
}

/** What a row of Needs you asks for, by its kind. */
export type TaskAsk = 'vote' | 'plan' | 'reply' | 'other';

/** Where a row's work stands. */
export type TaskStage =
  /** Nobody has begun it. */
  | 'notStarted'
  /** It began and stopped: nobody is moving it. */
  | 'stalled'
  /** It waits on somebody's answer (a question, a plan to OK, a decision). */
  | 'answer'
  /** Being made: planned, built, updated. */
  | 'making'
  /** Its checks, preview build or shots are still running, before its vote. */
  | 'checking'
  /** Up for a vote. */
  | 'approval'
  /** Being checked, or going live. */
  | 'almost'
  /** Approved, and held while main's tests are run again (rule 15). */
  | 'merging'
  /** Live, or marked done. */
  | 'done';

export interface TaskFacts {
  stage: TaskStage;
  /** It asks the viewer for something, by its source's own word: Needs you, whatever its stage. */
  asks?: TaskAsk | null;
  /** The viewer filed it or claimed it. */
  yours?: boolean;
  /** The next move is the viewer's (what it waits on is their answer). */
  yourMove?: boolean;
  /** Who it waits on, by username, where one person is named. */
  waitsOn?: string | null;
  /** Up for a vote: yes so far, how many it needs (null when not known), and the viewer's own vote. */
  vote?: { yes: number; need: number | null; mine?: 'yes' | 'no' | null } | null;
  /** What an answer waits for, by the bot's own word ('plan', 'question', 'decide', 'needs_detail'). */
  waitsFor?: string | null;
  /**
   * 1 Dec 2026: its source's own, more specific word for where it stands
   * ("Syncing with main", "Taking screenshots", "Fixing", "Waiting its
   * turn", "Tests are failing"). Said in the tag of a stage it is true of,
   * in place of the stage's general word; never for not started, a vote or
   * merging, whose words are the rules'.
   */
  word?: TaskWords | null;
  /**
   * 1 Dec 2026: in the pipeline, but nothing runs on it now although its
   * stage is one that usually runs (being made, almost live): waiting its
   * turn, ready to build (held for a build slot), stuck going live. Its
   * source's stage word says so (IDLE_WORDS). Counted as waiting (runningOf).
   */
  idle?: boolean;
}

/**
 * The stage words (src/services/work-stages.json, as each list's source
 * says them) of a row that waits although its stage usually runs: queued for
 * the bot ("Not started yet", said "Waiting its turn" here), ready to build
 * (held for a build slot) and stuck going live. Each list's adapter sets
 * `idle` off these; public/js/app-view.js IDLE_STAGE_WORDS is the same set
 * for the Workshop's rows.
 */
/** 1 Dec 2026 (release stalls): a merged change of Homeroom itself on its way to the running build. */
export const GOING_LIVE_WORD: TaskWords = Object.freeze({ id: 'project:boardList.goingLive' }) as TaskWords;
/** 1 Dec 2026 (release stalls): merged, and its release failed (past its one retry) or stuck: Done, in these words. */
export const RELEASE_FAILED_WORD: TaskWords = Object.freeze({ id: 'project:boardList.releaseFailed' }) as TaskWords;

export const IDLE_WORDS: ReadonlySet<string> = new Set([
  'core:work.stage.notStarted',
  'core:work.stage.readyToBuild',
  'core:work.stage.stuck',
]);

/** A message of the catalog and its values. */
export interface TaskWords {
  id: string;
  values?: Record<string, string | number>;
}

/** A row's tag: what it says, and how (`act` asks for you, `state` says where it stands, `work` is under way). */
export interface TaskTag extends TaskWords {
  kind: 'act' | 'state' | 'work';
}

/** One fact of a card's line: its words and its number (a part of the bar under it). */
export interface TaskFact extends TaskWords {
  n: number;
}

const WAITING: ReadonlySet<TaskStage> = new Set(['notStarted', 'stalled', 'answer']);

/** Pure: whether a row is yours to move although nothing asked you (rule 2b). */
export function yoursToMove(f: TaskFacts): boolean {
  if (f.asks) return false;
  if (f.yourMove && WAITING.has(f.stage)) return true;
  return !!f.yours && (f.stage === 'notStarted' || f.stage === 'stalled');
}

/** Pure: the card a row is in. */
export function cardOf(f: TaskFacts): CardKey {
  if (f.stage === 'done') return 'done';
  if (f.asks) return 'needs';
  if (yoursToMove(f)) return 'needs';
  if (WAITING.has(f.stage)) return 'others';
  return 'progress';
}

/**
 * Pure: whether a card is drawn (above). `rows` is how many it holds as
 * drawn (after a search or filter), `more` that it has more to read or a
 * note of its own under its rows, `ready` that its rows have been read.
 */
export function cardShown(card: CardKey, rows: number, more = false, ready = true): boolean {
  if (card !== 'others') return true;
  return !ready || rows > 0 || more;
}

/** Pure: what a row of Needs you asks for, by its key as the two lists name their rows (the feed's, the bot's plans, an @). */
export function askOfKey(key: string): TaskAsk {
  if (/^need:(proposal|governance|ballot):/.test(key)) return 'vote';
  if (/^plan:/.test(key)) return 'plan';
  if (/^named:/.test(key)) return 'reply';
  return 'other';
}

const WAITS_FOR: Readonly<Record<string, string>> = {
  plan: 'project:boardList.waits.plan',
  question: 'project:boardList.waits.question',
  decide: 'project:boardList.waits.decide',
  needs_detail: 'project:boardList.waits.detail',
};

/** Pure: what an answer waits on, in words: "Waiting on @jo to OK the plan", "Waiting on @jo", "Waiting on someone". */
export function waitsWords(waitsFor: string | null | undefined, who: string | null | undefined): TaskWords {
  if (!who) return { id: 'project:boardList.waits.someone' };
  return { id: WAITS_FOR[waitsFor || ''] || 'project:boardList.waits.plain', values: { who } };
}

const said = (kind: TaskTag['kind'], w: TaskWords): TaskTag => ({ kind, id: w.id, ...(w.values ? { values: w.values } : {}) });

/** Pure: a row's tag by what it means, or null where the list's own words stand. */
export function tagOf(f: TaskFacts): TaskTag | null {
  if (cardOf(f) === 'needs') return yoursToMove(f) ? { kind: 'act', id: 'messages:ai.pill.needsYou' } : null;
  switch (f.stage) {
    case 'notStarted': return { kind: 'state', id: 'project:boardList.notStarted' };
    case 'stalled': return said('state', f.word || { id: 'messages:ai.state.notMoving' });
    // 1 Dec 2026: what it waits on, in the words of its card's fact ("2 waiting on @jo").
    case 'answer': return said('state', f.word || waitsWords(f.waitsFor, f.waitsOn));
    case 'checking': return said('work', f.word || { id: 'project:boardList.checking' });
    // Being made keeps the list's own words, unless its source gave the one that is true ("Waiting its turn").
    case 'making': return f.word ? said('state', f.word) : null;
    case 'merging': return { kind: 'work', id: 'project:boardList.mergingSoon' };
    // 1 Dec 2026 (release stalls): a merged change of Homeroom itself that is
    // not the running build says "Going live", turning while its release
    // runs and still while nothing does (idle); otherwise the list's own words.
    case 'almost': return f.word ? said(f.idle ? 'state' : 'work', f.word) : null;
    // Done is drawn by each list, in its own words, except where its source
    // says something truer of it: a release that failed ("Release failed").
    case 'done': return f.word ? said('state', f.word) : null;
    case 'approval': {
      const v = f.vote;
      if (!v) return { kind: 'state', id: 'project:boardList.vote.openBare' };
      if (v.need == null) return { kind: 'state', id: 'project:boardList.vote.openYes', values: { count: v.yes } };
      const tally = { yes: v.yes, need: v.need };
      if (v.mine === 'yes') return { kind: 'state', id: 'project:boardList.vote.saidYes', values: tally };
      if (v.mine === 'no') return { kind: 'state', id: 'project:boardList.vote.saidNo', values: tally };
      return { kind: 'state', id: 'project:boardList.vote.open', values: tally };
    }
    default: return null;
  }
}

/**
 * Pure: whether something works on an In progress row right now (above):
 * being made, checking, merging and almost live run unless `idle`; up for a
 * vote waits. A stage outside In progress is never running.
 */
export function runningOf(f: TaskFacts): boolean {
  switch (f.stage) {
    case 'checking':
    case 'merging':
      return true;
    case 'making':
    case 'almost':
      return !f.idle;
    default:
      return false;
  }
}

const fact = (id: string, n: number, values: Record<string, string | number> = {}): TaskFact => ({ id, n, values: { count: n, ...values } });

/** Pure: a card's facts, in order, each only above zero. `facts` are its rows'. */
export function factsOf(card: CardKey, facts: readonly TaskFacts[]): TaskFact[] {
  const count = (test: (f: TaskFacts) => boolean) => facts.filter(test).length;
  let out: TaskFact[] = [];
  if (card === 'needs') {
    out = [
      fact('project:boardList.card.needs.votes', count((f) => f.asks === 'vote')),
      fact('project:boardList.card.needs.plans', count((f) => f.asks === 'plan')),
      fact('project:boardList.card.needs.replies', count((f) => f.asks === 'reply')),
      fact('project:boardList.card.needs.other', count((f) => f.asks === 'other' || (!f.asks && yoursToMove(f)))),
    ];
  } else if (card === 'others') {
    const answers = facts.filter((f) => f.stage === 'answer');
    const who = new Set(answers.map((f) => f.waitsOn || ''));
    const one = who.size === 1 && !who.has('') ? [...who][0] : null;
    out = [
      one
        ? fact('project:boardList.card.others.on', answers.length, { who: one })
        : fact('project:boardList.card.others.answer', answers.length),
      fact('project:boardList.waiting.notStarted', count((f) => f.stage === 'notStarted')),
      fact('messages:ai.cards.others.still', count((f) => f.stage === 'stalled')),
    ];
  } else if (card === 'progress') {
    // Every row of the card is one or the other: running, or waiting.
    const rows = facts.filter((f) => cardOf(f) === 'progress');
    const running = rows.filter(runningOf).length;
    out = [
      fact('project:boardList.card.progress.running', running),
      fact('project:boardList.card.progress.waiting', rows.length - running),
    ];
  }
  return out.filter((f) => f.n > 0);
}

/**
 * What an empty card says (1 Dec 2026, one task list): the same words on
 * both lists, which kept a copy each until then. A card left empty by a
 * search or a filter says that instead (`project:boardList.card.filtered`),
 * and the Workshop's Yours its own (`project:boardList.card.yoursNone`).
 */
export const NONE_WORDS: Readonly<Record<'needs' | 'progress', string>> = Object.freeze({
  needs: 'project:boardList.card.needs.none',
  progress: 'project:boardList.card.progress.none',
});

/** Pure: the message id an empty card's line is: narrowed by a search or filter, by Yours, or its own. */
export function noneWordsOf(key: 'needs' | 'progress' | '', { narrowed = false, yours = false }: { narrowed?: boolean; yours?: boolean } = {}): string {
  if (narrowed) return 'project:boardList.card.filtered';
  if (yours) return 'project:boardList.card.yoursNone';
  return key ? NONE_WORDS[key] : '';
}

/** What the order reads off a row. */
export interface Ordered {
  key: string;
  task?: TaskFacts;
  isNew?: boolean;
  at?: string | null;
}

const atOf = (row: Ordered) => new Date(String(row.at || '')).getTime();

/** Pure: rows newest first by `at`; a row with no readable time keeps its place after the rest. */
function newest<T extends Ordered>(rows: readonly T[]): T[] {
  return rows
    .map((row, i) => ({ row, i, at: atOf(row) }))
    .sort((a, b) => {
      const ha = Number.isFinite(a.at);
      const hb = Number.isFinite(b.at);
      if (ha !== hb) return ha ? -1 : 1;
      return ha && hb && a.at !== b.at ? b.at - a.at : a.i - b.i;
    })
    .map(({ row }) => row);
}

const fresh = <T extends Ordered>(rows: readonly T[]): T[] => [...rows.filter((r) => r.isNew), ...rows.filter((r) => !r.isNew)];

const WAIT_RANK: Readonly<Partial<Record<TaskStage, number>>> = { answer: 0, stalled: 1, notStarted: 2 };

/** Pure: a card's rows in the card's order (above). Stable: rows that tie keep the list's own order. */
export function orderOf<T extends Ordered>(card: CardKey, rows: readonly T[]): T[] {
  if (card === 'needs') return fresh(newest(rows));
  if (card === 'others') {
    const ranked = rows
      .map((row, i) => ({ row, i, r: WAIT_RANK[row.task?.stage || 'notStarted'] ?? 3 }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .map(({ row }) => row);
    return fresh(ranked);
  }
  if (card === 'progress') return fresh(rows);
  return [...rows];
}

/** Pure: every row in its card, each card in its order. Rows with no facts are left out (a list draws Done itself). */
export function placeRows<T extends Ordered>(rows: readonly T[]): Record<Exclude<CardKey, 'done'>, T[]> & { done: T[] } {
  const out: Record<CardKey, T[]> = { needs: [], others: [], progress: [], done: [] };
  for (const row of rows) if (row.task) out[cardOf(row.task)].push(row);
  return { needs: orderOf('needs', out.needs), others: orderOf('others', out.others), progress: orderOf('progress', out.progress), done: out.done };
}

/**
 * WHO A CARD IS ABOUT (9 Dec 2026, the Workshop's one card): the faces a shut
 * card of the project's own list shows in its deck's place. Needs you shows
 * who asks you (who made each row), Waiting on someone who it waits on (the
 * one person a request waits on, else who made it, unless that was Homeroom
 * bot, which never waits on itself), In progress who is
 * making it (Homeroom bot by its mark). Never you: the card is yours
 * already. Each person once, in the card's own order. Done keeps its deck.
 */
export interface CardPerson { name?: string | null; bot?: boolean; you?: boolean }

/** How many faces a card shows before "+N" says the rest. */
export const CARD_FACES = 3;

/** Pure: the people a card's rows are about, each once, in order (above), and how many there are. */
export function cardPeople(card: CardKey, rows: readonly { who?: CardPerson | null; task?: TaskFacts | null }[]): { people: CardPerson[]; total: number } {
  if (card === 'done') return { people: [], total: 0 };
  const seen = new Set<string>();
  const all: CardPerson[] = [];
  for (const row of rows) {
    const waits = card === 'others' && row.task?.waitsOn ? row.task.waitsOn : null;
    const who: CardPerson | null = waits ? { name: waits } : row.who || null;
    // Waiting on someone never waits on Homeroom bot: what it made and left waits on a person it does not name.
    if (!who || who.you || (card === 'others' && who.bot)) continue;
    const key = who.bot ? 'bot' : String(who.name || '').trim().replace(/^@/, '').toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    all.push(who.bot ? { bot: true } : { name: String(who.name).trim().replace(/^@/, '') });
  }
  return { people: all.slice(0, CARD_FACES), total: all.length };
}

/**
 * Pure: Done's line (rule 5). `week` is what went live this week, `before`
 * how many finished earlier as far as the list knows, and `more` that there
 * are older ones it has not read. Null `week`: the list cannot count a week.
 */
export function doneWords({ week, before, more = false }: { week: number | null; before: number; more?: boolean }): TaskWords {
  if (week) return { id: 'project:boardList.card.done.week', values: { count: week } };
  if (week == null && before) return { id: 'project:boardList.card.done.live', values: { count: before } };
  if (before) return { id: more ? 'project:boardList.card.done.quietMore' : 'project:boardList.card.done.quiet', values: { count: before } };
  return { id: 'messages:ai.history.empty' };
}

/**
 * 1 Dec 2026 (one task list): A ROW'S PICTURE, IN THE PAGE'S MODE. A change's
 * picture is its after still, which its before & after run took in light and,
 * mostly, in dark too (services/shots-row-picture.js cuts a row copy from
 * each). Both lists hand their rows the pair, the tab from the server
 * (services/ai-work.js pictureOf), the Workshop from AppView._briefPicture,
 * and the one row (../../ai/lists.tsx RowTile) and the cards' peek deck
 * (./list-card.tsx) pick with this, by the page's mode as it is now
 * (lib/page-theme.ts usePageDark, which follows a switch without a reload).
 * A plain address is a picture that exists in one mode only (a request's own
 * screenshot, /issue-images): it is drawn in both.
 */
export interface PicturePair {
  light: string;
  /** Its dark copy, where the run took one; absent or null: the light one in both modes. */
  dark?: string | null;
}
export type RowPicture = string | PicturePair;

/** Pure: the address to draw for a row's picture in the page's mode, or null for none. */
export function pictureFor(pic: RowPicture | null | undefined, dark: boolean): string | null {
  if (!pic) return null;
  if (typeof pic === 'string') return pic;
  return (dark && pic.dark) || pic.light || null;
}

/**
 * 1 Dec 2026 (one row, both lists): WHAT A ROW IS, which both lists' rows
 * are filed by (the Filters' kinds, History's): a request, a change, a
 * decision (`vote`) or a private thread (`solo`).
 */
export type TaskKind = 'request' | 'change' | 'vote' | 'solo';

/** The glyphs glyphOf picks from (a subset of ../../ai/lines.ts Glyph, drawn by ../../ai/glyph-tile.tsx). */
export type TaskGlyph = 'ballot' | 'play' | 'chat' | 'hand' | 'reply' | 'check' | 'bubble' | 'code' | 'lock';

const KIND_GLYPH: Readonly<Record<TaskKind, TaskGlyph>> = { request: 'bubble', change: 'code', vote: 'ballot', solo: 'lock' };
const ANSWER_GLYPH: Readonly<Record<string, TaskGlyph>> = { plan: 'play', question: 'chat', needs_detail: 'chat', already_works: 'check' };

/**
 * Pure (1 Dec 2026): A ROW'S GLYPH, the one rule both lists draw by (the
 * Homeroom bot tab's rows, ../../ai/lines.ts; the Workshop's, ./board-list.tsx),
 * where a row has no picture. What it is comes first; where it stands is
 * its tag's to say, so a stalled request is a speech bubble in both lists,
 * never a clock in one. Only what it asks of you outranks what it is:
 *   a vote you can cast        ballot
 *   a plan to OK               play
 *   somebody named you (@)     reply
 *   your answer to a question  chat (and to "more detail")
 *   "it may already work"      a tick (#6306: nothing to decide, only to close)
 *   any other answer of yours  hand (a decision handed back to you)
 *   done                       a tick (a private thread: its lock)
 *   anything else, by kind     request bubble, change code, decision ballot,
 *                              private thread lock
 */
export function glyphOf(f: TaskFacts | null | undefined, kind: TaskKind): TaskGlyph {
  if (f?.stage === 'done') return kind === 'solo' ? 'lock' : 'check';
  if (f?.asks === 'vote') return 'ballot';
  if (f?.asks === 'plan') return 'play';
  if (f?.asks === 'reply') return 'reply';
  const answer = !!f && ((f.stage === 'answer' && !!f.yourMove) || (f.asks === 'other' && !!f.waitsFor));
  if (answer) return ANSWER_GLYPH[f!.waitsFor || ''] || 'hand';
  return KIND_GLYPH[kind] || 'bubble';
}

/** The numbers a row names: its own, whether that is a change's, and the requests a change is for. */
export interface RowNumbers {
  number: number | null;
  change: boolean;
  /** The requests it is for, said after a change's number ("PR 7315 · for #7329"); empty otherwise. */
  for: number[];
}

/**
 * Pure (1 Dec 2026): WHICH NUMBER A ROW SHOWS, in both lists. A row whose
 * action is on a change (a Vote on it, Fix it) shows that change's number
 * with the requests it is for, as the Workshop's change rows always have
 * ("PR#7315 · … · for #7329"). Any other row keeps its own number: a
 * request's, a change's, a decision's. `own` is the row's own number,
 * `change` its change's number where it has one, `requests` what that
 * change is for (the request itself, on a request's row).
 */
export function rowNumbers(r: {
  kind: TaskKind;
  own: number | null;
  change?: number | null;
  requests?: readonly (number | null | undefined)[];
  asks?: TaskAsk | null;
  /** The row's action is Fix it (or the bot's try at it) on its change. */
  fix?: boolean;
}): RowNumbers {
  const change = Number(r.change) || null;
  const requests = (r.requests || []).map(Number).filter((n) => n > 0 && n !== change);
  const onChange = !!change && (r.asks === 'vote' || !!r.fix);
  if (onChange) return { number: change, change: true, for: [...new Set(requests)] };
  if (r.kind === 'change') return { number: Number(r.own) || change, change: true, for: [...new Set(requests)] };
  return { number: Number(r.own) || null, change: false, for: [] };
}
