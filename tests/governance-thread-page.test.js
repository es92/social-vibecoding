// #6440: a governance vote opens as a thread, like a request and a change.
//
// The page is the request page's sheet (features/group-chat/thread-shell.tsx
// `RequestShell`, its decision layout), with the vote as its root post
// (features/dev-board/topic/governance-head.tsx) and its Votes card under it
// (topic/thread-changes.tsx `GovVote`). What each kind says is
// topic/governance-model.ts's.
//
// Run with: node --test tests/governance-thread-page.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderComponent } = require('./lib/render-tsx');
const { loadAppView } = require('./lib/app-view-vm');
const { message } = require('./lib/platform-i18n');

const MODEL = 'frontend/src/features/dev-board/topic/governance-model.ts';
const HEAD = 'frontend/src/features/dev-board/topic/governance-head.tsx';
const SHELL = 'frontend/src/features/group-chat/thread-shell.tsx';

const row = (patch) => ({
  id: 4812,
  kind: 'rename',
  status: 'open',
  title: 'Rename the project to "Garden Notes"',
  description: '',
  payload: { oldName: 'Plant Tracker', newName: 'Garden Notes' },
  created_by: 7,
  created_by_username: 'mira',
  created_at: '2026-11-06T09:00:00Z',
  up_count: 2,
  down_count: 0,
  my_vote: null,
  votes_required: 3,
  merge_window_ends_at: null,
  ...patch,
});

const view = (r, patch = {}) => {
  const { governanceView } = loadTsx(MODEL);
  return {
    ...governanceView(r, {
      username: 'mira',
      appName: 'Plant Tracker',
      // AppView's pill for an open vote (statusPillState, kind 'gov').
      pill: { tier: 1, key: 'vote', label: 'Up for a vote', tone: 'neutral', yes: 2, no: 0, majority: 3, advisory: 0, lock: false },
    }),
    ...patch,
  };
};

test('a governance vote is drawn in the request page’s sheet, named as a decision', () => {
  const html = renderComponent(SHELL, 'ThreadShell', {
    fill: true, withHeader: true, readOnly: false, notice: '', placeholder: 'Reply…', maxLength: 4000, decision: true,
  });
  assert.match(html, /^<div class="dev-request dev-decision platform-kb-column" data-thread-page="decision">/, 'the decision layout of the same sheet');
  assert.match(html, /aria-label="Decision"/);
  assert.match(html, /<div id="gc-thread-head"><\/div><div id="gc-thread-messages"><\/div>/);
  assert.match(html, /class="messages-composer messages-composer-thread chat-composer-bar platform-safe-bar"/, 'the replies composer');
});

// The status card over the reply box, as the page draws it for `r`
// (governance-head.tsx): the vote is read by AppView, as a change's is.
function statusCard(r, { outcome = 'open', stubs } = {}) {
  const at = 'frontend/src/features/dev-board/topic';
  const { decisionVoteOf, decisionStatus } = loadTsx(`${at}/decision-vote.ts`);
  const { voteButtons } = loadTsx(`${at}/status-parts.tsx`, stubs ? { stubs, cache: false } : undefined);
  const { statusView } = loadTsx(`${at}/status-card-model.ts`);
  const vote = decisionVoteOf(r, loadAppView());
  assert.equal(vote.outcome, outcome);
  const status = statusView({ kind: 'change', row: null, ...decisionStatus(vote, 'other'), viewer: { signedIn: true, member: true } });
  return renderComponent(`${at}/status-card.tsx`, 'StatusCard', { view: status, buttons: voteButtons(vote) });
}

