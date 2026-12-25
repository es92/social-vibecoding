/**
 * A GROUP DECISION'S VOTE, FOR THE PAGE THAT DRAWS IT (25 Dec 2026).
 *
 * A vote to close a request (on the request's page, ./request-head.tsx) and
 * every other decision's own page (./governance-head.tsx: a rename, a key, a
 * picture, another app, …) put the vote where a change's page puts its own:
 * the status card over the reply box, the head, and the description card's
 * row (./status-card.tsx, ./action-places.ts). Until then each drew an older
 * bar of its own, two near copies of one another that had fallen behind the
 * change's: no Take back my vote, nothing on screen until the server
 * answered, and, on a request's page, a status card that still said "Not
 * started yet" beside the open vote.
 *
 * So this file draws nothing and casts nothing. It reads the decision's row
 * and hands the card what a change hands it:
 *
 *   - the vote's Yes and No, its tally and its facts are worked out where a
 *     change's are (AppView._decisionVoteView, public/js/app-view.js);
 *   - its buttons are ./status-parts.tsx `voteCan` and `voteButtons`, the
 *     change's own;
 *   - casting and taking back are AppView's one path (`_castOn`,
 *     `_takeBackOn`), which holds a vote on its way over whatever this reads
 *     meanwhile (`_overlayPendingVote`), as it does a change's row.
 *
 * WHEN IT READS. Once when the page opens, and again each time AppView asks
 * (`decision-refresh`): after the viewer's own vote, and when another
 * member's lands. The vote waits for that read before it lets go of what it
 * was holding, so the card never goes back a step between the two.
 */

import { useEffect, useRef, useState } from 'react';

import { useStoreState } from '../../../lib/use-store-state';
import { voteSendingStore } from '../card/cards-store';
import { panelDetail } from './change-head';
import { governanceOutcome } from './governance-model';
import type { DecisionStanding, StatusInput } from './status-card-model';
import { voteCan, type VoteParts } from './status-parts';
import type { ThreadItem } from './thread-model';

type DecisionStatus = Pick<StatusInput, 'decision' | 'tally' | 'waiting' | 'myVote' | 'detail'> & { can: StatusInput['can'] };

/** What AppView._decisionVoteView says of a decision's row. */
interface DecisionVoteView {
  id: number;
  open: boolean;
  pair: VoteParts['yes'][];
  mine: 'yes' | 'no' | null;
  yes: number;
  no: number;
  needed: number;
  facts: { key: string; text: string; waiting?: number }[];
  note: string[];
  apply: { label: string; title: string | null; busy: boolean } | null;
}

export interface DecisionVote extends VoteParts {
  id: number;
  /** The row all of this was read from, the viewer's vote on its way included: what else a page draws from it agrees with the vote. */
  row: any;
  outcome: DecisionStanding['outcome'];
  applying: DecisionStanding['applying'];
  tally: { yes: number; needed: number };
  waiting: number | null;
  detail: string | null;
}

function appView(): any {
  return typeof window !== 'undefined' ? (window as any).AppView : null;
}

/** The vote on `row`, as AppView words it, or null before either is here. */
export function decisionVoteOf(row: any, av: any = appView()): DecisionVote | null {
  if (!row || !av || typeof av._decisionVoteView !== 'function') return null;
  // A vote still on its way stays on the page, as a change's does. On a copy:
  // the row is what the server said, for when that vote is refused.
  const held = { ...row };
  av._overlayPendingVote?.(held, 'decision');
  const v: DecisionVoteView | null = av._decisionVoteView(held);
  if (!v) return null;
  const said = governanceOutcome(held);
  const outcome = said === 'open' && v.apply?.busy ? 'applying' : said;
  const open = outcome === 'open';
  const [yes = null, no = null] = open ? v.pair : [];
  // Said while it is not being carried out this minute (it stalled, or could
  // not be confirmed): beside the vote, which can still be cast.
  const stalled = open && v.apply ? [v.apply.label] : [];
  return {
    id: v.id,
    row: held,
    yes,
    no,
    mine: v.mine,
    outcome,
    applying: outcome === 'applying' && v.apply ? { title: v.apply.label, sentence: v.apply.title, busy: v.apply.busy } : null,
    tally: { yes: v.yes, needed: v.needed },
    waiting: v.facts.find((f) => f.key === 'tally')?.waiting || null,
    detail: open ? panelDetail({
      votes: { facts: v.facts, note: [...v.note, ...stalled] }, testing: {}, merge: null, work: null,
    } as unknown as Parameters<typeof panelDetail>[0], 'vote', { myVote: v.mine }) : null,
  };
}

