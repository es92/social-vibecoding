'use strict';

// #5452: a vote lands in the Kudos My history tab the moment the server
// saved it, without a page refresh. (It landed in Me › Your votes too, until
// 5 Nov 2026: that screen is the Homeroom bot tab's History now, read fresh
// each time it is shown.)
//
// A vote button answers ahead of the row being written (a deciding vote can
// hold its POST for seconds), so the three call sites that cast a vote each
// drop the Kudos My history cache, only after the server has said yes:
//
//   - AppView.castVote (public/js/app-view.js): the change page's vote;
//   - AppView.castIssueVote: a group decision's vote;
//   - approveChange (frontend/src/features/messages/api.ts): the Yes on a
//     Homeroom bot's ready card, through the window bridge.
//
// Run with: node --test tests/vote-refreshes-your-votes.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// The body of an app-view.js method: from its head to the `},` that closes it
// at two-space depth, the slice the other source assertions in this suite use.
function appViewMethod(view, head) {
  const at = view.indexOf(head);
  assert.ok(at > -1, `${head.trim()} is found`);
  return view.slice(at, view.indexOf('\n  },\n', at));
}

// One path for a change's vote and a group decision's (25 Dec 2026).
test('a vote tells the Kudos history, only after the server took it, whatever it is on', () => {
  const view = read('public/js/app-view.js');
  const after = appViewMethod(view, '  _rereadAfterVote(what, held) {');
  assert.match(after, /window\.Leaderboard\?\.invalidateHistory\?\.\(\);/);
  assert.doesNotMatch(after, /profileProposals/, 'the Your work screen is gone');
  for (const head of ['  async _castOn(what, vote, expectedEpoch = null, opts = null) {', '  async _takeBackOn(what, expectedEpoch = null) {']) {
    const fn = appViewMethod(view, head);
    const told = fn.indexOf('AppView._rereadAfterVote(what, held);');
    const refused = fn.lastIndexOf('return false;', told);
    assert.ok(told > refused && refused > fn.indexOf('if (!res.ok)'), 'an ordinary refusal returns before it');
    // The network catch is the function's last one; the reason resolver's own
    // try/catch sits ahead of the vote and must not be mistaken for it.
    assert.ok(told < fn.lastIndexOf('} catch {'), 'and never in the catch: a vote that did not reach the server lists nothing');
  }
  // #6595: the view a decision's vote was cast from re-reads at once, in the
  // same gathered burst as its broadcast.
  assert.match(after, /App\._liveRefresh\('vote', null, \{ appSlug, issueNumber: /);
});

test('approveChange tells the Kudos history under response.ok, through the window bridge', () => {
  const src = read('frontend/src/features/messages/api.ts');
  const at = src.indexOf('export async function approveChange(');
  assert.ok(at > -1);
  const body = src.slice(at, src.indexOf('\n}\n', at));
  // The ok return stays the one-line shape the B7 check pins, so the
  // announcement goes through a helper called just before it.
  assert.match(body, /if \(response\.ok\) announceApprovalVote\(\);/);
  const called = body.indexOf('announceApprovalVote()');
  const okReturn = body.indexOf('if (response.ok) return { ok: true');
  assert.ok(okReturn > -1, 'the one-line ok return is kept');
  assert.ok(called > -1 && called < okReturn, 'only once the server has said yes');
  const helper = src.indexOf('function announceApprovalVote()');
  assert.ok(helper > -1, 'the announcement helper exists');
  const helperBody = src.slice(helper, src.indexOf('\n}\n', helper));
  assert.match(helperBody, /\(window as any\)\.Leaderboard\?\.invalidateHistory\?\.\(\);/, 'the window bridge, not an import');
  assert.doesNotMatch(helperBody, /profileProposals/, 'the Your work screen is gone');
});
