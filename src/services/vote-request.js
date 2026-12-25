'use strict';

/**
 * WHAT A VOTE ROUTE READS AND REFUSES BEFORE IT RECORDS ANYTHING.
 *
 * A change and a group decision (closing a request, a rename, a key, …) are
 * kept in different tables and decided by different machines, but a person
 * voting on either sends the same thing and is refused for the same reasons.
 * Both are asked here, by both routes: POST and DELETE
 * /api/sessions/:id/vote (routes/votes.js) and /api/issues/:id/vote
 * (routes/issues.js).
 *
 * THE SHAPE. `{ vote: 'yes' | 'no', reason? }` casts: the same side again
 * changes nothing (or replaces its line), so a vote can be sent twice. A
 * DELETE takes the vote back.
 *
 * `{ vote: 'up' | 'down' }` is what a decision's vote was until 25 Dec 2026,
 * and the same side again TOOK IT BACK. A tab opened before that still sends
 * it and expects that, so it is read as `toggles`.
 */

// The longest line a vote may carry (src/workflow/rules/vote-reason.ts).
const { VOTE_REASON_MAX } = require('../workflow/rules/vote-reason.ts');

// The line a vote carries (#1688), normalised: a run of whitespace is one
// space, and an empty line is none.
function normalizeVoteReason(raw) {
  if (raw == null) return { reason: null };
  if (typeof raw !== 'string') return { error: 'Reason must be a string' };
  const reason = raw.replace(/\s+/g, ' ').trim();
  if (!reason) return { reason: null };
  if (reason.length > VOTE_REASON_MAX) {
    return { error: `Reason must be ${VOTE_REASON_MAX} characters or fewer` };
  }
  return { reason };
}

const SIDES = new Map([['yes', 'yes'], ['no', 'no']]);
const TOGGLES = new Map([['up', 'yes'], ['down', 'no']]);

/**
 * A cast as its route takes it: `{ vote: 'yes' | 'no', reason, toggles }`, or
 * `{ error }` for a 400. `decision` also takes the older 'up' and 'down'.
 */
function readVote(body, { decision = false } = {}) {
  const asked = body && body.vote;
  const vote = SIDES.get(asked) || (decision ? TOGGLES.get(asked) : null);
  if (!vote) return { error: 'Vote must be "yes" or "no"' };
  const line = normalizeVoteReason(body.reason);
  if (line.error) return { error: line.error };
  return { vote, reason: line.reason, toggles: !SIDES.has(asked) };
}

/**
 * Why this account's vote is not taken on this project at all, as the body
 * of a 403, or null. A private member does not vote on a public app, and a
 * public app's vote counts from a verified account (communities.js).
 */
async function voteRefusal(pool, appId, userId) {
  const communities = require('./communities');
  return (await communities.privateVoteRefusal(pool, appId, userId))
    || (await communities.identityVoteRefusal(pool, appId, userId))
    || null;
}

/**
 * #6101: it was decided, or left the vote, after the voter's list was read.
 * The code and where it is now, so the client closes the vote rather than
 * putting its Yes and No back. `error` is the route's own sentence.
 */
function notUpForVote(error, status) {
  return { error, code: 'not_up_for_vote', ...(status ? { status } : {}) };
}

/** A vote that can no longer be taken back: what a DELETE answers with a 409. */
function voteLocked(error) {
  return { error, code: 'vote_locked' };
}

module.exports = { VOTE_REASON_MAX, normalizeVoteReason, readVote, voteRefusal, notUpForVote, voteLocked };
