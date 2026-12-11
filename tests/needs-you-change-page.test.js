// The change page as the Workshop's Needs-you item (task 497).
//
// A proposal's page used to read: the board card at full width; "About this
// change" (the summary folded to a line, the issues); "Where it stands" (the
// ledger); "More about this change" (the technical half and the testing
// steps, as accordion rows); the Discussion. It reads now the way a Needs-you
// item does — the hero: the eyebrow, the title, who proposed it, the tags as
// chips in the card's colours, the band with Vote first, the summary as a
// paragraph, the issue as a chip, the picture or the line that says it is
// coming — then the card's merge-requirements strip expanded into a steps
// sheet, then the Discussion. The technical half is a sheet the ⋯ menu opens;
// the testing steps live beside the preview and are not on the page.
//
// app-view.js builds the two view models (`_topicHeroView`, `_topicStepsView`)
// off the card model and the ledger rows the existing builders make;
// topic/topic-head.tsx draws them. These tests compose the two halves the way
// the store does at runtime.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { legacyFile } = require('./lib/legacy-script');
const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function context(user = { id: 42, username: 'Builder' }, globals = {}) {
  const c = { console, App: { user, currentApp: 'example', currentTab: 'dev', _appUrl: (slug, tab, ref) => `#app/${slug}/${tab}/issues/${ref?.id}` },
    relTime: () => 'just now',
    document: { getElementById: () => null, querySelector: () => null, addEventListener() {} },
    localStorage: { getItem: () => null }, addEventListener() {},
    setTimeout, clearTimeout, setInterval, clearInterval,
    location: { search: '', hash: '' }, URLSearchParams, ...globals };
  c.window = c;
  c.PlatformI18n = require('./lib/platform-i18n').englishPlatformI18n();
  // The change's ⋯ row to its pull request decides by the address
  // (frontend/src/lib/repo-link.js): PR below is on github.com, so it keeps
  // "View PR on GitHub".
  require('./lib/repo-link').installRepoLink(c);
  vm.createContext(c);
  for (const p of ['public/js/merge-status.js', 'public/js/app-view.js']) {
    legacyFile(p).runInContext(c);
  }
  vm.runInContext('globalThis.av = AppView', c);
  c.av.appData = { slug: 'example', can_collaborate: true };
  c.av._proposalsCtx = { majority: 2, activeUsers: 5, locked: false };
  c.av._ghIssues = [{ number: 1993, title: 'Wait for authentication before opening previews' }];
  return c.av;
}

// Somebody else's proposal, up for a vote, with the gate's whole ordered list
// recorded — the shape the /promoted route serves (services/merge-requirements.js).
const gates = (over = {}) => [
  { key: 'approvals', label: 'Votes', actor: 'group', state: 'waiting', detail: { note: '1 of 2' } },
  { key: 'integration', label: 'No conflicts with main', actor: 'auto', state: 'done', detail: { note: 'level with main, merges cleanly' } },
  { key: 'checks', label: 'Checks', actor: 'author', state: 'done', detail: null },
  { key: 'main_healthy', label: 'Main is healthy', actor: 'admin', state: 'done', detail: null },
  { key: 'github', label: 'Merge', actor: 'auto', state: 'pending', detail: null },
].map((g) => ({ ...g, ...(over[g.key] || {}) }));

const PR = {
  id: 4090, user_id: 7, username: 'maya', status: 'promoted', source: 'native',
  pr_number: 12, pr_url: 'https://github.com/example/app/pull/12', pr_title: 'Authenticate previews',
  pr_summary_md: 'Previews wait for sign-in.', pr_body: 'The PR body: **technical prose**.',
  linked_issues: [1993], yes_count: 1, no_count: 0, votes_required: 2,
  created_at: '2026-09-11T12:00:00Z', staging_url: 'https://preview.example', check_state: 'passing',
  checks_checked_at: '2026-09-18T12:00:00Z',
  test_results: [{ name: 'Home loads', path: '/', status: 'pass' }],
  freshness: { mergeability: 'clean', behindBy: 0, checkedAt: '2026-09-18T12:00:00Z' },
  mergeRequirements: { measuredAt: '2026-09-18T12:00:00Z', gates: gates(), evaluated: true, provisional: false },
};

const plain = (o) => JSON.parse(JSON.stringify(o));
// B10b: the steps, the pull request and the description are Details, a
// sheet the page keeps mounted in the body (DetailsSheet portals, so a
// server render of the page has none of it). `page` is the page, `details`
// the sheet's contents, and `html` both, in the order the document holds
// them.
const render = (av, item, kind = 'proposal') => {
  const { ChangeDetail, DetailsBody } = loadTsx('frontend/src/features/dev-board/topic/topic-head.tsx');
  const v = av._topicViewFor(kind, item);
  const page = renderToHtml(createElement(ChangeDetail, { card: v.card, body: v.body, item }));
  const details = renderToHtml(createElement(DetailsBody, {
    prRef: v.body.hero ? v.body.hero.ref : null, steps: v.body.steps,
    help: !!(v.body.details && v.body.details.help), html: v.body.proposalBody ? v.body.proposalBody.html : '',
  }));
  return { v, page, details, html: page + details };
};

// 10 Dec 2026 (one place to vote): the status card over the reply box is
// where a change is voted on and acted on, and the vote panel that sat under
// its summary is gone. The page portals the card into a host the shell draws
// (#gc-thread-status), which a render on its own does not have, so the card
// is built here as change-head.tsx ChangeThreadHead builds it: the same
// parts, the same model and the same buttons.
const statusCard = (av, item, kind = 'proposal', viewer = { signedIn: true, member: true }) => {
  const parts = loadTsx('frontend/src/features/dev-board/topic/status-parts.tsx');
  const model = loadTsx('frontend/src/features/dev-board/topic/status-card-model.ts');
  const { panelDetail } = loadTsx('frontend/src/features/dev-board/topic/change-head.tsx');
  const { StatusCard } = loadTsx('frontend/src/features/dev-board/topic/status-card.tsx');
  const t = av._topicViewFor(kind, item);
  const v = t.body.thread;
  const p = parts.changePartsOf(item.id, t.card, v);
  const view = model.statusView({
    kind: 'change', row: v.work || null, phase: p.phase, fix: p.fix, failure: p.failure, tally: p.tally, myVote: p.mine,
    detail: panelDetail(v, p.phase, { myVote: p.mine }), viewer,
    can: { ...parts.changeCan(p, { onRequestPage: false }), takeBack: !!(p.yes && p.mine) },
  });
  const buttons = parts.changeButtons(p, { slug: 'example', open: () => {} });
  return { view, ids: view.actions.map((a) => `${a.primary ? '*' : ''}${a.id}`), html: renderToHtml(createElement(StatusCard, { view, buttons })), parts: p, buttons };
};

test('the page is the thread’s root post, the steps are in Details, and nothing the old shape had (#4455)', () => {
  const av = context();
  const { html, page, details } = render(av, PR);
  const at = (s) => { const i = page.indexOf(s); assert.ok(i >= 0, s); return i; };
  // The change, then Votes over Testing, one above the other.
  assert.ok(at('data-change-root="4090"') < at('data-change-gate="votes"'));
  assert.ok(at('data-change-gate="votes"') < at('data-change-gate="testing"'));
  // B10b: the steps moved one tap down, whole.
  assert.ok(!page.includes('dev-topic-steps'), 'no steps sheet on the page');
  assert.ok(details.includes('class="dev-topic-sheet dev-topic-steps"'));
  for (const gone of ['dev-topic-card"', 'dev-topic-about"', 'dev-topic-ledger', 'dev-topic-more', 'About this change',
    'What changes for you', 'Where it stands', 'More about this change', 'Testing instructions', 'dev-topic-fold',
    'dev-topic-hero', 'data-change-conversation', 'dev-topic-tested', 'gc-card-actions', 'Visible to the group']) {
    assert.ok(!html.includes(gone), `${gone} is not on the page`);
  }
});

