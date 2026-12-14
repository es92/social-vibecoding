// bot-dm: one person's DM with the Homeroom bot, from the first thing the
// bot owes them there. One instance per person (`person:<userId>`):
//
//   idle ──they write──▶ answering ──answered──▶ idle (or the next message they wrote)
//                            │
//                            └──the model could not answer──▶ trying_later ──60 s, 3 min, 10 min──▶ answering
//
//   ...out of OpenRouter's credit (`credit`) ──CreditBack──▶ answering (each such message, once)
//
// What they write is an event in the transaction that stores it
// (routes/conversations.js, through conversations.sendMessage), so an answer
// owed outlives the web process that took the message. Their messages are
// answered one at a time, in the order written, wherever the work runs (the
// in-process promise chain and the deferred-try timers are gone). The
// answer (services/homeroom-bot-dm.js answerUserMessage: every code path and
// the model's turn) is work, keyed by the message; a retry after a restart
// finds the reply by its idempotency key and says nothing twice.
//
// The person's taps under the bot's offers (Tapped → dm.act) and their
// hellos (Greet → dm.hello) are work of the same instance, each said once.
// So is the email that stands in for a push they cannot get, owed by the
// message that rang (MailOwed → dm.mail, appended in that message's own
// transaction: homeroom-bot-dm.js sendDm), one per message.
// workflow-foundation's design-bot-replies.md is the design.
//
// Task 2148: the person's Stop (StopRequested, routes/conversations.js). The
// answer under way is marked stopped and its work is left running: the work
// ends the turn at its next safe point and says "Stopped." in the answer's
// place (services/homeroom-bot-stop.js, which reads the mark). Its work is
// not cancelled: a cancelled item's turn would run on while the next
// message's answer started beside it, and nothing would know what it had
// done. A try waiting to be asked again is dropped and says so (dm.stopped);
// so does an answer that deferred, or failed for good, after the Stop.
//
// 19 Nov 2026 (T1.3's follow-up): an answer that ended on OpenRouter's credit
// (homeroom-bot-mayor.js: its "out of building credit" line, a later try
// that met it again, or the last try's "I'll answer it here once credit is
// back") is kept in `credit`, with the messages that rode on it. The credit
// sweep's return of credit (openrouter-credit.js sweep → platform.ts
// botCreditBack → bot-lane CreditBack) messages each instance keeping one
// (CreditBack), and each is answered once, on the answer's own path, after
// the messages waiting in `queue`: a later try's turn, under keys of the
// round's own (`msg:<id>:r<n>`, the reply's `hrbot-mayor-<id>-r<n>`). Any
// other end of a message's answer (answered, failed for good, stopped)
// drops it, so a message answered in between is never answered twice, and
// a second CreditBack finds nothing to answer.

import { NONE, defineMachine, ok, reject } from '../kernel/index.ts';
import type { Check, Event, Json, Machine, Outcome, TransitionContext, Tx, WorkRequest, WorkResultPayload } from '../kernel/index.ts';
import { DEFER_DELAYS_MS, DM, HELLO_KINDS, dmKey } from '../rules/bot-replies.ts';
import { BOT_LANE } from '../rules/bot-loop.ts';

export const MACHINE = DM;
export { dmKey };
export const WORK = Object.freeze({
  answer: 'dm.answer',
  sorry: 'dm.sorry',
  act: 'dm.act',
  hello: 'dm.hello',
  mail: 'dm.mail',
  stopped: 'dm.stopped',
});

// A Stop is for the answer the person was looking at: one heard this long
// after it was pressed (asked again after a rollout, platform.reaskRefused)
// stops nothing.
export const STOP_FRESH_MS = 5 * 60 * 1000;

// ── State ───────────────────────────────────────────────────────────────

