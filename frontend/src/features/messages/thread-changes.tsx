/**
 * ONE THREAD, EVERY STEP (4 Dec 2026): the changes going in a private thread
 * with Homeroom bot, as lines in its discussion card, under the opening
 * message, so they scroll with the discussion.
 *
 *   Night theme                         Your turn
 *   Plant Pal
 *   Ask · Plan · Build · Vote · Live
 *   [Open public thread]
 *   ─────────────────────────────────────────────
 *   Bigger buttons            Build  Bot is building
 *   Plant Pal
 *
 * A thread can hold more than one change at a time: a plan nobody agreed
 * yet, a request being built, a draft in the editor. Each is one line: its
 * title, its project, how far it is and whose turn it is. The server says
 * all of it (services/private-thread-changes.js `changes`, with where the
 * thread stands: GET /api/conversations/homeroom-bot/threads/:rootId); this
 * only orders the lines and draws them.
 *
 *   - what waits for the reader comes first, then oldest first;
 *   - one line is open, with the five steps under it and, once the change
 *     has a public thread, the way to it; the others are folded to their
 *     step's name and the turn. Tapping a line opens it and folds the rest;
 *   - past three lines the card says how many there are and how many need
 *     the reader, with Show all.
 *
 * The turn is the one tag for where something stands (StateTag): `needs`
 * when it is the reader's, `working` while the bot plans or builds, `plain`
 * for anything else. Nothing here draws a tag of its own.
 *
 * With no change going the card is as it always was: this draws nothing.
 * Beside the chat, where the lines stand loose under the thread's header,
 * the keyboard up folds the open line too (app.css, ONE
 * THREAD, EVERY STEP), so the lines never take the thread's room.
 *
 * 10 Dec 2026 (pinned bar, plain card): on the thread's own page these lines
 * are no longer drawn under the opening message. Each change's bar, held
 * under the head, is the one place its steps are said there
 * (./thread-change-cards.tsx); a second copy above it said them twice. The
 * lines stay where the thread is drawn beside the chat, loose under its
 * header, which is that pane's one bar.
 */

import { useState } from 'react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { CheckIcon } from '@/components/ui/icons';
import { StateTag, type TagState } from '@/components/ui/state-tag';

import { useMessages } from '../../lib/i18n/react';
import { dotText } from './bot-shared';

export type ChangeKind = 'plan' | 'request' | 'draft';
export type ChangeStep = 'plan' | 'build' | 'vote' | 'live';
export type ChangeTurn = 'you' | 'planning' | 'building' | 'waiting' | 'line' | 'paused' | 'posted' | 'editing' | 'live';

/** One change going in a private thread, as the server says it. */
export interface ThreadChange {
  key: string;
  kind: ChangeKind;
  title: string;
  app: { slug: string; name: string };
  step: ChangeStep;
  turn: ChangeTurn;
  busy: boolean;
  /** Its request's number, once it has one. */
  number?: number;
  /** Its public thread, an in-app address, once it has one. */
  href?: string;
  actionId?: number;
  sessionId?: number;
  /** Who it waits on, three names at most, and how many more. */
  waitingOn?: string[];
  more?: number;
  needed?: number;
  missing?: number;
  draftId?: number;
  /** A draft's changes, and how many of them its vote does not hold yet. */
  changes?: number;
  pending?: number;
  /** #7529: the message its part of the thread begins at (./thread-change-cards.tsx). */
  startId?: number;
  /** While the bot builds it: when this try began (ISO), and whether its checks are what run. */
  startedAt?: string;
  checking?: boolean;
  /** How long the bot's builds usually take, in minutes, for its time left. */
  typicalMinutes?: number;
}

const KINDS: ReadonlySet<string> = new Set(['plan', 'request', 'draft']);
const STEPS_KNOWN: ReadonlySet<string> = new Set(['plan', 'build', 'vote', 'live']);
const TURNS: ReadonlySet<string> = new Set(['you', 'planning', 'building', 'waiting', 'line', 'paused', 'posted', 'editing', 'live']);