test('the root post: who put it up and when, the title, the summary as a quote, and one row of the requests and the thanks', () => {
  const av = context();
  const { v, page, details } = render(av, PR);
  // The hero's model still names the author and the pull request (Details).
  const hero = plain(v.body.hero);
  assert.deepEqual(hero, {
    kind: 'Change', ref: { s: 'PR#12', href: 'https://github.com/example/app/pull/12' }, status: 'Waiting for approval',
    age: hero.age, author: 'maya', verb: 'proposed', provenance: null, tint: 'b',
  });
  assert.match(details, /^<p class="dev-details-pr" data-details-part="pr"><span>PR#12<\/span><a href="https:\/\/github\.com\/example\/app\/pull\/12" target="_blank" rel="noopener">Open on GitHub<\/a><\/p>/);
  const t = plain(v.body.thread);
  assert.equal(t.number, 12, '"Change #12" heads the sheet');
  assert.equal(t.author, 'maya');
  assert.equal(t.via, null);
  assert.match(page, /<span class="messages-message-author">maya<\/span><time dateTime="2026-09-11T12:00:00Z"/);
  assert.match(page, /<h1 class="dev-request-title" data-change-title="4090">Authenticate previews<\/h1>/);
  // The summary is the request page's quote.
  assert.match(page, /<div class="dev-request-ask"><div class="dev-request-ask-text line-clamp-4" data-request-words="">[\s\S]{0,120}Previews wait for sign-in\./);
  // One row under it: "Built for", the request's chip, the thanks.
  assert.match(page, /<span class="dev-change-chips-lead">Built for<\/span><span class="dev-change-chips-first"><a href="[^"]*\/dev\/issues\/1993" class="dev-ws-chip dev-ws-chip-info dev-topic-issue" data-issue-ref="1993"><b>#1993<\/b><span>Wait for authentication before opening previews<\/span><\/a><\/span>/);
  assert.doesNotMatch(page, /data-kudos-host/, 'no Kudos on this page: no thanks');
  const thanked = render(context({ id: 42, username: 'Builder' }, KUDOS), PR).page;
  assert.match(thanked, /<\/a><\/span><span class="contents" data-kudos-host="4090" data-kudos-face="thread"><\/span><\/div>/, 'the thanks closes the row');
  assert.doesNotMatch(page, /data-status-tag|data-issue-chip|Closes #/, 'no tags on the post');
  // What built it, when something outside Homeroom did.
  assert.equal(av._topicViewFor('proposal', { ...PR, external_agent: 'claude-code' }).body.thread.via, 'via Claude Code');
});

// First-session run-through, 4 Oct 2026: a merged change's page read
// "CHANGE · MERGED" over a filled green "✓ Merged". A newcomer's word is
// live. #3848 also drew the pill grey, as a quiet done state; #3873 brought
// the green back for Live, so the pill is the green "✓ Live".
// First-session run-through, 4 Oct 2026: a newcomer's word is live. #4455:
// the Votes card says it was voted in, full and green, and where its
// rollout is; the eyebrow's words stay the hero model's.
test('a merged change was voted in: a full green Votes card that says where it is going live', () => {
  const av = context();
  const merged = { ...PR, status: 'merged', merged_at: '2026-09-19T12:00:00Z', mergeRequirements: undefined };
  const { v, page } = render(av, merged);
  assert.equal(v.body.hero.status, 'Live');
  assert.deepEqual(plain(v.body.thread.votes), {
    name: 'Votes', figure: 'Voted in', tone: 'done', done: true,
    segments: [{ weight: 1, pct: 100, state: 'done' }], label: 'Votes: voted in', note: ['It’s live.'],
  });
  assert.match(page, /data-change-gate="votes" data-done="true" data-tone="done"/);
  assert.doesNotMatch(page, /Merged/);
  const pending = av._topicViewFor('proposal', { ...merged, deployment_kind: 'child', deployment_state: 'pending' });
  assert.deepEqual(plain(pending.body.thread.votes.note), ['It’s going live.']);
  // While the rollout is pending or failed the eyebrow does not claim it.
  assert.equal(av._topicHeroView('proposal', { ...merged, deployment_kind: 'child', deployment_state: 'pending' }).status, 'Going live');
  assert.equal(av._topicHeroView('proposal', { ...merged, deployment_kind: 'child', deployment_state: 'failed' }).status, 'Not live yet');
  assert.equal(av._topicHeroView('proposal', { ...PR, status: 'merging' }).status, 'Going live');
});

// Issue #5178: the sheet header repeats the board card's status pill beside
// "Change #N" — "✓ Live", "Going live…", or the vote's own words. The
// thread view carries the card's own state, so the two never disagree.
test('the thread view carries the card’s status pill, and none where there is no card pill', () => {
  const av = context();
  // Merged and running: the card's green "✓ Live".
  const live = av._topicViewFor('proposal', { ...PR, status: 'merged', merged_at: '2026-09-19T12:00:00Z', deployment_state: 'deployed' });
  assert.equal(live.body.thread.status.key, 'deployed');
  assert.equal(live.body.thread.status.label, message('changes:badge.pill.live'));
  // Approved, the app still on the version before: "Going live…".
  const going = av._topicViewFor('proposal', { ...PR, status: 'merged', merged_at: '2026-09-19T12:00:00Z', live_at: null });
  assert.equal(going.body.thread.status.key, 'deploying');
  assert.equal(going.body.thread.status.label, message('changes:badge.pill.goingLive'));
  assert.equal(av._topicViewFor('proposal', { ...PR, status: 'merged', merged_at: '2026-09-19T12:00:00Z', deployment_state: 'stalled' }).body.thread.status.label,
    message('changes:badge.pill.stuck'));
  assert.equal(av._topicViewFor('proposal', { ...PR, status: 'merged', merged_at: '2026-09-19T12:00:00Z', deployment_kind: 'child', deployment_state: 'failed' }).body.thread.status.label,
    message('changes:badge.pill.failed'));
  // Stuck behind a red release run (29 Oct 2026): the pill and the steps say
  // what blocked it, in the run's own words, instead of "Going live".
  const block = { job: 'Audit all three lockfiles', step: 'Run node scripts/security-audit.js', reason: 'decode-uri-component@0.2.2: GHSA-qr28-fpjm-wq7f' };
  const blocked = av._topicViewFor('proposal', { ...PR, status: 'merged', merged_at: '2026-09-19T12:00:00Z', live_at: null, deployment_state: 'stalled', release_block: block });
  assert.equal(blocked.body.thread.status.key, 'deployment_stalled');
  assert.equal(blocked.body.thread.status.label, message('changes:badge.pill.blocked'));
  const why = message('changes:release.blocked.withReason', { where: 'Audit all three lockfiles', reason: block.reason });
  assert.equal(blocked.body.thread.status.title, why);
  assert.equal(blocked.body.steps.headline, message('changes:page.steps.headline.releaseBlocked'));
  assert.equal(blocked.body.steps.detail, why);
  const noReason = av._topicViewFor('proposal', { ...PR, status: 'merged', merged_at: '2026-09-19T12:00:00Z', live_at: null, deployment_state: 'stalled', release_block: { ...block, reason: null } });
  assert.equal(noReason.body.steps.detail, message('changes:release.blocked.where', { where: 'Audit all three lockfiles' }));
  // And on the page itself, where anyone reads it: the Votes card's note
  // (the steps are under Details, the pill's sentence a tooltip).
  const stuckItem = { ...PR, status: 'merged', merged_at: '2026-09-19T12:00:00Z', live_at: null, deployment_state: 'stalled' };
  assert.ok(av._changeVotesView({ ...stuckItem, release_block: block }, null).note.includes(why));
  assert.ok(!av._changeVotesView({ ...stuckItem, release_block: block }, null).note.includes(message('changes:page.votes.note.stuck')));
  assert.ok(av._changeVotesView(stuckItem, null).note.includes(message('changes:page.votes.note.stuck')), 'no block named: the plain words');
  // Up for a vote: the same words the card's pill shows there.
  const voting = av._topicViewFor('proposal', PR);
  assert.equal(voting.body.thread.status.key, 'needs_vote');
  assert.equal(voting.body.thread.status.label, message('changes:badge.pill.vote', { yes: 1, majority: 2 }));
  // Being built, and closed: no pill; the Votes card says where those stand.
  assert.equal(av._topicViewFor('proposal', { ...PR, status: 'active' }).body.thread.status, null);
  assert.equal(av._topicViewFor('proposal', { ...PR, status: 'closed' }).body.thread.status, null);
});

// Club Votes, 12 to 13 Oct 2026 (D1): a project's first version goes live
// without a vote once it passes its checks. Its page says so, in the Votes
// card and the eyebrow, and offers no Vote button at all.
test('D1: a first version\'s Votes card says it goes live without a vote, and asks for none', () => {
  const av = context();
  const first = {
    ...PR, user_id: 99, username: 'homeroom_bot', first_version: true, yes_count: 0, votes_required: 0,
    check_state: 'pending', mergeRequirements: undefined,
  };
  const { v, page } = render(av, first);
  assert.deepEqual(plain(v.body.thread.votes), {
    name: 'Votes', figure: 'No vote needed', tone: 'done', done: true,
    segments: [{ weight: 1, pct: 100, state: 'done' }], label: 'Votes: no vote needed',
    note: ['It’s the project’s first version, so it goes live without a vote once testing passes.'],
  });
  assert.equal(v.body.hero.status, 'Goes live without a vote');
  assert.match(page, /data-change-gate="votes" data-done="true" data-tone="done"/);
  assert.doesNotMatch(page, /dev-vote-btn|Waiting for (your )?approval|more yes/);
  assert.deepEqual(plain(av._topicViewFor('proposal', { ...first, check_state: 'failing' }).body.thread.votes.note),
    ['It’s the project’s first version, so it goes live without a vote once a fix passes testing.']);
  assert.deepEqual(plain(av._topicViewFor('proposal', { ...first, check_state: 'passing' }).body.thread.votes.note),
    ['It’s the project’s first version, so it goes live without a vote.']);
  // Once it is live it reads as any merged change, and a later change of
  // the bot's asks for its vote as before.
  assert.equal(av._topicViewFor('proposal', { ...first, status: 'merged', merged_at: '2026-10-13T00:00:00Z' }).body.thread.votes.figure, 'Voted in');
  assert.doesNotMatch(statusCard(av, first).html, /data-status-act="(?:approve|askChanges)"/, 'and its status card asks for no vote either');
  const laterItem = { ...first, first_version: false, votes_required: 1 };
  const later = render(av, laterItem);
  assert.equal(later.v.body.thread.votes.figure, 'Needs 1 more yes');
  // The vote is the status card's (10 Dec 2026), the one place to vote.
  assert.doesNotMatch(later.page, /dev-vote-btn/);
  assert.match(statusCard(av, laterItem).html, /data-status-act="approve"/);
});

// Flat 4B Chores, 5 Oct 2026: the first version (PR 3) was up for a vote
// when the bot built a fix on its branch (PR 8), and PR 8 merged with PR 3's
// commit in it. PR 3 is marked merged as included in PR 8
// (services/included-changes.js), and its page says where it went live: the
// eyebrow and the steps' headline name the change, the hero links to it, and
// nothing asks for a vote or offers to undo a merge it never had.
test('a change that went live inside another one says so and links to it', () => {
  const av = context();
  const included = {
    ...PR, status: 'merged', merged_at: '2026-10-05T12:00:00Z', mergeRequirements: undefined,
    merge_commit_sha: 'c'.repeat(40), included_in_session_id: 6288,
    included_in_pr_number: 8, included_in_pr_title: 'Fix mark as done in Jordan’s first version',
  };
  const { v, page, details } = render(av, included);
  assert.equal(v.body.hero.status, 'Live, included in #8');
  assert.equal(v.body.steps.headline, 'Live, included in #8');
  assert.match(details, /Live, included in #8/);
  assert.deepEqual(plain(v.body.includedIn), {
    heading: 'Went live as part of', state: 'merged', sessionId: 6288, label: '#8',
    title: 'Fix mark as done in Jordan’s first version', href: '#app/example/dev/changes/8/6288',
  });
  const box = page.slice(page.indexOf('data-topic-part="included-in"'));
  assert.ok(page.includes('aria-label="The change this one went live in"'));
  assert.match(box, /<h4 class="dev-topic-h">Went live as part of<\/h4>/);
  assert.match(box, /href="#app\/example\/dev\/changes\/8\/6288"[^>]*data-included-in="6288"/);
  assert.match(box, />#8<\/span><span[^>]*>Fix mark as done in Jordan’s first version<\/span>/);
  // No vote, and no claim of a rollout of its own.
  assert.doesNotMatch(page, /data-vote-choice|Waiting for approval|It’s live\./);
  assert.equal(av._topicHeroView('proposal', { ...included, deployment_kind: 'child', deployment_state: 'pending' }).status,
    'Going live, included in #8');
  // A change that merged on its own says nothing of the kind.
  const own = render(av, { ...included, included_in_session_id: null, included_in_pr_number: null, included_in_pr_title: null });
  assert.equal(own.v.body.hero.status, 'Live');
  assert.equal(own.v.body.includedIn, null);
  assert.ok(!own.page.includes('data-included-in'));
  // A carrying change without a pull request number is still named.
  assert.equal(av._topicHeroView('proposal', { ...included, included_in_pr_number: null }).status,
    'Live, included in another change');
});

// First-session run-through, 4 Oct 2026. An invited flatmate tapped "Ready
// to try" and read, top to bottom: "homeroom_bot · proposed 35m ago", a
// "Closes #1" tag, "Thank homeroom_bot", and then the first version's spec:
// its Design brief, with the accent as RGB triples, the kit's class names
// and "Exact words: ...". The summary it came from is the spec's
// user-facing half (homeroom-bot-live.js specUserFacing), credit line last.
const LEAD = 'Everyone in the flat sees this week’s chores and who is on each one.';
const BRIEF = [
  '### Design',
  '- Accent: sage green (light 95 118 83, dark 168 201 138).',
  '- Kit: btn-primary, btn-secondary, card, skeleton, state-empty, state-error.',
  '- Exact words: "This week", "Done".',
].join('\n');
const BOT_PR = {
  ...PR, id: 5101, user_id: 99, username: 'homeroom_bot', pr_number: 2,
  pr_title: 'Share the flat’s chores and who is on each',
  pr_summary_md: `${LEAD}\n\n${BRIEF}\n\nAsked for by @maya`,
  pr_body: `${LEAD}\n\n${BRIEF}\n\nAsked for by @maya\n\nCloses #1`,
  linked_issues: [1],
};
const KUDOS = { Kudos: { _ensureCache: () => ({}), renderButton: () => '' } };

test('a change Homeroom bot built: the plain lead first, its Design brief one tap down, and no developer chrome', () => {
  const av = context({ id: 42, username: 'Builder' }, KUDOS);
  av._ghIssues = [{ number: 1, title: 'First version of Flat 4B Chores' }];
  const { v, page, details } = render(av, BOT_PR);

  // The summary is the lead and the credit; the brief is folded under it, shut.
  const summary = page.slice(page.indexOf('data-request-words'), page.indexOf('data-topic-part="summary-more"'));
  assert.ok(summary.includes(LEAD) && summary.includes('Asked for by @maya'));
  assert.doesNotMatch(summary, /Design|sage green|btn-primary|Exact words/);
  assert.match(page, /<details class="dev-topic-details dev-topic-hero-more" data-topic-part="summary-more"><summary class="dev-topic-details-summary">How it’s built<\/summary><div class="dev-issue-body dev-topic-details-body">[\s\S]*### Design[\s\S]*btn-primary[\s\S]*<\/div><\/details>/);
  assert.ok(page.indexOf('data-request-words') < page.indexOf('data-topic-part="summary-more"'));
  assert.ok(page.indexOf('data-topic-part="summary-more"') < page.indexOf('data-change-gate="votes"'), 'right under the lead');
  assert.doesNotMatch(v.body.summaryMore.html, /Asked for by/, 'the credit is the change’s, not the brief’s');
  // The open flag is AppView's, so a repaint keeps it open.
  av._setSummaryMoreOpen(5101, true);
  assert.equal(av._topicViewFor('proposal', BOT_PR).body.summaryMore.open, true);
  av._setSummaryMoreOpen(5101, false);
  assert.equal(av._topicViewFor('proposal', BOT_PR).body.summaryMore.open, false);
  // The whole description is still in Details, as on every change.
  assert.match(details, /data-details-part="description"[\s\S]*btn-primary[\s\S]*Closes #1/);

  // The post names the bot as it is named everywhere else.
  assert.equal(v.body.hero.author, 'Homeroom bot');
  assert.equal(v.body.hero.verb, 'made');
  assert.equal(v.body.thread.author, 'Homeroom bot');
  assert.match(page, /<span class="messages-message-author">Homeroom bot<\/span>/);
  assert.doesNotMatch(page, /homeroom_bot/);

  // The request is named once, in words, under the summary: no "Closes #1" tag.
  assert.doesNotMatch(page, /data-issue-chip|Closes #/);
  assert.match(page, /<span class="dev-change-chips-lead">Built for<\/span><span class="dev-change-chips-first"><a [^>]*data-issue-ref="1"><b>#1<\/b><span>First version of Flat 4B Chores<\/span><\/a>/);

  // No kudos: they would thank the bot's account. Not on the post, not in ⋯.
  assert.equal(v.body.thread.thanks, false);
  assert.doesNotMatch(page, /data-kudos-host/);
  assert.ok(!av._cardMenuItems(v.card.rail.menuKey).some((a) => a.icon === 'kudos'));
  assert.ok(!av._proposalCardModel(BOT_PR, {}).actions.some((a) => a.kudos != null), 'nor on its board card');
  assert.ok(!av._proposalMenuItems(BOT_PR, { noNav: false }).some((a) => a.icon === 'kudos'), 'nor in the card’s ⋯');
  // Asking the bot for changes is the ⋯'s first row after Details.
  const menu = av._cardMenuItems(v.card.rail.menuKey);
  assert.ok(menu.some((a) => a.label === 'Ask for changes'));

  // A person's change keeps its thanks and its by-line.
  const { v: theirs, page: theirsPage } = render(av, PR);
  assert.match(theirsPage, /data-kudos-host="4090"/);
  assert.equal(theirs.body.hero.verb, 'proposed');
  assert.equal(theirs.body.summaryMore, null);
});

test('the lead is the stored summary’s own words: shown whole when there is nothing to fold, and never for a person’s change', () => {
  const av = context();
  const parts = (item) => plain(av._summaryParts(item));
  // A description the build wrote itself has no brief: shown whole.
  assert.deepEqual(parts({ ...BOT_PR, pr_summary_md: `${LEAD}\n\nAsked for by @maya` }),
    { lead: `${LEAD}\n\nAsked for by @maya`, more: '' });
  // A summary that opens with the brief has no lead to show: shown whole, as before.
  assert.deepEqual(parts({ ...BOT_PR, pr_summary_md: BRIEF }), { lead: BRIEF, more: '' });
  // A heading inside a code fence is not one.
  const fenced = `${LEAD}\n\n\`\`\`\n### Design\n\`\`\``;
  assert.deepEqual(parts({ ...BOT_PR, pr_summary_md: fenced }), { lead: fenced, more: '' });
  // The credit stays with the lead when a later update follows it.
  assert.deepEqual(parts({ ...BOT_PR, pr_summary_md: `${LEAD}\n\n${BRIEF}\n\nAsked for by @maya\n\n**Latest update:** Tidied the list.` }),
    { lead: `${LEAD}\n\nAsked for by @maya`, more: `${BRIEF}\n\n**Latest update:** Tidied the list.` });
  // Other subsections a person will see stay in the lead, up to the brief.
  assert.deepEqual(parts({ ...BOT_PR, pr_summary_md: `${LEAD}\n\n### Screens\nA row each.\n\n${BRIEF}` }),
    { lead: `${LEAD}\n\n### Screens\nA row each.`, more: BRIEF });
  // A person's (or their agent's) summary is theirs, headings and all.
  const mine = `${LEAD}\n\n${BRIEF}`;
  assert.deepEqual(parts({ ...PR, pr_summary_md: mine }), { lead: mine, more: '' });
  assert.equal(av._topicViewFor('proposal', { ...PR, pr_summary_md: mine }).body.summaryMore, null);
  // An underway session the bot is building reads the same way.
  const building = av._topicViewFor('session', { ...BOT_PR, status: 'active', shared_at: '2026-10-04T12:00:00Z' });
  assert.ok(building.body.summaryMore && /btn-primary/.test(building.body.summaryMore.html));
  assert.equal(building.body.hero.verb, 'started');
});

test('a stale summary stays, with the quiet line under it that says it was written for an earlier version', () => {
  const av = context();
  const { page } = render(av, { ...PR, pr_summary_stale: true });
  assert.match(page, /Previews wait for sign-in\./);
  assert.match(page, /<p class="dev-change-stale" role="note">Written for an earlier version of this change\.<\/p>/);
  assert.doesNotMatch(page, /No change summary has been added yet\./);
  assert.doesNotMatch(render(av, PR).page, /Written for an earlier version/);
});

test('a stale flag without any saved summary points to the current description', () => {
  const av = context();
  const { page } = render(av, { ...PR, pr_summary_md: null, pr_summary_stale: true });
  assert.match(page, /The current description is below\./);
  assert.doesNotMatch(page, /Written for an earlier version/);
  // "Below" is on the page: the description, folded under the line, in the
  // same markdown view the Details sheet reads.
  const fold = page.slice(page.indexOf('data-topic-part="description"'));
  assert.ok(page.includes('data-topic-part="description"'), 'the description is folded on the page');
  assert.ok(page.indexOf('The current description is below') < page.indexOf('data-topic-part="description"'), 'under the line that points at it');
  assert.match(fold, /<summary class="dev-topic-details-summary">Description<\/summary>/);
  assert.match(fold, /technical prose/);
  // A summary, or a plan, is read instead: no fold.
  assert.doesNotMatch(render(av, PR).page, /data-topic-part="description"/);
});

test('the vote and the preview are the status card’s; everything else is the sheet’s ⋯ (#4455; one place to vote, 10 Dec 2026)', () => {
  const av = context();
  const { v, page } = render(av, PR);
  const votes = page.slice(page.indexOf('data-change-gate="votes"'), page.indexOf('data-change-gate="testing"'));
  // Under the card look (thread-card.tsx) the two cards are put away in the
  // layer their steps open. 10 Dec 2026: the vote panel that held their
  // buttons under the summary is gone; the status card over the reply box
  // is the one place to vote, with Try it for the preview.
  assert.doesNotMatch(votes, /dev-vote-btn|dev-change-gate-act/, 'put away, the Votes card carries no button');
  assert.doesNotMatch(page, /dev-thread-foot|class="dev-vote-btn"|gc-vote-btn-preview/, 'no vote panel under the summary');
  const card = statusCard(av, PR);
  assert.deepEqual(card.ids, ['*approve', 'tryIt'], 'Approve first, then Try it: a person built this change');
  assert.match(card.html, /<span class="contents" data-status-act="approve" data-status-primary=""><button[^>]*class="dev-request-primary"[^>]*data-vote-face="yes"/);
  assert.doesNotMatch(card.html, /data-status-act="askChanges"/, 'a person\'s change has no Ask for changes: the bot cannot revise it');
  assert.match(card.html, /<button type="button" class="gc-vote-btn" data-act="swapToStagingForSession" data-status-act="tryIt">Try it<\/button>/);
  // #7681: on a change Homeroom bot built, Ask for changes opens the private
  // chat with the bot, the ⋯ row's own press, and casts no vote.
  const botBuilt = { ...PR, user_id: 77, username: 'homeroom_bot' };
  const botCard = statusCard(av, botBuilt);
  assert.deepEqual(botCard.ids, ['*approve', 'askChanges', 'tryIt'], 'Approve first, then Ask for changes, then Try it');
  assert.match(botCard.html, /<button type="button" class="gc-vote-btn" data-act="askBotForChanges" data-status-act="askChanges">Ask for changes<\/button>/);
  assert.doesNotMatch(botCard.html, /data-vote-face="no"/, 'no vote picker on the No side');
  const opened = [];
  const before = av.askBotForChanges;
  const savedWindow = global.window;
  av.askBotForChanges = (...args) => opened.push(args);
  global.window = { AppView: av };
  try { botCard.buttons.askChanges.run(); } finally {
    av.askBotForChanges = before;
    if (savedWindow === undefined) delete global.window; else global.window = savedWindow;
  }
  assert.deepEqual(opened, [[4090, 'Authenticate previews', 12]], 'the ⋯ row\'s own press, with the title it passes');
  // What the panel said of the vote is the card's detail line.
  assert.match(card.html, /<p class="dev-status-detail" data-status-detail="">[^<]*You haven’t voted[^<]*<\/p>/);
  // Its preview still being built: Try it is the disabled pill the panel drew
  // (the declared check "Imported proposal mid-build shows the Preview
  // building pill" selects on it).
  const building = statusCard(av, { ...PR, staging_url: null, staging_building: true, check_state: 'pending' });
  assert.ok(building.ids.includes('tryIt'), building.ids.join());
  assert.match(building.html, /<span class="contents" data-status-act="tryIt"><button type="button" class="gc-vote-btn gc-vote-btn-building gc-checks-running-badge" disabled=""[^>]*>[\s\S]*?Preview building…<\/button><\/span>/);
  assert.doesNotMatch(page, /gc-explore-chat-btn|>Share<|gc-card-actions/, 'no action band');
  const menu = av._cardMenuItems(v.card.rail.menuKey).map((a) => a.label);
  for (const row of ['Details', 'Explore in a coding agent', 'Share to…', 'View PR on GitHub']) {
    assert.ok(menu.includes(row), `${row} is a ⋯ row`);
  }
  assert.ok(!menu.includes('Edit requests'), 'a reader cannot edit its requests');
  const own = av._topicViewFor('proposal', { ...PR, user_id: 42 });
  assert.ok(av._cardMenuItems(own.card.rail.menuKey).some((a) => a.label === 'Edit requests'), 'its author can');
  assert.ok(menu.some((l) => /priority/.test(l)) && menu.some((l) => /Assign|assignee/.test(l)), 'and the tags');
  assert.ok(!menu.some((l) => /kudos/i.test(l)), 'the thanks is on the page');
});

test('the ⋯ menu carries Details as a row of its own, which opens the sheet', () => {
  const av = context();
  const { v, page, details } = render(av, PR);
  const menu = av._cardMenuItems(v.card.rail.menuKey);
  assert.equal(menu[0].label, 'Details');
  assert.equal(menu[0].icon, 'details');
  assert.ok(av.MENU_ICONS.includes('details'), 'the icon key resolves');
  assert.ok(!menu.some((a) => a.label === 'Open on GitHub'), 'B10b: GitHub is in Details');
  assert.ok(menu.some((a) => a.label === 'View PR on GitHub'), '#4455: and a ⋯ row, now the page has no PR link');
  // The sheet is body-mounted: the page itself renders none of it.
  assert.ok(!page.includes('technical prose'));
  assert.ok(!page.includes('dev-details-card'));
  assert.match(details, /<section class="dev-details-part" data-details-part="description"><h5 class="dev-details-sub">Description<\/h5><div class="dev-issue-body dev-topic-details-body">[\s\S]*technical prose/);
  const src = read('public/js/app-view.js');
  assert.match(src, /openTechnicalDetails\(id, part = null\) \{\n\s+window\.dispatchEvent\(new CustomEvent\('change-details-open', \{ detail: part \? \{ id: Number\(id\), part \} : Number\(id\) \}\)\);/);
  const tsx = read('frontend/src/features/dev-board/topic/topic-head.tsx');
  assert.match(tsx, /window\.addEventListener\('change-details-open', onOpen\)/);
  assert.match(tsx, /createPortal\(\n\s+<div className="dev-details-scrim" hidden=\{!open\}/, 'body-mounted: a frosted sheet would contain a fixed box; mounted while shut');
  assert.ok(tsx.includes('/(?:^|[?&])details=1(?:&|$)/'), '?details=1 opens it as the page loads');
  // A change with nothing written about it still has its steps there.
  const bare = av._topicViewFor('proposal', { ...PR, pr_body: null, pr_summary_md: null, spec_md: null });
  assert.equal(av._cardMenuItems(bare.card.rail.menuKey)[0].label, 'Details');
});

test('#4452: the Testing card is one bar, split by how long each part usually takes, with the time left', () => {
  const av = context();
  const testing = (over) => plain(av._changeTestingView({ ...PR, ...over }));
  // Passed: full and green, and what it took.
  const passed = testing({ checks_progress: { build: { step: 'done', steps: [{ key: 'image_build', ms: 180000 }] }, checksMs: 540000 } });
  assert.deepEqual([passed.name, passed.figure, passed.done, passed.segments], ['Tested', 'All checks passed', true, [{ weight: 1, pct: 100, state: 'done' }]]);
  assert.deepEqual(passed.note, ['Preview built in 3 min, checked in 9.']);
  // In flight: the build done, the checks a third of the way, about 6 minutes left.
  const live = testing({
    check_state: 'pending', check_phase: 'testing',
    checks_checked_at: new Date().toISOString(),
    checks_estimate: { buildMs: 180000, checksMs: 540000, runs: 12 },
    checks_progress: {
      ran: 284, expected: 840, unit: { ran: 6900, expected: 19240, done: false },
      build: { step: 'done', steps: [{ key: 'source_fetch', ms: 1 }, { key: 'image_build', ms: 1 }, { key: 'clone', ms: 1 }, { key: 'health', ms: 1 }, { key: 'prepare_checks', ms: 1 }] },
    },
  });
  assert.equal(live.figure, 'about 6 min left');
  // #4727: the bar follows the half that is behind (the declared checks,
  // 34%), not the average of the two halves (35%).
  assert.deepEqual(live.segments, [{ weight: 180000, pct: 100, state: 'done' }, { weight: 540000, pct: 34, state: 'moving' }]);
  assert.deepEqual(live.note, ['Preview built, checks a third done. Usually about 12 minutes here.']);
  // #4727: the unit suite done does not pull the bar ahead of the declared
  // checks still running — the bar reads the slower half, 74%, and the note
  // and the time left say the same.
  const unitDone = testing({
    check_state: 'pending', check_phase: 'testing',
    checks_checked_at: new Date().toISOString(),
    checks_estimate: { buildMs: 180000, checksMs: 540000, runs: 12 },
    checks_progress: {
      ran: 620, expected: 840, unit: { ran: 19240, expected: 19240, done: true },
      build: { step: 'done', steps: [{ key: 'source_fetch', ms: 1 }, { key: 'image_build', ms: 1 }, { key: 'clone', ms: 1 }, { key: 'health', ms: 1 }, { key: 'prepare_checks', ms: 1 }] },
    },
  });
  assert.deepEqual(unitDone.segments, [{ weight: 180000, pct: 100, state: 'done' }, { weight: 540000, pct: 74, state: 'moving' }]);
  assert.deepEqual(unitDone.note, ['Preview built, checks three quarters done. Usually about 12 minutes here.']);
  assert.equal(unitDone.figure, 'about 2 min left');
  // "Almost done" now starts at 85% of the checks part (#4727): 86% reads
  // almost, 84% still reads three quarters.
  const almost = testing({ check_state: 'pending', check_phase: 'testing', checks_progress: { ran: 86, expected: 100, build: { step: 'done' } } });
  assert.deepEqual(almost.note, ['Preview built, checks almost done.']);
  const threeQuarters = testing({ check_state: 'pending', check_phase: 'testing', checks_progress: { ran: 84, expected: 100, build: { step: 'done' } } });
  assert.deepEqual(threeQuarters.note, ['Preview built, checks three quarters done.']);
  // Still building: the build's step, and no checks yet.
  const building = testing({
    check_state: 'pending', check_phase: 'building', checks_checked_at: new Date().toISOString(),
    checks_estimate: { buildMs: 180000, checksMs: 540000 },
    checks_progress: { build: { step: 'clone', steps: [{ key: 'source_fetch', ms: 1 }, { key: 'image_build', ms: 1 }] } },
  });
  assert.equal(building.segments[1].pct, 0);
  assert.match(building.note[0], /^Building the preview, step 3 of 5\. Usually about 12 minutes here\.$/);
  // No estimate yet: where it is, and no promise of a time.
  assert.equal(testing({ check_state: 'pending', check_phase: 'testing', checks_progress: { ran: 1, expected: 4 } }).figure, 'Checking it');
  // A queued run says where it is in line.
  assert.match(testing({ check_state: 'pending', check_phase: 'queued', checks_progress: { queue: { ahead: 2 } } }).note[0], /\(2 ahead\)\.$/,
    'its place in line opens the note as a sentence (23 Nov 2026)');
  // #4502: the deferred status explains the actual admission reason; the
  // native disclosure can open with a pointer, touch, or keyboard.
  const deferred = { ...PR, check_state: 'pending', check_phase: 'deferred' };
  const deferredView = testing(deferred);
  assert.deepEqual(deferredView.note, ['Checks deferred']);
  assert.equal(deferredView.noteDetail, av._checksPhaseCopy('deferred').detail);
  assert.match(deferredView.noteDetail, /conflicts with main/);
  assert.match(deferredView.noteDetail, /run once it merges cleanly/);
  const deferredPage = render(av, deferred).page;
  assert.match(deferredPage, /<details[^>]*data-change-gate-explanation="">\s*<summary[^>]*title="[^"]*conflicts with main[^>]*>Checks deferred<\/summary>/);
  assert.match(deferredPage, /<p class="mt-2">The preview is up, but the tests were not run:/);
  assert.ok(!render(av, { ...PR, check_state: 'pending', check_phase: 'queued' }).page.includes('data-change-gate-explanation'));
  assert.ok(!render(av, PR).page.includes('data-change-gate-explanation'));
  // A failure says so in the same card, with the door to what failed.
  const failed = testing({ check_state: 'failing', test_results: [{ name: 'Home loads', status: 'fail' }] });
  assert.deepEqual([failed.figure, failed.tone, failed.details], ['Found a problem', 'bad', true]);
  assert.deepEqual(failed.note, ['One of this change’s checks failed on its preview.']);
  assert.equal(failed.authorNote, 'maya made this change and needs to fix this before it can go live.');
  assert.equal(testing({ check_state: 'skipped' }).figure, 'Not tested');
  assert.equal(testing({ check_state: 'error' }).figure, 'Couldn’t finish');
  assert.equal(testing({ check_state: null, staging_url: null }).figure, 'Not started');
  const { page } = render(av, PR);
  assert.match(page, /data-change-gate="testing" data-done="true" data-tone="done"/);
  const tsx = read('frontend/src/features/dev-board/topic/change-head.tsx');
  assert.ok(tsx.includes("openTechnicalDetails?.(id, 'checks')"), 'See what failed opens Details at the Checks part');
  assert.ok(read('frontend/src/features/dev-board/topic/topic-head.tsx').includes('querySelector(`[data-note="${part}"]`)'), 'and scrolls to that part');
});

// The app's own test suite, failed on one test, as a run stores it.
const UNIT_ROW = {
  index: -3, name: 'Repo unit suite (npm test) passes', path: 'package.json', status: 'fail',
  failureReason: 'tests/i18n.test.js (1): every message the server can send has a Spanish wording | # tests 26 | # pass 25 | # fail 1 | # cancelled 0',
  failureDetails: [{
    file: 'tests/i18n.test.js',
    test: 'every message the server can send has a Spanish wording',
    excerpt: "  duration_ms: 0.905959\n  location: '/tmp/tmp.p7vv/tests/i18n.test.js:133:1'\n  error: \"Spanish for: Pick a date, or choose I don't remember.\"\n  code: 'ERR_ASSERTION'",
  }],
};
const FAILED = {
  ...PR, check_state: 'failing', agent_session_id: 55,
  test_results: [{ name: 'Home loads', path: '/', status: 'pass' }, UNIT_ROW],
  mergeRequirements: { ...PR.mergeRequirements, gates: gates({ checks: { state: 'blocked' } }) },
};
const unescape = (html) => html.replace(/&#x27;/g, '\'').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

test('a failed run says what went wrong in plain words, and offers its author Fix it beside a quieter re-run', () => {
  // The change's author.
  const own = context({ id: 7, username: 'maya' });
  const card = plain(own._changeTestingView(FAILED));
  assert.deepEqual([card.figure, card.tone], ['Found a problem', 'bad']);
  assert.deepEqual(card.note, ['One of this change’s tests failed.']);
  // The unit suite opened no page: the card words the failure, but links nothing.
  assert.deepEqual(card.explain, {
    id: 4090, at: '2026-09-18T12:00:00Z',
    fallback: 'The test “every message the server can send has a Spanish wording” failed with: Spanish for: Pick a date, or choose I don\'t remember.',
    page: null,
  });
  // What Fix it opens: the author's thread with Homeroom bot about this
  // change, named by its id, its pull request and its title. The ready
  // message names the test that failed; a change made on Homeroom is not one
  // the bot can update from its thread, so the message is not written there.
  assert.deepEqual(card.fix, {
    changeId: 4090, prNumber: 12, title: 'Authenticate previews',
    failing: 'every message the server can send has a Spanish wording', inThread: false,
  });
  assert.equal(card.authorNote, null);
  assert.deepEqual(card.actions.map((a) => [a.key, a.cls]), [['recheck', 'gc-vote-btn']], 'the re-run is the quieter button');

  const { page, details } = render(own, FAILED);
  const testing = unescape(page.slice(page.indexOf('data-change-gate="testing"')));
  // Under the card look the Testing card is put away in the layer its step
  // opens, with the re-run and Preview. 17 Nov 2026: the card's foot said the
  // failure plainly and offered See what failed, then the one action that
  // moves it on, Fix it. 10 Dec 2026: the status card over the reply box is
  // the one place for them, and the foot under the summary is gone.
  assert.doesNotMatch(page, /dev-thread-foot/);
  const status = statusCard(own, FAILED);
  assert.equal(status.view.key, 'waitingFix');
  assert.equal(status.ids[0], '*fix', 'Fix it is its main button');
  assert.ok(status.ids.includes('seeFailed'));
  assert.ok(!status.ids.includes('rerun'), 'with Fix it, the re-run waits in the layer See what failed opens');
  assert.match(status.html, /<span class="contents" data-status-act="fix" data-status-primary=""><button type="button" class="dev-request-primary" data-change-fix-checks="4090">Fix it<\/button><\/span>/);
  // 11 Dec 2026 (PR 7721's page): it says what happened and what to press,
  // in one voice; what failed is the layer's, so the line under it keeps the
  // vote's facts and never says the figure or the failure again.
  assert.equal(status.parts.failure, 'tests');
  assert.match(unescape(status.html), /<b class="dev-status-state">Tests failed<\/b><\/p><p class="dev-status-sentence">Its tests failed, so it can't merge yet\. Press Fix it to ask Homeroom bot to fix them\.<\/p><p class="dev-status-detail" data-status-detail="">1 yes · 4 waiting · You haven’t voted<\/p>/);
  assert.doesNotMatch(unescape(status.html), /Found a problem|One of this change’s tests failed|Waiting for a fix|Its tests are running/);
  assert.doesNotMatch(status.html, /castRecheck/);
  assert.doesNotMatch(testing.slice(0, testing.indexOf('dev-change-gate-why')), /castRecheck/);
  assert.match(testing, /<p class="dev-change-gate-why" data-change-gate-why="own-words">One of this change’s tests failed\. The test “every message the server can send has a Spanish wording” failed with: Spanish for: Pick a date, or choose I don't remember\.<\/p>/);
  assert.doesNotMatch(testing, /dev-change-gate-fix/, 'the card offers them itself only once its layer is open');
  assert.match(testing, /<p class="dev-change-gate-note">Fix it opens your chat with Homeroom bot about this change, where you can ask it to fix what failed\. <button type="button" class="dev-change-gate-link">See what failed<\/button><\/p>/);

  // Details › Checks: the app's own tests by what they are, the test that
  // failed with its message and place, the output once, behind its fold.
  const text = unescape(details);
  const row = text.slice(text.indexOf('data-check-unit=""'), text.indexOf('</li>', text.indexOf('dev-ledger-unit-output')));
  assert.match(row, /<span class="dev-ledger-unit-name" title="Repo unit suite \(npm test\) passes">The app’s own tests<\/span><span class="dev-ledger-unit-cmd font-mono">npm test<\/span><span class="dev-ledger-unit-count">1 of 26 failed<\/span>/);
  assert.match(row, /<div class="dev-ledger-unit-k">The test that failed<\/div><ul class="dev-ledger-unit-tests"><li><span class="dev-ledger-unit-test">every message the server can send has a Spanish wording<\/span><span class="dev-ledger-unit-said">Failed with: Spanish for: Pick a date, or choose I don't remember\.<\/span><span class="dev-ledger-unit-where font-mono">tests\/i18n\.test\.js, line 133<\/span><\/li><\/ul>/);
  assert.match(row, /<details class="dev-ledger-why dev-ledger-unit-output"><summary class="dev-ledger-check-line"><span class="dev-ledger-check-open">Show the test output<\/span><\/summary>/);
  assert.equal(text.split('ERR_ASSERTION').length - 1, 1, 'the test output is drawn once');
  assert.ok(!text.includes('on package.json') && !text.includes('# tests 26'), 'no platform plumbing in the row');
  // Fix it leads the step's buttons; the re-run beside it is the quieter one.
  assert.match(text, /<span class="dev-ledger-ops"><button type="button" class="gc-vote-btn gc-vote-btn-accent" data-change-fix-checks="4090">Fix it<\/button><button class="gc-vote-btn" title="[^"]*" data-act="castRecheck">Re-run checks<\/button>/);
  // "What went wrong" opens with the failure's own words, and shows
  // Homeroom's reading only once it has replaced them.
  assert.match(text, /<div class="dev-ledger-explain" data-checks-explained="">\s*<div class="dev-ledger-unit-k">What went wrong<\/div>\s*<p class="dev-ledger-explain-text">The test “every message the server can send has a Spanish wording” failed with: Spanish for: Pick a date, or choose I don't remember\.<\/p>\s*<\/div>/);
  assert.ok(!text.includes('dev-ledger-explain-source'), 'no reading of the output yet');
});

// Fix it in the thread: a change its author made in their own coding tool,
// which Homeroom bot may update when they ask in its thread (#6537 takeover).
test('Fix it on a change made in a coding tool writes a ready message to Homeroom bot in the page\'s reply box', () => {
  const own = context({ id: 7, username: 'maya' });
  const item = { ...FAILED, external_agent: 'claude-code' };
  const card = plain(own._changeTestingView(item));
  assert.deepEqual(card.fix, {
    changeId: 4090, prNumber: 12, title: 'Authenticate previews',
    failing: 'every message the server can send has a Spanish wording', inThread: true,
  });
  // A declared check that failed is named by its own name.
  assert.equal(own._changeTestingView({ ...item, test_results: [{ name: 'Home loads', path: '/', status: 'fail' }] }).fix.failing, 'Home loads');
  const { page } = render(own, item);
  const testing = unescape(page.slice(page.indexOf('data-change-gate="testing"')));
  assert.match(testing, new RegExp(`<p class="dev-change-gate-note">${message('project:topic.change.gate.fixNoteThread').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} <button type="button" class="dev-change-gate-link">See what failed</button></p>`));
  // The same Fix it button the declared checks select on, the status card's
  // main one now (10 Dec 2026).
  assert.match(statusCard(own, item).html, /<span class="contents" data-status-act="fix" data-status-primary=""><button type="button" class="dev-request-primary" data-change-fix-checks="4090">Fix it<\/button><\/span>/);

  const { fixMessage, withFixMessage } = loadTsx('frontend/src/features/dev-board/topic/failed-checks.ts');
  const t = (id, values = {}) => message(id).replace(/\{\{(\w+)\}\}/g, (_, k) => String(values[k]));
  assert.equal(fixMessage(card.fix, t), '@homeroom_bot please fix what failed in PR 12: every message the server can send has a Spanish wording.');
  assert.equal(fixMessage({ ...card.fix, failing: null }, t), '@homeroom_bot please fix the failing checks in PR 12.');
  assert.equal(fixMessage({ ...card.fix, prNumber: null, failing: null }, t), '@homeroom_bot please fix the failing checks in this change.');
  // Words already typed stay, with the message after them, once.
  const ask = fixMessage(card.fix, t);
  assert.equal(withFixMessage('', ask), ask);
  assert.equal(withFixMessage('  ', ask), ask);
  assert.equal(withFixMessage('Hi', ask), `Hi\n${ask}`);
  assert.equal(withFixMessage(`Hi\n${ask}`, ask), `Hi\n${ask}`);
});

// #6491: a failed check opens on the error that failed it, and everything it
// collected besides sits behind one closed fold. The app's own tests lead
// with the first failing test, folding the rest.
test('#6491: a failed check leads with its error and folds the rest of the output', () => {
  const own = context({ id: 7, username: 'maya' });
  const NOISY = {
    ...FAILED,
    test_results: [{
      name: 'The settings page shows the Save button', path: '/settings', status: 'fail',
      failureReason: 'Expected .settings-save to be visible, but it was not found',
      consoleErrors: [
        { kind: 'console', message: 'TypeError: Cannot read properties of undefined', source: 'app.js:412' },
        { kind: 'console', message: 'Failed to load resource: 404', source: '/api/settings' },
      ],
    }, {
      ...UNIT_ROW,
      failureDetails: [
        { file: 'tests/settings.test.js', test: 'saving settings keeps the chosen theme', excerpt: "  location: 'tests/settings.test.js:42:1'\n  error: \"expected 'dark' to equal 'light'\"" },
        { file: 'tests/settings.test.js', test: 'the Save button is disabled until something changes', excerpt: "  location: 'tests/settings.test.js:77:1'\n  error: 'expected true to be false'" },
        { file: 'tests/list.test.js', test: 'the settings list renders every option', excerpt: "  location: 'tests/list.test.js:19:1'\n  error: 'expected 4 items, got 3'" },
      ],
    }],
  };
  const { details } = render(own, NOISY);
  const text = unescape(details);

  // The declared check: the reason and its page lead; the console messages
  // and the test printouts sit behind one closed "Show the full output".
  const full = message('project:topic.check.showFullOutput');
  const reasonAt = text.indexOf('Expected .settings-save to be visible, but it was not found');
  const foldAt = text.indexOf('dev-ledger-why-full');
  assert.ok(reasonAt >= 0, 'the reason is in the body');
  assert.ok(foldAt > reasonAt, 'the fold comes after the reason');
  assert.match(text, new RegExp(`<details class="dev-ledger-why dev-ledger-why-full"><summary class="dev-ledger-check-line"><span class="dev-ledger-check-open">${full}</span></summary><div class="dev-ledger-why-body"><ul class="dev-ledger-why-errors">`));
  assert.ok(text.indexOf('TypeError: Cannot read properties of undefined') > foldAt, 'console errors are inside the fold');
  assert.ok(!/<details class="dev-ledger-why dev-ledger-why-full" open/.test(text), 'the full output starts closed');

  // The app's own tests: the first failing test only, the other two folded.
  const row = text.slice(text.indexOf('data-check-unit=""'), text.indexOf('</li>', text.indexOf('dev-ledger-unit-output')));
  assert.match(row, new RegExp(`<div class="dev-ledger-unit-k">${message('project:topic.check.unit.testsThatFailed', { count: 3 })}</div><ul class="dev-ledger-unit-tests"><li><span class="dev-ledger-unit-test">saving settings keeps the chosen theme</span>`));
  assert.ok(!row.slice(0, row.indexOf('dev-ledger-unit-more')).includes('the Save button is disabled until something changes'), 'only the first test is shown before the fold');
  const more = message('project:topic.check.unit.showMore', { count: 2 });
  assert.match(row, new RegExp(`<details class="dev-ledger-why dev-ledger-unit-more"><summary class="dev-ledger-check-line"><span class="dev-ledger-check-open">${more}</span></summary><ul class="dev-ledger-unit-tests">`));
  assert.ok(row.includes('the Save button is disabled until something changes'), 'the other failing tests are still there');
  assert.ok(row.includes('the settings list renders every option'), 'and the last one too');
});

test('a unit suite that stopped before any test ran says what it reported', () => {
  const own = context({ id: 7, username: 'maya' });
  const EARLY = {
    ...FAILED,
    test_results: [{
      index: -3, name: 'Repo unit suite (npm test) passes', path: 'package.json', status: 'fail',
      failureReason: 'The unit suite stopped before any test ran: npm install exited with code 1 | # tests 0',
      failureDetails: [],
    }],
  };
  const said = '“Repo unit suite (npm test) passes” reported: The unit suite stopped before any test ran: npm install exited with code 1';
  // The Testing card's second sentence, where the row has no per-test excerpt.
  const card = plain(own._changeTestingView(EARLY));
  assert.equal(card.explain.fallback, said);
  const { page, details } = render(own, EARLY);
  assert.ok(unescape(page).includes(`<p class="dev-change-gate-why" data-change-gate-why="own-words">One of this change’s tests failed. ${said}</p>`));
  // And the Checks step's "What went wrong" pane, which used to stay blank.
  const text = unescape(details);
  assert.match(text, /<div class="dev-ledger-explain" data-checks-explained="">/);
  assert.ok(text.includes(`<p class="dev-ledger-explain-text">${said}</p>`));
});

// #6234: a change Homeroom bot built, whose checks it is fixing itself: the
// card says so where "Its author needs to fix this" was, reads "Fixing",
// carries the state, and its re-run is there but disabled.
test('#6234: the card of a change the bot is fixing says so, and its re-run is disabled', () => {
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const botChange = (bot_fix) => ({ ...FAILED, user_id: 77, username: 'homeroom_bot', agent_session_id: null, bot_fix });
  // An admin, who could press Re-run checks.
  const admin = context({ id: 42, username: 'ada', canAdminWrite: true });
  const card = plain(admin._changeTestingView(botChange({ state: 'fixing', since, reason: null })));
  assert.deepEqual([card.figure, card.tone, card.botFix], ['Fixing', 'muted', 'fixing']);
  const page = unescape(render(admin, botChange({ state: 'fixing', since, reason: null })).page);
  const testing = page.slice(page.indexOf('data-change-gate="testing"'));
  assert.match(testing, /^data-change-gate="testing" data-done="false" data-tone="muted" data-change-bot-fix="fixing"/);
  assert.match(testing, /<span class="dev-change-gate-figure" title="Fixing">Fixing<\/span>/);
  // The re-run, disabled with its reason, is the status card's (10 Dec 2026).
  const fixingCard = statusCard(admin, botChange({ state: 'fixing', since, reason: null }));
  assert.match(fixingCard.html, /<span class="contents" data-status-act="rerun"><button class="gc-vote-btn" disabled="" title="Homeroom bot is fixing this\. Re-running now would restart its fix\.">Re-run checks<\/button><\/span>/);
  assert.match(testing, /<p class="dev-change-gate-note">Homeroom bot is fixing this, started 10 min ago\. Re-running the checks now would restart its fix\. <button type="button" class="dev-change-gate-link">See what failed<\/button><\/p>/);
  assert.doesNotMatch(testing, /Its author needs to fix this/);
  // Given up: who takes it from here, on the red card, with a live re-run.
  const handed = unescape(render(admin, botChange({ state: 'handed_off', since: null, reason: null })).page);
  const handedCard = handed.slice(handed.indexOf('data-change-gate="testing"'));
  assert.match(handedCard, /^data-change-gate="testing" data-done="false" data-tone="bad" data-change-bot-fix="handed_off"/);
  assert.match(handedCard, /<p class="dev-change-gate-note">Homeroom bot couldn’t fix this on its own\. The person who asked for it, or any member of this project, can take it from here\. <button/);
  assert.match(statusCard(admin, botChange({ state: 'handed_off', since: null, reason: null })).html, /<span class="contents" data-status-act="rerun"><button class="gc-vote-btn" title="[^"]*" data-act="castRecheck">Re-run checks<\/button><\/span>/);
  // A member, who could not: the same line without the re-run's sentence, and no button.
  const member = unescape(render(context(), botChange({ state: 'fixing', since, reason: null })).page);
  const memberCard = member.slice(member.indexOf('data-change-gate="testing"'));
  assert.match(memberCard, /<p class="dev-change-gate-note">Homeroom bot is fixing this, started 10 min ago\. <button type="button" class="dev-change-gate-link">See what failed<\/button><\/p>/);
  assert.doesNotMatch(memberCard, /Re-run checks/);
  assert.doesNotMatch(statusCard(context(), botChange({ state: 'fixing', since, reason: null })).html, /Re-run checks|data-status-act="rerun"/);
  // A person's failed change, and the bot's with nothing recorded: as before.
  assert.doesNotMatch(unescape(render(admin, FAILED).page), /data-change-bot-fix/);
  assert.doesNotMatch(unescape(render(admin, botChange(null)).page), /data-change-bot-fix/);
});

test('a failed run, read by anybody else: the same words, who has to fix it, and no buttons', () => {
  const av = context();
  const card = plain(av._changeTestingView(FAILED));
  assert.equal(card.fix, null);
  assert.deepEqual(card.actions, []);
  assert.equal(card.authorNote, 'maya made this change and needs to fix this before it can go live.');
  const testing = unescape(render(av, FAILED).page);
  assert.match(testing, /data-change-gate-why="own-words">One of this change’s tests failed\. The test “every message/);
  assert.match(testing, /<p class="dev-change-gate-note">maya made this change and needs to fix this before it can go live\. <button type="button" class="dev-change-gate-link">See what failed<\/button><\/p>/);
  assert.ok(!testing.includes('data-change-fix-checks') && !testing.includes('dev-change-gate-fix'));
  // Its author, on a change no longer open to work: no Fix it.
  const own = context({ id: 7, username: 'maya' });
  assert.equal(own._changeTestingView({ ...FAILED, status: 'merged' }).fix, null);
});

test('a declared check that failed is named with what it reported; several are counted', () => {
  const av = context();
  const one = plain(av._changeTestingView({ ...PR, check_state: 'failing', test_results: [{ name: 'Home loads', path: '/', status: 'fail', failureReason: 'Expected #home to exist' }] }));
  assert.deepEqual(one.note, ['One of this change’s checks failed on its preview.']);
  assert.equal(one.explain.fallback, '“Home loads” reported: Expected #home to exist');
  const quiet = plain(av._changeTestingView({ ...PR, check_state: 'failing', test_results: [{ name: 'Home loads', status: 'fail' }] }));
  assert.equal(quiet.explain.fallback, 'The check that failed is “Home loads”.');
  const two = plain(av._changeTestingView({ ...PR, check_state: 'failing', test_results: [
    { name: 'Home loads', status: 'fail' }, { name: 'Vote opens', status: 'fail' }, { name: 'Advisory', status: 'fail', advisory: true },
  ] }));
  assert.deepEqual(two.note, ['2 of this change’s checks failed on its preview.'], 'blocking failures are counted');
  // The suite failed on three tests: counted from its tally.
  const three = plain(av._changeTestingView({ ...FAILED, test_results: [{ ...UNIT_ROW, failureReason: 'tests/a.test.js (3): x | # tests 40 | # pass 37 | # fail 3' }] }));
  assert.deepEqual(three.note, ['3 of this change’s tests failed.']);
});

test('a failed page check opens the page it checked on the change’s preview', () => {
  const av = context();
  const path = '/?demo=1#app/x';
  const item = {
    ...PR, check_state: 'failing',
    test_results: [
      { name: 'Home loads', path: '/', status: 'pass' },
      {
        name: 'A merge stuck behind a red release says what blocked it', path, status: 'fail',
        failureReason: 'Expected text "is blocked at “Audit all three lockfiles”" was not found on the page; the page text was: "Release blocked"',
      },
    ],
  };
  const card = plain(av._changeTestingView(item));
  assert.deepEqual(card.note, ['One of this change’s checks failed on its preview.']);
  assert.deepEqual(card.explain.page, { path, stagingUrl: 'https://preview.example' });
  const page = unescape(render(av, item).page);
  const testing = page.slice(page.indexOf('data-change-gate="testing"'));
  assert.match(testing, /data-change-gate-why="own-words">One of this change’s checks failed on its preview\./);
  assert.match(testing, /<button type="button" class="dev-change-gate-link" data-change-gate-page="">Open the page it checked<\/button><\/p>/);

  // Nothing to reopen: the unit suite opened no page, and a change whose
  // preview is gone links nothing either.
  assert.equal(plain(av._changeTestingView(FAILED)).explain.page, null);
  assert.equal(plain(av._changeTestingView({ ...item, staging_url: null })).explain.page, null);
  assert.ok(!render(av, { ...item, staging_url: null }).page.includes('data-change-gate-page'));

  // The link opens the preview the way the Preview button does.
  const tsx = read('frontend/src/features/dev-board/topic/change-head.tsx');
  assert.match(tsx, /ensureStaging\?\.\(id, page\.stagingUrl, \{ path: page\.path \}, \{\}\)/);
});

test('a failing test’s line and message are read off its excerpt', () => {
  const av = context();
  assert.deepEqual(plain(av._excerptFacts("  location: '/tmp/x/tests/a.test.js:12:3'\n  error: 'it''s off'", 'tests/a.test.js')), { line: 12, said: 'it\'s off' });
  assert.deepEqual(plain(av._excerptFacts('  error: |-\n    expected 2\n    got 3\n  code: x', null)), { line: null, said: 'expected 2 got 3' });
  assert.deepEqual(plain(av._excerptFacts('  error: "a \\"quoted\\" word"', null)), { line: null, said: 'a "quoted" word' });
  assert.deepEqual(plain(av._excerptFacts("  location: '/elsewhere/b.js:9:1'", 'tests/a.test.js')), { line: null, said: null }, 'another file\'s line is not this test\'s');
  assert.deepEqual(plain(av._unitSuiteTally(UNIT_ROW.failureReason)), { failed: 1, total: 26 });
  assert.equal(av._unitSuiteTally('tests/a.test.js (1): x'), null);
  assert.equal(av._isUnitSuiteRow(UNIT_ROW), true);
  assert.equal(av._isUnitSuiteRow({ name: 'Home loads', path: '/' }), false);
});

test('Fix it from the page opens the author\'s thread with Homeroom bot about the change', () => {
  const src = read('frontend/src/features/dev-board/topic/failed-checks.ts');
  // In the thread when the bot can update the change from there, else (and
  // as "Ask privately instead") the private thread.
  assert.match(src, /export function askFixPrivately\(fix: FixChecksView\): void \{\s*\(window as any\)\.AppView\?\.askBotForChanges\?\.\(fix\.changeId, fix\.title \?\? null, fix\.prNumber\);\s*\}/);
  assert.match(src, /export function askFix\(fix: FixChecksView\): void \{\s*if \(fix\.inThread && fixInThread\(fix\)\) return;\s*askFixPrivately\(fix\);\s*\}/);
  assert.match(src, /fetch\(`\/api\/sessions\/\$\{ex\.id\}\/checks-explanation\?lang=\$\{encodeURIComponent\(language\)\}\$\{demoQS\(\)\}`/);
  assert.match(read('public/js/app-view.js'), /\n  async askBotForChanges\(|\n  askBotForChanges\(/, 'the opener the button calls exists');
  const head = read('frontend/src/features/dev-board/topic/change-head.tsx');
  assert.match(head, /const explanation = useChecksExplanation\(g\.explain\);/);
  assert.match(head, /onClick=\{\(\) => askFix\(fix\)\}/);
});

test('the steps sheet is the strip expanded: its headline and count, one short step per gate in the gate’s order', () => {
  const av = context();
  const { v, html } = render(av, PR);
  const s = plain(v.body.steps);
  assert.equal(s.headline, 'Waiting for your approval');
  assert.equal(s.detail, null, 'no detail on the page: the current step says it');
  assert.equal(s.simple, true);
  assert.deepEqual([s.done, s.total], [3, 5]);
  assert.deepEqual(s.rows.map((r) => [r.gate, r.key, r.state, r.label]), [
    ['approvals', 'votes', 'waiting', 'Votes'],
    ['integration', 'mergeability', 'done', 'No conflicts with main'],
    ['checks', 'checks', 'done', 'Checks'],
    ['main_healthy', 'main_healthy', 'done', 'Main is healthy'],
    ['github', 'github', 'pending', 'Merge'],
  ]);
  // #6550: a finished merge step now says what was measured, and how old it is.
  assert.match(s.rows[1].line, /^No conflicts · measured .+/);
  assert.deepEqual([s.rows[0].line, s.rows[2].line, s.rows[3].line, s.rows[4].line],
    [null, 'All 1 passed', null, null]);
  // No actor column, no ledger sentence, no bar or pill inside the vote step.
  for (const r of s.rows) {
    assert.equal(r.actor, undefined, `${r.gate} names nobody`);
    assert.equal(r.row, undefined, `${r.gate} carries no ledger row`);
    assert.equal(r.vote, undefined, `${r.gate} carries no tally`);
  }
  assert.equal(s.rows[0].votes, 'Loading votes…', 'the Votes step names who voted, once the roster answers');
  assert.equal(s.rows[0].help, true);
  assert.match(html, /<div class="dev-steps-head"><span class="dev-steps-headline">Waiting for your approval<\/span><span class="dev-steps-count">3\/5<\/span><\/div>/);
  assert.match(html, /<li class="dev-step dev-step-waiting" data-note="votes" data-req-gate="approvals" data-req-state="waiting"><span class="dev-step-mark dev-step-mark-waiting" aria-hidden="true">!<\/span><span class="dev-step-main"><span class="dev-step-label">Votes<\/span><span class="dev-ledger-review-line"><span class="dev-ledger-roster dev-step-line">Loading votes…<\/span><span class="dev-ledger-help voting-help-hint"><button type="button" class="voting-help-btn un-touch-target" data-voting-help=""/);
  assert.doesNotMatch(html, /dev-step-actor|dev-step-vote-bar|dev-step-vote-tally|dev-ledger-text/, 'none of the old step furniture');
  // Checks opens onto its run; a finished run starts closed.
  assert.match(html, /<li class="dev-step dev-step-done" data-note="checks" data-req-gate="checks" data-req-state="done"><span class="dev-step-mark dev-step-mark-done" aria-hidden="true">✓<\/span><button type="button" class="dev-step-main dev-step-toggle" aria-expanded="false" aria-controls="dev-step-run-checks"><span class="dev-step-label">Checks<\/span><span class="dev-step-line">All 1 passed<\/span>/);
  assert.match(html, /<li class="dev-step dev-step-pending" data-note="github" data-req-gate="github" data-req-state="pending"><span class="dev-step-mark dev-step-mark-pending" aria-hidden="true">·<\/span><span class="dev-step-main"><span class="dev-step-label">Merge<\/span><\/span><\/li>/);
});

test('the card’s strip and the page say one fact in the same words', () => {
  const av = context();
  const item = { ...PR, integration: { blockReasons: ['integrating'] }, integration_conflict_paths: ['a.js'],
    mergeRequirements: { gates: gates({ approvals: { state: 'done' }, integration: { state: 'active', detail: { note: 'conflicts with main in 1 file; the platform will resolve it' } }, checks: { state: 'pending' } }), evaluated: true, provisional: false } };
  const spec = av.requirementsSpec(item);
  const integration = spec.gates.find((g) => g.key === 'integration');
  // The live lane wins over the recording's older wording, and the collapsed
  // line's detail IS the current step's line.
  assert.equal(integration.note, 'Resolving a conflict in 1 file');
  assert.equal(spec.detail, 'Resolving a conflict in 1 file');
  const { v } = render(av, item);
  assert.equal(plain(v.body.steps).rows.find((r) => r.gate === 'integration').line, 'Resolving a conflict in 1 file');
  // Checks behind an unfinished sync wait, rather than describing a run the
  // sync is about to throw away.
  assert.equal(spec.gates.find((g) => g.key === 'checks').note, 'Runs after the sync');
});

test('a step the recording did not reach takes what the columns already know', () => {
  const av = context();
  // The recording stopped at the vote; the head has since measured clean and
  // its checks are running.
  const item = { ...PR, check_state: 'pending', check_phase: 'testing', integration_merges_clean: true, integration_behind_by: 0,
    integration: { mergesClean: true, behindBy: 0, measuredAt: '2026-09-18T12:00:00Z' },
    mergeRequirements: { gates: gates({ integration: { state: 'pending', detail: null }, checks: { state: 'pending' } }), evaluated: true, provisional: false } };
  const spec = av.requirementsSpec(item);
  const state = (k) => spec.gates.find((g) => g.key === k).state;
  assert.equal(state('integration'), 'done');
  assert.equal(state('checks'), 'active', 'a live run is not "not reached"');
  assert.equal(spec.headline, 'Waiting for your approval', 'the current step is still the vote');
});

// #3234: the threshold counts active members live, so it can move while the
// vote is open. The vote step says so beside the counts when it has; a row
// whose number has not moved, or that predates the stamp, says nothing.
test('the vote step notes the threshold it opened with only when that has moved', () => {
  const av = context();
  const note = (item) => plain(render(av, item).v.body.steps).rows[0].was;
  assert.equal(note({ ...PR, votes_required_at_promote: 2 }), null, 'same number: nothing');
  assert.equal(note({ ...PR, votes_required_at_promote: null }), null, 'older proposal: nothing');
  assert.equal(note({ ...PR, votes_required_at_promote: 1 }), 'Needs 2, was 1 when voting opened');
  assert.equal(note({ ...PR, votes_required_at_promote: 1, approvals_required: 2 }), null,
    '"at least N" is a fixed count');
  const { html } = render(av, { ...PR, votes_required_at_promote: 1 });
  assert.match(html, /<span class="dev-step-line dev-step-vote-was">Needs 2, was 1 when voting opened<\/span>/);
  assert.doesNotMatch(render(av, PR).html, /dev-step-vote-was/);
});

test('a failing check opens its step onto the run, with each failure’s door; the merge step says the conflict in one line', () => {
  const av = context();
  const item = {
    ...PR, check_state: 'failing',
    test_results: [{ name: 'Home loads', path: '/', status: 'fail', failureReason: 'Expected app, received login' }],
    freshness: { mergeability: 'conflict', behindBy: 8, mergeabilityFiles: ['a.js', 'b.js'], checkedAt: '2026-09-18T12:00:00Z' },
    mergeRequirements: { gates: gates({ checks: { state: 'blocked', detail: { note: 'some checks are failing' } }, integration: { state: 'active', detail: { note: 'resolving a conflict with main (2 files)' } } }), evaluated: true, provisional: false },
  };
  const { v, html } = render(av, item);
  const s = plain(v.body.steps);
  assert.equal(s.headline, 'Waiting for your approval', 'the strip names the first outstanding step: the vote comes before the sync');
  const sync = s.rows.find((r) => r.gate === 'integration');
  assert.equal(sync.key, 'mergeability', 'the ledger row’s key is the data-note, so the declared checks still find it');
  assert.equal(sync.state, 'active');
  assert.match(sync.line, /^Conflict in 2 files · queued to fix · measured .+/, 'the conflict says when it was measured');
  assert.match(html, /data-note="mergeability" data-req-gate="integration" data-req-state="active"><span class="dev-step-mark dev-step-mark-active" aria-hidden="true"><span class="dc-status-icon dc-status-spinner-arc"/);
  assert.doesNotMatch(html, /Main has moved 8 commits ahead/, 'no sentence restating the sync');
  const checks = s.rows.find((r) => r.gate === 'checks');
  assert.equal(checks.state, 'blocked');
  assert.equal(checks.line, '1 of 1 failed');
  assert.equal(checks.run.open, true, 'a failed run opens by itself');
  assert.match(html, /data-note="checks" data-req-gate="checks" data-req-state="blocked">[\s\S]*?aria-expanded="true"[\s\S]*?<div class="dev-step-run" id="dev-step-run-checks">[\s\S]*?<span class="dev-step-run-v is-bad">0 passed · 1 failed<\/span>[\s\S]*?<ul class="dev-ledger-fails"><li class="dev-ledger-check dev-ledger-check-why"><details class="dev-ledger-why"><summary class="dev-ledger-check-line">/);
  assert.match(html, /Expected app, received login/);
});

test('a run in progress opens its step by itself: the build as its steps, then the checks and the unit suite as bars', () => {
  const av = context();
  const item = {
    ...PR, check_state: 'pending', check_phase: 'testing', check_trigger: 'commit-push', test_results: [],
    checks_progress: {
      ran: 212, passed: 210, failed: 2, expected: 412,
      unit: { phase: 'running', ran: 840, passed: 840, failed: 0, expected: 1284 },
      build: { step: 'done', totalMs: 160000, steps: [
        { key: 'source_fetch', ms: 4000 }, { key: 'image_build', ms: 112000 }, { key: 'clone', ms: 31000 },
        { key: 'health', ms: 13000 }, { key: 'prepare_checks', ms: 2000 }] },
    },
    mergeRequirements: { gates: gates({ checks: { state: 'active', detail: { note: 'still running' } } }), evaluated: true, provisional: false },
  };
  const { v, html } = render(av, item);
  const checks = plain(v.body.steps).rows.find((r) => r.gate === 'checks');
  assert.equal(checks.line, 'Running · 212 of 412');
  assert.equal(checks.run.live, true);
  assert.equal(checks.run.open, true);
  assert.match(html, /aria-expanded="true" aria-controls="dev-step-run-checks"/);
  assert.match(html, /<div class="dev-step-run-row dev-ledger-progress-build" data-build-step="done"><span class="dev-step-run-k">Build<\/span><span class="dev-ledger-build-bar" aria-hidden="true" data-build-progress="5\/5">(<span class="dev-ledger-build-seg is-done" data-step="[a-z_]+"><\/span>){5}<\/span><span class="dev-step-run-v">Built in 2m 40s<\/span><\/div>/);
  assert.match(html, /<span class="dev-step-run-k">App checks<\/span><span class="dev-step-run-track" aria-hidden="true"><i class="is-pass" style="width:50\.9[0-9]*%"><\/i><i class="is-fail" style="left:50\.9[0-9]*%;width:0\.4[0-9]*%"><\/i><\/span><span class="dev-step-run-v is-bad">212 \/ 412 · 2 failed<\/span>/);
  assert.match(html, /<span class="dev-step-run-k">Unit tests<\/span><span class="dev-step-run-track" aria-hidden="true">[\s\S]*?<span class="dev-step-run-v">840 \/ ~1,284<\/span>/);
  assert.match(html, /<p class="dev-step-run-note">Running the automated tests… Triggered by a new commit on this proposal\.<\/p>/);
  // A finished run starts closed, and a run behind an unfinished sync has
  // nothing to open.
  assert.equal(plain(render(av, PR).v.body.steps).rows.find((r) => r.gate === 'checks').run.open, false);
  const moot = { ...PR, mergeRequirements: { gates: gates({ integration: { state: 'active' }, checks: { state: 'pending' } }), evaluated: true, provisional: false } };
  assert.equal(plain(render(av, moot).v.body.steps).rows.find((r) => r.gate === 'checks').run, null);
});

test('a unit suite copied from an earlier pass of the commit says so on its row, with that run and its age', () => {
  const av = context();
  const passedAt = new Date(Date.now() - 25 * 60 * 1000).toISOString();
  const item = {
    ...PR, check_state: 'pending', check_phase: 'testing', check_trigger: 'boot-reconcile', test_results: [],
    checks_progress: {
      ran: 312, passed: 312, failed: 0, expected: 840,
      unit: { phase: 'done', ran: 23402, passed: 23380, failed: 0, skipped: 22, expected: 23402, done: true, exitOk: true,
        reused: { runId: '5e1f0c2a-9311-4a7b-8c3d-000000009311', sessionId: 9311, passedAt } },
    },
    mergeRequirements: { gates: gates({ checks: { state: 'active', detail: { note: 'still running' } } }), evaluated: true, provisional: false },
  };
  const { html } = render(av, item);
  assert.match(html, /<div class="dev-step-run-row" data-unit-phase="done" data-unit-reused="5e1f0c2a-9311-4a7b-8c3d-000000009311"><span class="dev-step-run-k">Unit tests<\/span>[\s\S]*?<span class="dev-step-run-v">Reused: 23,380 passed 25m ago \(run 5e1f0c2a\)<\/span>/);
  // A suite this run ran itself reads as before.
  const ran = render(av, { ...item, checks_progress: { ...item.checks_progress, unit: { ...item.checks_progress.unit, reused: undefined } } }).html;
  assert.match(ran, /<span class="dev-step-run-v">23,380 passed<\/span>/);
  assert.doesNotMatch(ran, /data-unit-reused|Reused:/);
  // The checks note's sentence says it too.
  const view = av._unitSuiteProgressView(item.checks_progress.unit);
  assert.equal(view.sentence, 'The repo unit suite (npm test) did not run again: this commit passed it 25m ago in run 5e1f0c2a, with 23380 tests, on the same image and setup, and that pass is reused.');
});

test('a run that overlapped a platform update says it will run again, and opens onto its reason', () => {
  const av = context();
  const reason = 'Checks ran while Homeroom was updating, so they will run again.';
  const item = {
    ...PR, check_state: 'error', check_error_detail: reason, test_results: [],
    mergeRequirements: { gates: gates({ checks: { state: 'active', detail: { note: 'they ran while Homeroom was updating and will run again' } } }), evaluated: true, provisional: false },
  };
  const { v, html } = render(av, item);
  const checks = plain(v.body.steps).rows.find((r) => r.gate === 'checks');
  assert.equal(checks.state, 'active');
  assert.equal(checks.line, 'Will run again', 'nothing is running yet, so the line does not say Running');
  assert.equal(checks.run.live, false);
  assert.equal(checks.run.open, true, 'the reason is read without a tap');
  assert.equal(checks.run.note, reason);
  assert.match(html, /aria-expanded="true" aria-controls="dev-step-run-checks"/);
  assert.match(html, /<p class="dev-step-run-note">Checks ran while Homeroom was updating, so they will run again\.<\/p>/);
  assert.equal(checks.actions.length, 0, 'no re-run button: the run goes again on its own');
  // The page's Testing card says the same, still moving (#4455).
  assert.deepEqual([v.body.thread.testing.figure, v.body.thread.testing.note[0]], ['Running again soon', 'Testing will run again by itself.']);
  // Any other error, which blocks on the author, still reads as broken.
  const broke = { ...PR, check_state: 'error', check_error_detail: 'The test run broke.', test_results: [] };
  if (!av._checksWillRetry(broke)) assert.equal(av._changeTestingView(broke).figure, 'Couldn’t finish');
});

// #2588 retired the tail this test used to end on. The sheet's rows are the
// merge gates and the states of the change — a failed preview, console
// errors — and nothing else: the provenance notes that used to draw after
// them said where the change came from, which the hero line above the card
// says, and inside an x/y progress indicator that read as a step nobody
// could ever clear. The hero's own words are asserted here unchanged.
test('nothing draws after the gates: a failed preview is the Checks step’s, with its retry, and no provenance note', () => {
  const av = context();
  const item = { ...PR, source: 'imported', imported_pr_author: 'octo', staging_url: null, staging_error: 'container never came up', check_state: 'error',
    mergeRequirements: { gates: gates({ checks: { state: 'blocked', detail: { note: 'the staging preview could not start' } } }), evaluated: true, provisional: false } };
  const { v } = render(av, item);
  const s = plain(v.body.steps);
  assert.deepEqual(s.rows.map((r) => r.gate), ['approvals', 'integration', 'checks', 'main_healthy', 'github'], 'one step per gate, nothing else');
  const checks = s.rows.find((r) => r.gate === 'checks');
  assert.equal(checks.line, 'Couldn’t run');
  assert.equal(checks.run.note, 'The preview did not start: container never came up');
  assert.ok(checks.actions.some((a) => a.label === 'Retry preview'), 'the retry rides on the step');
  assert.equal(v.body.hero.verb, 'imported');
  assert.equal(v.body.hero.provenance, 'imported from GitHub (octo)');
});

// 11 Dec 2026 (PR 7721's page): a change whose preview never built read
// "Checking" with a red cross, "Its tests are running", and the server's own
// error under it. Its Testing card tells the failures apart, and the page
// words the change from it (card-model.ts failedChecks;
// tests/failed-checks-words.test.js holds the models).
test('a preview that never started reads "Preview didn\'t start" everywhere, with the server\'s error only in the layer', () => {
  const { withWords } = require('./lib/work-words');
  const error = 'Database provisioner login does not match its required privileges';
  const av = context();
  const item = {
    ...PR, staging_url: null, staging_error: error, check_state: 'error', check_error_detail: error,
    work: withWords({ stage: 'checking', line: { code: 'checks_failing' } }),
  };
  const view = av._topicViewFor('proposal', item).body.thread;
  assert.equal(view.testing.failure, 'preview', 'the Testing card says which failure it is');
  assert.equal(view.pill.label, 'Checking', 'the row\'s own word, which the page says in the failure\'s');
  const { headPill } = loadTsx('frontend/src/features/dev-board/topic/change-head.tsx');
  assert.equal(headPill(view).label, 'Preview didn\'t start');

  const status = statusCard(av, item);
  const html = unescape(status.html).replace(/&#x27;/g, "'");
  assert.equal(status.view.icon, 'failed');
  assert.match(html, /<b class="dev-status-state">Preview didn't start<\/b><\/p><p class="dev-status-sentence">Its tests couldn't run, so it can't merge yet\. Retry the preview to run them\.<\/p><p class="dev-status-detail" data-status-detail="">1 yes · 4 waiting · You haven’t voted<\/p>/);
  assert.ok(!html.includes(error), 'the server\'s error is the layer\'s');
  assert.doesNotMatch(html, /Checking|Its tests are running|The preview didn’t start/, 'said once, in the failure\'s words');
  assert.deepEqual(status.ids, ['approve', 'rerun', 'seeFailed'], 'Vote, Retry preview and See what failed');
  assert.match(html, /data-act="swapToStagingForSession"[^>]*>Retry preview</);
  // The layer See what failed opens still says what the server said.
  assert.deepEqual(plain(view.testing.note), [error]);

  // The other failures, as the Testing card tells them apart.
  assert.equal(av._changeTestingView({ ...PR, check_state: 'error', check_error_detail: 'the run broke' }).failure, 'run');
  assert.equal(av._changeTestingView({ ...PR, check_state: 'failing', test_results: [{ name: 'Home loads', path: '/', status: 'fail' }] }).failure, 'tests');
  assert.equal(av._changeTestingView(PR).failure, undefined, 'passed: nothing failed');
});

test('buttons only for whoever can clear the step: Sync with main is the author’s, and only when the sync is theirs', () => {
  const mine = { ...PR, user_id: 42 };
  const stuck = (integration) => ({ ...mine, mergeRequirements: { gates: gates({ approvals: { state: 'done' }, integration }), evaluated: true, provisional: false } });
  const syncOf = (av, item) => plain(render(av, item).v.body.steps).rows.find((r) => r.gate === 'integration').actions.map((a) => a.label);
  const av = context();
  assert.deepEqual(syncOf(av, stuck({ state: 'blocked', actor: 'author', detail: { note: 'conflicts with main and the platform could not resolve it' } })), ['Sync with main']);
  assert.deepEqual(syncOf(av, stuck({ state: 'active', actor: 'auto', detail: { note: 'resolving a conflict with main' } })), [],
    'not while the platform is resolving it');
  assert.deepEqual(syncOf(av, stuck({ state: 'done' })), [], 'not on a finished step');
  assert.deepEqual(syncOf(context({ id: 9, username: 'jo' }), stuck({ state: 'blocked', actor: 'author' })), [], 'not for somebody else');
});

test('before review the page is the same shape: not up for a vote yet, and the steps it will take', () => {
  const av = context();
  const mine = { ...PR, user_id: 42, status: 'active', pr_number: null, pr_url: null, mergeRequirements: undefined, shared_at: null, spec_md: '# Spec' };
  const { v, html, page } = render(av, mine, 'session');
  assert.equal(v.body.hero.kind, 'Change');
  assert.equal(v.body.hero.ref, null);
  assert.equal(v.body.hero.status, 'Not shared yet');
  assert.equal(v.body.hero.verb, 'started');
  assert.equal(v.body.thread.number, null, 'no pull request yet: "Change"');
  assert.equal(v.body.thread.votes.figure, 'Not up for a vote yet');
  // The draft's own step, then the gates it will meet once it is up for a
  // vote, drawn the way a proposal's are: one short line each.
  const s = plain(v.body.steps);
  assert.equal(s.simple, true);
  assert.equal(s.headline, 'Waiting on you');
  assert.deepEqual([s.done, s.total], [2, 5]);
  assert.deepEqual(s.rows.map((r) => [r.key, r.state, r.label, r.line]), [
    ['review', 'waiting', 'Submitted for review', 'Ready'],
    ['votes', 'pending', 'Votes', null],
    ['mergeability', 'done', 'No conflicts with main', null],
    ['checks', 'done', 'Checks', 'All 1 passed'],
    ['github', 'pending', 'Merge', null],
  ]);
  assert.doesNotMatch(html, /Where it stands|dev-ledger-text/);
  // The one Submit for review is the status card's (10 Dec 2026: the vote
  // panel that held it is gone); the step does not repeat it.
  assert.equal((html.match(/>Submit for review</g) || []).length, 0);
  const draftCard = statusCard(av, mine, 'session');
  assert.ok(draftCard.ids.includes('propose'));
  assert.equal((draftCard.html.match(/>Submit for review</g) || []).length, 1);
  assert.match(draftCard.html, /<span class="contents" data-status-act="propose"><button class="gc-vote-btn"[^>]*data-act="runChangeAction">Submit for review<\/button><\/span>/);
  // The spec stands in for the technical half, behind the ⋯ row.
  const menu = av._cardMenuItems(v.card.rail.menuKey).map((a) => a.label);
  assert.ok(menu.includes('Details'));
});

test('a draft’s steps: who is waiting, what the checks are doing, and Sync with main only for the owner of a conflicting draft', () => {
  const draft = { ...PR, user_id: 42, status: 'active', pr_number: null, pr_url: null, mergeRequirements: undefined, shared_at: '2026-09-12T12:00:00Z' };
  const steps = (av, item) => plain(render(av, item, 'session').v.body.steps);
  const row = (s, gate) => s.rows.find((r) => r.gate === gate);
  const owner = context();
  const other = context({ id: 9, username: 'jo' });
  // Somebody else reads whose turn it is, not the author's readiness note.
  const theirs = steps(other, draft);
  assert.equal(theirs.headline, 'Waiting on the author');
  assert.equal(row(theirs, 'review').line, 'Not submitted yet');
  // A run in progress opens Checks by itself; nothing else spins.
  const running = steps(owner, { ...draft, check_state: 'pending', check_phase: 'testing', test_results: [] });
  assert.equal(row(running, 'checks').state, 'active');
  assert.equal(row(running, 'checks').run.open, true);
  assert.equal(row(running, 'review').line, 'Ready · checks are still running');
  // A conflict: the checks wait for the sync, and the owner may sync now.
  const conflicted = { ...draft, check_state: 'pending', check_phase: 'deferred', test_results: [],
    freshness: { mergeability: 'conflict', behindBy: 5, mergeabilityFiles: ['a.js', 'b.js'], checkedAt: '2026-09-18T12:00:00Z' } };
  const c = steps(owner, conflicted);
  assert.deepEqual([row(c, 'integration').state, row(c, 'integration').line], ['pending', 'Conflict in 2 files']);
  assert.deepEqual(row(c, 'integration').actions.map((a) => a.label), ['Sync with main']);
  assert.deepEqual([row(c, 'checks').state, row(c, 'checks').line], ['pending', 'Runs after the sync']);
  assert.deepEqual(row(steps(other, conflicted), 'integration').actions, [], 'nobody else gets the button');
  assert.deepEqual(row(steps(owner, draft), 'integration').actions, [], 'a clean draft needs none');
  // Nothing pushed yet says so, and the checks have not run.
  const empty = steps(owner, { ...draft, staging_url: null, check_state: null, test_results: [], freshness: null });
  assert.equal(row(empty, 'review').line, 'Nothing committed yet');
  assert.equal(row(empty, 'checks').line, 'Not run yet');
  // A failed run is the Checks step's, with its door and its re-run; no
  // separate row trails after the steps.
  const failing = steps(owner, { ...draft, check_state: 'failing',
    test_results: [{ name: 'Home loads', path: '/', status: 'fail', failureReason: 'Expected app, received login' }] });
  assert.equal(row(failing, 'checks').state, 'blocked');
  assert.equal(row(failing, 'checks').run.open, true);
  assert.ok(row(failing, 'checks').actions.some((a) => /re-run/i.test(a.label)));
  assert.equal(row(failing, 'review').line, 'Ready · checks must pass before it merges');
  assert.deepEqual(failing.rows.map((r) => r.gate), ['review', 'approvals', 'integration', 'checks', 'github']);
});

test('the picture: verified shots are the viewer specs use, a run under way is a line inside the card, a failed one says why', () => {
  const av = context();
  const claim = { id: 's1', claim: 'The preview waits for sign-in', viewports: ['desktop'], steps: ['Open a preview'] };
  const building = render(av, { ...PR, shots: { state: 'exploring', claims: [claim], artifacts: [] } }).page;
  assert.match(building, /<section class="dev-change-shots dev-change-shots-plain" data-change-shots="exploring" aria-label="Before and after"><div class="dev-change-card-name">Before and after<\/div><p class="dev-change-shots-line"><span class="dc-status-spinner-arc" aria-hidden="true"><\/span><span>Taking the screenshots\. They show up here when they are ready\.<\/span><\/p>/);
  assert.ok(!building.includes('data-shots="1"'), 'no panel for a run still going');
  const failed = render(av, { ...PR, shots: { state: 'failed', failureReason: 'The dialog never opened.', claims: [claim], artifacts: [] } }).page;
  assert.match(failed, /data-change-shots="failed"[\s\S]*<span>Couldn’t take the screenshots\. The dialog never opened\.<\/span>/);
  assert.ok(!failed.includes('dc-status-spinner-arc'));
  // Interrupted by a restart, with an automatic retry coming: under way.
  const retrying = render(av, { ...PR, shots: {
    state: 'failed', failureCode: 'shots_run_interrupted', automaticRetryPending: true,
    failureReason: 'Homeroom restarted.', claims: [claim], artifacts: [],
  } }).page;
  assert.match(retrying, /<span class="dc-status-spinner-arc" aria-hidden="true"><\/span><span>Taking the screenshots\./);
  // Verified: the side-by-side viewer, its title in the switch's row; the
  // steps and the screen size are Shot details' (Details), not the card's.
  const url = (side) => `/api/apps/example/proposals/4090/shots/${side.repeat(32)}`;
  const shots = { state: 'verified', claims: [claim], baseSha: 'a'.repeat(40), headSha: 'b'.repeat(40),
    artifacts: [{ storyId: 's1', viewport: 'desktop', side: 'base', variant: 'context', url: url('a') },
      { storyId: 's1', viewport: 'desktop', side: 'head', variant: 'context', url: url('b') }] };
  const verified = render(av, { ...PR, shots }).page;
  // The one before & after viewer (review-flow/shots-viewer.tsx), the Needs
  // you page's slider, read as one picture (thread-card.test.js); the steps
  // and the screen size are Shot details' (Details), not the card's.
  assert.match(verified, /<section class="dev-change-shots dev-thread-picture shots-one" data-change-shots="verified" data-thread-picture="" data-thread-compare="0" data-shots="1" data-shots-state="verified" aria-label="Before and after">/);
  assert.match(verified, /<li class="shots-change" data-shots-n="1" data-shots-change="s1">[\s\S]*The preview waits for sign-in/);
  assert.doesNotMatch(verified, /shots-viewer|popover|shots-view-meta|Open a preview|Taken on the exact|Screenshots ready|Screenshot details|Take the screenshots again/);
  // The viewer reads the shots themselves, as every surface does.
  assert.deepEqual(plain(av._changeShotsView('proposal', { ...PR, shots }).source), { shots, sessionId: 4090 });
  const { ShotDetails } = loadTsx('frontend/src/features/review-flow/shots-panel.tsx');
  const shot = renderToHtml(createElement(ShotDetails, { source: { shots, sessionId: 4090 } }));
  assert.match(shot, /<strong>The preview waits for sign-in<\/strong>[\s\S]*Desktop · seen as a member[\s\S]*Open a preview/);
  assert.match(shot, /Taken on the exact before and after builds of this change/);
  const menu = (item) => { const v = av._topicViewFor('proposal', item); return av._cardMenuItems(v.card.rail.menuKey).map((a) => a.label); };
  assert.ok(menu({ ...PR, shots }).includes('Screenshot details'));
  assert.ok(!menu({ ...PR, user_id: 42, shots: { ...shots, state: 'exploring' } }).includes('Take the screenshots again'), 'not while a run is going');
  assert.ok(menu({ ...PR, user_id: 42, shots }).includes('Take the screenshots again'), 'the author can take them again');
  assert.ok(!menu({ ...PR, shots }).includes('Take the screenshots again'), 'somebody else cannot');
});

test('the capture tiles are checked on a live proposal page, against the staging captures they are seeded with (#4269)', () => {
  // #3976 retired the three checks that read the tiles (the routes past the
  // first behind a disclosure, the phone outline, the empty tile) with the
  // classic chat's Changes-ready card on 990412. The tiles still render for
  // everyone on a proposal's page, in the hero, so ONE check reads all three
  // there, on the promoted staging proposal whose captures cover each state:
  // 900001 on staging-demo-app (migrate.js seedStagingDemoAppCard, then
  // seedStagingVisuals).
  const migrate = read('src/db/migrate.js');
  assert.match(migrate, /\(900001, 'Staging demo app', 'staging-demo-app', 'running', 'public', 900001\)/);
  assert.match(migrate, /\(900001, 900001, 900001, 'staging-demo\/promoted-pr', 900001,\s+'Staging demo PR[^']*', 'promoted', NOW\(\)\)/);
  assert.ok(migrate.indexOf('await seedStagingDemoAppCard(pool);') < migrate.indexOf('await seedStagingVisuals(pool);'),
    'the captures are written after the proposal they hang off');
  const start = migrate.indexOf('async function seedStagingVisuals(pool)');
  const seed = migrate.slice(start, migrate.indexOf('\n}\n', start));
  assert.match(seed, /const DEMO_SESSION_ID = 900001;/);
  const deep = /const SELF_APP_DEEP_PATH = '([^']+)'/.exec(seed)[1];
  // The rows as /promoted aggregates them, shaped by the route's own helper.
  const agg = {};
  for (const [, ch, rest] of seed.matchAll(/\{ id: '(\w)'\.repeat\(32\), ([^}]*)\}/g)) {
    const field = (name) => {
      const m = new RegExp(`${name}: (?:'([^']*)'|(\\w+))`).exec(rest);
      return m ? (m[1] ?? m[2]) : undefined;
    };
    const p = field('path');
    agg[`${field('kind')}_${field('idx')}_${field('media')}`] = {
      id: ch.repeat(32), path: p === 'SELF_APP_DEEP_PATH' ? deep : p,
      viewport: field('viewport') || null, commit: null, fellBack: field('fellBack') === 'true',
    };
  }
  const shaped = require('../src/services/visuals').shapeAgg(agg, null);
  const groups = shaped.captures;
  assert.ok(groups.length > 1, 'more than one route, so the rest sit behind the disclosure');
  assert.ok(groups.slice(1).some((g) => g.viewport === 'mobile'), 'a phone capture past the first route');
  assert.ok(groups.some((g) => !g.before && g.after), 'a route with no production version');

  const av = context();
  const { html } = render(av, { ...PR, id: 900001, shots: null, visuals: shaped });
  const card = html.indexOf('data-change-shots="legacy"');
  const scope = html.indexOf('<div class="dev-change-shots-tiles usn-visuals-body" data-visuals-scope="1">');
  assert.ok(card >= 0 && scope > card, 'the tiles are in the Before and after card');
  const more = html.indexOf(`<details class="usn-visual-more"><summary class="usn-visual-more-summary">All ${groups.length} screens</summary>`, scope);
  assert.ok(more > scope, 'the routes past the first sit behind "All N screens"');
  assert.match(html.slice(more), /class="usn-visual-media usn-visual-phone"/, 'the phone capture is drawn in its outline');
  assert.match(html.slice(scope), /class="usn-visual-empty" aria-hidden="true"/, 'the missing side is an empty tile');

  const DAPP = JSON.parse(read('dapp.json'));
  // 11 Dec 2026: at the column's own document (`panel=1`), the page a
  // change's address opens in All workshop threads' column.
  const check = DAPP.tests.find((t) => t.path === '/?panel=1#app/staging-demo-app/dev/proposals/900001');
  assert.ok(check, 'the proposal page is a declared check');
  assert.equal(check.expectSelector,
    '#dev-topic-thread [data-change-shots="legacy"] [data-visuals-scope]:has(.usn-visual-more .usn-visual-phone):has(.usn-visual-empty)'
    + ' .usn-visual-more > .usn-visual-more-summary');
  assert.equal(check.expectText, `All ${groups.length} screens`, 'the count the seeded captures make');
  assert.ok(!DAPP.tests.some((t) => /#dc-pr-card[^"]*\.usn-visual/.test(t.expectSelector || '')),
    'nothing reads them on the classic card any more');
});

test('an issue page keeps the card and the sections under it', () => {
  const av = context();
  const issue = { number: 1993, title: 'Wait for authentication before opening previews', body: 'The preview opens on the login page.', state: 'open', user: { login: 'maya' }, created_at: '2026-09-11T12:00:00Z' };
  const { v, html } = render(av, issue, 'issue');
  assert.equal(v.body.hero, undefined);
  assert.equal(v.body.steps, undefined);
  assert.match(html, /class="dev-topic-sheet dev-topic-card" data-topic-sheet="card"/);
  assert.ok(!html.includes('dev-topic-hero'));
  assert.ok(!html.includes('data-change-root'));
});

test('the band is the card’s alone now; the change page draws none (#4455)', () => {
  const card = read('frontend/src/features/dev-board/card/dev-card.tsx');
  // `actionEnd` went with the unfolded board card, the only caller that filled it.
  assert.match(card, /export function ActionBand\(\{ actions, menuKey, preview, lead, dense \}/);
  assert.match(card, /<ActionBand\n\s+actions=\{bandActions\}\n\s+menuKey=\{m\.rail\.menuKey \|\| ''\}\n\s+preview=\{m\.actionPreview \|\| m\.rail\.preview \|\| null\}\n\s+dense=\{dense\}\n\s+\/>/, 'DevCard draws its band through it');
  const tsx = read('frontend/src/features/dev-board/topic/topic-head.tsx') + read('frontend/src/features/dev-board/topic/change-head.tsx');
  assert.doesNotMatch(tsx, /<ActionBand|ChangeHero|dev-topic-hero-actions/);
});



test('no bare whitespace expression, no em dash in copy, no computed Tailwind class', () => {
  const tsx = read('frontend/src/features/dev-board/topic/topic-head.tsx');
  assert.doesNotMatch(tsx, /\{' '\}/);
  // Every utility the steps panel wears is the strip's own complete literal.
  assert.match(tsx, /className="dev-steps rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800\/50"/);
  assert.match(tsx, /className="dev-steps-list border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900"/);
});

// ── #2601/#2558: "planned" is two different things ───────────────────────
//
// `recordIntent` writes 'planned' onto a proposal the moment it declares a
// claim, and only a scheduled run moves it on. So the same state covers a
// run minted seconds ago and one nothing ever picked up — and every surface
// spun on both. Five minutes of an untouched 'planned' is the product
// owner's line between them.
const IDLE = 5 * 60 * 1000;
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const CLAIM = { claim: 'The preview waits for sign-in', viewports: ['desktop'], steps: ['Open a preview'] };

test('a fresh planned run is in progress, and says so in the words the state uses', () => {
  const av = context();
  const evidence = { state: 'planned', updatedAt: ago(30 * 1000), claims: [CLAIM], artifacts: [] };
  assert.equal(av._shotsNotStarted(evidence), false);
  const v = av._shotsView(evidence);
  assert.equal(v.label, 'Before & after queued');
  assert.equal(v.notStarted, false);
  assert.match(v.sentence, /^Before & after: getting ready to take the screenshots\. Homeroom shows each declared change before and after, on this exact proposal build\.$/);
  // It is still a run under way, so the card keeps its quiet spinner line.
  const { page } = render(av, { ...PR, shots: evidence });
  assert.match(page, /data-change-shots="planned"[^]*<span class="dc-status-spinner-arc" aria-hidden="true"><\/span><span>Taking the screenshots\. They show up here when they are ready\.<\/span>/);
});

test('a failed run quotes its reason as written and promises no shots', () => {
  const av = context();
  const v = av._shotsView({
    state: 'failed', failureCode: 'shots_capture_incomplete',
    failureReason: 'API returned 500 on the members list.', claims: [CLAIM], artifacts: [],
  });
  assert.equal(v.sentence, 'Couldn\u2019t take the screenshots. API returned 500 on the members list.');
  assert.ok(!/Homeroom shows each declared change/.test(v.sentence));
});

test('a planned run untouched past five minutes has not started: no spinner, the reason, and the retry', () => {
  const av = context();
  const evidence = {
    state: 'planned',
    updatedAt: ago(IDLE + 60 * 1000),
    notStartedReason: 'Before & after shots are not being taken on this deployment.',
    claims: [CLAIM],
    artifacts: [],
  };
  assert.equal(av._shotsNotStarted(evidence), true);
  const v = av._shotsView(evidence);
  assert.equal(v.label, 'Before & after not started');
  assert.equal(v.notStarted, true);
  assert.match(v.sentence, /not being taken on this deployment\. None have been taken for this commit yet\.$/);
  assert.ok(!/Homeroom shows each declared change/.test(v.sentence),
    'a run that never started is not promising shots are being taken');

  const { page } = render(av, { ...PR, user_id: 42, shots: evidence });
  assert.ok(!page.includes('dc-status-spinner-arc'), 'nothing spins on a run that is not moving');
  assert.ok(!page.includes('Taking the screenshots'));
  // The card says it has not started, and why; the retry is the ⋯'s.
  assert.match(page, /data-change-shots="planned"/);
  assert.match(page, /Before &amp; after not started\. Before &amp; after shots are not being taken on this deployment\./);
  const v2 = av._topicViewFor('proposal', { ...PR, user_id: 42, shots: evidence });
  assert.ok(av._cardMenuItems(v2.card.rail.menuKey).some((a) => a.label === 'Take the screenshots again'));
  assert.doesNotMatch(page, /Visual change preview|Retry visual/);
});

test('with no reason recorded the not-started state still stands on its own', () => {
  const av = context();
  const evidence = { state: 'planned', updatedAt: ago(IDLE + 1000), claims: [CLAIM], artifacts: [] };
  const v = av._shotsView(evidence);
  assert.equal(v.label, 'Before & after not started');
  assert.match(v.sentence, /nothing has picked this preview up yet/i);
});

test('an unknown or missing timestamp reads as still starting, never as stuck', () => {
  const av = context();
  for (const updatedAt of [undefined, null, '', 'not a date']) {
    assert.equal(av._shotsNotStarted({ state: 'planned', updatedAt }), false,
      `a ${JSON.stringify(updatedAt)} timestamp must not be read as an idle run`);
  }
  // And the threshold itself is the five minutes that was asked for.
  assert.equal(av.SHOTS_IDLE_MS, 5 * 60 * 1000);
  assert.equal(av._shotsNotStarted({ state: 'planned', updatedAt: ago(IDLE - 30 * 1000) }), false);
  // Only 'planned' is ever read this way: the other pending states are
  // written by a run that is demonstrably executing.
  for (const state of ['provisioning', 'exploring', 'replaying', 'reviewing', 'failed', 'verified']) {
    assert.equal(av._shotsNotStarted({ state, updatedAt: ago(IDLE * 10) }), false, state);
  }
});

test('the card tag follows the same split, and only the moving one spins', () => {
  const av = context();
  const reasons = (evidence) => av.blockReasons({ ...PR, shots: evidence })
    .find((r) => r.key === 'shots');

  const moving = reasons({ state: 'planned', updatedAt: ago(10 * 1000), required: true });
  assert.equal(moving.label, 'Taking before & after screenshots');
  assert.equal(moving.running, true);

  const stuck = reasons({
    state: 'planned', updatedAt: ago(IDLE + 1000), required: true,
    notStartedReason: 'No staging preview was built for this commit.',
  });
  assert.equal(stuck.label, 'Before & after not started');
  assert.equal(stuck.running, false, 'the neutral in-flight tone is what read as "any moment now"');
  assert.equal(stuck.detail, 'No staging preview was built for this commit.');

  const failed = reasons({ state: 'failed', updatedAt: ago(IDLE * 2), required: true, failureReason: 'The dialog never opened.' });
  assert.equal(failed.label, 'Couldn\u2019t take the screenshots');
  assert.equal(failed.running, false);
  assert.equal(failed.detail, 'The dialog never opened.');
  // Interrupted by a restart, with an automatic retry coming: under way.
  const retrying = reasons({
    state: 'failed', updatedAt: ago(10 * 1000), required: true, failureCode: 'shots_run_interrupted',
    automaticRetryPending: true, failureReason: 'Homeroom restarted. You can take them again.',
  });
  assert.equal(retrying.label, 'Trying the screenshots again');
  assert.equal(retrying.running, true);
  assert.match(retrying.detail, /starts them again on its own in a moment/);
  const exploring = reasons({ state: 'exploring', updatedAt: ago(IDLE * 2), required: true });
  assert.equal(exploring.label, 'Taking before & after screenshots');
  assert.equal(exploring.running, true);
  // A set that is neither moving nor failed (a newer commit made it stale)
  // still owes the proposal its shots.
  const stale = reasons({ state: 'stale', updatedAt: ago(IDLE * 2), required: true });
  assert.equal(stale.label, 'Before & after needed');
  assert.equal(stale.running, false);
  assert.equal(stale.detail, 'This proposal has no before & after screenshots for its current commit yet.');
  // Shots that are ready, waived or not needed owe nothing.
  for (const state of ['verified', 'overridden', 'not_required']) {
    assert.equal(reasons({ state, required: true }), undefined, state);
  }
});

test('every state reads in the before & after words', () => {
  const av = context();
  const copy = (evidence) => av._shotsStateCopy(evidence);
  const at = copy({ state: 'planned', updatedAt: ago(10 * 1000) });
  assert.equal(at.planned[0], 'Before & after queued');
  assert.equal(at.provisioning[0], 'Building before and after');
  assert.equal(at.exploring[0], 'Taking the screenshots');
  assert.equal(at.reviewing[0], 'Saving the screenshots');
  assert.equal(at.failed[0], 'Couldn\u2019t take the screenshots');
  assert.equal(at.stale[0], 'Screenshots are out of date');
  assert.equal(at.cancelled[0], 'Screenshots cancelled');
  assert.equal(at.not_required[0], 'No before & after needed');
  assert.equal(at.overridden[0], 'Screenshots waived');
  assert.equal(copy({ state: 'failed', failureCode: 'shots_stopped' }).failed[0], 'Screenshots stopped');
  // A verified run's strip label is the card's badge.
  assert.equal(av._shotsView({ state: 'verified', claims: [CLAIM] }).label, 'Screenshots ready');
  assert.doesNotMatch(JSON.stringify(at), /visual change preview|visual preview/i);
});

// #3826: a change that needs a Yes from another member said so only in the
// lock glyph's hover title, which a phone never shows. The hero says it in
// words under the status row while that Yes is missing, and says nothing
// once it is in or when the rule does not apply.
test('the Votes card says when a change still needs a Yes from another member', () => {
  const av = context();
  const flagged = {
    ...PR, requires_explicit_approval: true, explicit_approval_reason: 'governance',
    needs_other_member_yes: true, other_member_yes_count: 0,
  };
  const line = /Needs a Yes from another member before it can go live\./;
  const votes = (item) => { const { page } = render(av, item); return page.slice(page.indexOf('data-change-gate="votes"'), page.indexOf('data-change-gate="testing"')); };
  assert.match(votes(flagged), line);
  // Satisfied: nothing.
  assert.doesNotMatch(votes({ ...flagged, other_member_yes_count: 1 }), line);
  // A one-member project, or an unflagged change: nothing.
  assert.doesNotMatch(votes({ ...flagged, needs_other_member_yes: false }), line);
  assert.doesNotMatch(votes(PR), line);
  // Settled: nothing.
  assert.doesNotMatch(votes({ ...flagged, status: 'closed' }), line);
});

test('#4455: the Votes card: one part per yes, the figure in the accent when the viewer can give it, and a yes a newer push retired', () => {
  const av = context();
  const v = av._topicViewFor('proposal', PR);
  // #6552: the steps and the "?" hint name the change they belong to, so the
  // help reads its votes even when the page is a request's.
  assert.equal(v.body.steps.changeId, PR.id, 'the steps sheet names its change');
  assert.equal(v.body.details.ledger.find((r) => r.key === 'votes').changeId, PR.id,
    'the votes ledger row names its change');
  const votes = (item, roster) => {
    if (roster) av._voteRoster[item.id] = { phase: 'ready', ...roster };
    const built = av._topicViewFor('proposal', item);
    return plain(built.body.thread.votes);
  };
  const open = votes(PR, { yesNames: ['jo'], earlierYes: ['cilokman'], earlierNo: [], approvers: 3 });
  assert.equal(open.figure, 'Needs 1 more yes');
  assert.equal(open.tone, 'ask');
  assert.deepEqual(open.segments, [{ weight: 1, pct: 100, state: 'moving' }, { weight: 1, pct: 0, state: 'moving' }]);
  assert.deepEqual(open.note, ['Any of the 3 approvers can approve it.', 'cilokman’s yes was on an earlier version.']);
  // The viewer has voted: the figure is no longer an ask.
  assert.equal(votes({ ...PR, my_vote: 'yes' }).tone, 'muted');
  // Reached, while testing runs: the names, and that it waits on testing.
  const reached = votes({ ...PR, yes_count: 2, check_state: 'pending' }, { yesNames: ['jo', 'cilokman'], earlierYes: [], earlierNo: [], approvers: 0 });
  assert.equal(reached.figure, message('changes:page.votes.figure.reached', { count: 2, needed: 2 }));
  assert.equal(reached.done, true);
  assert.deepEqual(reached.note, ['jo and cilokman said yes.', message('changes:page.votes.note.liveOnceTested')]);
  // Run four (13 Oct): the reader is "You", never their own username, and
  // the others keep their names.
  const yours = (names, item = { ...PR, yes_count: 2, check_state: 'passing' }) => votes(item, { yesNames: names, earlierYes: [], earlierNo: [], approvers: 0 }).note[0];
  assert.equal(yours(['Builder', 'jo']), 'You and jo said yes.');
  assert.equal(yours(['jo', 'Builder', 'cilokman']), 'You, jo and cilokman said yes.');
  assert.equal(yours(['Builder'], { ...PR, status: 'merged' }), 'You said yes.');
  assert.equal(yours(['jo'], { ...PR, status: 'merged' }), 'jo said yes.');
  // A vote a newer push retired: the reader's own reads "Your".
  const earlier = votes(PR, { yesNames: [], earlierYes: ['Builder', 'cilokman'], earlierNo: ['Builder'], approvers: 3 });
  assert.deepEqual(earlier.note, ['Any of the 3 approvers can approve it.', 'Your yes was on an earlier version.',
    'cilokman’s yes was on an earlier version.', 'Your no was on an earlier version.']);
  assert.ok(v.body.thread.votes, 'every change page has its Votes card');
  // The roster keeps the names the card reads.
  const src = read('public/js/app-view.js');
  assert.match(src, /earlierYes,\n\s+earlierNo,\n\s+yesNames: Array\.isArray\(data\.yes\) \? data\.yes\.slice\(\) : \[\],\n\s+approvers: Array\.isArray\(data\.approvers\) \? data\.approvers\.length : 0,/);
});

// #6594 (11 Nov 2026): once a change has the votes its rule needs, its page
// says Approved and what it waits on, never "Waiting for approval".
test('#6594: a change whose votes are in says Approved, and what it waits on', () => {
  const av = context();
  const status = (over) => av._topicViewFor('proposal', { ...PR, votes_in: true, ...over }).body.hero.status;
  assert.equal(status({ check_state: 'pending' }), 'Approved · checking the latest version');
  assert.equal(status({ check_state: 'passing', integration_block_reasons: ['github_checks'] }),
    "Approved · waiting on GitHub's checks");
  assert.equal(status({ check_state: 'failing' }), 'Approved · checks failing');
  assert.equal(status({ check_state: 'error' }), 'Approved · checks failing');
  // Without its votes it still waits for approval, as before.
  assert.equal(av._topicViewFor('proposal', { ...PR, check_state: 'passing' }).body.hero.status, 'Waiting for approval');
});

// #6140: a request's page draws a change's two cards from the row
// GET /proposals/:id answers (tests/proposal-by-id.test.js), with no board
// row under it: the same ChangeGates, the Testing card's button from the row.
test('the Testing card on a request\'s page offers the preview its row says it has', () => {
  const { ChangeGates } = loadTsx('frontend/src/features/dev-board/topic/change-head.tsx');
  const testing = (av, over) => {
    const built = av._topicViewFor('proposal', { ...PR, ...over });
    const html = renderToHtml(createElement(ChangeGates, { id: PR.id, card: built.card, v: built.body.thread }));
    return html.slice(html.indexOf('data-change-gate="testing"'));
  };
  const av = context();
  const label = message('project:card.preview.label');
  const open = /<button[^>]*gc-vote-btn-preview/;

  const live = testing(av, { staging_url: 'https://preview.example', can_preview: true, preview_state: 'ready' });
  assert.match(live, open);
  assert.ok(live.includes(label));
  // A row with neither field is what this page had before.
  assert.doesNotMatch(testing(av, { staging_url: undefined }), open);
  // Asleep: it can be woken, and the title says so.
  const asleep = testing(av, { staging_url: null, can_preview: true, preview_state: 'unavailable' });
  assert.match(asleep, open);
  assert.ok(asleep.includes(message('changes:frame.open.proposalRebuild')));
  // A failed preview is never offered, however wakeable: the card retries it.
  const failed = testing(av, {
    staging_url: null, can_preview: true, preview_state: 'failed', staging_error: 'did not boot',
    check_state: 'error', check_error_detail: 'did not boot', test_results: [],
  });
  assert.doesNotMatch(failed, open);
  assert.ok(failed.includes(message('changes:page.actions.retryPreview')));
  // Being built: the disabled pill, not a rebuild.
  const building = testing(av, {
    staging_url: null, can_preview: false, staging_building: true, preview_state: 'building',
    check_state: 'pending', check_phase: 'building', test_results: [],
  });
  assert.doesNotMatch(building, open);
  assert.match(building, /gc-vote-btn-building/);
  // A read-only viewer cannot wake one, and opens one that is up.
  av.appData.can_collaborate = false;
  assert.doesNotMatch(testing(av, { staging_url: null, can_preview: true }), open);
  assert.match(testing(av, { staging_url: 'https://preview.example', can_preview: true }), open);
});

// #6389: the Votes card says who has to fix a change that has its votes and
// fails its checks: the viewer, in the tool they made it in; or whoever made
// it, by name. A change Homeroom bot built keeps today's sentence.
test('#6389: the Votes card names who fixes a failing change that has its votes', () => {
  const av = context({ id: 42, username: 'evan' });
  const card = { pill: { state: { yes: 1, majority: 1 } } };
  const row = { ...PR, status: 'promoted', check_state: 'failing', user_id: 42, username: 'evan', external_agent: 'claude-code' };
  const note = (over) => av._changeVotesView({ ...row, ...over }, card).note.join(' ');
  assert.match(note({}), new RegExp(message('changes:page.votes.note.liveOnceYouFixIn', { agent: 'Claude Code' }).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(note({ external_agent: 'other-agent' }), /once you fix it where you made it/);
  assert.match(note({ external_agent: null }), /once you fix it and the fix passes testing/);
  assert.match(note({ user_id: 7, username: 'snait' }), /once snait fixes it/);
  assert.match(note({ user_id: 7, username: 'homeroom_bot' }), /once a fix passes testing/);
  // Passing checks still say the checks decide, not a fix.
  assert.match(note({ check_state: 'pending' }), /once its checks pass/);
});

// #6521: a pass earned before the change's latest version does not count as
// tested. The thread list, the merge gate and the change page read one rule
// (services/homeroom-bot-progress.js checksOnHead), so the page's Testing
// card agrees with the list row instead of reading "Tested".
test('#6521 list row and Testing card agree on a pass from an older version', () => {
  const progress = require('../src/services/homeroom-bot-progress');
  const old = {
    status: 'promoted', source: 'native', check_state: 'passing',
    checks_commit_sha: 'a'.repeat(40), reviewed_head_sha: 'b'.repeat(40),
  };
  // The list row reads its own shape: still checking.
  const listed = require('../src/services/work-state').derive({
    ...old, proposal_status: 'promoted', proposal_source: 'native', checks_sha: old.checks_commit_sha,
  });
  assert.deepEqual([listed.stage, listed.line], ['checking', null]);
  // The page, read by the change's author (the re-run is theirs to press).
  const own = context({ id: 7, username: 'maya' });
  const card = plain(own._changeTestingView({ ...PR, checks_on_head: progress.sessionChecksOnHead(old) }));
  assert.deepEqual([card.name, card.figure, card.done], ['Testing', 'Waiting', false]);
  assert.deepEqual(card.segments, [{ weight: 1, pct: 0, state: 'moving' }]);
  assert.deepEqual(card.note, []);
  assert.deepEqual(card.actions.map((a) => a.label), [message('changes:recheck.label')]);
  // Enough yes votes no longer reads as ready: the page says what it waits on.
  const votes = plain(own._changeVotesView(
    { ...PR, yes_count: 2, votes_required: 2, checks_on_head: progress.sessionChecksOnHead(old) },
    { pill: { state: { yes: 2, majority: 2 } } },
  ));
  assert.ok(votes.note.includes(message('changes:page.votes.note.liveOnceTested')));
  // The same verdict on the head up now is tested, as before.
  const current = { ...old, reviewed_head_sha: old.checks_commit_sha };
  const currentCard = plain(own._changeTestingView({ ...PR, checks_on_head: progress.sessionChecksOnHead(current) }));
  assert.deepEqual([currentCard.name, currentCard.figure, currentCard.done], ['Tested', 'All checks passed', true]);
  assert.equal(currentCard.actions.length, 0);
  // Both routes hand the page the rule's answer through the one adapter.
  const src = read('src/routes/votes.js');
  assert.match(src, /row\.checks_on_head = sessionChecksOnHead\(row\)/);
  assert.match(src, /proposal\.checks_on_head = sessionChecksOnHead\(proposal\)/);
  assert.match(src, /cs\.reviewed_head_sha,\n\s+-- #6521[\s\S]{0,400}cs\.checks_commit_sha,/);
});

test('after a new commit the Before and after card keeps the previous version\'s picture, labelled, until this version\'s publish', () => {
  // shots-view.js `previous` (tests/shots-previous-version.test.js): the
  // published run a head move left. 18 Nov 2026: in a week 168 runs went
  // stale this way, and each move left the card with no picture.
  const av = context();
  const claim = { id: 's1', claim: 'The preview waits for sign-in', viewports: ['desktop'], steps: ['Open a preview'] };
  const url = (side) => `/api/apps/example/proposals/4090/shots/${side.repeat(32)}`;
  const previous = { state: 'verified', claims: [claim], baseSha: 'a'.repeat(40), headSha: 'c'.repeat(40),
    artifacts: [{ storyId: 's1', viewport: 'desktop', side: 'base', variant: 'context', url: url('a') },
      { storyId: 's1', viewport: 'desktop', side: 'head', variant: 'context', url: url('b') }] };
  const taking = render(av, { ...PR, shots: { state: 'exploring', claims: [claim], artifacts: [], previous } }).page;
  assert.match(taking, /<div class="dev-change-shots-previous" data-change-shots="previous"><p class="dev-change-shots-line dev-change-shots-previous-line" data-shots-previous="exploring" role="status"><span class="dc-status-spinner-arc" aria-hidden="true"><\/span><span>These are from the previous version\. New screenshots are being taken and will replace them\.<\/span><\/p>/);
  assert.match(taking, /<section class="dev-change-shots dev-thread-picture shots-one" data-change-shots="previous"[^>]* data-shots-state="previous" aria-label="Before and after">/);
  // The previous version's after shot is the picture.
  const kept = av._changeShotsView('proposal', { ...PR, shots: { state: 'exploring', claims: [claim], artifacts: [], previous } }).source;
  assert.equal(kept.shots.previousVersion, true);
  const { readShots } = loadTsx('frontend/src/features/review-flow/shots-model.ts');
  assert.equal(readShots(kept.shots, { sessionId: kept.sessionId }).screens[0].pair.after, url('b'));
  assert.doesNotMatch(taking, /Taking the screenshots\. They show up here when they are ready\./, 'no empty well');
  // This version's failed: the picture stays, with why this version has none,
  // and its author's retake.
  const failed = { state: 'failed', failureReason: 'The dialog never opened.', claims: [claim], artifacts: [], previous, repairAvailable: true };
  const view = av._changeShotsView('proposal', { ...PR, user_id: 42, shots: failed });
  assert.equal(view.state, 'verified');
  assert.equal(view.previous.state, 'failed');
  assert.equal(view.previous.waiting, false);
  assert.equal(view.previous.line, 'These are from the previous version. This version has no screenshots yet.');
  assert.match(view.previous.detail, /The dialog never opened\./);
  assert.equal(view.retake, 4090);
  const page = render(av, { ...PR, user_id: 42, shots: failed }).page;
  assert.match(page, /data-shots-previous="failed" role="status"><span>These are from the previous version\. This version has no screenshots yet\.<\/span><span>[^<]*The dialog never opened\.<\/span><button type="button" class="gc-vote-btn" data-shots-retake="1"/);
  // This version's own published: no label.
  const own = render(av, { ...PR, shots: { ...previous, previous } }).page;
  assert.doesNotMatch(own, /data-shots-previous|data-change-shots="previous"/);
  // The copy is the catalog's.
  assert.equal(message('changes:page.shots.previousTaking'), 'These are from the previous version. New screenshots are being taken and will replace them.');
  assert.equal(message('changes:page.shots.previous'), 'These are from the previous version. This version has no screenshots yet.');
});

test('a failed run offers its author or an admin Take the screenshots again on the Before and after card (#6551)', () => {
  const av = context();
  const claim = { id: 's1', claim: 'The preview waits for sign-in', viewports: ['desktop'], steps: ['Open a preview'] };
  const failed = { state: 'failed', failureReason: 'The dialog never opened.', claims: [claim], artifacts: [] };
  // The model says who may retake: the author (42) or an app admin, and only
  // while the platform is not already retrying it on its own.
  assert.equal(av._changeShotsView('proposal', { ...PR, user_id: 42, shots: failed }).retake, 4090);
  assert.equal(av._changeShotsView('proposal', { ...PR, user_id: 7, shots: failed }).retake, null, 'somebody else gets none');
  assert.ok(!av._changeShotsView('proposal', { ...PR, user_id: 42, shots: { ...failed, automaticRetryPending: true } }).retake, 'not while a retry is coming');
  assert.ok(!av._changeShotsView('proposal', { ...PR, user_id: 42, shots: { state: 'exploring', claims: [claim], artifacts: [] } }).retake);
  // The card draws the button under the failure line, and only then.
  const authored = render(av, { ...PR, user_id: 42, shots: failed }).page;
  assert.match(authored, /data-change-shots="failed"[\s\S]*<button type="button" class="gc-vote-btn" data-shots-retake="1"[^>]*>Take the screenshots again<\/button>/);
  assert.doesNotMatch(render(av, { ...PR, user_id: 7, shots: failed }).page, /data-shots-retake/);
  // Details: the failed run's own block (what happened and why) replaces the
  // dead link to shots tied to a revision that has none. Its words are
  // AppView's (_shotsStateCopy), read through `window`.
  const { ShotDetails } = loadTsx('frontend/src/features/review-flow/shots-panel.tsx');
  globalThis.window = { AppView: av };
  let details;
  try {
    details = renderToHtml(createElement(ShotDetails, { source: { shots: failed, sessionId: 4090 }, canRetake: true }));
  } finally { delete globalThis.window; }
  assert.match(details, /Couldn’t take the screenshots/);
  assert.match(details, /data-shots-retake="1"/);
  // The two mounts pass the same answer through.
  assert.match(read('frontend/src/features/dev-board/topic/topic-head.tsx'),
    /shots=\{row\?\.shots \? \{ source: \{ shots: row\.shots, sessionId: id \}, canRetake: !!av\?\._canRetakeShots\?\.\(row\) \} : null\}/);
  assert.match(read('frontend/src/features/dev-board/topic/topic-head.tsx'),
    /shots=\{session\?\.shots \? \{ source: \{ shots: session\.shots, sessionId: Number\(id\) \}, canRetake: !!av\?\._canRetakeShots\?\.\(session\) \} : null\}/);
});

// #6807 (evan): "should a change be in 'ask again' state in this case?" A
// change whose failing check is not its own, while Homeroom bot is getting
// that check fixed in another request, keeps Tests failed on the red card,
// says what the bot is doing, and keeps its re-run on offer.
test('#6807: a change waiting on a fix for the check it fails on says so, and keeps its re-run', () => {
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const botChange = (bot_fix) => ({ ...FAILED, user_id: 77, username: 'homeroom_bot', agent_session_id: null, bot_fix });
  const flaky = { state: 'fixing', since, reason: 'flaky_check', request: 6805 };
  const note = message('changes:page.testing.note.botFixingCheck', { number: 6805 });
  assert.match(note, /getting that check fixed \(request #6805\)/);
  const admin = context({ id: 42, username: 'ada', canAdminWrite: true });
  const card = plain(admin._changeTestingView(botChange(flaky)));
  assert.deepEqual([card.tone, card.botFix, card.authorNote], ['bad', 'fixing', note]);
  const page = unescape(render(admin, botChange(flaky)).page);
  const testing = page.slice(page.indexOf('data-change-gate="testing"'));
  // The tests did fail, so the card says so, red, and the bot is on it.
  assert.match(testing, /^data-change-gate="testing" data-done="false" data-tone="bad" data-change-bot-fix="fixing"/);
  assert.ok(testing.includes(note));
  // A re-run cannot undo a fix that lives in another request: it stays on
  // offer, on the status card (10 Dec 2026).
  assert.match(statusCard(admin, botChange(flaky)).html, /<span class="contents" data-status-act="rerun"><button class="gc-vote-btn" title="[^"]*" data-act="castRecheck">Re-run checks<\/button><\/span>/);
  assert.doesNotMatch(testing, /Its author needs to fix this/);
});