type Name = 'idle' | 'answering' | 'trying_later';
interface Note { kind: string; status: 'pending' | 'done' | 'failed' | 'exhausted' }
// `also`: their earlier messages whose answer this one's took over (31 Oct
// 2026): an answer the model could not give was dropped when they wrote
// again, on the word that the newer answer reads the older message too. It
// did not, and two promised answers never came. Now the newer answer is told
// which messages it owes as well (answerOwed), oldest first.
// `stop`: the person stopped this answer (task 2148): its work ends its turn
// and says so, and nothing is asked again for it.
// `resume`: the answer owed once credit came back, in that CreditBack's round
// (Data.rounds): its tries' keys are the round's own.
interface Owed { messageId: number; conversationId: number; attempt: number; also?: number[]; stop?: true; resume?: number }
export interface Data {
  userId: number;
  // Messages written and not answered yet, oldest first.
  queue: Owed[];
  // The one being answered (its work `msg:<id>[:r<n>][:d<n>]`).
  current: Owed | null;
  // The one whose answer is asked again when the timer fires.
  later: Owed | null;
  // The newest message whose answer ended (any try): one heard again is
  // answered already (its work key would make no second item).
  done: number;
  // Taps decided (action id → choice): a second is refused.
  taps: Record<string, string>;
  notes: Record<string, Note>;
  // Version 2 (19 Nov 2026). Messages whose answer ended on OpenRouter's
  // credit, oldest first, each with what rode on it: answered once credit
  // is back (CreditBack).
  credit?: Owed[];
  // Those answers, owed since credit came back: taken after `queue`.
  resume?: Owed[];
  // CreditBacks that owed an answer: each one's round number.
  rounds?: number;
}
export type DState = { name: Name; data: Data } | { name: typeof NONE; data: null };
type Live = Extract<DState, { data: Data }>;

export interface Facts {
  action: { id: number; user_id: number; status: string; kind: string } | null;
}
const NO_FACTS: Facts = { action: null };

// ── Events ──────────────────────────────────────────────────────────────

const int = (v: unknown, what: string) => {
  if (!Number.isInteger(v) || (v as number) <= 0) throw new Error(`${what} must be a positive integer`);
  return v as number;
};
const optInt = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : null);

// What a tap may choose: an offer's yes or no, a plan card's "Just post it",
// and Build it under a first version's plan.
const TAP_CHOICES = ['yes', 'no', 'post', 'build'];

const EVENTS = {
  // They wrote in their DM with the bot. `attempt`: 0 (a later try is the
  // instance's own timer).
  Wrote: (p: any) => ({
    userId: int(p?.userId, 'userId'), messageId: int(p?.messageId, 'messageId'),
    conversationId: int(p?.conversationId, 'conversationId'),
    attempt: Math.min(DEFER_DELAYS_MS.length, Math.max(0, Number(p?.attempt) || 0)),
  }),
  TryAgain: () => ({}),
  // A tap under one of the bot's offers (or Build it under a plan).
  Tapped: (p: any) => {
    // 4 Dec 2026 (one thread, every step): `post`, a plan card's "Just post
    // it" (the request is posted and nobody builds it; homeroom-bot-mayor.js
    // settleOffer). Whether the card offers it is the tap's own check there.
    const choice = TAP_CHOICES.includes(p?.choice) ? p.choice as string : null;
    if (!choice) throw new Error('choice must be yes, no, post or build');
    const answers = Array.isArray(p?.answers)
      ? p.answers.slice(0, /^members:[a-f0-9-]{36}$/.test(p.answers[0]) ? 3 : 2).map((a: unknown) => (typeof a === 'string' ? a.slice(0, 200) : null)) : [];
    return { userId: int(p?.userId, 'userId'), actionId: int(p?.actionId, 'actionId'), choice, answers };
  },
  // Their one hello, of this kind, is owed (joining by an invite, the tour's
  // end, the first session's answer, a ready-made app made).
  Greet: (p: any) => {
    if (!HELLO_KINDS.has(p?.kind)) throw new Error('kind is not a hello');
    return { userId: int(p?.userId, 'userId'), kind: p.kind as string, appId: optInt(p?.appId) };
  },
  // A message of the bot's rang them about something ready (or a first
  // version live): its email, sent when no phone could take the push
  // (services/activity-mail.js emailIfNoPush, which `mail` is the input of).
  MailOwed: (p: any) => {
    if (!p?.mail || typeof p.mail !== 'object' || Array.isArray(p.mail)) throw new Error('mail must be an object');
    return { userId: int(p?.userId, 'userId'), messageId: int(p?.messageId, 'messageId'), mail: p.mail as Record<string, Json> };
  },
  // Their Stop of the answer to `messageId` (the one the bot's typing named
  // on their screen), pressed at `at`.
  StopRequested: (p: any) => {
    const at = typeof p?.at === 'string' ? Date.parse(p.at) : NaN;
    if (!Number.isFinite(at)) throw new Error('at must be a time');
    return {
      userId: int(p?.userId, 'userId'), conversationId: int(p?.conversationId, 'conversationId'),
      messageId: int(p?.messageId, 'messageId'), at: new Date(at).toISOString(),
    };
  },
  // OpenRouter's credit is back (the bot's lane, told by the credit sweep):
  // each message whose answer ended on it is answered once.
  CreditBack: (p: any) => ({ userId: int(p?.userId, 'userId') }),
};
// Never StopRequested: a Stop with no instance has nothing to stop. Nor
// CreditBack: an instance that kept nothing owes nothing.
const CREATE = ['Wrote', 'Tapped', 'Greet', 'MailOwed'];

