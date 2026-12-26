/**
 * WHAT A NEEDS YOU ROW ASKS, AS A VERB: the words on its tag here and on its
 * card's main button in Needs you (../review-flow/task.ts), so a row and its
 * card say the same. Kept apart from ./lines.ts, which draws the rows, so the
 * card takes the words alone.
 *
 * Pure; no React, no catalog.
 */

import type { Phrase } from './model';

/**
 * THE THREE BANDS' ROW (24 Nov 2026, Evan's review of the thread list). A
 * Needs you row ends in what the person does, said as a verb: the pill the
 * model gives it where that is one already, and these where it is not. The
 * look's list keeps the model's own words (`right`).
 */
const VERBS: Readonly<Record<string, string>> = {
  'messages:ai.pill.answer': 'messages:ai.pill.reply',
  'messages:ai.pill.decide': 'messages:ai.pill.reply',
  // #6389: your own change waits on your fix; its reason line says which.
  'messages:ai.pill.testsFailing': 'messages:ai.pill.fixIt',
  'messages:ai.pill.conflicts': 'messages:ai.pill.fixIt',
  // Mobile 04: somebody named you with @.
  'messages:ai.pill.named': 'messages:ai.pill.reply',
};

/**
 * The verbs that are a decision: a vote, an approval, a pick between
 * versions. Their tag stays filled in the dark; any other ask (Reply, Read,
 * Fix it) is StateTag's `ask` tint there (app.css, THE DARK INK CEILING).
 */
export const DECISION_VERBS: ReadonlySet<string> = new Set([
  'messages:ai.pill.vote',
  'messages:ai.pill.approve',
  'messages:ai.pill.pick',
]);

/** A Needs you row's verb: its pill's (VERBS where that is no verb), or Read for a private thread. */
export function verbOf(pill: Phrase | null): string {
  if (!pill) return 'messages:ai.pill.read';
  return VERBS[pill.id] || pill.id;
}
