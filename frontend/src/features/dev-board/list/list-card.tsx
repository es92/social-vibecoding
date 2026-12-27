/**
 * ONE SECTION OF THE WORKSHOP'S LIST (30 Nov 2026, ./board-list.tsx; the
 * Homeroom bot tab's All workshop threads too, ../../ai/lists.tsx AiCards):
 * Needs you, Waiting on someone, In progress or Done, as one head over its
 * rows.
 *
 *   ⌄ NEEDS YOU 2  2 new since 9:40
 *     [glyph] Rework challenges             Vote
 *             Homeroom · PR 6277
 *   › IN PROGRESS 16
 *   › DONE THIS WEEK 6  6 today
 *
 * The head is the section's name and count, as the bands' was (BandHead's
 * spoken name), the button inside it is the disclosure, and beside the name
 * one tag (`badge`, the shell's StateTag) says what is moving: what is new
 * since your last visit, or what went live today. A press opens its rows in
 * place, under the same head, which then says Show less. With nothing in it
 * the section says 0 and why (its line), and is not a button: there is
 * nothing to open. While the filter bar narrows the list, a section with
 * matches is open and stays so (`held`), as every match was in sight before.
 *
 * A SECTION OPENS AND SHUTS BY UNFOLDING ITS ROWS (`.board-card-fold`,
 * 9 Dec 2026): once opened its rows stay in the page, folded away and inert
 * while it is shut, so shutting it folds them back rather than dropping
 * them. No motion for reduced motion.
 *
 * WHILE IT IS READ IT MAY HOLD ROWS (26 Dec 2026; `wait`, ./needs-wait.tsx).
 * Since 30 Nov a section still being read was its head alone. Needs you
 * opens by itself, so its rows then arrived between two heads that stood
 * together and pushed Waiting on someone down the page. Given a `wait`, a
 * section that is open draws it in the fold's own boxes until it has been
 * read, and the rows take its place there without unfolding. A section with
 * no `wait` (every other one), one the person has folded, and one that turns
 * out to hold nothing are their head alone, as before.
 *
 * app.css draws it (THE LIST, QUIET, 10 Dec 2026): one small-caps line and
 * its count, flat on the panel. The line that says what a section is made
 * of stays in the head for the page's checks and is drawn only where the
 * section is empty or still being read, where it says why.
 *
 * THE OLD CARD FORM IS GONE (11 Dec 2026). From 30 Nov to 9 Dec each section
 * was a card of its own: a big number, its name over a line of what it was
 * made of with a dot and a bar for each part, a deck of its first pictures
 * (or, from 9 Dec, the faces of who it was about), and Done's week as a bar
 * chart. The quiet list (10 Dec) left all of that out, and nothing drew it
 * after that but a cold load that hydrated without the List's
 * `data-ws-view` (../../../lib/visibility-store.ts useVisibility), so the
 * deck, the faces, the bar, its label and the days went with their rules.
 *
 * DONE IN THE TRAY IS ONE SUMMARY ROW (17 Dec 2026, ./list-tray.tsx TWO
 * STOPS; `summary`). Under In progress in the open tray, Done is not
 * a small-caps head but one row that sums it up, set apart by a hairline:
 *
 *   (✓) 41 went live this week · 8 today                              ⌃
 *
 * a green tick in a ring (the colour of a Done row's own tick), its number
 * and its line ("went live this week", the same words the head carried for
 * the page's checks), today's number after them in the muted ink, and a
 * chevron that points up while it is folded, the way the tray grows when it
 * unfolds, and down while it is open. Its number is drawn only when there is
 * one: with nothing this week the line says so in words ("None this week ·
 * 12 before"). Its head says where it is going at once (`toward`), while its
 * rows stay drawn until the tray's sheet has moved (`open`).
 */

import { useId, useState, type ReactNode, type Ref } from 'react';

import { CheckIcon, ChevronDownIcon } from '@/components/ui/icons';
import { StateTag, type TagState } from '@/components/ui/state-tag';

import { useMessages } from '../../../lib/i18n/react';
import type { CardKey } from './open-cards';

export interface ListCardProps {
  /** Which section it is: one of the four, or (a project's Workshop, admins only) its Private requests (./private-card.tsx). */
  id: CardKey | 'private';
  /**
   * `data-ai-sheet` where it is not the card's key (1 Dec 2026): the
   * Homeroom bot tab's cards keep the names its bands had (open, busy, live)
   * for the checks that find them (../../ai/lists.tsx AiCards).
   */
  sheet?: string;
  /** The card's own element (1 Dec 2026): the bot tab's Done, which #homeroom-bot/history scrolls to. */
  cardRef?: Ref<HTMLDivElement>;
  /** `data-ai-list` of the section: which of the tab's lists it is. */
  list: string;
  name: string;
  /** The card's number; null while the section is still being read. */
  count: number | null;
  /** What it is made of, or why it is empty. */
  line: string;
  /** One tag beside the name ("2 new", "3 today"). */
  badge?: { text: string; state: TagState } | null;
  /** 11 Dec 2026: after the count and the tag, in muted ink: who it is for (Private requests' lock and "admins only"). */
  aside?: ReactNode;
  /** It asks for you (Needs you): its number in the accent ink. */
  owe?: boolean;
  open: boolean;
  /** There is something to open. */
  some: boolean;
  /** Open whatever the viewer chose (the filter bar narrows the list). */
  held?: boolean;
  onToggle: (open: boolean) => void;
  /** 17 Dec 2026: Done in the tray, drawn as one summary row (DONE IN THE TRAY IS ONE SUMMARY ROW, above). */
  summary?: boolean;
  /** Where it is going (the summary row): what its head says at once, while its rows are drawn as `open` says. */
  toward?: boolean;
  /** Under the head, outside the fold: an action for a card that is empty and has no rows to open. */
  underHead?: ReactNode;
  /** What stands where its rows will be while it is read (`count` is null) and open: Needs you's (./needs-wait.tsx). */
  wait?: ReactNode;
  children?: ReactNode;
}

