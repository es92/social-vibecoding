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
 *   Needs you, being read   rows in place of its own, as many as it last
 *                    had here (`waits`, ./needs-rows.ts, 26 Dec 2026)
 *
 * IN PROGRESS AND DONE ARE IN THE TRAY (11 Dec 2026, ./list-tray.tsx): the
 * list is Needs you and Waiting on someone, and the tray, docked at the foot
 * of the panel, holds the other two, shut as one bar that says their
 * numbers. It is open while either section is open in the cards' store, so
 * the bar, and every address and door that opened one (`?cards=progress`,
 * `?cards=done`, #workshop/history, the hub's Done door), opens it. It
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
 * on someone put their settled rows last and fold at the first of them, or
 * at their usual number if that comes first: no settled row is above the
 * fold, and while all the fold hides is settled it says "Show 4 older".
 *
 * TWO STOPS (17 Dec 2026, ./list-tray.tsx): the bar opens In progress
 * alone, with Done folded under it as one summary row (./list-card.tsx, the
 * summary look), which unfolds Done's rows in the tray; shutting the tray
 * folds Done too. Folding Done never shuts the tray: where only Done was
 * open (an address or a door opened it), In progress is opened with it.
 * Where the row under the half-open bar is Done's, the bar opens Done with
 * In progress, so the thread open beside the list is still in sight.
 * While a search or a filter finds something in Done, Done is held
 * unfolded, as the list's sections with a match are.
 *
 * THE CLOSE CHIP (17 Dec 2026, the owner, from the same prototype: "a close
 * chip on an in-progress item, when it is the selected one, and the tray is
 * closed ... the same as the X on the thread header"). The row under the
 * half-open bar ends in × (../../ai/lists.tsx Row, `TrayClose`), which
 * closes the thread beside the list as its own × does (`closeLit`, the
 * list's); the row then goes with the sheet, and the tray is the plain bar
 * again. The tray gives it to every row inside it, so the same row open in
 * In progress or Done carries it too, folded away, and the tray folds it as
 * the row slides up into the list and unfolds it as it slides back
 * (./list-tray.tsx).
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
import { BandRows, ListsFailed, TrayClose, useHeld, type BandMore } from '../../ai/lists';
import { newCount } from '../../ai/visit';
import { ListCard } from './list-card';
import { ListTray, trayState } from './list-tray';
import { keepNeedsRows, readRows, restRows, useNeedsWait, writtenRows } from './needs-rows';
import { NeedsWait } from './needs-wait';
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
  /**
   * 26 Dec 2026: the rows drawn under Needs you while it is read
   * (./needs-rows.ts). `list` names the list its number is kept under; null
   * where there is none to keep (nobody signed in, another project's rows
   * still drawn). `guess`: the rows already known to ask, for a list with no
   * number yet. Left out, Needs you is its head alone until it is read.
   */
  waits?: { list: string | null; guess?: readonly Line[] };
  /** The line under a card with nothing in it (Waiting on someone is not drawn then: cardShown). */
  none: (key: Exclude<OpenKey, 'others'>) => string;
  /**
   * "New since 9:40": when your last visit was. Each section says it in its
   * tag ("2 new since 9:40", 10 Dec 2026) and no line is drawn under the new
   * rows: in the quiet list a rule between two rows was the strongest divider
   * on the page, stronger than the sections' own names, and the tag still
   * says it while the section is shut. Each new row has its dot; since 11
   * Dec 2026 it keeps its place by date in Needs you and Waiting on someone
   * (./task-model.ts orderOf), and In progress still puts what moved first.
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
  /**
   * 17 Dec 2026: what closes the thread open beside the list, as its own ×
   * does: the half-open row's close chip (THE CLOSE CHIP, above). Left out,
   * or null where the list cannot close what is open, the row has none.
   */
  closeLit?: (() => void) | null;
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
  rows, ready, reading, names, sheets = {}, lists, opened, onToggle, narrowed, waits, none, since = '', extra = {}, more = {},
  done, failed = null, onRetry, noMatches = null, top = null, after = null, afterSome = false, found = null, plane, closeLit = null,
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

  // Where Needs you folds: at its usual number, or at its first settled row.
  const needsFirst = foldAt(needs.held, BAND_FIRST.needs);
  // Its rows while it is read; once read, what it rests at is kept for the
  // next time. A search or a filter says nothing of the whole list, and a
  // read that failed may have left rows out.
  const waitList = narrowed ? null : waits?.list ?? null;
  const waiting = useNeedsWait(ready.needs ? null : waitList, waits?.guess ?? null, BAND_FIRST.needs);
  const rested = waitList && ready.needs && !failed ? writtenRows(restRows(needs.held, needsFirst, !!more.needs)) : null;
  useEffect(() => {
    const rows = rested ? readRows(rested) : null;
    if (waitList && rows) keepNeedsRows(waitList, rows);
  }, [waitList, rested]);

  // THE TRAY: open while In progress or Done is (the cards' store), or, not
  // kept, while a search or filter finds something only there.
  const asked = !!opened.progress || done.open;
  const onlyInTray = narrowed && !needs.held.length && !others.held.length && !afterSome && (progress.held.length > 0 || done.some);
  const [matchOpen, setMatchOpen] = useState(false);
  useEffect(() => { setMatchOpen(onlyInTray); }, [onlyInTray]);
  // Done unfolded in the tray: the person's own, or held while a search finds something there.
  const doneHeld = narrowed && done.some;
  const full = done.open || doneHeld;
  // Folding Done leaves the tray open at In progress, even where only Done had opened it.
  const foldDone = (next: boolean) => {
    if (!next && !opened.progress) onToggle('progress', true);
    if (done.open !== next) done.onToggle(next);
  };
  // Nothing else opens it. The row open beside the list, when it is one of
  // the tray's, half opens it: that row alone under the shut bar, never kept.
  const peekLine = progress.held.find((line) => line.lit) || done.lit || null;
  const tray = trayState({ chosen: asked, matched: matchOpen, peek: !!peekLine });
  // TWO STOPS: the bar opens In progress alone, and Done with it when the row
  // under the half-open bar is Done's, so that row is still in sight; shutting
  // folds Done as well.
  const setTray = (next: boolean) => {
    setMatchOpen(false);
    if (!!opened.progress !== next) onToggle('progress', next);
    if (next && !done.open && !!peekLine && peekLine === done.lit) done.onToggle(true);
    if (!next && done.open) done.onToggle(false);
  };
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

  // `inTray`: the tray as it is drawn (./list-tray.tsx): its sections stay open while its sheet goes down.
  const card = (key: OpenKey, lines: Line[], body: ReactNode, inTray: { open: boolean } | null = null) => {
    const settled = ready[key];
    const fresh = newCount(lines);
    // An empty card's action (the Needs you hidden-votes notice) sits under
    // its head: the card still reads as empty, so its line stays visible and
    // there is no fold to open.
    const underHead = key === 'needs' && !lines.length ? extra[key] || null : null;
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
        // In the tray a section is open while the tray is drawn open: its
        // head is a heading there, not a second fold (Done's is its summary row).
        open={inTray ? inTray.open : opened[key]}
        some={lines.length > 0 || (!!extra[key] && !underHead) || !!more[key]}
        held={inTray ? inTray.open : narrowed}
        onToggle={(next) => onToggle(key, next)}
        underHead={underHead}
        wait={key === 'needs' && waiting ? <NeedsWait rows={waiting} label={reading(key)} /> : null}
      >
        {body}
        {underHead ? null : extra[key] || null}
      </ListCard>
    );
  };
  // Waiting on someone folds by the same rule as Needs you (above).
  const othersFirst = foldAt(others.held, BAND_FIRST.busy);
  // The closed bar's words: the same numbers and "new"/"today" its sections' heads say.
  const progressNew = newCount(progress.held);

  return (
    <>
      {failed ? <div className={plane} data-ai-sheet="failed"><ListsFailed failed={failed} onRetry={() => onRetry?.()} /></div> : null}
      {top}
      {card('needs', needs.held, (
        <div ref={needs.ref as Ref<HTMLDivElement>} {...needs.handlers}>
          <BandRows lines={needs.held} first={first(needsFirst)} more={more.needs || null} older />
        </div>
      ))}
      {cardShown('others', others.held.length, !!more.others || !!extra.others, ready.others)
        ? card('others', others.held, others.held.length || more.others
          ? (
            <div ref={others.ref as Ref<HTMLDivElement>} {...others.handlers}>
              <BandRows lines={others.held} first={first(othersFirst)} lift="moved" more={more.others || null} older />
            </div>
          )
          : null)
        : null}
      {after}
      {found}
      {/* THE CLOSE CHIP: the lit row in the tray, under the half-open bar or
          folded in the open tray, closes the thread beside the list. */}
      <TrayClose.Provider value={closeLit}>
        <ListTray
          state={tray}
          full={full}
          onFull={doneHeld ? undefined : foldDone}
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
          {(drawn) => (
            <>
              {card('progress', progress.held, progress.held.length || more.progress
                ? (
                  <div ref={progress.ref as Ref<HTMLDivElement>} {...progress.handlers}>
                    <BandRows lines={progress.held} first={first(BAND_FIRST.busy)} lift="moved" more={more.progress || null} />
                  </div>
                )
                : null, drawn)}
              {/* Done, one summary row under In progress, that unfolds its rows in the tray (TWO STOPS). */}
              <ListCard
                id="done"
                summary
                cardRef={done.cardRef}
                sheet={sheets.done}
                list={lists.done}
                name={names.done}
                count={done.count}
                line={done.line}
                badge={done.badge}
                open={drawn.open && drawn.full}
                toward={full}
                some={done.some}
                held={drawn.open && doneHeld}
                onToggle={foldDone}
              >
                {done.children}
              </ListCard>
            </>
          )}
        </ListTray>
      </TrayClose.Provider>
    </>
  );
}
