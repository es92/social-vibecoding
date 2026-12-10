/**
 * PINNED BAR, PLAIN CARD (10 Dec 2026). What a card of Homeroom bot's needs
 * to know about the private thread it is drawn in (./index.tsx
 * ReplyThreadPanel provides it around the thread's replies):
 *
 *   steps    the thread already says where each change stands, once, in the
 *            bar held under its head (./thread-change-cards.tsx) or in the
 *            lines loose under its header (./thread-changes.tsx). Its cards
 *            then draw no step bar of their own: a second bar, with other
 *            steps (Plan, Build, Checks, Vote, Live), told the same thing
 *            twice in two vocabularies.
 *   oneCard  the thread folds the earlier cards about one request into the
 *            newest (./earlier-cards.tsx), so the change's ready card stands
 *            for the card that followed it there: it carries that card's
 *            before and after pictures and its links (./bot-ready.tsx).
 *
 * Everywhere else (a request's page, any other thread) both are false and
 * every card is drawn as it always was.
 */

import { createContext, useContext } from 'react';

export interface ThreadCards {
  steps: boolean;
  oneCard: boolean;
}

export const NO_THREAD_CARDS: ThreadCards = Object.freeze({ steps: false, oneCard: false });

export const ThreadCardsContext = createContext<ThreadCards>(NO_THREAD_CARDS);

const KEPT: ReadonlyArray<ThreadCards> = [
  NO_THREAD_CARDS,
  Object.freeze({ steps: true, oneCard: false }),
  Object.freeze({ steps: false, oneCard: true }),
  Object.freeze({ steps: true, oneCard: true }),
];

/** Pure: the value to provide, one kept object per answer, so a render that changes nothing redraws no card. */
export function threadCardsOf(steps: boolean, oneCard: boolean): ThreadCards {
  return KEPT[(steps ? 1 : 0) + (oneCard ? 2 : 0)];
}

/** The thread a card is drawn in, as it bears on the card. */
export function useThreadCards(): ThreadCards {
  return useContext(ThreadCardsContext);
}