/** The most lines a thread keeps: the server sends fewer (its MAX_CHANGES). */
export const MAX_THREAD_CHANGES = 12;
/** How many lines are listed before it says the rest in one line. */
export const CHANGES_SHOWN = 3;

function positive(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

function count(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : undefined;
}

/** A time the server said, as ISO, or nothing. */
function isoTime(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 40) return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

/** An in-app address, or nothing: a public thread's link never leaves the app. */
function inApp(value: unknown): string | undefined {
  return typeof value === 'string' && /^#[a-z]/i.test(value) && value.length <= 300 ? value : undefined;
}

/**
 * Pure: the thread's changes as the server sent them, field by field. A line
 * this client cannot draw (no title, a step or a turn it does not know) is
 * dropped rather than drawn wrong, and anything that is not a list is none.
 */
export function threadChangesOf(input: unknown): ThreadChange[] {
  if (!Array.isArray(input)) return [];
  const out: ThreadChange[] = [];
  const seen = new Set<string>();
  for (const entry of input) {
    if (out.length >= MAX_THREAD_CHANGES) break;
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const key = typeof row.key === 'string' ? row.key.slice(0, 200) : '';
    const kind = String(row.kind);
    const step = String(row.step);
    const turn = String(row.turn);
    const title = typeof row.title === 'string' ? row.title.trim().slice(0, 300) : '';
    const app = row.app && typeof row.app === 'object' ? row.app as Record<string, unknown> : {};
    const slug = typeof app.slug === 'string' ? app.slug : '';
    if (!key || seen.has(key) || !title || !KINDS.has(kind) || !STEPS_KNOWN.has(step) || !TURNS.has(turn)) continue;
    seen.add(key);
    const waitingOn = (Array.isArray(row.waitingOn) ? row.waitingOn : [])
      .filter((name): name is string => typeof name === 'string' && !!name.trim())
      .map((name) => name.trim().replace(/^@/, '').slice(0, 60))
      .slice(0, 3);
    const href = inApp(row.href);
    out.push({
      key,
      kind: kind as ChangeKind,
      title,
      app: { slug, name: typeof app.name === 'string' && app.name.trim() ? app.name.trim().slice(0, 120) : slug },
      step: step as ChangeStep,
      turn: turn as ChangeTurn,
      busy: row.busy === true,
      ...(positive(row.number) ? { number: positive(row.number)! } : {}),
      ...(href ? { href } : {}),
      ...(positive(row.actionId) ? { actionId: positive(row.actionId)! } : {}),
      ...(positive(row.sessionId) ? { sessionId: positive(row.sessionId)! } : {}),
      ...(waitingOn.length ? { waitingOn } : {}),
      ...(count(row.more) ? { more: count(row.more)! } : {}),
      ...(count(row.needed) !== undefined ? { needed: count(row.needed)! } : {}),
      ...(count(row.missing) !== undefined ? { missing: count(row.missing)! } : {}),
      ...(positive(row.draftId) ? { draftId: positive(row.draftId)! } : {}),
      ...(count(row.changes) !== undefined ? { changes: count(row.changes)! } : {}),
      ...(count(row.pending) !== undefined ? { pending: count(row.pending)! } : {}),
      ...(positive(row.startId) ? { startId: positive(row.startId)! } : {}),
      ...(isoTime(row.startedAt) ? { startedAt: isoTime(row.startedAt)! } : {}),
      ...(row.checking === true ? { checking: true } : {}),
      ...(positive(row.typicalMinutes) && positive(row.typicalMinutes)! <= 240 ? { typicalMinutes: positive(row.typicalMinutes)! } : {}),
    });
  }
  return out;
}

/** Pure: the order they are listed in: what waits for the reader first, then oldest first (the server's order). */
export function orderChanges(list: readonly ThreadChange[]): ThreadChange[] {
  return [...list.filter((c) => c.turn === 'you'), ...list.filter((c) => c.turn !== 'you')];
}

/** Pure: the tag's state for a turn: the reader's is `needs`, the bot at work is `working`, the rest `plain`. */
export function turnState(turn: ChangeTurn): TagState {
  if (turn === 'you') return 'needs';
  return turn === 'planning' || turn === 'building' ? 'working' : 'plain';
}

/** Pure: the turn's words, as a message id and its values. */
export function turnLine(change: Pick<ThreadChange, 'turn' | 'waitingOn' | 'more'>): { id: string; values?: Record<string, unknown> } {
  switch (change.turn) {
    case 'you': return { id: 'messages:threadChanges.turn.you' };
    case 'planning': return { id: 'messages:threadChanges.turn.planning' };
    case 'building': return { id: 'messages:threadChanges.turn.building' };
    case 'line': return { id: 'messages:threadChanges.turn.line' };
    case 'paused': return { id: 'messages:threadChanges.turn.paused' };
    case 'posted': return { id: 'messages:threadChanges.turn.posted' };
    case 'editing': return { id: 'messages:threadChanges.turn.editing' };
    case 'live': return { id: 'messages:threadChanges.turn.live' };
    default: {
      const names = change.waitingOn || [];
      if (!names.length) return { id: 'messages:threadChanges.turn.waitingVotes' };
      // The first name, and how many more it waits on: the names after it and the ones not named.
      const others = names.length - 1 + Math.max(0, Number(change.more) || 0);
      return others > 0
        ? { id: 'messages:threadChanges.turn.waitingOnMore', values: { name: names[0], count: others } }
        : { id: 'messages:threadChanges.turn.waitingOn', values: { name: names[0] } };
    }
  }
}

/** The five steps, in order. Ask is always done: the thread is the asking. */
export const CHANGE_STEPS = ['ask', 'plan', 'build', 'vote', 'live'] as const;
export type StepKey = typeof CHANGE_STEPS[number];
export type StepState = 'done' | 'now' | 'next';

/**
 * Pure: where each of the five steps stands for a change. The steps before
 * its own are done, its own is where it is now, the rest are to come. A
 * change that is live has every step done; one still going live is at Live.
 */
export function stepStates(change: Pick<ThreadChange, 'step' | 'turn' | 'busy'>): Array<{ key: StepKey; state: StepState }> {
  const at = CHANGE_STEPS.indexOf(change.step);
  const allDone = change.step === 'live' && change.turn === 'live' && !change.busy;
  return CHANGE_STEPS.map((key, index) => ({
    key,
    state: allDone || index < at ? 'done' : index === at ? 'now' : 'next',
  }));
}

/** Pure: a step's name, as a message id. */
export function stepName(step: StepKey): string {
  switch (step) {
    case 'ask': return 'messages:threadChanges.step.ask';
    case 'plan': return 'messages:threadChanges.step.plan';
    case 'build': return 'messages:threadChanges.step.build';
    case 'vote': return 'messages:threadChanges.step.vote';
    default: return 'messages:threadChanges.step.live';
  }
}

/** Pure: what the summary line counts: the changes not live yet, and those that wait for the reader. */
export function changesTally(list: readonly ThreadChange[]): { all: number; going: number; needYou: number } {
  return {
    all: list.length,
    going: list.filter((c) => c.turn !== 'live').length,
    needYou: list.filter((c) => c.turn === 'you').length,
  };
}

export function TurnTag({ change }: { change: ThreadChange }): ReactNode {
  const t = useMessages('messages');
  const line = turnLine(change);
  return (
    <StateTag state={turnState(change.turn)} className="thread-change-turn" data-thread-change-turn="">
      <span className="one-tag-words">{t(line.id, line.values)}</span>
    </StateTag>
  );
}

/**
 * The five steps as bars with their names. A request's head card draws the
 * same line (../dev-board/topic/request-head.tsx RequestBar), from the
 * request's standing. 10 Dec 2026: `inline` draws it with spans, the same
 * classes, for the bar held under a private thread's head, which is a
 * button and may hold no list (./thread-change-cards.tsx).
 */
export function StepLine({ change, inline = false }: { change: Pick<ThreadChange, 'step' | 'turn' | 'busy'>; inline?: boolean }): ReactNode {
  const t = useMessages('messages');
  const List = inline ? 'span' : 'ol';
  const Item = inline ? 'span' : 'li';
  return (
    <List className="thread-change-steps" aria-label={inline ? undefined : t('messages:threadChanges.steps')} data-thread-change-steps="">
      {stepStates(change).map(({ key, state }) => (
        <Item key={key} className="thread-change-step" data-step-key={key} data-state={state} aria-current={state === 'now' ? 'step' : undefined}>
          <span className="thread-change-seg" aria-hidden="true"></span>
          <span className="thread-change-step-name">
            {state === 'done' ? <CheckIcon className="thread-change-check" aria-hidden="true" /> : null}
            {t(stepName(key))}
            {state === 'done' ? <span className="sr-only">{t('messages:threadChanges.stepDone')}</span> : null}
          </span>
        </Item>
      ))}
    </List>
  );
}

/**
 * The thread's changes, under its opening message. `changes` is the list as the thread's
 * state holds it (./private-thread-bar.tsx usePrivateThread); nothing is
 * drawn with none.
 */
export function ThreadChanges({ changes, className }: { changes: readonly ThreadChange[] | null | undefined; className?: string }): ReactNode {
  const t = useMessages('messages');
  // The line the reader opened; `undefined` until they tap one, when the first is open.
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const [all, setAll] = useState(false);
  const list = orderChanges(changes || []);
  if (!list.length) return null;

  const openKey = picked === undefined || (picked !== null && !list.some((c) => c.key === picked)) ? list[0].key : picked;
  // The open line is always among those listed.
  const shown = all || list.length <= CHANGES_SHOWN
    ? list
    : (() => {
      const first = list.slice(0, CHANGES_SHOWN);
      const open = list.find((c) => c.key === openKey);
      return open && !first.includes(open) ? [...first.slice(0, CHANGES_SHOWN - 1), open] : first;
    })();
  const tally = changesTally(list);
  const summary = tally.going
    ? dotText([
      t('messages:threadChanges.going', { count: tally.going }),
      tally.needYou ? t('messages:threadChanges.needYou', { count: tally.needYou }) : null,
    ])
    : t('messages:threadChanges.allLive', { count: tally.all });

  return (
    <div className={className ? `thread-changes ${className}` : 'thread-changes'} data-thread-changes="" data-thread-changes-count={list.length}
      role="group" aria-label={t('messages:threadChanges.label')}>
      {/* The lines scroll when there are more than fit; the summary under them stays in sight. */}
      <div className="thread-changes-list">
      {shown.map((change) => {
        const open = change.key === openKey;
        const live = change.turn === 'live' && !change.busy;
        return (
          <div key={change.key} className="thread-change" data-thread-change={change.kind} data-step={change.step} data-turn={change.turn}
            data-open={open ? '' : undefined} data-live={live ? '' : undefined}>
            <Button type="button" variant="unstyled" size="none" ink="none" className="thread-change-head"
              aria-expanded={open} data-thread-change-toggle=""
              onClick={() => setPicked(open ? null : change.key)}>
              <span className="thread-change-names">
                <span className="thread-change-title" title={change.title}>{change.title}</span>
                {change.app.name ? <span className="thread-change-app">{change.app.name}</span> : null}
              </span>
              <span className="thread-change-brief">
                {/* Live is said once, by its tag: "Live Live" read as a stutter. */}
                {change.step === 'live' && change.turn === 'live' ? null : (
                  <span className="thread-change-stepword" data-thread-change-stepword="">{t(stepName(change.step))}</span>
                )}
                <TurnTag change={change} />
              </span>
            </Button>
            {open ? (
              <div className="thread-change-body" data-thread-change-body="">
                <StepLine change={change} />
                {change.href ? (
                  <a className="thread-change-open" href={change.href} data-thread-change-open="">
                    {t('messages:threadChanges.openPublic')}
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
      </div>
      {list.length > CHANGES_SHOWN ? (
        <div className="thread-changes-more" data-thread-changes-more="">
          <span className="thread-changes-sum">{summary}</span>
          <Button type="button" variant="unstyled" size="none" ink="none" className="thread-changes-all"
            aria-expanded={all} data-thread-changes-all="" onClick={() => setAll(!all)}>
            {all ? t('messages:threadChanges.showFewer') : t('messages:threadChanges.showAll')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
