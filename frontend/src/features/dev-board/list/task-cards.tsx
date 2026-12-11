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
 *   an open card     holds still while the pointer or focus is on it, or one
 *                    of its rows is open beside the list (useHeld, 7 Dec 2026)
 *   In progress, Waiting on someone   a row that moved stays above Show more
 *   Needs you, Waiting on someone   fold early at a settled row (11 Dec 2026)
 *
 * IN PROGRESS AND DONE ARE IN THE TRAY (11 Dec 2026, ./list-tray.tsx): the
 * list is Needs you and Waiting on someone, and the tray, docked at the foot
 * of the panel, holds the other two, shut as one bar that says their
 * numbers. It is open while either section is open in the cards' store, so
 * the bar, and every address and door that opened one (`?cards=progress`,
 * `?cards=done`, #homeroom-bot/history, the hub's Done door), opens it. It
 * also opens, not kept, while a search or a filter finds nothing in the list
 * but something in the tray; a search keeps narrowing its rows and its
 * numbers.
 *
 * THE THREAD OPEN BESIDE THE LIST HALF OPENS IT, AND IS NEVER KEPT (11 Dec
 * 2026). It opened it: every load reopens the thread that was open, so a
 * Done or In progress thread opened the tray again on each visit and saved
 * it open over the person's own close. Now that thread's row is shown under
 * the shut bar, alone (half open, ./list-tray.tsx trayState), worked out on
 * every render and written nowhere: a tray shut by hand stays shut across
 * visits, whatever thread is open, and a thread elsewhere gives the plain
 * bar. Until the rows are read nobody knows the thread is the tray's, so the
 * bar is plain until then.
 *
 * SHOW MORE FOLDS EARLY (11 Dec 2026, ./task-model.ts foldAt): a row the
 * viewer has seen (no mark since their last visit, no unread message) on
 * which nothing has happened for a week is settled. Needs you and Waiting
 * on someone put their settled rows last and fold at the first of them,
 * never before three rows, and at their usual number at the latest.
 *
 * PRIVATE REQUESTS (11 Dec 2026, ./private-card.tsx): on a project's
 * Workshop, for platform admins only, a section after Waiting on someone,
 * in the list and not the tray (`after`).
 *
 * Under the cards, the messages the search found (`found`), then the tray.
 */

import { useEffect, useState, type ReactNode, type Ref } from 'react';

import { useMessages } from '../../../lib/i18n/react';
import type { Line } from '../../ai/lines';
import { BAND_FIRST } from '../../ai/lines';
import { BandRows, ListsFailed, useHeld, type BandMore } from '../../ai/lists';
import { newCount } from '../../ai/visit';
import { ListCard } from './list-card';
import { ListTray, trayState } from './list-tray';
import type { CardKey, OpenCards } from './open-cards';
import { cardShown, factsOf, foldAt, placeRows, runningOf, settledRow, tagOf, type TaskWords } from './task-model';

type OpenKey = Exclude<CardKey, 'done'>;

/** Done, as the list that draws it supplies it: its own rows and words. */
export interface DoneCard {
  count: number | null;
  line: string;
  badge?: { text: string; state: 'plain' | 'needs' | 'working' } | null;
  some: boolean;
  open: boolean;
  onToggle: (next: boolean) => void;
  cardRef?: Ref<HTMLDivElement>;
  /** Its row that is open beside the list, if one is: the shut tray shows it under its bar (half open). */
  lit?: Line | null;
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
  /**
   * "New since 9:40": when your last visit was. Each section says it in its
   * tag ("2 new since 9:40", 10 Dec 2026) and no line is drawn under the new
   * rows: in the quiet list a rule between two rows was the strongest divider
   * on the page, stronger than the sections' own names, and the tag still
   * says it while the section is shut. The new rows stay first, each with
   * its dot.
   */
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
  /**
   * 11 Dec 2026: a section of the list's own after Waiting on someone, out
   * of the tray (a project's Workshop gives its admins Private requests,
   * ./private-card.tsx; All workshop threads gives none). Null draws nothing.
   */
  after?: ReactNode;
  /** `after` holds rows: a search that finds them there leaves the tray shut. */
  afterSome?: boolean;
  /** Under the cards: the messages the search found. */
  found?: ReactNode;
  /** The failed card's plane class (flush with the column, or with its 16px margin). */
  plane: string;
}

type Say = (id: string, values?: Record<string, string | number>) => string;

/**
 * Short facts on one line, joined as the language on screen joins them
 * (`project:facts.pair`): a card's line. One joiner for every card that says
 * its facts (TaskCards, the List's Done, the Communities page's All
 * communities cards), so the lists cannot word the same facts two ways.
 */
export function joinFacts(parts: readonly string[], say: Say): string {
  return parts.filter(Boolean).reduce((so, next) => (so ? say('project:facts.pair', { first: so, second: next }) : next), '');
}

/** A search that matched nothing, anywhere: one quiet note on the cards' plane, in place of them (both lists). */
export function SearchEmpty({ plane, text, ...data }: { plane: string; text: string } & Record<`data-${string}`, string>): ReactNode {
  return (
    <div className={`${plane} px-4 py-3`} data-ai-search-empty="" {...data}>
      <p className="m-0 text-sm text-zinc-500 dark:text-zinc-400">{text}</p>
    </div>
  );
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
  done, failed = null, onRetry, noMatches = null, top = null, after = null, afterSome = false, found = null, plane,
}: TaskCardsProps): ReactNode {
  const tp = useMessages('project');
  useMessages('messages');
  const say = (w: TaskWords) => tp(w.id, w.values);
  // 11 Dec 2026: what the viewer has seen is measured from their last visit
  // (`since` says when it was), so a first visit has no settled row.
  const now = Date.now();
  const placed = placeRows(rows.map((line) => {
    const tagged = withTag(line, say);
    return settledRow(tagged, !!since, now) ? { ...tagged, settled: true } : tagged;
  }));
  // Each open card keeps the order it was drawn in while it is in use: a row
  // opened keeps its place, without its dot, until the card is let go.
  const needs = useHeld(placed.needs);
  const others = useHeld(placed.others);
  const progress = useHeld(placed.progress);

  // THE TRAY: open while In progress or Done is (the cards' store), or, not
  // kept, while a search or filter finds something only there.
  const asked = !!opened.progress || done.open;
  const onlyInTray = narrowed && !needs.held.length && !others.held.length && !afterSome && (progress.held.length > 0 || done.some);
  const [matchOpen, setMatchOpen] = useState(false);
  useEffect(() => { setMatchOpen(onlyInTray); }, [onlyInTray]);
  const trayOpen = asked || matchOpen;
  const setTray = (next: boolean) => {
    setMatchOpen(false);
    if (!!opened.progress !== next) onToggle('progress', next);
    if (done.open !== next) done.onToggle(next);
  };
  // Nothing else opens it. The row open beside the list, when it is one of
  // the tray's, half opens it: that row alone under the shut bar, never kept.
  const peekLine = progress.held.find((line) => line.lit) || done.lit || null;
  const tray = trayState({ chosen: asked, matched: matchOpen, peek: !!peekLine });

  if (noMatches) {
    return (
      <>
        {noMatches}
        {found}
      </>
    );
  }

  // What a section is made of, in words: its line, kept for the page's checks (./list-card.tsx).
  const sentence = (key: OpenKey, lines: readonly Line[]) => joinFacts(factsOf(key, lines.map((line) => line.task!)).map(say), tp);
  const first = (n: number) => (narrowed ? Infinity : n);

  const card = (key: OpenKey, lines: Line[], body: ReactNode, inTray = false) => {
    const settled = ready[key];
    const fresh = newCount(lines);
    // Each section says when the last visit was in its tag, and no line is drawn for it.
    const freshWords = since
      ? tp('project:boardList.card.freshSince', { count: fresh, time: since })
      : tp('project:boardList.card.fresh', { count: fresh });
    return (
      <ListCard
        id={key}
        sheet={sheets[key]}
        list={lists[key]}
        name={names[key]}
        count={settled ? lines.length : null}
        line={settled ? (lines.length ? sentence(key, lines) : key === 'others' ? '' : none(key)) : reading(key)}
        badge={settled && fresh ? { text: freshWords, state: 'needs' } : null}
        owe={key === 'needs'}
        // In the tray a section is open while the tray is: its head is a
        // heading there, not a second fold.
        open={inTray ? trayOpen : opened[key]}
        some={lines.length > 0 || !!extra[key] || !!more[key]}
        held={inTray ? trayOpen : narrowed}
        onToggle={(next) => onToggle(key, next)}
      >
        {body}
        {extra[key] || null}
      </ListCard>
    );
  };
  // Where a section of the list folds: at its usual number, or at its first settled row.
  const needsFirst = foldAt(needs.held, BAND_FIRST.needs);
  const othersFirst = foldAt(others.held, BAND_FIRST.busy);
  // The closed bar's words: the same numbers and "new"/"today" its sections' heads say.
  const progressNew = newCount(progress.held);

  return (
    <>
      {failed ? <div className={plane} data-ai-sheet="failed"><ListsFailed failed={failed} onRetry={() => onRetry?.()} /></div> : null}
      {top}
      {card('needs', needs.held, (
        <div ref={needs.ref as Ref<HTMLDivElement>} {...needs.handlers}>
          <BandRows lines={needs.held} first={first(needsFirst)} more={more.needs || null} />
        </div>
      ))}
      {cardShown('others', others.held.length, !!more.others || !!extra.others, ready.others)
        ? card('others', others.held, others.held.length || more.others
          ? (
            <div ref={others.ref as Ref<HTMLDivElement>} {...others.handlers}>
              <BandRows lines={others.held} first={first(othersFirst)} lift="moved" more={more.others || null} />
            </div>
          )
          : null)
        : null}
      {after}
      {found}
      <ListTray
        state={tray}
        onToggle={setTray}
        peek={peekLine ? <BandRows lines={[peekLine]} first={Infinity} lift={false} /> : null}
        progress={{
          name: names.progress,
          count: ready.progress ? progress.held.length : null,
          extra: ready.progress && progressNew ? tp('project:boardList.card.fresh', { count: progressNew }) : null,
          running: progress.held.some((line) => !!line.task && runningOf(line.task)),
        }}
        done={{ name: names.done, count: done.count, extra: done.badge ? done.badge.text : null }}
      >
        {card('progress', progress.held, progress.held.length || more.progress
          ? (
            <div ref={progress.ref as Ref<HTMLDivElement>} {...progress.handlers}>
              <BandRows lines={progress.held} first={first(BAND_FIRST.busy)} lift="moved" more={more.progress || null} />
            </div>
          )
          : null, true)}
        <ListCard
          id="done"
          cardRef={done.cardRef}
          sheet={sheets.done}
          list={lists.done}
          name={names.done}
          count={done.count}
          line={done.line}
          badge={done.badge}
          open={trayOpen}
          some={done.some}
          held={trayOpen}
          onToggle={done.onToggle}
        >
          {done.children}
        </ListCard>
      </ListTray>
    </>
  );
}