// ── Moves ───────────────────────────────────────────────────────────────

const step = (name: Name, data: Data, more: Omit<Outcome<DState>, 'next'> = {}): Outcome<DState> => ({ next: { name, data }, ...more });
const created = (e: Event<any>): Data => ({ userId: e.payload.userId, queue: [], current: null, later: null, done: 0, taps: {}, notes: {} });
const live = (s: DState, e: Event<any>): Data => (s.name === NONE ? created(e) : (s as Live).data);
// A try's own suffix: its round once credit came back, its later try.
const tryOf = (o: Owed) => `${o.resume ? `:r${o.resume}` : ''}${o.attempt ? `:d${o.attempt}` : ''}`;
const answerKey = (o: Owed) => `msg:${o.messageId}${tryOf(o)}`;
const byId = (a: Owed, b: Owed) => a.messageId - b.messageId;

// At most this many earlier messages ride on one answer: the newest of them.
const MAX_ALSO = 5;
// `o`, owing too what `dropped` owed: its message (an answer it was still
// to get, from the same conversation) and whatever rode on it.
function owing(o: Owed, dropped: Owed | null): Owed {
  if (!dropped || dropped.messageId === o.messageId) return o;
  const before = [...(o.also || []), ...(dropped.also || []),
    ...(dropped.conversationId === o.conversationId ? [dropped.messageId] : [])];
  const also = [...new Set(before)].filter((id) => id < o.messageId).sort((a, b) => a - b).slice(-MAX_ALSO);
  return also.length ? { ...o, also } : o;
}

function answer(d: Data, o: Owed, more: Omit<Outcome<DState>, 'next'> = {}): Outcome<DState> {
  const key = answerKey(o);
  const work: WorkRequest[] = [...(more.work || []),
    { kind: WORK.answer, key, input: {
      userId: d.userId, conversationId: o.conversationId, messageId: o.messageId, attempt: o.attempt, key,
      ...(o.also?.length ? { also: o.also } : {}),
      ...(o.resume ? { resume: o.resume } : {}),
    } }];
  return step('answering', { ...d, current: o, later: null }, { ...more, work, timer: null });
}

// The next message waiting, then an answer owed since credit came back, or
// nothing to do.
function next(d: Data, more: Omit<Outcome<DState>, 'next'> = {}): Outcome<DState> {
  const [first, ...rest] = d.queue;
  const base = { ...d, current: null, later: null };
  if (first) return answer({ ...base, queue: rest }, first, more);
  const [owed, ...left] = d.resume || [];
  if (owed) return answer({ ...base, resume: left }, owed, more);
  return step('idle', base, { ...more, timer: null });
}

// ── Out of credit ───────────────────────────────────────────────────────

const without = (list: Owed[] | undefined, gone: number[]) => (list || []).filter((q) => !gone.includes(q.messageId));

