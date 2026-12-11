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
 */

import { useId, useState, type ReactNode, type Ref } from 'react';

import { ChevronDownIcon } from '@/components/ui/icons';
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
  children?: ReactNode;
}

export function ListCard({
  id, sheet, cardRef, list, name, count, line, badge = null, aside = null,
  owe = false, open, some, held = false, onToggle, children = null,
}: ListCardProps): ReactNode {
  const t = useMessages('project');
  const tm = useMessages('messages');
  const bodyId = useId();
  const loading = count == null;
  // Open while it has something; a card that holds nothing, or is still
  // being read, is its head alone.
  const shown = !loading && some && (open || held);
  const toggles = !loading && some && !held;
  // Once opened, the rows stay, folded while shut, so the section can fold
  // them away as it unfolded them.
  const [unfolded, setUnfolded] = useState(false);
  if (shown && !unfolded) setUnfolded(true);
  const mounted = shown || unfolded;
  const spoken = count ? t('project:boardList.heading.count', { count, group: name }) : name;
  const head = (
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
    >
      <section data-ai-list={list} data-board-list-group={id}>
        <h3 className="m-0">
          {toggles ? (
            <button
              type="button"
              className="board-card-head"
              aria-expanded={shown}
              aria-controls={mounted ? bodyId : undefined}
              onClick={() => onToggle(!shown)}
              data-board-card-toggle=""
            >
              {head}
            </button>
          ) : (
            <span className="board-card-head">{head}</span>
          )}
        </h3>
        {mounted ? (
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
