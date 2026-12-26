// The viewer's own standing — the card at the top of the Challenges tab
// (./your-standing.tsx): "#22 of 161 ranked".
//
// The rank and the token allocation used to lead the Me screen. The
// navigation prototype's Me is a compact card with three stat cards and a
// "More" list, and its "Challenges & standings" row lands on a Challenges
// page whose FIRST card is this one. So the numbers moved with the row that
// leads to them, and the read moved with the numbers: the session-scoped
// /challenges-api ranking Profile made, scoped to the active season by the
// server (`season_id=active`, #2777).
//
// The Semi design (2026-10-16) took the season out of the card: no season
// name, no note on how often the standings update, and no points by event
// (so no breakdown read). What is left is where the viewer stands and among
// how many people. #5473 put the update note back on the card
// (./your-standing.tsx draws it), because people could not tell why their
// rank moved with no activity of their own.
//
// The token figure keeps its one-time "Reveal" acknowledgement under the
// SAME storage key the profile used, so nobody who already revealed it is
// asked again because it changed screens.
'use strict';

import { createStore } from '../../lib/plain-store.js';
import { t } from '../../lib/i18n/runtime';
import { keepRoom, keptRoom } from '../../lib/kept-room';
import { fetchWithin, READ_TIMEOUT_MS } from '../../lib/read-timeout';
import { tokenView } from '../profile/profile-store.js';

export const REVEAL_KEY = 'sv:profile_tokens_revealed';

export const myStandingStore = createStore({
  /**
   * 'idle' | 'loading' | 'ready' | 'none' | 'failed' — `none` is signed out or
   * no season; `failed` is a first read with no answer, which the card says.
   */
  status: 'idle',
  ranking: null,
  /** Challenge points credited to the viewer that the standings do not show yet. */
  pending: 0,
  revealed: false,
});

function readRevealed() {
  try { return localStorage.getItem(REVEAL_KEY) === '1'; } catch (_) { return false; }
}

// Within the limit every /api/ read has (lib/read-timeout.ts installs it for
// those alone), so a network that carries nothing ends in the failed state.
async function fetchData(path) {
  const res = await fetchWithin((input, init) => fetch(input, init), path, { credentials: 'same-origin' }, READ_TIMEOUT_MS);
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const body = await res.json();
  if (body && typeof body === 'object' && 'success' in body) {
    if (body.success === false) throw new Error('API error');
    return body.data;
  }
  return body;
}

/** Whether the standings have nothing for the viewer yet: no rank, no points. */
function standingIsEmpty(r) {
  return !r.rank && Number(r.total_points || 0) === 0;
}

/**
 * The viewer's own challenge points in a season, summed from the per-viewer
 * `activities_total` each /challenges-api/challenges row carries: the points
 * ledger, which is credited at once rather than at the next snapshot.
 */
export function ledgerPoints(challenges) {
  if (!Array.isArray(challenges)) return 0;
  return challenges.reduce((sum, c) => {
    const n = Number(c && c.activities_total);
    return sum + (Number.isFinite(n) && n > 0 ? n : 0);
  }, 0);
}

/** What the card is kept under in lib/kept-room.ts: its height, or that there was none. */
export const STANDING_ROOM = 'standing';

/**
 * Whether the card is likely to be drawn, before its read is answered:
 * 'card', 'none' or 'unknown', and the height it had. From what is already
 * known: nobody is signed in; the Me page has just read the same ranking; or
 * this device has drawn the tab for this person before. Somebody with no
 * place in the standings then gets no placeholder for a card that will not
 * come.
 */
export function standingExpected() {
  const app = typeof window !== 'undefined' ? window.App : null;
  if (!app || !app.user) return { card: 'none', height: null };
  const kept = keptRoom(STANDING_ROOM);
  const mine = window.Profile && window.Profile._ownCache;
  const ranking = mine && mine.username === app.user.username && mine.data ? mine.data.ranking : null;
  if (ranking && !standingIsEmpty(ranking)) return { card: 'card', height: kept ? kept.height : null };
  if (kept) return { card: kept.as === 'none' ? 'none' : 'card', height: kept.height };
  return { card: ranking ? 'none' : 'unknown', height: null };
}

/**
 * The card's view, or null for "draw nothing": before the first answer, for
 * a signed-out visitor, and for a viewer with no row in the standings AND no
 * points — a card reading "#–" says nothing a newcomer needs. The exception
 * is someone who HAS earned challenge points the standings have not caught
 * up with (#3187): for them "no card" read as "0 points, no rank", so the
 * card stays and says the points are not in the standings yet.
 *
 * `rank` and `people` are numbers (null and 0 when unknown); the card spells
 * them as one message, "#22 of 161 ranked". `behind` is the line under it,
 * "12 points behind #21", or null. `moved` is what sits beside the place,
 * "Up 3 places" with the phrase a screen reader gets, or null.
 */