// What `cur`'s answer ending does to the messages kept for credit. Ended on
// credit (`credit`): kept, with the messages that rode on it (owed by it
// alone from now on). Any other end (answered, failed for good, stopped,
// asked again for another reason): it and what rode on it are dropped from
// both lists, so nothing answered is answered again. A resume of it that
// credit's return owes already stays owed (credit came back while it was
// answered), carrying what rides on it.
function creditEnd(d: Data, cur: Owed, credit: boolean): Data {
  const riding = cur.also || [];
  if (!credit) {
    const gone = [cur.messageId, ...riding];
    if (!d.credit?.length && !d.resume?.length) return d;
    return { ...d, credit: without(d.credit, gone), resume: without(d.resume, gone) };
  }
  const kept: Owed = {
    messageId: cur.messageId, conversationId: cur.conversationId, attempt: 0, ...(riding.length ? { also: riding } : {}),
  };
  const resume = without(d.resume, riding).map((q) => (q.messageId !== cur.messageId || !riding.length ? q
    : { ...q, also: [...new Set([...(q.also || []), ...riding])].sort((a, b) => a - b) }));
  return { ...d, credit: [...without(d.credit, [cur.messageId, ...riding]), kept].sort(byId), resume };
}

// Credit is back: every message kept for it is owed its answer, once, in a
// round of its own (its keys). One already owed keeps its place. Nothing kept,
// nothing to do: a second CreditBack answers nothing again. Idle, the first
// starts now; a try of one of them waiting on its clock gives way to it
// (credit is back, so nothing is gained by waiting); an answer under way, or
// another message's try waiting, goes first.
function creditBack(s: DState): Outcome<DState> {
  const d = (s as Live).data;
  const name = s.name as Name;
  const owed = d.credit || [];
  if (!owed.length) return step(name, d);
  const round = (d.rounds || 0) + 1;
  const have = new Set((d.resume || []).map((q) => q.messageId));
  const resume = [...(d.resume || []),
    ...owed.filter((o) => !have.has(o.messageId)).map((o) => ({ ...o, attempt: 0, resume: round }))].sort(byId);
  const moved: Data = { ...d, credit: [], resume, rounds: round };
  if (name === 'idle') return next(moved);
  if (name === 'trying_later' && d.later && owed.some((o) => o.messageId === d.later!.messageId)) return next(moved);
  return step(name, moved);
}

function wrote(s: DState, e: Event<any>): Outcome<DState> {
  const d = live(s, e);
  const o: Owed = { messageId: e.payload.messageId, conversationId: e.payload.conversationId, attempt: e.payload.attempt };
  const seen = o.messageId <= (d.done || 0)
    || [d.current, d.later, ...d.queue].some((q) => q && q.messageId === o.messageId && q.attempt >= o.attempt);
  if (seen) return step(s.name === NONE ? 'idle' : (s.name as Name), d);
  if (s.name === 'answering') return step('answering', { ...d, queue: [...d.queue, o] });
  // Written to since an answer it would try again: that try is dropped, as
  // [main]'s deferredTurn skipped it, and the new message's answer owes the
  // old one too (owing).
  return answer({ ...d, later: null }, owing(o, d.later));
}

const tryAgain = (s: DState): Outcome<DState> => {
  const d = (s as Live).data;
  return d.later ? answer(d, d.later) : next(d);
};

