/**
 * PINNED BAR, PLAIN CARD (10 Dec 2026): in a private thread with Homeroom
 * bot, a change has ONE way out to its public page, "Open public thread", on
 * the one card of the change (the ready card at the vote, the card that
 * follows the request before it). There are just threads: a change built for
 * a request lives on the request's page, where its shots, checks and vote are
 * drawn (AGENTS.md "Communities own projects": the change's own addresses
 * land there), so the link goes to the request's thread, and to the change's
 * own page only when there is no request (a first version, a draft).
 *
 * "The change" and "Request #N", two links to the same thread, are not drawn
 * in that thread; every other surface keeps its links as they were.
 */

import type { MouseEvent, ReactNode } from 'react';

import { useMessages } from '../../lib/i18n/react';
import { recordObjectOrigin } from './format';

/**
 * Pure: where a change's public thread is: its request's page when it was
 * built for one, else its own page. Null with neither.
 */
export function publicThreadOf({ request, change, issueNumber, firstVersion = false }: {
  request?: string | null;
  change?: string | null;
  issueNumber?: number | null;
  firstVersion?: boolean;
}): string | null {
  const n = Number(issueNumber);
  if (request && Number.isInteger(n) && n > 0 && !firstVersion) return request;
  return change || null;
}

/**
 * The one link, drawn as the cards' own quiet pill (app.css .bot-plan-link).
 * A press records the thread it was pressed in (./format.tsx
 * recordObjectOrigin), as a shared card's does, so the page's back, its
 * chip, the header's disc and the device's Back, steps back onto this
 * thread, open, rather than to the Workshop's list.
 */
export function PublicThreadLink({ href, hook = { 'data-thread-public-link': '' } }: {
  href: string;
  /** Its data attribute, for the card it is on. */
  hook?: Record<string, string>;
}): ReactNode {
  const t = useMessages('messages');
  return (
    <a className="bot-plan-link" href={href} {...hook} onClick={(event: MouseEvent<HTMLAnchorElement>) => recordObjectOrigin(event, href)}>
      {t('messages:threadChanges.openPublic')}
    </a>
  );
}
