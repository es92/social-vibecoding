/**
 * THE FOUR CARDS, DRAWN ONCE (1 Dec 2026, one task list). The Homeroom bot
 * tab (../../ai/lists.tsx AiCards: your threads across projects) and the new
 * Workshop's List (./board-list.tsx: everything in one project) both draw
 * their open rows through this: Needs you, Waiting on someone and In
 * progress, each a ListCard (./list-card.tsx), and Done, whose rows and
 * line each list supplies (the tab runs on into History, the Workshop into
 * its earlier weeks).
 *
 * Which card a row is in, its card's facts, its tag and the order are
 * ./task-model.ts's, read off the facts each list puts on its rows
 * (`Line.task`). A list says nothing of its own about any of them, so the
 * two cannot disagree.
 *
 *   failed read      the tab's card, with Try again, over the cards
 *   a search with no match anywhere   one note in place of the cards
 *   a search         every card with a match open (`held`), every row shown
 *   Waiting on someone   drawn only with something in it (cardShown)
 *   Needs you        holds still while the pointer is on it (useHeld)
 *   In progress, Waiting on someone   a row that moved stays above Show more
 *
 * Under the cards, the messages the search found (`found`).
 */

import type { ReactNode, Ref } from 'react';

import { CheckIcon, ClockIcon, UserGroupIcon, UserIcon } from '@/components/ui/icons';

import { useMessages } from '../../../lib/i18n/react';
import type { Line } from '../../ai/lines';
import { BAND_FIRST } from '../../ai/lines';
import { BandRows, ListsFailed, useHeld, type BandMore } from '../../ai/lists';
import { newCount } from '../../ai/visit';
import { ListCard, type CardFact } from './list-card';
import type { DayBar } from './done-weeks';
import type { CardKey, OpenCards } from './open-cards';
import { cardShown, factsOf, placeRows, tagOf, type TaskWords } from './task-model';

type OpenKey = Exclude<CardKey, 'done'>;

/** Done, as the list that draws it supplies it: its own rows and words. */
export interface DoneCard {
  count: number | null;
  line: string;
  days?: readonly DayBar[] | null;
  badge?: { text: string; state: 'plain' | 'needs' | 'working' } | null;
  peeks: readonly Line[];
  some: boolean;
  open: boolean;
  onToggle: (next: boolean) => void;
  cardRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}

export interface TaskCardsProps {
  /** Every open row, each with its facts (`task`). */
  rows: readonly Line[];
  /** Each card's rows have been read (or a read failed and what arrived is drawn): its number shows. */
  ready: Readonly<Record<OpenKey, boolean>>;
  /** The line while a card's rows are being read. */
  reading: (key: OpenKey) => string;
  /** The cards' names; their `data-ai-sheet`, where it is not their key; their `data-ai-list`. */
  names: Readonly<Record<CardKey, string>>;
  sheets?: Partial<Record<CardKey, string>>;
  lists: Readonly<Record<CardKey, string>>;
  opened: OpenCards;
  onToggle: (key: CardKey, next: boolean) => void;
  /** A search or a filter narrows the list: every card with a match is open, every row shown. */
  narrowed: boolean;
  /** The line under a card with nothing in it (Waiting on someone is not drawn then: cardShown). */
  none: (key: Exclude<OpenKey, 'others'>) => string;
  /** "New since 9:40": the line under the rows new since your last visit. */
  since?: string;
  /** Drawn under a card's rows (a note the list has for it). */
  extra?: Partial<Record<OpenKey, ReactNode>>;
  /** After a card's own rows are all shown: one Show more, which reads further (./board-list.tsx's board pager). */
  more?: Partial<Record<OpenKey, BandMore | null>>;
  done: DoneCard;
  /** A read failed: the tab's card says so, with Try again. */
  failed?: 'unreachable' | 'failed' | null;
  onRetry?: () => void;
  /** Nothing matched the search anywhere: this in place of the cards. */
  noMatches?: ReactNode;
  /** Over the cards (the tab's "nothing of yours in this project"). */
  top?: ReactNode;
  /** Under the cards: the messages the search found. */
  found?: ReactNode;
  /** The failed card's plane class (flush with the column, or with its 16px margin). */
  plane: string;
}