// An answer's end: asked again later when the model could not answer and
// nothing newer waits; else the next message, if any.
function answered(status: 'done' | 'failed' | 'exhausted') {
  return (s: DState, e: Event<WorkResultPayload>, _f: Facts, ctx: TransitionContext): Outcome<DState> => {
    const cur = (s as Live).data.current!;
    const laterAsked = Number((e.payload.result as any)?.later) || 0;
    // Ended on OpenRouter's credit: kept to be answered once it is back.
    // Never a stopped answer, nor one that failed for good.
    const credit = status === 'done' && !cur.stop && (e.payload.result as any)?.credit === true;
    const d: Data = creditEnd({ ...(s as Live).data, done: Math.max((s as Live).data.done || 0, cur.messageId) }, cur, credit);
    // Stopped by the person. Its work said so when it ended the turn; one
    // that failed for good instead, or deferred before it saw the Stop, is
    // said here, under the key of the try that will now never run, and
    // nothing is asked again or owed by the next message.
    if (cur.stop) {
      if (status === 'done' && !(laterAsked > 0 && laterAsked <= DEFER_DELAYS_MS.length)) return next(d);
      return stoppedLine(d, status === 'done' ? { ...cur, attempt: laterAsked } : cur);
    }
    if (status !== 'done') {
      // Failed for good: they hear the bot could not answer, once.
      const key = `sorry:${cur.messageId}${cur.resume ? `:r${cur.resume}` : ''}`;
      const sorry: WorkRequest = { kind: WORK.sorry, key, input: {
        userId: d.userId, messageId: cur.messageId, conversationId: cur.conversationId, attempt: cur.attempt,
        ...(cur.resume ? { resume: cur.resume } : {}),
      } };
      const withNote = d.notes[key] ? d : { ...d, notes: { ...d.notes, [key]: { kind: WORK.sorry, status: 'pending' as const } } };
      return next(withNote, d.notes[key] ? {} : { work: [sorry] });
    }
    const later = laterAsked;
    // Credit came back while this answer met its 402 (CreditBack owes its
    // resume already): no wait on the clock, its resume answers it in turn.
    const resumed = credit && (d.resume || []).some((q) => q.messageId === cur.messageId);
    if (later > 0 && later <= DEFER_DELAYS_MS.length && !d.queue.length && !resumed) {
      const o: Owed = { ...cur, attempt: later };
      return step('trying_later', { ...d, current: null, later: o },
        { timer: { at: new Date(ctx.now.getTime() + DEFER_DELAYS_MS[later - 1]!), event: { type: 'TryAgain' } } });
    }
    // A try it would have asked again, dropped for the message written
    // since: that message's answer owes this one too.
    if (later > 0 && later <= DEFER_DELAYS_MS.length && d.queue.length) {
      const [first, ...rest] = d.queue;
      return next({ ...d, queue: [owing(first!, cur), ...rest] });
    }
    return next(d);
  };
}

// The one line a stopped answer says when no turn is there to say it
// (dm.stopped, under the key of try `o`), once; then the next message.
function stoppedLine(d: Data, o: Owed): Outcome<DState> {
  const key = `stopped:${o.messageId}${tryOf(o)}`;
  if (d.notes[key]) return next(d);
  const work: WorkRequest = { kind: WORK.stopped, key, input: {
    userId: d.userId, messageId: o.messageId, conversationId: o.conversationId, attempt: o.attempt,
    ...(o.resume ? { resume: o.resume } : {}),
  } };
  return next({ ...d, notes: { ...d.notes, [key]: { kind: WORK.stopped, status: 'pending' as const } } }, { work: [work] });
}

// Whether a Stop is for `o` (the answer under way, or the try waiting):
// theirs, in that conversation, of that message, and pressed just now.
const stopFor = (o: Owed | null) => (_s: DState, e: Event<any>, _f: Facts, ctx: TransitionContext): Check => {
  if (ctx.key !== dmKey(e.payload.userId)) return reject('key_mismatch');
  if (!o || o.messageId !== e.payload.messageId || o.conversationId !== e.payload.conversationId) return reject('not_this_answer');
  if (Math.abs(ctx.now.getTime() - Date.parse(e.payload.at)) > STOP_FRESH_MS) return reject('too_late');
  return ok();
};
const stopAnswering = {
  guard: (s: DState, e: Event<any>, f: Facts, ctx: TransitionContext): Check => stopFor((s as Live).data.current)(s, e, f, ctx),
  // Marked, and left to its work. A second Stop finds it marked already.
  to: (s: DState): Outcome<DState> => {
    const d = (s as Live).data;
    return step('answering', d.current!.stop ? d : { ...d, current: { ...d.current!, stop: true } });
  },
};
const stopTryingLater = {
  guard: (s: DState, e: Event<any>, f: Facts, ctx: TransitionContext): Check => stopFor((s as Live).data.later)(s, e, f, ctx),
  // The try is dropped with its timer, and one line says so. Stopped, it is
  // not answered once credit is back either.
  to: (s: DState): Outcome<DState> => {
    const d = (s as Live).data;
    return stoppedLine(creditEnd({ ...d, later: null }, d.later!, false), d.later!);
  },
};

function owe(s: DState, e: Event<any>, work: WorkRequest, more: Partial<Data> = {}): Outcome<DState> {
  const d = live(s, e);
  const name = s.name === NONE ? 'idle' : (s.name as Name);
  if (d.notes[work.key]) return step(name, d);
  return step(name, { ...d, ...more, notes: { ...d.notes, [work.key]: { kind: work.kind, status: 'pending' as const } } }, { work: [work] });
}

