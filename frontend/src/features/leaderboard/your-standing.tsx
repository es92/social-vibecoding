/**
 * `#lb-your-standing` — the viewer's own standing, the first card of the
 * Challenges tab: "#22 of 161 ranked".
 *
 * It is where the Me screen's rank and token allocation went when Me became
 * the prototype's compact page: the Me row that leads here is "Challenges &
 * standings", and this is the standing. The Semi design (2026-10-16) took the
 * season name, the update note and the points by event off it; the points
 * the viewer earned are on the summary line under it. #5473 brought the
 * update note back, shorter and with the right timing: people could not tell
 * why their rank moved with no activity of their own.
 * ./my-standing.js holds the reads and every decision; this file draws them.
 *
 * Rendered inside #tc-se-grid, so it steps aside with the grid while a
 * challenge's detail page is open, and only once the pane has mounted — the
 * prerender and the first render carry none of it. Its data arrives from the
 * effect below, never from a render.
 *
 * WHILE IT IS READ its room is held, so what is under it does not move when
 * it arrives, and only for somebody it is expected for (./my-standing.js
 * standingExpected): a person with no place in the standings gets no card
 * and no room for one. A read that fails says so in the same place, with
 * Try again.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import { RichMessage, useMessages } from '../../lib/i18n/react';
import { useKeepRoom } from '../../lib/kept-room';
import { useStoreState } from '../../lib/use-store-state';
import { MyStanding, STANDING_ROOM, myStandingStore, standingExpected, standingView } from './my-standing.js';

type TokenView =
  | { gated: true }
  | { gated: false; empty: boolean; amount: string; revealed: boolean };

type StandingView = {
  /** The viewer's place, or null before the standings have them. */
  rank: number | null;
  /** How many people the standings rank; 0 when the server did not say. */
  people: number;
  /** "Up 3 places" beside the place, or null: unchanged, unranked, no earlier point. */
  moved: { up: boolean; text: string; spoken: string } | null;
  /** "12 points behind #21", or null when first, unranked or unknown. */
  behind: string | null;
  pending: string | null;
  token: TokenView;
};

const RANK = 'text-2xl font-extrabold tabular-nums text-zinc-900 dark:text-zinc-100';
// Wraps: on a narrow phone the movement drops under a long "of 1,284 ranked".
const LINE = 'flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm text-zinc-500 dark:text-zinc-400';

/** The allocation, when it concerns the viewer — the Me card's rules, moved. */
function Token({ token }: { token: TokenView }): ReactNode {
  const t = useMessages('leaderboard');
  if (token.gated) {
    return (
      <div className="mt-3 border-t border-zinc-100 pt-3 dark:border-zinc-800">
        <div className="text-sm font-semibold">{t('leaderboard:standing.token.withheld')}</div>
        <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">
          {t('leaderboard:standing.token.review')}
        </p>
        <Button variant="neutral" size="sm" ink="neutral" className="mt-2" onClick={() => MyStanding.reviewTerms()}>
          {t('leaderboard:standing.token.reviewTerms')}
        </Button>
      </div>
    );
  }
  if (token.empty) return null;
  return (
    <div className="mt-3 border-t border-zinc-100 pt-3 dark:border-zinc-800">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-zinc-500 dark:text-zinc-400">{t('leaderboard:standing.token.label')}</span>
        <span
          className={token.revealed ? 'text-lg font-bold tabular-nums' : 'text-lg font-bold tabular-nums blur-md select-none'}
          aria-hidden={token.revealed ? 'false' : 'true'}
        >
          {token.amount}
        </span>
      </div>
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
        {t('leaderboard:standing.token.note')}
      </p>
      {token.revealed ? null : (
        <Button variant="neutral" size="sm" ink="neutral" className="mt-2" onClick={() => MyStanding.revealTokens()}>
          {t('leaderboard:standing.token.reveal')}
        </Button>
      )}
    </div>
  );
}

/** What the card is expected to be, before it is read (standingExpected). */
type Expected = { card: 'card' | 'none' | 'unknown'; height: number | null };

/**
 * The card's room and rough shape while it is read: its place, two notes and
 * the token allocation. At the height this device last drew it, or the usual
 * one.
 */