/**
 * The vote on decision `id`, read and kept current, or null for none (no
 * `id`) and until its first read. `seed` is a row the page already holds (a
 * decision's own page is published its row); `onChanged` hears that the vote
 * moved, for what else the page draws from it.
 */
export function useDecisionVote(slug: string | null, id: number | null, { seed = null, onChanged }: { seed?: any; onChanged?: () => void } = {}): DecisionVote | null {
  const [read, setRead] = useState<{ id: number; row: any } | null>(null);
  // Heard when a vote sets off and when it is answered: both redraw this.
  useStoreState(voteSendingStore);
  const changed = useRef(onChanged);
  changed.current = onChanged;
  const seeded = !!seed;
  useEffect(() => {
    if (!slug || !id) return undefined;
    let live = true;
    // Asks past the service worker's copy: a vote is only worth its latest count.
    const again = () => fetch(`/api/apps/${encodeURIComponent(slug)}/governance/${id}${appView()?._demoQS?.() || ''}`, { credentials: 'same-origin', cache: 'no-cache' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => { if (live && json?.proposal) setRead({ id, row: json.proposal }); })
      .catch(() => {});
    if (!seeded) void again();
    const refresh = (event: Event) => {
      const ask = (event as CustomEvent).detail || {};
      if (Number(ask.id) !== id) return;
      ask.wait?.(again());
      changed.current?.();
    };
    window.addEventListener('decision-refresh', refresh);
    return () => { live = false; window.removeEventListener('decision-refresh', refresh); };
  }, [slug, id, seeded]);
  if (!id) return null;
  const own = read && read.id === id ? read.row : null;
  // The page's row says it ended while this read still has it open: the
  // page's is the later one.
  const row = own && seed && (seed.status || 'open') !== (own.status || 'open') && own.status === 'open' ? seed : own || seed;
  return decisionVoteOf(row);
}

/**
 * What the status card is told of a decision's vote (./status-card-model.ts
 * statusView), beside whatever else its page can do. Before the vote's first
 * read (`vote` null) it is told only what the page knows already, that the
 * vote is open and how the viewer voted (`mine`), so the card never says
 * something else for a moment first.
 */
export function decisionStatus(vote: DecisionVote | null, about: DecisionStanding['about'], mine: 'yes' | 'no' | null = null): DecisionStatus {
  if (!vote) return { decision: { about, outcome: 'open' }, tally: null, waiting: null, myVote: mine, detail: null, can: {} };
  return {
    decision: { about, outcome: vote.outcome, applying: vote.applying },
    tally: vote.tally,
    waiting: vote.waiting,
    myVote: vote.mine,
    detail: vote.detail,
    can: voteCan(vote),
  };
}

/**
 * The vote to close this request, once it has passed on this page and before
 * the request itself reads as closed: its close is carried out where its
 * requests live, a moment later. Until then its page stands at Closed all
 * the same, as a change's stands at Going live once its vote is in, not at
 * whatever nobody had started before the vote. `close` is the page's vote to
 * close (./thread-model.ts threadLayout), and only one that was seen open
 * here counts: a request reopened since keeps its old ended vote.
 */
export function useClosePassed(close: ThreadItem | null, closed: boolean): ThreadItem | null {
  const seen = useRef<number | null>(null);
  const open = !!close && close.status === 'open';
  if (open) seen.current = close.id;
  else if (closed) seen.current = null;
  return !closed && !open && close && close.id === seen.current && close.outcome === 'closed' ? close : null;
}

/** What the status card is told then: how it ended, and nothing left to press. */
export function closePassedStatus(close: ThreadItem): DecisionStatus {
  return { decision: { about: 'close', outcome: 'applied' }, tally: null, waiting: null, myVote: close.myVote || null, detail: null, can: {} };
}