const tapGuard = (s: DState, e: Event<any>, f: Facts, ctx: TransitionContext): Check => {
  if (ctx.key !== dmKey(e.payload.userId)) return reject('key_mismatch');
  const a = f.action;
  if (!a || Number(a.user_id) !== e.payload.userId) return reject('no_such_choice');
  const d = s.name === NONE ? null : (s as Live).data;
  if (a.status !== 'open' || d?.taps[String(a.id)]) return reject('already_decided');
  if (a.kind === 'build_plan' ? e.payload.choice !== 'build' : e.payload.choice === 'build') return reject('wrong_choice');
  // "Just post it" is a request draft's alone.
  if (e.payload.choice === 'post' && a.kind !== 'file_request') return reject('wrong_choice');
  return ok();
};
const tapped = (s: DState, e: Event<any>): Outcome<DState> => {
  const d = live(s, e);
  const key = `action:${e.payload.actionId}`;
  return owe(s, e, {
    kind: WORK.act, key,
    input: { userId: e.payload.userId, actionId: e.payload.actionId, choice: e.payload.choice, answers: e.payload.answers, key },
  }, { taps: { ...d.taps, [String(e.payload.actionId)]: e.payload.choice } });
};

// Each trigger owes its own (a join of each project): whether the person
// has had a hello is the send's to decide, in its transaction.
const greet = (s: DState, e: Event<any>): Outcome<DState> => owe(s, e, {
  kind: WORK.hello, key: `hello:${e.payload.kind}${e.payload.appId ? `:${e.payload.appId}` : ''}`,
  input: { userId: e.payload.userId, kind: e.payload.kind, appId: e.payload.appId },
});

// One email per message that rang; the work's key makes a second ask none.
// Nothing waits on it, so its result is not kept. `owedAt`: an email run
// long after (work left over a rollback) is not sent.
const mailOwed = (s: DState, e: Event<any>, _f?: Facts, ctx?: TransitionContext): Outcome<DState> => step(s.name === NONE ? 'idle' : (s.name as Name), live(s, e), {
  work: [{ kind: WORK.mail, key: `mail:${e.payload.messageId}`, input: {
    ...e.payload.mail, userId: e.payload.userId, messageId: e.payload.messageId, owedAt: (ctx?.now ?? new Date()).toISOString(),
  } }],
});

// A note's result, kept (so the same work owed again is owed once). An act
// that failed for good is settled as failed and said (`action:<id>:failed`),
// never left claimed and undone.
function noteResult(status: Note['status']) {
  return (s: DState, e: Event<WorkResultPayload>): Outcome<DState> => {
    const d = (s as Live).data;
    const notes = { ...d.notes, [e.payload.workKey]: { ...d.notes[e.payload.workKey]!, status } };
    const m = /^action:(\d+)$/.exec(e.payload.workKey);
    if (status === 'done' || e.payload.kind !== WORK.act || !m) return step(s.name as Name, { ...d, notes });
    const key = `${e.payload.workKey}:failed`;
    const work: WorkRequest = { kind: WORK.act, key, input: { userId: d.userId, actionId: Number(m[1]), choice: 'no', answers: [], key: e.payload.workKey, gaveUp: true } };
    return step(s.name as Name, { ...d, notes: { ...notes, [key]: { kind: WORK.act, status: 'pending' } } }, { work: [work] });
  };
}

function result(status: 'done' | 'failed' | 'exhausted') {
  const ended = answered(status);
  const note = noteResult(status);
  return {
    guard: (s: DState, e: Event<WorkResultPayload>): Check => {
      const d = (s as Live).data;
      if (e.payload.kind === WORK.mail) return ok();
      if (e.payload.kind === WORK.answer) {
        return s.name === 'answering' && d.current && e.payload.workKey === answerKey(d.current) ? ok() : reject('stale_result');
      }
      return d.notes[e.payload.workKey]?.status === 'pending' ? ok() : reject('stale_result');
    },
    to: (s: DState, e: Event<WorkResultPayload>, f: Facts, ctx: TransitionContext): Outcome<DState> => {
      if (e.payload.kind === WORK.mail) return step(s.name as Name, (s as Live).data);
      return e.payload.kind === WORK.answer ? ended(s, e, f, ctx) : note(s, e);
    },
  };
}