export function standingView(state) {
  if (state.status !== 'ready' || !state.ranking) return null;
  const r = state.ranking;
  // #6735: the card says so whenever the ledger is ahead of the standings,
  // not only when the standings have nothing at all — a ranked viewer whose
  // new points the snapshot has not counted yet sees the same line.
  const pending = Number(state.pending || 0) > 0 ? Number(state.pending) : 0;
  if (standingIsEmpty(r) && pending <= 0) return null;
  const rank = Number(r.rank);
  const people = Number(r.total_participants);
  // #6964: how far the place ahead is, in words. The ranking read carries
  // it only when there is one, so first place and no place say nothing.
  const nextRank = Number(r.next_rank);
  const gap = Number(r.points_to_next);
  const ranked = Number.isInteger(rank) && rank > 0;
  const behind = ranked && Number.isInteger(nextRank) && nextRank > 0 && nextRank < rank
    && Number.isFinite(gap) && gap > 0;
  // #6964: places moved since the standings' previous history point. The
  // read leaves it out when there is none; 0 is "where you were", and says
  // nothing either.
  const change = r.rank_change == null ? 0 : Number(r.rank_change);
  const moved = ranked && Number.isInteger(change) && change !== 0;
  const places = Math.abs(change);
  const placesText = places.toLocaleString('en-US');
  return {
    rank: ranked ? rank : null,
    moved: moved ? {
      up: change > 0,
      text: change > 0
        ? t('leaderboard:standing.movedUp', { count: places, places: placesText })
        : t('leaderboard:standing.movedDown', { count: places, places: placesText }),
      spoken: change > 0
        ? t('leaderboard:standing.movedUpSpoken', { count: places, places: placesText })
        : t('leaderboard:standing.movedDownSpoken', { count: places, places: placesText }),
    } : null,
    behind: behind
      ? t('leaderboard:standing.behind', { count: gap, points: gap.toLocaleString('en-US'), rank: nextRank })
      : null,
    people: Number.isFinite(people) && people > 0 ? Math.floor(people) : 0,
    pending: pending > 0
      ? t('leaderboard:standing.pending', { count: pending, points: pending.toLocaleString() }) : null,
    token: tokenView(r, state.revealed),
  };
}

const MyStanding = {
  _token: 0,

  async load({ quiet = false } = {}) {
    const token = ++MyStanding._token;
    if (!quiet && ['idle', 'failed'].includes(myStandingStore.get().status)) myStandingStore.set({ status: 'loading' });
    try {
      const ranking = await fetchData('/challenges-api/me/ranking?season_id=active');
      // #6735: always ask the ledger how far ahead of the standings the
      // viewer's own points are — the profile and challenge cards read the
      // same figure, so a ranked viewer's new points show as pending here
      // too. An existing read, scoped to the season the ranking resolved.
      let pending = 0;
      if (ranking && ranking.season_id) {
        const challenges = await fetchData(
          `/challenges-api/challenges?season_id=${encodeURIComponent(ranking.season_id)}`
        ).catch(() => null);
        pending = Math.max(0, ledgerPoints(challenges) - Number(ranking.total_points || 0));
      }
      if (token !== MyStanding._token) return;
      myStandingStore.set({ status: 'ready', ranking, pending, revealed: readRevealed() });
      // No card for this person: the next visit holds no room for one.
      if (ranking && !standingView(myStandingStore.get())) keepRoom(STANDING_ROOM, 0, 'none');
    } catch (err) {
      if (token !== MyStanding._token) return;
      const refused = [401, 403, 404].includes(err && err.status);
      const { status } = myStandingStore.get();
      // #7803: a live re-check that fails leaves the numbers already on
      // screen alone; the next update or check tries again. So does any
      // later read that got no answer, which says nothing about them.
      if (status === 'ready' && (quiet || !refused)) return;
      // Signed out (401) or no season: the card is an addition to the tab,
      // so it simply is not drawn. With no answer at all it says so.
      if (refused) myStandingStore.set({ status: 'none', ranking: null, pending: 0 });
      else if (status !== 'none') myStandingStore.set({ status: 'failed' });
    }
  },

  revealTokens() {
    try { localStorage.setItem(REVEAL_KEY, '1'); } catch (_) { /* private mode */ }
    myStandingStore.set({ revealed: true });
  },

  // The web terms sheet; an accept un-gates the allocation on the next read.
  reviewTerms() {
    const settings = typeof window !== 'undefined' ? window.Settings : null;
    if (settings && typeof settings.showTermsSheet === 'function') {
      settings.showTermsSheet(() => { void MyStanding.load(); });
    }
  },
};

export { MyStanding };

// The Leaderboard controller is a classic script and cannot import this
// module, so the live re-read reaches it the way the panes do (request 7803).
if (typeof window !== 'undefined') window.MyStanding = MyStanding;