export function ListCard({
  id, sheet, cardRef, list, name, count, line, badge = null, aside = null,
  owe = false, open, some, held = false, onToggle, summary = false, toward, underHead = null, wait = null, children = null,
}: ListCardProps): ReactNode {
  const t = useMessages('project');
  const tm = useMessages('messages');
  const bodyId = useId();
  const loading = count == null;
  // Open while it has something; a card that holds nothing is its head
  // alone, and so is one still being read, unless it is given a `wait`.
  const shown = !loading && some && (open || held);
  const toggles = !loading && some && !held;
  // Once opened, the rows stay, folded while shut, so the section can fold
  // them away as it unfolded them.
  const [unfolded, setUnfolded] = useState(false);
  if (shown && !unfolded) setUnfolded(true);
  const mounted = shown || unfolded;
  const spoken = count ? t('project:boardList.heading.count', { count, group: name }) : name;
  // What the head says: as drawn; the summary row's says where it is going,
  // at once (`toward`), while its rows are drawn as `open` says.
  const said = summary && toward != null ? toward && toggles : shown;
  const headClass = summary ? 'board-card-head board-card-sum' : 'board-card-head';
  const head = summary ? (
    <>
      <span className="board-card-sum-mark" aria-hidden="true">
        <CheckIcon className="board-card-sum-tick" strokeWidth="2.5" />
      </span>
      <span className="board-card-sum-text">
        <span className="sr-only">{spoken}</span>
        <span className="board-card-n" aria-hidden="true" data-board-card-n="">{!loading && count ? count : ''}</span>
        <span className="board-card-line" data-board-card-line="">{line}</span>
        {!loading && count && badge ? <span className="board-card-sum-extra" data-board-card-badge="">{badge.text}</span> : null}
      </span>
      {toggles ? <ChevronDownIcon className="board-card-sum-chev" aria-hidden="true" /> : null}
    </>
  ) : (
    <>
      <span className="board-card-n" aria-hidden="true" data-board-card-n="">{loading ? '' : count}</span>
      <span className="board-card-text">
        <span className="board-card-top">
          <span className="board-card-name">
            <span className="truncate" aria-hidden="true">{name}</span>
            {!loading && badge ? <StateTag state={badge.state} className="board-card-badge" data-board-card-badge="">{badge.text}</StateTag> : null}
            {aside ? <span className="board-card-aside" data-board-card-aside="">{aside}</span> : null}
          </span>
          <span className="sr-only">{spoken}</span>
          <span className="board-card-line" data-board-card-line="">{line}</span>
        </span>
      </span>
      {toggles ? (
        shown ? (
          <span className="board-card-less" data-board-card-less="">
            {tm('messages:ai.work.showLess')}
            <ChevronDownIcon className="board-card-chev rotate-180" aria-hidden="true" />
          </span>
        ) : <ChevronDownIcon className="board-card-chev" aria-hidden="true" />
      ) : null}
    </>
  );
  return (
    <div
      ref={cardRef}
      className="board-card"
      data-ai-sheet={sheet || id}
      data-board-card={shown ? 'open' : 'shut'}
      data-owe={owe && count ? '' : undefined}
      data-empty={!loading && !some ? '' : undefined}
      data-board-card-sum={summary ? '' : undefined}
    >
      <section data-ai-list={list} data-board-list-group={id}>
        <h3 className="m-0">
          {toggles ? (
            <button
              type="button"
              className={headClass}
              aria-expanded={said}
              aria-controls={mounted ? bodyId : undefined}
              onClick={() => onToggle(!said)}
              data-board-card-toggle=""
            >
              {head}
            </button>
          ) : (
            <span className={headClass}>{head}</span>
          )}
        </h3>
        {underHead}
        {loading && wait && (open || held) ? (
          // The fold's own boxes, in its place, so React keeps them when the rows arrive.
          <div className="board-card-fold" data-fold="open" data-wait="">
            <div className="board-card-fold-in">
              <div className="pt-1">{wait}</div>
            </div>
          </div>
        ) : mounted ? (
          <div id={bodyId} className="board-card-fold" data-board-card-body="" data-fold={shown ? 'open' : 'shut'} inert={!shown}>
            <div className="board-card-fold-in">
              <div className="pt-1">{children}</div>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