// ── The machine ─────────────────────────────────────────────────────────

const route = (e: Event<any>): Check => (e.source.kind === 'route' || e.source.kind === 'system' ? ok() : reject('not_a_producer'));
const timer = (e: Event<any>): Check => (e.source.kind === 'timer' ? ok() : reject('timer_only'));
// CreditBack: the bot's lane's message (bot-lane CreditBack), or the system.
const fromLane = (e: Event<any>): Check => ((e.source.kind === 'message' && e.source.from?.machine === BOT_LANE)
  || e.source.kind === 'system' ? ok() : reject('not_the_lane'));

async function readFacts(tx: Tx, event: Event<any>): Promise<Facts> {
  if (event.type !== 'Tapped') return NO_FACTS;
  const { rows: [action] } = await tx.query(
    "SELECT id, user_id, status, kind FROM bot_cards WHERE id = $1 AND place = 'dm' FOR UPDATE", [Number(event.payload?.actionId)]);
  return { action: action || null };
}

export function botDm(): Machine<DState, Facts> {
  const works = { WorkSucceeded: result('done'), WorkFailed: result('failed'), WorkExhausted: result('exhausted') };
  const keyed = (to: (s: DState, e: Event<any>, f?: Facts, ctx?: TransitionContext) => Outcome<DState>) => ({
    guard: (_s: DState, e: Event<any>, _f: Facts, ctx: TransitionContext): Check =>
      (ctx.key === dmKey(e.payload.userId) ? ok() : reject('key_mismatch')),
    to,
  });
  const always = {
    Tapped: { guard: tapGuard, to: tapped }, Greet: keyed(greet), MailOwed: keyed(mailOwed), CreditBack: keyed(creditBack), ...works,
  };
  return defineMachine<DState, Facts>({
    name: MACHINE,
    // 2 (19 Nov 2026): the messages kept for credit (`credit`, `resume`,
    // `rounds`, Owed.resume) and CreditBack. An older release leaves the
    // instances this one wrote, and their work, alone.
    // 4 Dec 2026 (one thread, every step): a tap may choose `post` (a plan
    // card's "Just post it"). The data is unchanged, so the version is too:
    // while a release rolls out, an older conductor reads that tap as a
    // decline (any choice but yes), which posts nothing and can be asked
    // again. A bump would instead leave every chat a newer pod touched
    // unanswered by the older ones, and by a release rolled back to.
    version: 2,
    events: EVENTS,
    create: CREATE,
    // What web appends: a person's DM, an action tapped, a greeting a route owes, and the
    // mail a DM owes (web sends mail itself, so the list gives it nothing new).
    // Their Stop of the answer under way (task 2148).
    web: ['Wrote', 'Tapped', 'Greet', 'MailOwed', 'StopRequested'],
    decode: (row) => ({ name: row.state, data: row.data } as DState),
    facts: (tx: Tx, _state: DState, event: Event<any>) => readFacts(tx, event),
    authorize: {
      Wrote: route, TryAgain: timer, Tapped: route, Greet: route, MailOwed: route, StopRequested: route, CreditBack: fromLane,
    },
    reply: async (_tx, event) => {
      if (event.type === 'Tapped') return { ok: true, choice: (event.payload as any).choice } as Json;
      // A Stop that was taken: an answer, or a try that waited, is being stopped.
      if (event.type === 'StopRequested') return { ok: true, stopping: true } as Json;
      return undefined;
    },
    transitions: {
      [NONE]: {
        Wrote: keyed(wrote), Tapped: always.Tapped, Greet: always.Greet, MailOwed: always.MailOwed,
        StopRequested: { ignore: 'not_answering' }, CreditBack: { ignore: 'nothing_owed' },
      },
      idle: { Wrote: keyed(wrote), TryAgain: { ignore: 'not_waiting' }, StopRequested: { ignore: 'not_answering' }, ...always },
      answering: { Wrote: keyed(wrote), TryAgain: { ignore: 'answering' }, StopRequested: stopAnswering, ...always },
      trying_later: { Wrote: keyed(wrote), TryAgain: { to: tryAgain }, StopRequested: stopTryingLater, ...always },
    } as any,
  });
}