test('each kind says what it does in its own words, with its number in the bar', () => {
  const cases = [
    ['rename', row({}), 'project:topic.decision.bar.rename', 'rename', /From <strong>Plant Tracker<\/strong> to <strong>Garden Notes<\/strong>\./],
    ['secret_change', row({ kind: 'secret_change', id: 4790, title: 'Set FEATURE_FLAG', payload: { key: 'FEATURE_FLAG', action: 'set', hasValue: true } }),
      'project:topic.decision.bar.secret', 'secret', /Sets the secret <code[^>]*>FEATURE_FLAG<\/code>\. Its value is never shown\./],
    ['maintenance_campaign', row({ kind: 'maintenance_campaign', id: 4813, title: 'Refresh every app', payload: { instructions: 'Rebuild the shared images.' } }),
      'project:topic.decision.bar.campaign', 'campaign', /Rebuild the shared images\./],
    ['featured_illustration', row({ kind: 'featured_illustration', id: 4814, title: 'Change the featured illustration',
      payload: { current: { url: '/current.png' }, proposed: { url: '/proposed.png' }, remove: false } }),
    'project:topic.decision.bar.illustration', 'illustration', /data-illustration-side="current"[\s\S]*data-illustration-side="proposed"/],
    ['community_name', row({ kind: 'community_name', id: 4815, title: 'Call the community Green Thumbs', payload: { name: 'Green Thumbs', oldName: 'Plant Tracker' } }),
      'project:topic.decision.bar.name', 'name', /From <strong>Plant Tracker<\/strong> to <strong>Green Thumbs<\/strong>\.[\s\S]*its invites and its emails/],
    ['community_name', row({ kind: 'community_name', id: 4816, title: 'Call the community Plant Tracker, after its first app', payload: { name: null, oldName: 'Green Thumbs' } }),
      'project:topic.decision.bar.name', 'name', /From <strong>Green Thumbs<\/strong> to <strong>Plant Tracker<\/strong>\.[\s\S]*after its first app again/],
  ];
  for (const [kind, r, kickerId, content, contentMatch] of cases) {
    const v = view(r, { atText: 'Nov 6' });
    assert.equal(v.kicker.id, kickerId, `${kind}: the bar names the kind`);
    assert.deepEqual(v.kicker.values, { number: r.id }, `${kind}: with its number, the one in its address`);
    assert.equal(v.content.kind, content, `${kind}: the root post's content`);
    const bar = renderComponent(HEAD, 'GovernanceBar', { g: v });
    assert.match(bar, /data-gov-kicker=""/, `${kind}: the bar's kicker`);
    assert.match(bar, /data-gov-status="vote"/, `${kind}: its status beside the kicker`);
    // 15 Dec 2026: the head card a request's and a change's page lead with
    // (thread-head.tsx ThreadHeadCard): the kicker and its pill, the title,
    // then ⋯ and ×, and no five steps under it.
    assert.match(bar, /<header class="messages-thread-header">/, `${kind}: the head card's header`);
    assert.match(bar, /class="min-w-0 flex-1 dev-thread-bar-text"><div class="flex min-w-0 items-center gap-2"><div class="messages-thread-kicker min-w-0" data-gov-kicker="">/, `${kind}: the small line first`);
    assert.match(bar, new RegExp(`<div class="messages-thread-name line-clamp-2 dev-request-bar-title" data-gov-bar-title="${r.id}">`), `${kind}: then the title`);
    assert.match(bar, /data-thread-exit="close"/, `${kind}: its ×`);
    assert.doesNotMatch(bar, /dev-thread-head-steps/, `${kind}: no five steps`);
    const head = renderComponent(HEAD, 'GovernanceHead', { row: r, view: v });
    // 15 Dec 2026: the card a request's and a change's page show under the
    // head, with who proposed it and when under its words.
    assert.match(head, new RegExp(`<article class="messages-message dev-request-root dev-thread-card" data-gov-root="${r.id}" data-thread-card="decision">`), `${kind}: the vote is the root post, the page's card`);
    assert.ok(head.toLowerCase().includes(`<p class="dev-thread-by" data-thread-by="proposer"><span>${message('project:topic.decision.card.proposedBy', { name: 'mira' })}</span><time datetime="2026-11-06t09:00:00z">nov 6</time></p>`.toLowerCase()), `${kind}: who proposed it, and when`);
    assert.match(head, contentMatch, `${kind}: the root post says what it does`);
    assert.match(head, new RegExp(`data-gov-vote="${r.id}" data-gov-outcome="open"`), `${kind}: where its vote stands`);
    assert.doesNotMatch(head, /data-close-vote|dev-thread-foot/, `${kind}: and no bar of its own`);
    // Its vote is the status card's, as a change's is.
    const card = statusCard(r);
    assert.match(card, /data-status-card="vote"/, `${kind}: up for a vote`);
    assert.match(card, /data-status-act="approve" data-status-primary=""><button type="button" class="dev-request-primary"[^>]*aria-haspopup="dialog"/, `${kind}: with the one Vote, which opens the same picker`);
  }
});

test('a secret change names its key and never its value, whatever the row carries', () => {
  const r = row({
    kind: 'secret_change', id: 4790, title: 'Set FEATURE_FLAG',
    payload: { key: 'FEATURE_FLAG', action: 'set', valueEnc: 'ciphertext-do-not-show', value: 'super-secret-value', hasValue: true },
  });
  const v = view(r);
  assert.deepEqual(Object.keys(v.content).sort(), ['action', 'key', 'kind'], 'the model has no field a value could sit in');
  const head = renderComponent(HEAD, 'GovernanceHead', { row: r, view: v });
  assert.doesNotMatch(head, /ciphertext-do-not-show|super-secret-value/);
  assert.match(head, /FEATURE_FLAG/);
});