/** Pure: a row as its card draws it: the tag the rules give it, in place of the list's own words where they give one. */
export function withTag(line: Line, say: (w: TaskWords) => string): Line {
  const tag = line.task ? tagOf(line.task) : null;
  if (!tag) return line;
  const text = say(tag);
  return { ...line, right: text, owe: tag.kind === 'act', end: { kind: tag.kind, text } };
}

export function TaskCards({
  rows, ready, reading, names, sheets = {}, lists, opened, onToggle, narrowed, none, since = '', extra = {}, more = {},
  done, failed = null, onRetry, noMatches = null, top = null, found = null, plane,
}: TaskCardsProps): ReactNode {
  const tp = useMessages('project');
  useMessages('messages');
  const say = (w: TaskWords) => tp(w.id, w.values);
  const placed = placeRows(rows.map((line) => withTag(line, say)));
  const needs = useHeld(placed.needs);

  if (noMatches) {
    return (
      <>
        {noMatches}
        {found}
      </>
    );
  }

  const facts = (key: OpenKey, lines: readonly Line[]): CardFact[] => factsOf(key, lines.map((line) => line.task!))
    .map((f) => ({ text: say(f), n: f.n }));
  const sentence = (list: readonly CardFact[]) => list.map((f) => f.text)
    .reduce((so, next) => (so ? tp('project:facts.pair', { first: so, second: next }) : next), '');
  const first = (n: number) => (narrowed ? Infinity : n);

  const card = (key: OpenKey, icon: ReactNode, lines: Line[], body: ReactNode) => {
    const settled = ready[key];
    const list = facts(key, lines);
    const fresh = newCount(lines);
    return (
      <ListCard
        id={key}
        sheet={sheets[key]}
        list={lists[key]}
        name={names[key]}
        icon={icon}
        count={settled ? lines.length : null}
        line={settled ? (lines.length ? sentence(list) : key === 'others' ? '' : none(key)) : reading(key)}
        facts={settled ? list : undefined}
        badge={settled && fresh ? { text: tp('project:boardList.card.fresh', { count: fresh }), state: 'needs' } : null}
        owe={key === 'needs'}
        peeks={key === 'needs' ? needs.held : lines}
        open={opened[key]}
        some={lines.length > 0 || !!extra[key] || !!more[key]}
        held={narrowed}
        onToggle={(next) => onToggle(key, next)}
      >
        {body}
        {extra[key] || null}
      </ListCard>
    );
  };

  return (
    <>
      {failed ? <div className={plane} data-ai-sheet="failed"><ListsFailed failed={failed} onRetry={() => onRetry?.()} /></div> : null}
      {top}
      {card('needs', <UserIcon />, needs.held, (
        <div ref={needs.ref as Ref<HTMLDivElement>} {...needs.handlers}>
          <BandRows lines={needs.held} first={first(BAND_FIRST.needs)} since={since} more={more.needs || null} />
        </div>
      ))}
      {cardShown('others', placed.others.length, !!more.others || !!extra.others, ready.others)
        ? card('others', <UserGroupIcon />, placed.others, placed.others.length || more.others
          ? <BandRows lines={placed.others} first={first(BAND_FIRST.busy)} since={since} lift="moved" more={more.others || null} />
          : null)
        : null}
      {card('progress', <ClockIcon />, placed.progress, placed.progress.length || more.progress
        ? <BandRows lines={placed.progress} first={first(BAND_FIRST.busy)} since={since} lift="moved" more={more.progress || null} />
        : null)}
      <ListCard
        id="done"
        cardRef={done.cardRef}
        sheet={sheets.done}
        list={lists.done}
        name={names.done}
        icon={<CheckIcon strokeWidth="2.25" />}
        count={done.count}
        line={done.line}
        days={done.days}
        badge={done.badge}
        peeks={done.peeks}
        open={done.open}
        some={done.some}
        held={narrowed}
        onToggle={done.onToggle}
      >
        {done.children}
      </ListCard>
      {found}
    </>
  );
}
