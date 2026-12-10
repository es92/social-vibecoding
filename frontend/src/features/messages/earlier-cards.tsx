/**
 * THE EARLIER CARDS OF ONE CHANGE FOLD (4 Dec 2026, one thread, every step).
 *
 * A change's whole story is told in the private thread it was asked in: the
 * plan, the build starting, the change ready to try. Each step is a card of
 * Homeroom bot's, and three cards about one request, one under the other,
 * buried the newest, which is the only one that still asks for anything.
 *
 * So of the cards about the same request (the same project and number), the
 * newest is drawn in full and each earlier one folds to a quiet line that
 * says what it was: "Plan agreed", "Request filed", "Build started",
 * "Built". A tap opens the card again, as it was.
 *
 * 10 Dec 2026 (pinned bar, plain card): the card that follows a request
 * filed from the thread (an activity card, "Filed. This card follows it from
 * here.") is one of them. It stays the one card until a newer card about the
 * request comes; once the change is ready to try, the ready card is the one
 * card, and carries that card's pictures and links (./bot-ready.tsx).
 *
 * What never folds: a card still open (its buttons wait for an answer), a
 * card this does not know to be about a request, and anything that is not a
 * card of the bot's. In doubt it is left as it is.
 */

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { CheckIcon, ChevronDownIcon } from '@/components/ui/icons';

import { useMessages } from '../../lib/i18n/react';
import { isActivityMessage } from './bot-activity';
import { liveWorkOf } from './bot-live-card';
import { planOfferOf, planOfferState } from './bot-plan-offer';
import { isReadyMessage } from './bot-ready';
import type { ConversationMessage } from './types';

/** What an earlier card is folded as: the request it is about, and the line that says what it was. */
export interface EarlierCardInfo { key: string; label: string }

function requestKey(slug: string | undefined | null, number: unknown): string | null {
  const n = Number(number);
  return slug && Number.isInteger(n) && n > 0 ? `${slug}#${n}` : null;
}

/**
 * Pure: the request a bot card is about and what it folds to, or null for a
 * message that is not one of the cards this knows: a plan that became a
 * request, the card that follows the request (the activity card), a reply
 * that started its build, or its change ready to try.
 */
export function earlierCardOf(message: ConversationMessage): EarlierCardInfo | null {
  if (!message.sender.bot || message.deleted || message.pending || message.failed) return null;
  const meta = message.metadata?.homeroomBot;
  if (!meta) return null;
  if (planOfferOf(message)) {
    const state = planOfferState(meta);
    const key = requestKey(meta.appSlug, meta.outcome?.issueNumber || meta.issueNumber);
    if (!key) return null;
    if (state === 'filed') return { key, label: 'messages:threadChanges.earlier.planAgreed' };
    if (state === 'posted') return { key, label: 'messages:threadChanges.earlier.posted' };
    return null;
  }
  if (isReadyMessage(message)) {
    const key = meta.firstVersion ? null : requestKey(meta.appSlug, meta.issueNumber);
    return key ? { key, label: 'messages:threadChanges.earlier.built' } : null;
  }
  // The bot's thanks under a plan is an activity card too, drawn as its own
  // card (./bot-thanks-card.tsx): it is left as it is.
  if (isActivityMessage(message) && !meta.thanks) {
    const key = meta.firstVersion ? null : requestKey(meta.appSlug, meta.issueNumber);
    if (!key) return null;
    return { key, label: meta.filedCard ? 'messages:threadChanges.earlier.filed' : 'messages:threadChanges.earlier.followed' };
  }
  const work = liveWorkOf(message);
  if (work) {
    const key = requestKey(work.appSlug, work.issueNumber);
    return key ? { key, label: 'messages:threadChanges.earlier.buildStarted' } : null;
  }
  return null;
}

/**
 * Pure: which of a thread's messages fold, by id, each with its line. Of the
 * cards about one request the newest stays; an earlier one folds unless it
 * is still open.
 */
export function earlierCards(messages: readonly ConversationMessage[]): Map<number, string> {
  const newest = new Map<string, number>();
  const cards: Array<{ message: ConversationMessage; info: EarlierCardInfo }> = [];
  for (const message of messages) {
    const info = earlierCardOf(message);
    if (!info) continue;
    cards.push({ message, info });
    newest.set(info.key, message.id);
  }
  const out = new Map<number, string>();
  for (const { message, info } of cards) {
    if (newest.get(info.key) === message.id) continue;
    if (message.metadata?.homeroomBot?.status === 'open') continue;
    out.set(message.id, info.label);
  }
  return out;
}

/**
 * An earlier card, folded to its line. Folded, the line stands in the
 * message's place under the message's own id, so a link to the message
 * still lands on it; `focused` (a link, a search result) opens it.
 */
export function EarlierCard({ messageId, label, focused = false, children }: {
  messageId: number;
  /** The line's message id (earlierCardOf). */
  label: string;
  focused?: boolean;
  children: ReactNode;
}): ReactNode {
  const t = useMessages('messages');
  const [open, setOpen] = useState(focused);
  useEffect(() => { if (focused) setOpen(true); }, [focused]);
  return (
    <div className="bot-earlier" id={open ? undefined : `messages-message-${messageId}`} data-bot-earlier={open ? 'open' : 'closed'}>
      <Button type="button" variant="unstyled" size="none" ink="none" className="bot-earlier-line"
        aria-expanded={open} data-bot-earlier-toggle="" onClick={() => setOpen(!open)}>
        <CheckIcon className="bot-earlier-check" aria-hidden="true" />
        <span>{t(label)}</span>
        <ChevronDownIcon className="bot-earlier-chevron" aria-hidden="true" />
      </Button>
      {open ? children : null}
    </div>
  );
}