test('a vote that has ended says how, and offers no vote', () => {
  const endings = [
    ['applied', { payload: { oldName: 'Plant Tracker', newName: 'Garden Notes', appliedAt: '2026-11-06T10:00:00Z', appliedBy: 'group-vote' } }, /Passed and applied/],
    ['applying', { merge_window_ends_at: '2026-11-06T09:00:00Z', up_count: 3 }, /The vote passed, but the change hasn(?:'|&#x27;)t gone through yet/],
    ['refused', { payload: { newName: 'Garden Notes', appliedAt: '2026-11-06T10:00:00Z', appliedBy: 'refused:checks' } }, /Rejected/],
    ['withdrawn', { payload: { newName: 'Garden Notes', withdrawnAt: '2026-11-06T10:00:00Z' } }, /Withdrawn/],
    ['superseded', { payload: { newName: 'Garden Notes', supersededAt: '2026-11-06T10:00:00Z' } }, /No longer needed/],
  ];
  for (const [outcome, patch, line] of endings) {
    const r = row({ ...patch });
    const v = view(r);
    assert.equal(v.votes.outcome, outcome, `${outcome}: the page knows how it ended`);
    assert.equal(v.votes.open, false, `${outcome}: not counting`);
    const head = renderComponent(HEAD, 'GovernanceHead', { row: r, view: v });
    assert.match(head, new RegExp(`data-gov-outcome="${outcome}"`), `${outcome}: the card says which ending`);
    const card = statusCard(r, { outcome });
    assert.doesNotMatch(card, /data-vote-btn|data-status-act/, `${outcome}: no vote to cast`);
    assert.doesNotMatch(card, /Waiting for votes|Up for a vote/i, `${outcome}: never says it is waiting after it ended`);
    assert.match(card, line, `${outcome}: the ending in words`);
  }
});

test('the Votes card shows the tally, the votes needed and the viewer’s own vote', () => {
  const v = view(row({ up_count: 2, votes_required: 3, my_vote: 'up' }));
  assert.deepEqual(v.votes, { yes: 2, no: 0, need: 3, mine: 'yes', open: true, outcome: 'open' });
  const card = statusCard(row({ up_count: 2, votes_required: 3, my_vote: 'up' }));
  assert.match(card, /<span class="dev-status-fact">2 of 3 yes<\/span>/, 'the tally and the votes the rule needs');
  assert.match(card, /You voted yes\. It takes effect once it has all the yes votes it needs\./, 'the viewer’s own Yes, in words');
  assert.match(card, /data-act="retractIssueVote" data-status-act="takeBack"[^>]*>Take back my vote</, 'and the way to take it back');
  assert.doesNotMatch(card, /data-status-act="approve"/, 'in place of the Vote, as on a change');
});

// #6987: the same "Sending…" state the change page's Vote has, on a
// decision's own page, from the store castIssueVote publishes.
test('#6987: a vote on its way reads "Sending…" on the decision\'s Vote', () => {
  const cards = loadTsx('frontend/src/features/dev-board/card/cards-store.ts');
  const stubs = { '../card/cards-store': cards, './cards-store': cards };
  const r = row({});
  cards.voteSendingStore.set({ [`castIssueVote:${r.id}`]: 'yes' });
  try {
    assert.match(statusCard(r, { stubs }), /aria-busy="true"[^>]*>Sending…<\/button>/, 'the Vote says it is on its way');
  } finally {
    cards.voteSendingStore.set(() => ({}));
  }
  assert.doesNotMatch(statusCard(r, { stubs }), /Sending…/, 'nothing on its way: the Vote as before');
});

test('a reopen vote and a thread move are drawn on the page they are about', () => {
  const { governanceView } = loadTsx(MODEL);
  const reopen = governanceView(row({ kind: 'reopen_issue', id: 5001, payload: { issueNumber: 12 } }), {});
  // Their own page is not drawn: the server names the page (`row.home`) and
  // the router forwards there. The model still reads the vote's own words.
  assert.equal(reopen.content.kind, 'close');
  assert.equal(reopen.content.number, 12, 'the request it would bring back');
});

// #7052 lined a decision's Discussion card up with the post above it on the
// standard look's widened full page. That rule matched the full page alone
// (`#dev-topic-thread:not(.dev-ws-side-page)`: every live host carries that
// class), and went with it in stage 7 of one thread host; a decision opens
// in the panel, at the panel's own width.
test('the full page\'s decision-card rule is gone with the page (#7052, stage 7)', () => {
  const CSS = fs.readFileSync(path.join(__dirname, '..', 'public/css/app.css'), 'utf8');
  assert.doesNotMatch(CSS, /#dev-topic-thread:not\(\.dev-ws-side-page\) \.dev-request\.dev-decision #gc-thread-messages/);
});