function StandingLoading({ expected }: { expected: Expected }): ReactNode {
  const t = useMessages('leaderboard');
  return (
    <section
      className="mb-4 min-h-[18.5rem] rounded-2xl bg-white p-4 md:min-h-[15rem] dark:bg-zinc-900"
      style={expected.height ? { height: expected.height, minHeight: 0 } : undefined}
      data-standing-loading={expected.card}
    >
      <SkeletonGroup label={t('leaderboard:standing.loading')}>
        <Skeleton shape="block" className="mt-1 h-7 w-1/2 max-w-[15rem]" />
        <Skeleton className="mt-4 w-2/5 max-w-[11rem]" />
        <Skeleton shape="muted" className="mt-4 w-full max-w-md" />
        <Skeleton shape="muted" className="mt-3 w-4/5 max-w-sm" />
        <Skeleton className="mt-10 w-1/3 max-w-[8rem]" />
        <Skeleton shape="muted" className="mt-4 w-full max-w-lg" />
        <Skeleton shape="block" className="mt-4 h-8 w-[4.25rem] rounded-full" />
      </SkeletonGroup>
    </section>
  );
}

/** The card when it could not be read. */
function StandingFailed(): ReactNode {
  const t = useMessages('leaderboard');
  return (
    <section id="lb-standing-failed" role="alert" className="mb-4 rounded-2xl bg-white p-4 text-sm text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
      <p>{t('leaderboard:standing.failed')}</p>
      <Button variant="neutral" size="sm" ink="neutral" className="mt-2" onClick={() => { void MyStanding.load(); }}>
        {t('core:common.tryAgain')}
      </Button>
    </section>
  );
}

export function YourStanding(): ReactNode {
  const state = useStoreState(myStandingStore);
  // Subscribed before the view is built: its lines are read as it is.
  const t = useMessages('leaderboard');
  // Every open of the tab re-reads: one small me-scoped read, and a figure
  // that moves with every snapshot.
  useEffect(() => { void MyStanding.load(); }, []);
  // Asked once: what this wait finds out must not change the wait.
  const [expected] = useState(standingExpected as () => Expected);
  const card = useRef<HTMLElement | null>(null);
  const view = standingView(state) as StandingView | null;
  useKeepRoom(card, view ? STANDING_ROOM : null, 'card');
  if (!view) {
    if (expected.card === 'none') return null;
    if (state.status === 'failed') return <StandingFailed />;
    return state.status === 'idle' || state.status === 'loading' ? <StandingLoading expected={expected} /> : null;
  }
  return (
    <section ref={card} id="lb-your-standing" aria-label={t('leaderboard:standing.label')} className="mb-4 rounded-2xl bg-white p-4 dark:bg-zinc-900">
      <p className={LINE}>
        {view.rank == null ? (
          <span className="text-[1.0625rem] font-bold text-zinc-900 dark:text-zinc-100">{t('leaderboard:standing.yourStanding')}</span>
        ) : view.people > 0 ? (
          <RichMessage
            id="leaderboard:standing.rankOf"
            values={{ rank: view.rank, count: view.people, number: view.people.toLocaleString('en-US') }}
            components={[<span className={RANK} />]}
          />
        ) : (
          <RichMessage
            id="leaderboard:standing.rank"
            values={{ rank: view.rank }}
            components={[<span className={RANK} />]}
          />
        )}
        {view.moved ? (
          <span id="lb-your-standing-moved" className="whitespace-nowrap font-medium text-zinc-700 dark:text-zinc-300">
            <span aria-hidden="true">{view.moved.up ? '\u2191' : '\u2193'} {view.moved.text}</span>
            <span className="sr-only">{view.moved.spoken}</span>
          </span>
        ) : null}
      </p>
      {view.behind ? (
        <p id="lb-your-standing-behind" className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">{view.behind}</p>
      ) : null}
      {view.pending ? (
        <p className="mt-2 text-sm font-medium text-zinc-700 dark:text-zinc-300">{view.pending}</p>
      ) : null}
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
        {t('leaderboard:standing.pointsNote')}
      </p>
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
        {t('leaderboard:standing.updateNote')}
      </p>
      <Token token={view.token} />
    </section>
  );
}
