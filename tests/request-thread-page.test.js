// #4453: a request's page, drawn as a Messages reply thread.
//
// The request is the root post (features/dev-board/topic/request-head.tsx),
// its replies one stream in the order they were written, wherever they were
// written (features/group-chat/transcript.tsx `RequestRows`), and the rule
// for which rows are a spec and which are the same spec twice is
// features/dev-board/topic/request-model.ts. The issue row's half is
// AppView's (`_requestView`, `_requestStatusView`, `_requestMenuItems`,
// `_requestThreadRows`) and the merge by time is GroupChat's.
//
// Run with: node --test tests/request-thread-page.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { legacyFile } = require('./lib/legacy-script');

const { loadTsx, renderComponent, renderToHtml, createElement } = require('./lib/render-tsx');

const MODEL = 'frontend/src/features/dev-board/topic/request-model.ts';
const TRANSCRIPT = 'frontend/src/features/group-chat/transcript.tsx';
const HEAD = 'frontend/src/features/dev-board/topic/request-head.tsx';
const CHANGE_MODEL = 'frontend/src/features/dev-board/topic/change-model.ts';

const row = (patch) => ({
  id: null, kind: 'message', username: 'maya', time: '09:05 AM',
  timeTitle: 'Oct 8, 2026, 09:05 AM', at: '2026-10-08T09:05:00Z', bodyHtml: '<p>hi</p>', systemText: '',
  mine: false, editedTitle: null, unread: false, bookmarked: false, canEdit: false,
  flash: false, showEdit: false, showBookmark: false, showReact: false, quote: null,
  reactions: [], attachments: [], voteRowClass: '', voteRef: null, specShare: null,
  event: null, eventHref: null,
  ...patch,
});

const specShare = (version, patch = {}) => ({
  title: 'Topics as channels', previewTitle: 'Topics as channels', sharedBy: 'evan', version,
  built: null, prNumber: null, sessionId: 7296, snippetHtml: null, snippetText: null, ...patch,
});

const botSpecComment = row({
  kind: 'github', key: 'g1', username: 'usernode-bot', bodyHtml: '', at: '2026-10-08T19:58:30Z',
  githubSpec: { title: 'Topics as channels', markdown: 'The spec', html: '<p>The spec</p>' },
});

test('the bot\'s GitHub copy of a spec posted here is the same posting twice, and leaves the stream', () => {
  const { requestStream } = loadTsx(MODEL);
  const rows = [
    row({ id: 1, kind: 'spec_share', specShare: specShare(1), at: '2026-10-08T19:58:25Z' }),
    botSpecComment,
    row({ id: 2, kind: 'spec_share', specShare: specShare(2), at: '2026-10-08T21:00:00Z' }),
  ];
  const out = requestStream(rows);
  assert.equal(out.rows.length, 2, 'the mirror is gone');
  assert.ok(!out.rows.some((m) => m.kind === 'github'));
  assert.equal(out.specs.length, 1, 'one card per spec');
  assert.equal(out.specs[0].version, 2, 'at its newest version');
  assert.equal(out.specs[0].read.kind, 'shared');
});

test('audit R02: the platform\'s "created issue" record of the request leaves its own page', () => {
  const { requestStream } = loadTsx(MODEL);
  const filed = row({ id: 1, kind: 'system', systemText: 'audit_ada created issue: "Let members suggest a book" (#1)' });
  const claim = row({ id: 2, kind: 'system', systemText: 'evan claimed this issue' });
  const said = row({ id: 3, systemText: '', bodyHtml: '<p>audit_ada created issue: "x" (#1)</p>' });
  const out = requestStream([filed, claim, said]);
  assert.deepEqual(out.rows.map((m) => m.id), [2, 3], 'the root post already says who asked; a claim and a reply stay');
});

test('with no posting in the thread, the bot\'s spec comment is the spec: a card, by Homeroom bot', () => {
  const { requestStream } = loadTsx(MODEL);
  const out = requestStream([row({ id: 1 }), botSpecComment]);
  assert.equal(out.rows.length, 2);
  assert.equal(out.specs.length, 1);
  assert.equal(out.specs[0].by, 'Homeroom bot');
  assert.equal(out.specs[0].version, null);
  assert.equal(out.specs[0].read.kind, 'text');
});

test('the stage: no spec is Asked, a spec is Spec, and the row\'s Built or Voted in wins', () => {
  const { requestStage, replyCount, eventText } = loadTsx(MODEL);
  assert.equal(requestStage('asked', 0), 'asked');
  assert.equal(requestStage('asked', 1), 'spec');
  assert.equal(requestStage('built', 1), 'built');
  assert.equal(requestStage('voted', 0), 'voted');
  assert.equal(replyCount([row({}), row({ kind: 'github' }), row({ kind: 'system' }), botSpecComment]), 2,
    'people count, notices and specs do not');
  assert.equal(eventText(row({ kind: 'system', systemText: 'evan claimed this issue' })), 'evan started working on this');
});

test('the stream: "N replies", a GitHub reply in the same row with "· on GitHub", events as lines', () => {
  const view = {
    lead: { earlier: false, placeholder: null, language: 'request', request: { loaded: true, githubMore: null } },
    messages: [
      row({ id: 1, username: 'jordan', bodyHtml: '<p>Would topics replace categories?</p>' }),
      row({ kind: 'github', key: 'c1', username: 'priya', bodyHtml: '<p>+1 for onboarding</p>' }),
      row({ id: 3, kind: 'system', systemText: 'evan claimed this issue' }),
      row({ id: 4, kind: 'spec_share', specShare: specShare(1) }),
      botSpecComment,
    ],
  };
  const html = renderComponent(TRANSCRIPT, 'RequestRows', { view });
  assert.match(html, /class="messages-reply-count"[^>]*><span>2 replies<\/span>/);
  assert.match(html, /gc-msg gc-msg-github[\s\S]*?priya[\s\S]*?· on GitHub/);
  assert.match(html, /data-request-event="claim"[\s\S]*?<b>evan<\/b> started working on this/);
  assert.match(html, /data-request-event="spec"[\s\S]*?<b>evan<\/b> posted plan v1[\s\S]*?>Read</);
  assert.doesNotMatch(html, /Homeroom bot/, 'the bot\'s copy of the posting is not drawn');
});

// One request, one story: Homeroom bot's plan reads as its own sentence on
// the request's page (homeroom-bot-live.js specCard puts `botNote` on it).
test('Homeroom bot\'s plan row says what it is doing with the plan, with its Read', () => {
  const lead = { earlier: false, placeholder: null, language: 'request', request: { loaded: true, githubMore: null } };
  const bot = (patch) => specShare(1, { sharedBy: 'homeroom_bot', title: 'Dark mode', ...patch });
  const html = renderComponent(TRANSCRIPT, 'RequestRows', { view: { lead, messages: [
    row({ id: 1, kind: 'spec_share', specShare: bot({ botNote: 'building' }) }),
    row({ id: 2, kind: 'spec_share', specShare: bot({ version: 2, botNote: 'waiting', waitingFor: 'sam' }) }),
    row({ id: 3, kind: 'spec_share', specShare: bot({ version: 3, botNote: 'waiting' }) }),
    row({ id: 4, kind: 'spec_share', specShare: bot({ version: 4 }) }),
    row({ id: 5, kind: 'spec_share', specShare: bot({ version: 5, botNote: 'replaced' }) }),
    row({ id: 6, kind: 'spec_share', specShare: bot({ version: 6, botNote: 'stopped' }) }),
  ] } });
  assert.match(html, /Plan v1: Dark mode\. I(?:'|&#x27;|&#39;)m building it now\.[\s\S]*?>Read</);
  assert.match(html, /Plan v2: Dark mode\. Nothing is built yet\. Waiting for @sam to say Build it\.[\s\S]*?>Read</);
  assert.match(html, /Plan v3: Dark mode\. Nothing is built yet\. Waiting for the person who asked for it to say Build it\./);
  assert.match(html, /Plan v4: Dark mode · /, 'an older row of the bot\'s reads as the plan');
  // Papote #3: once it stopped waiting, it says so (homeroom-bot-live.js notePlanRows).
  assert.match(html, /Plan v5: Dark mode\. A newer plan replaced it\.[\s\S]*?>Read</);
  assert.match(html, /Plan v6: Dark mode\. It stopped waiting for Build it\./);
  assert.doesNotMatch(html, /posted plan/);
});

test('an empty stream says so once its history is in, and "Loading replies…" before', () => {
  const lead = (loaded) => ({ earlier: false, placeholder: null, language: 'request', request: { loaded } });
  assert.match(renderComponent(TRANSCRIPT, 'RequestRows', { view: { lead: lead(true), messages: [] } }), /No replies yet/);
  assert.match(renderComponent(TRANSCRIPT, 'RequestRows', { view: { lead: lead(false), messages: [] } }), /Loading replies…/);
});

// #6421: a thread may hold several requests. A reply written on another one
// is tagged with it, so the merged discussion still says where each word was
// written.
test('a reply written on another request of the merged thread is tagged with it', () => {
  const lead = { earlier: false, placeholder: null, language: 'request', request: { loaded: true, githubMore: null } };
  const html = renderComponent(TRANSCRIPT, 'RequestRows', { view: { lead, messages: [
    row({ id: 1, username: 'sam', bodyHtml: '<p>Dawn is better</p>', requestOf: { number: 6212 } }),
    row({ id: 2, username: 'evan', bodyHtml: '<p>On this one</p>' }),
  ] } });
  assert.match(html, /data-msg-on-request="6212"[^>]*>on #6212</);
  assert.doesNotMatch(html, /On this one[\s\S]*data-msg-on-request/, 'the page\'s own request carries no tag');
});

const requestView = (status) => ({
  number: 4417, category: 'Communities & projects', menuKey: 'request:4417', asker: 'evan',
  askedAt: '2026-10-08T14:01:11Z', askedTime: '04:01 PM', askedTitle: 'Oct 8, 2026, 04:01 PM',
  title: 'Add topics as discussion containers', titleEditing: null,
  bodyHtml: '<div class="dev-issue-body"><p>Consider topics.</p></div>',
  editor: { issue: 4417, markdown: 'Consider topics.', source: '**Source:** Homeroom admin (evan)', canEdit: true },
  status: {
    stage: 'asked', lead: 'You’re working on this.', note: null,
    fine: 'If nothing moves by Oct 15, it opens up for someone else.',
    action: { label: 'Continue your work', act: { fn: 'openChangeWorkspace', args: [1] } }, closed: null,
    ...status,
  },
});

// The standard look and the brand look draw the root post as the thread's
// card (thread-card.tsx): the kicker, the title, the words and whose they
// are, then its foot's own rows. Where it stands is the status card's, over
// the reply box (10 Dec 2026, tests/thread-status-card.test.js). The stepper
// and the sentence box it replaced are still what the frame's looks draw
// (tests/request-frame.test.js).
test('the root post is the card: the kicker, the title, the words and whose they are, then its foot\'s own rows', () => {
  const html = renderComponent(HEAD, 'RequestHead', { r: requestView() });
  assert.match(html, /<article class="messages-message dev-request-root dev-thread-card" data-ref-issue="4417" data-request-root="4417" data-thread-card="request">/);
  assert.match(html, /<p class="dev-thread-kicker" data-thread-kicker="request"><span class="min-w-0">Request #4417 · Communities &amp; projects<\/span><\/p>/, 'the topic is said in the kicker: its own row above the card is gone');
  // Who asked and when stay in the markup; app.css puts the row away, and
  // the timeline beside the card says them.
  assert.match(html, /messages-message-author">evan<\/span><time[^>]*>04:01 PM<\/time>/);
  assert.match(html, /<h1 class="dev-request-title" data-issue-title="4417">Add topics as discussion containers<\/h1>/);
  assert.match(html, /class="dev-request-ask"><div class="dev-request-ask-text line-clamp-4"/);
  assert.match(html, /<\/div><p class="dev-thread-by" data-thread-by="asker"><span>Written by evan\.<\/span><\/p>/);
  assert.doesNotMatch(html, /dev-request-steps|data-request-stage=/, 'no stepper: the timeline has the steps');
  // The foot: the date the claim lapses, and no bold line of where it
  // stands nor its action: the status card says them, once.
  assert.match(html, /<div class="dev-thread-foot" data-thread-foot="asked" role="group"><div class="dev-thread-foot-extra"><p class="dev-thread-foot-also" data-thread-foot-fine="">If nothing moves by Oct 15/);
  assert.doesNotMatch(html, /dev-thread-foot-head|data-act="openChangeWorkspace"/);
  // The status card offers that action, and says who is on it where no row speaks for it.
  const model = loadTsx('frontend/src/features/dev-board/topic/status-card-model.ts');
  const card = model.statusView({ kind: 'request', row: null, own: 'You’re working on this.', viewer: { signedIn: true, member: true }, can: { next: true } });
  assert.equal(card.key, 'notStarted');
  assert.equal(card.sentence, 'You’re working on this.');
  assert.equal(card.primary, 'next');
});

test('voted in and closed say so in the status card and the pill, never in a bold line on the card', () => {
  const voted = renderComponent(HEAD, 'RequestHead', { r: requestView({ stage: 'voted', lead: 'Voted in.', action: null, fine: null }) });
  assert.doesNotMatch(voted, /dev-thread-foot/, 'a foot with no rows draws nothing');
  const closed = renderComponent(HEAD, 'RequestHead', { r: requestView({ closed: 'This request was closed by vote.', action: null, fine: null }) });
  assert.doesNotMatch(closed, /dev-request-steps|dev-thread-foot/);
  const model = loadTsx('frontend/src/features/dev-board/topic/status-card-model.ts');
  const card = model.statusView({ kind: 'request', row: null, closed: true, viewer: { signedIn: true, member: true }, can: { next: true } });
  assert.deepEqual([card.key, card.icon, card.title.id, card.sentence.id, card.steps, card.primary],
    ['closed', 'idle', 'core:work.stage.closed', 'project:topic.rail.note.closed', null, null], 'Reopen is offered, and nothing is expected');
});

// #6680: the person whose private Homeroom bot thread filed the request (or
// posted its plan) gets a link under its words back to that thread. Nobody
// else's read carries `fromThread`, so nothing is drawn for them.
test('#6680: a request filed from a private thread links its owner back to it', () => {
  const html = renderComponent(HEAD, 'RequestHead', { r: { ...requestView(), fromThread: { rootId: 17372 } } });
  assert.match(html, /<p class="mt-1 text-\[13px\][^"]*" data-request-from-thread="17372">/);
  assert.match(html, /href="#workshop\/thread\/17372"/);
  assert.match(html, />Open the thread it came from</);
  // Right after the request's words, before where it stands.
  assert.match(html, /data-request-words="">[\s\S]*?data-request-from-thread="17372"[\s\S]*?data-thread-foot=/);
  assert.doesNotMatch(renderComponent(HEAD, 'RequestHead', { r: requestView() }), /data-request-from-thread/);
  assert.doesNotMatch(renderComponent(HEAD, 'RequestHead', { r: { ...requestView(), fromThread: null } }), /data-request-from-thread/);
});

// Artifacts, stage 4 (light): when the owner's plan here was made from the
// design that thread holds, the head offers them the design itself, running,
// at the version the plan shows. Nobody else's read carries it (the route
// test and tests/plan-design-source-postgres.test.js), and everyone else
// sees the plan's own screens.
test('artifacts: a plan made from its owner\'s design opens that design, at the version the plan shows, for its owner', () => {
  const html = renderComponent(HEAD, 'RequestHead', { r: { ...requestView(), fromThread: { rootId: 17372, designVersion: 3 } } });
  assert.match(html, /href="#workshop\/thread\/17372\/design\/3" data-request-design-door="3">Open the artifact, version 3<\/a>/);
  assert.match(html, /data-request-from-thread="17372">[\s\S]*?data-request-design-door="3"/, 'beside the link back to its thread');
  assert.doesNotMatch(renderComponent(HEAD, 'RequestHead', { r: { ...requestView(), fromThread: { rootId: 17372 } } }), /data-request-design-door/,
    'a thread that filed no plan from a design opens no design');
  assert.doesNotMatch(renderComponent(HEAD, 'RequestHead', { r: requestView() }), /data-request-design-door/);
});

function appView(username = 'evan', globals = {}) {
  const c = {
    ...globals,
    console,
    App: { user: { id: 42, username, canAdminWrite: !!globals.admin }, currentApp: 'example', currentTab: 'dev' },
    relTime: () => 'just now',
    document: { getElementById: () => null, querySelector: () => null, addEventListener() {} },
    localStorage: { getItem: () => null },
    addEventListener() {},
    dispatchEvent() {},
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    setTimeout, clearTimeout, setInterval, clearInterval,
    location: { search: '', hash: '' }, URLSearchParams,
  };
  c.window = c;
  c.PlatformI18n = require('./lib/platform-i18n').englishPlatformI18n();
  vm.createContext(c);
  legacyFile('public/js/app-view.js').runInContext(c);
  vm.runInContext('globalThis.av = AppView', c);
  c.av.appData = { slug: 'example', can_collaborate: true };
  c.av._govProposals = [];
  return c.av;
}

/** app-view.js in a sandbox whose `location` and `querySelector` a test owns. */
function sandboxAppView(location, query, fetchImpl) {
  const c = {
    console,
    App: { user: { id: 42, username: 'evan' }, currentApp: 'example' },
    relTime: () => 'just now',
    document: {
      getElementById: () => null,
      querySelector: (sel) => query[sel] || null,
      querySelectorAll: () => ({ forEach: () => {} }),
      addEventListener() {},
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }),
      body: { appendChild: () => {} },
      documentElement: {},
    },
    localStorage: { getItem: () => null, setItem: () => {} },
    addEventListener() {},
    dispatchEvent() {},
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    setTimeout, clearTimeout, setInterval, clearInterval,
    fetch: fetchImpl || (async () => ({ ok: true, json: async () => ({}) })),
    location, URLSearchParams,
  };
  c.window = c;
  c.globalThis = c;
  c.PlatformI18n = require('./lib/platform-i18n').englishPlatformI18n();
  require('./lib/repo-link').installRepoLink(c);
  vm.createContext(c);
  legacyFile('public/js/app-view.js').runInContext(c);
  vm.runInContext('globalThis.av = AppView', c);
  c.av.appData = { slug: 'example', can_collaborate: true };
  c.av._govProposals = [];
  return c.av;
}

// 11 Nov 2026 (one model): a request's standing as its row carries it, in
// the contract's shape (tests/lib/work-words.js gives it the server's words).
const { withWords } = require('./lib/work-words');
const standing = (stage, extra = {}) => withWords({
  kind: 'request', stage, why: null, reason: null, line: null, whoseMove: null, since: null,
  change: null, asks: null, said: null, mine: true, voteOwed: false, ...extra,
});

const issue = (patch = {}) => ({
  number: 4417, state: 'open', title: 'Add topics', created_by_username: 'evan',
  body: '**Source:** Homeroom admin (evan)\n\nConsider "topics" as other channels.',
  createdAt: '2026-10-08T14:01:11Z', bounty_count: 0, chatCount: 0, in_progress: null,
  category: { top: null }, priority: { top: null }, assignee: { top: null },
  ...patch,
});

test('the page leaves the Source line out of the words, and the editor puts it back', () => {
  const av = appView();
  const row = issue();
  av._ghIssues = [row];
  const r = av._topicViewFor('issue', row).body.request;
  assert.doesNotMatch(r.bodyHtml, /Source/);
  assert.match(r.bodyHtml, /Consider/);
  assert.equal(r.editor.source, '**Source:** Homeroom admin (evan)');
  assert.equal(r.editor.markdown, 'Consider "topics" as other channels.');
  assert.equal(r.asker, 'evan');
  assert.equal(r.askedAt, '2026-10-08T14:01:11Z');
});

// #6000: a closed request can be proposed for reopening; while that vote is
// open the action says so, and a change that closed it keeps "See the change".
test('#6000 a closed request offers Propose reopening', () => {
  const av = appView();
  const closed = av._requestStatusView(issue({ state: 'closed', closed_via: 'vote' }));
  assert.equal(closed.action.label, 'Propose reopening');
  assert.deepEqual(JSON.parse(JSON.stringify(closed.action.act)), { fn: 'promptReopenIssue', args: [4417] });

  av._govProposals = [{ kind: 'reopen_issue', status: 'open', payload: { issueNumber: 4417 } }];
  const waiting = av._requestStatusView(issue({ state: 'closed', closed_via: 'vote' }));
  assert.equal(waiting.action.label, 'Reopen proposed');
  assert.equal(waiting.action.disabled, true);
  assert.equal(waiting.action.act, undefined);

  av._govProposals = [];
  const withChange = av._requestStatusView(issue({
    state: 'closed', addressed_by: { sessionId: 9, state: 'merged', prNumber: 12 },
  }));
  assert.equal(withChange.action.label, 'See the change', 'one button: the change wins');
});

test('the status sentence says who is on it once, and when the claim lapses', () => {
  const av = appView();
  const expiresAt = '2026-10-15T13:00:00Z';
  const mine = av._requestStatusView(issue({
    in_progress: { claims: [{ username: 'evan', mine: true, claimedAt: '2026-10-08T13:00:00Z', expiresAt }], sessions: [], users: [], count: 0 },
  }));
  assert.equal(mine.stage, 'asked');
  assert.equal(mine.lead, 'You’re working on this.');
  assert.match(mine.fine, /^If nothing moves by .+, it opens up for someone else\.$/);
  const nobody = av._requestStatusView(issue());
  assert.equal(nobody.lead, 'Nobody is working on this yet.');
  const merged = av._requestStatusView(issue({ addressed_by: { sessionId: 9, state: 'merged', prNumber: 12, title: 'Topics' } }));
  assert.equal(merged.stage, 'voted');
  assert.equal(merged.lead, 'Live.');
  assert.equal(merged.note, null, 'the sentence already says it is live');
  assert.equal(merged.action.label, 'See the change');
  const underway = av._requestStatusView(issue({ myPrSessionId: 77, addressed_by: { sessionId: 77, state: 'underway', title: 'Topics' } }));
  assert.equal(underway.stage, 'built');
  assert.equal(underway.action.label, 'Continue your work');
  assert.deepEqual(JSON.parse(JSON.stringify(underway.action.act)), { fn: 'openTopic', args: ['proposal', 77] },
    'the change\'s page');
});

// #4663: Homeroom bot built this request, its change waits for approval, and
// the status card still offered "Ask Homeroom bot to build this" — a second
// build of something already built. The card offers "See the change" instead.
test('the status card asks the bot no more once its change waits for approval', () => {
  const av = appView();
  av._ghIssuesMeta = { homeroomBot: { typicalMinutes: 7 } };
  const built = av._requestStatusView(issue({
    addressed_by: { sessionId: 9, state: 'review', prNumber: 12, title: 'Topics' },
  }));
  assert.equal(built.stage, 'built');
  // One request, one story: no "Nobody is working on this yet." while its
  // change waits for votes; the sentence says it is up for a vote.
  assert.equal(built.lead, 'Up for a vote.');
  assert.equal(built.note, null);
  assert.equal(built.action.label, 'See the change');
  assert.equal(built.action.href, '#app/example/dev/changes/12/9');
  assert.equal(built.action.act, undefined);
});

// #6399: the status card and the track card said different things at once:
// "WAITING FOR YOU TO DECIDE" beside "Nobody is working on this yet." with
// Ask Homeroom bot to build this. 11 Nov 2026: both draw the one standing,
// in its own words.
test('#6399 the status card says the standing\'s words when Homeroom bot waits for you', () => {
  const av = appView();
  av._ghIssuesMeta = { homeroomBot: { typicalMinutes: 7 } };
  const reason = 'A design decision: the request does not say which of the two layouts to keep.';
  const waits = (why, line, extra = {}) => standing('waiting_for_you', { why, line, whoseMove: 'requester', since: '2026-11-05T11:19:00Z', ...extra });

  const decide = av._requestStatusView(issue({ standing: waits('decide', { code: 'reason', text: reason }) }));
  assert.equal(decide.lead, `Waiting for you to decide. Homeroom bot: ${reason}`);
  assert.deepEqual(JSON.parse(JSON.stringify(decide.words)), {
    stage: { id: 'core:work.why.decide' }, line: { id: 'core:work.line.said', values: { reason } },
  }, 'the card\'s words are the standing\'s phrase ids');
  assert.equal(decide.action.label, 'Go ahead');
  assert.deepEqual(JSON.parse(JSON.stringify(decide.action.act)),
    { fn: 'answerBotOnRequest', args: [4417, 0, 1, 'Go ahead'] });
  assert.equal(decide.botSays, true);
  assert.equal(decide.ownAgent, false);
  assert.notEqual(decide.lead, 'Nobody is working on this yet.');
  // Somebody else reads it as somebody else's wait.
  assert.equal(av._requestStatusView(issue({ standing: waits('decide', null, { mine: false }) })).lead, 'Waiting for a decision.');

  // Its note in the thread is the reply Go ahead goes to: the one still
  // unanswered there, else Homeroom bot's newest post about it.
  const noted = av._requestStatusView(issue({
    botAwaits: { kind: 'person', messageId: 9 }, standing: waits('decide', { code: 'reason', text: reason }),
  }));
  assert.deepEqual(JSON.parse(JSON.stringify(noted.action.act)),
    { fn: 'answerBotOnRequest', args: [4417, 9, 1, 'Go ahead'] });
  const said = av._requestStatusView(issue({
    standing: waits('decide', null, { said: { messageId: 11, kind: 'note', at: null, text: 'Which layout?' } }),
  }));
  assert.deepEqual(JSON.parse(JSON.stringify(said.action.act)), { fn: 'answerBotOnRequest', args: [4417, 11, 1, 'Go ahead'] });

  // Waiting for more detail replies to it instead.
  const detail = av._requestStatusView(issue({ standing: waits('needs_detail', { code: 'reason', text: 'It needs the screen to change.' }) }));
  assert.equal(detail.lead, 'Waiting for more detail from you. Homeroom bot: It needs the screen to change.');
  assert.equal(detail.action.label, 'Reply to Homeroom bot');
  assert.deepEqual(JSON.parse(JSON.stringify(detail.action.act)), { fn: 'answerBotOnRequest', args: [4417, 0, 1] });

  // Its question is answered where it was asked.
  const question = av._requestStatusView(issue({
    standing: waits('question', null, { asks: { question: { messageId: 5, at: null }, plan: null, closeVote: null, draft: null, offers: [], reports: 0 } }),
  }));
  assert.equal(question.lead, 'Waiting for your answer.');
  assert.equal(question.action.label, 'Answer Homeroom bot\'s question');
  assert.deepEqual(JSON.parse(JSON.stringify(question.action.act)), { fn: 'answerBotOnRequest', args: [4417, 5, 1] });

  // A held queue row says its own line.
  assert.equal(av._requestStatusView(issue({ standing: standing('reading', { line: { code: 'on_hold' } }) })).lead,
    'Not started yet · On hold until Monday: this week\'s building time is used up');

  // A person's own claim on it says who has it.
  const worked = av._requestStatusView(issue({
    in_progress: { claims: [{ username: 'evan', mine: true, claimedAt: '2026-11-05T11:00:00Z' }], sessions: [], users: [], count: 0 },
    standing: standing('building', { line: { code: 'claimed', by: 'evan' }, whoseMove: 'builder' }),
  }));
  assert.equal(worked.lead, 'You’re working on this.');

  // Read-only viewers see the sentence and no action.
  av.appData = { slug: 'example', can_collaborate: false };
  const readOnly = av._requestStatusView(issue({ standing: waits('decide', { code: 'reason', text: reason }) }));
  assert.equal(readOnly.lead, `Waiting for you to decide. Homeroom bot: ${reason}`);
  assert.equal(readOnly.action, null);
});

// #6399: #6351's reason named a limit Homeroom lifted on 6 Nov 2026. The
// card says so and offers to read the request again.
test('#6399 an out-of-date hand-back reason offers to read it again', () => {
  const av = appView();
  const stale = av._requestStatusView(issue({
    standing: standing('waiting_for_you', {
      why: 'decide', since: '2026-11-05T11:19:00Z', whoseMove: 'requester',
      line: { code: 'reason', text: 'version 3 plan cannot be read here', outdated: 'posted_plan' },
    }),
  }));
  assert.equal(stale.note, 'Homeroom bot can read posted plans now, so this may be out of date.');
  assert.equal(stale.action.label, 'Ask Homeroom bot to read this again');
  assert.deepEqual(JSON.parse(JSON.stringify(stale.action.act)), { fn: 'askBotToReadAgain', args: [4417] });
  assert.notEqual(stale.action.label, 'Ask Homeroom bot to build this');
});

// One request, one story: the status card says where it stands, in the
// standing's own words, and its button never starts the bot again.
test('the status card says what Homeroom bot is really doing, or waiting for', () => {
  const av = appView();
  const lead = (patch) => av._requestStatusView(issue(patch)).lead;
  const asks = (extra) => ({ question: null, plan: null, closeVote: null, draft: null, offers: [], reports: 0, ...extra });
  // #6210 (3 Nov 2026): the plan is public, under this card, and any member may build it.
  const plan = (mine) => standing('waiting_for_you', { why: 'plan', whoseMove: 'requester', mine, asks: asks({ plan: { version: 1, sessionId: 7, at: null, waitingGo: true } }) });
  assert.equal(lead({ standing: plan(true) }), 'Waiting for you to OK the plan.');
  assert.equal(lead({ standing: plan(false) }), 'Waiting for the plan to be OK\'d.');
  assert.equal(av._requestStatusView(issue({ standing: plan(false) })).action, null, 'Build it is on the plan, under the card');
  assert.equal(lead({ standing: standing('building', { whoseMove: 'bot' }) }), 'Building.');
  assert.equal(lead({ standing: standing('building', { whoseMove: 'bot', line: { code: 'held_waiting' } }) }),
    'Ready to build · Waiting for changes up for a vote to be decided');
  // #6156: held for its turn among the project's builds, not for a vote.
  assert.equal(lead({ standing: standing('building', { whoseMove: 'bot', line: { code: 'held_builds' } }) }),
    'Ready to build · Waiting for one of the project\'s builds to finish');
  assert.equal(lead({ standing: standing('reading', { whoseMove: 'bot', line: { code: 'queued', place: 2 } }) }), 'Not started yet. Number 2 in Homeroom bot’s line; it starts by itself.');
  // Its sentence is where the work stands: the status card says the row's
  // own words (tests/thread-status-card.test.js), and never "Plan v1 is
  // ready for comments." after them.
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', HEAD), 'utf8'), /specVersionReady|specReady/);
  assert.equal(av._requestStatusView(issue({ standing: plan(false) })).botSays, true);
  assert.equal(av._requestStatusView(issue()).botSays, false);
  // Up for a vote: the standing's words, whatever the vote panel counts.
  assert.equal(lead({ standing: standing('up_for_vote', { whoseMove: 'group' }), addressed_by: { sessionId: 9, state: 'review', prNumber: 12, title: 'Topics' } }), 'Up for a vote.');
  // Its plan waiting, and its build held, say so on the card's button too.
  const button = (s) => av._issuePrimaryActionSpec(issue({ standing: s }), { noNav: true });
  // #6210: a plan opens its request's page at the plan, for anyone.
  assert.equal(button(plan(false)).label, 'See the plan');
  assert.equal(JSON.stringify(button(plan(false)).act), JSON.stringify({ fn: 'openBotChatFromRequest', args: [issue().number, 'plan'] }));
  // #6401: See progress names the progress card, not the plan.
  assert.equal(JSON.stringify(button(standing('building', { whoseMove: 'bot' })).act), JSON.stringify({ fn: 'openBotChatFromRequest', args: [issue().number, 'progress'] }));
  assert.equal(button(standing('building', { whoseMove: 'bot', line: { code: 'held_waiting' }, mine: false })).label, 'Homeroom bot will build this');
  assert.equal(button(standing('reading', { whoseMove: 'bot', line: { code: 'queued' }, mine: false })).label, 'Homeroom bot is on it');
  // A row from an older server, with only the bot's work, reads the same way.
  assert.equal(av._issuePrimaryActionSpec(issue({ bot: { what: 'queued', plan: true, askedBy: 'sam' } }), { noNav: true }).label, 'See the plan');
  assert.equal(av._issuePrimaryActionSpec(issue({ bot: { what: 'queued', held: true } }), { noNav: true }).label, 'Homeroom bot will build this');
});

// #6401: pressing See progress from the Workshop list does not redraw the
// page when the side panel is already on it (its route is the path, the hash
// empty), lands on the card the label names even when the plan is there, and
// outlines that card.
test('#6401 See progress and See the plan land on the card their label names, without redrawing the page', () => {
  const calls = [];
  const card = (track) => ({
    getAttribute: (name) => (name === 'data-request-track' ? track : null),
    scrollIntoView: (opts) => calls.push({ card: track || 'plan', scroll: opts }),
    animate: (frames, opts) => calls.push({ card: track || 'plan', animate: opts, frames }),
  });
  const location = { hash: '', pathname: '/app/example/dev/issues/4417' };
  const query = { '.dev-request-track': card('reading'), '[data-request-plan]': card(null) };
  const av = sandboxAppView(location, query);
  av.openBotChatFromRequest(4417, 'progress');
  assert.equal(location.hash, '', 'the side panel is already on the request: no hash, no redraw');
  assert.equal(calls[0].card, 'reading');
  assert.equal(calls[0].scroll.block, 'center');
  assert.equal(calls[0].scroll.behavior, 'smooth');
  assert.equal(calls[1].card, 'reading', 'the progress card, not the plan card beside it');
  assert.equal(calls[1].animate.duration, 1600);
  assert.match(calls[1].frames[0].outline, /^3px solid /);
  assert.equal(calls[1].frames[2].outline, '3px solid transparent', 'it fades back to normal');

  // See the plan lands on the plan, with no fallback to the progress card.
  calls.length = 0;
  av.openBotChatFromRequest(4417, 'plan');
  assert.equal(location.hash, '');
  assert.deepEqual(calls.map((c) => c.card), ['plan', 'plan']);

  // From the board, the hash is written and the page draws.
  const board = { hash: '#app/example/dev/workshop', pathname: '/app/example/dev/workshop' };
  const away = sandboxAppView(board, query);
  away.openBotChatFromRequest(4417, 'progress');
  assert.equal(board.hash, '#app/example/dev/issues/4417');
});

// #6401: the progress card drawn from the board's older row (`pending`) is
// not landed on: the loop waits for the fresh row.
test('#6401 a pending progress card is waited for, not scrolled to', () => {
  const calls = [];
  const pending = {
    getAttribute: () => 'pending',
    scrollIntoView: () => calls.push('scroll'),
    animate: () => calls.push('animate'),
  };
  const av = sandboxAppView({ hash: '#app/example/dev/issues/4417', pathname: '/' },
    { '.dev-request-track': pending, '[data-request-plan]': null });
  av.openBotChatFromRequest(4417, 'progress');
  assert.deepEqual(calls, [], 'the hidden card holds its place unseen');
});

// #6387: a change whose checks failed cannot go live, however many yes votes
// it still needs; the status card says that instead of counting them. 11 Nov
// 2026: in the standing's words, the ones its change's own cards say.
test('#6387 the status card says a failing check holds the change back', () => {
  const av = appView();
  const change = { sessionId: 9, state: 'review', prNumber: 12, title: 'Topics' };
  const checking = (line) => standing('checking', { whoseMove: 'bot', line });
  const failing = av._requestStatusView(issue({ addressed_by: change, standing: checking({ code: 'checks_failing', failing: 1 }) }));
  assert.equal(failing.lead, 'Checking · 1 test failing');
  assert.equal(failing.stage, 'built');
  assert.equal(failing.action.label, 'See the change', 'nothing to build again');
  assert.equal(av._requestStatusView(issue({ addressed_by: change, standing: checking({ code: 'checks_running', minutes: 3 }) })).lead,
    'Checking · About 3 min left');
  assert.equal(av._requestStatusView(issue({ addressed_by: change })).lead, 'Up for a vote.', 'a row with no standing reads its change');
});

test('#6387 the row says a change is expected, so the page can hold its place', () => {
  const av = appView();
  assert.equal(av._requestStatusView(issue()).changeExpected, false);
  assert.equal(av._requestStatusView(issue({ addressed_by: { sessionId: 9, state: 'review', prNumber: 12 } })).changeExpected, true);
  assert.equal(av._requestStatusView(issue({ addressed_by: { sessionId: 9, state: 'underway' } })).changeExpected, true);
});

test('#6387 the page holds the change section\'s place while its thread loads', () => {
  const head = fs.readFileSync(path.join(__dirname, '..', HEAD), 'utf8');
  // #6604: the hold covers every open request now, not only one whose row
  // says a change is expected: the plan card waits for the thread, so it is
  // not drawn and then replaced by a change's line.
  assert.match(head, /const holding = !r\.status\.closed && threadRead\.loading;/);
  // The held place counts as a working section, so the status card, the plan
  // and the bot's track give way to it as they do once it has loaded.
  assert.match(head, /const working = layout\.changes\.length > 0 \|\| \(!!layout\.close && layout\.close\.status === 'open'\) \|\| holding;/);
  assert.match(head, /\) : holding \? \(\s+<ChangeSectionSkeleton \/>/);
});

// #6385: posting a plan writes a branchless planning record, and that is not
// work on the request. With the route no longer reporting it as in_progress
// or as myPrSessionId, the card reads like any request nobody has started:
// "Nobody is working on this yet." and the start it would offer anyway.
test('a request where you only posted a plan offers a start, not Continue your work', () => {
  const i18n = require('./lib/platform-i18n').englishPlatformI18n();
  const av = appView();
  const onlyPlan = issue({ in_progress: null, myPrSessionId: null });
  const view = av._requestStatusView(onlyPlan);
  assert.equal(view.lead, i18n.t('changes:request.status.lead.nobody'));
  assert.ok(view.action, 'the card still offers the next step');
  assert.notEqual(view.action.label, i18n.t('changes:request.status.action.continueWork'));
  assert.notEqual(view.action.act && view.action.act.fn, 'openChangeWorkspace',
    'nothing opens a change workspace that does not exist');
  // "Build it with your own Claude Code" is offered again, as for anyone else.
  assert.equal(view.ownAgent, true);
  av._ghIssues = [onlyPlan];
  const labels = JSON.parse(JSON.stringify(av._requestMenuItems(onlyPlan).map((item) => item.label)));
  assert.ok(!labels.includes(i18n.t('changes:issue.menu.startMore')),
    '⋯ does not offer Start more work because of a posted plan');
});

// #5987: "Build it with your own Claude Code" is offered only where starting
// work on the request is still open to this viewer.
test('the status card offers your own Claude Code only on a request still open to start', () => {
  const av = appView();
  assert.equal(av._requestStatusView(issue()).ownAgent, true);
  assert.equal(av._topicViewFor('issue', (av._ghIssues = [issue()])[0]).body.request.slug, 'example');
  assert.equal(av._requestStatusView(issue({ state: 'closed' })).ownAgent, false, 'closed');
  assert.equal(av._requestStatusView(issue({ addressed_by: { sessionId: 9, state: 'merged', prNumber: 12, title: 'T' } })).ownAgent, false, 'voted in');
  assert.equal(av._requestStatusView(issue({ addressed_by: { sessionId: 9, state: 'review', prNumber: 12, title: 'T' } })).ownAgent, false, 'waiting for approval');
  assert.equal(av._requestStatusView(issue({ bot: { what: 'building', since: null } })).ownAgent, false, 'the bot is on it');
  assert.equal(av._requestStatusView(issue({ botAwaits: { kind: 'question', messageId: 5 } })).ownAgent, false, 'the bot is waiting');
  assert.equal(av._requestStatusView(issue({ myPrSessionId: 77 })).ownAgent, false, 'your own session');
  av.appData = { slug: 'example', can_collaborate: false };
  assert.equal(av._requestStatusView(issue()).ownAgent, false, 'read-only');
});

test('⋯ holds the work rows first, then the author\'s edits and the tags', () => {
  const av = appView();
  const row = issue({ myPrSessionId: 77 });
  av._ghIssues = [row];
  const labels = JSON.parse(JSON.stringify(av._requestMenuItems(row).map((item) => item.label)));
  assert.deepEqual(labels.slice(0, 3), ['Claim it', 'Edit title', 'Edit request']);
  assert.ok(labels.includes('Set priority…') && labels.includes('Set category…') && labels.includes('Assign someone…'));
  assert.ok(labels.indexOf('Assign someone…') < labels.indexOf('Open on GitHub') || !labels.includes('Open on GitHub'));
});

test('an admin can release somebody else\'s claim from ⋯, and nobody else is offered it', () => {
  const claimed = issue({
    in_progress: { claims: [{ username: 'maya', userId: 7, mine: false, claimedAt: '2026-10-08T13:00:00Z' }], sessions: [], users: [], count: 0 },
  });
  const admin = appView('evan', { admin: true });
  admin._ghIssues = [claimed];
  assert.ok(admin._requestMenuItems(claimed).some((item) => item.label === 'Release maya’s claim'));
  const member = appView('evan');
  member._ghIssues = [claimed];
  assert.ok(!member._requestMenuItems(claimed).some((item) => /^Release/.test(item.label)));
});

test('GitHub comments become stream rows; Homeroom bot\'s spec rides as githubSpec, not as words', () => {
  const av = appView();
  const row = issue({ htmlUrl: 'https://github.com/o/r/issues/4417' });
  av._ghIssues = [row];
  av._ghComments.set(av._ghCommentsKey('example', 4417), {
    truncated: true,
    comments: [
      { id: 5, author: 'priya', body: '+1', createdAt: '2026-10-08T20:11:00Z' },
      { id: 6, author: 'usernode-bot', body: 'evan posted a spec.\n\n<details><summary>The spec</summary>\n\n# Topics\n\nThe body\n\n</details>', createdAt: '2026-10-08T19:58:25Z' },
    ],
  });
  const out = av._requestThreadRows(4417);
  assert.equal(out.truncated, true);
  assert.equal(out.htmlUrl, 'https://github.com/o/r/issues/4417');
  assert.equal(out.rows[0].kind, 'github');
  assert.equal(out.rows[0].key, '5');
  assert.equal(out.rows[0].githubSpec, null);
  assert.equal(out.rows[1].githubSpec.title, 'Topics');
  assert.equal(out.rows[1].bodyHtml, '');
  assert.equal(av._requestThreadRows(1), null, 'nothing until the comments are in hand');
});

// #6497: the request's first page brings its GitHub comments with it
// (`request_comments`), so the page's one render draws the whole discussion.
test('#6497: a request\'s first-page comments fill the cache the stream draws from', () => {
  const av = appView();
  av._ghIssues = [issue({ number: 6497, htmlUrl: 'https://github.com/o/r/issues/6497' })];
  assert.equal(av._requestThreadRows(6497), null, 'nothing until the first page lands');
  av._takeIssueComments('example', 6497, {
    truncated: false,
    comments: [{ id: 21, author: 'maztrilover', body: 'in dribs', createdAt: '2026-11-09T10:00:00Z' }],
  });
  const out = av._requestThreadRows(6497);
  assert.equal(out.rows.length, 1, 'the comments are in hand for the same render');
  assert.equal(out.rows[0].username, 'maztrilover');
  assert.equal(out.rows[0].key, '21');
  assert.equal(out.truncated, false);
  // Keyed by app, never by number alone (#4178): another app's copy is its own.
  av._takeIssueComments('other', 6497, { comments: [{ id: 22, author: 'x', body: 'y' }] });
  assert.equal(av._requestThreadRows(6497).rows[0].key, '21');
});

// #6020 / #6021: on a native request Homeroom writes its comments as
// `homeroom`, and a plan posted on the request used to be copied into one
// whole, under a <details> fold. The page drew that as a person's comment:
// raw markers, a link with the sentence's period inside it, and the whole
// plan again under the plan's own line. Shaped as on request #6019.
const URL6019 = 'https://app.onhomeroom.com/#app/usernode-2d5619/dev/issues/6019';
const LEAD = { earlier: false, placeholder: null, language: 'request', request: { loaded: true, githubMore: null } };
const oldMirror = (author, version) => `**${author}** posted a plan for this request (version ${version}). Its before/after screens are in the plan card on Homeroom: ${URL6019}.\n\n<details><summary>The plan</summary>\n\n# Discussions become threads\n\n### Now\n\n- **A public thread** lives in its community… [truncated]`;

function threadRows(comments) {
  const av = appView();
  av._ghIssues = [issue({ number: 6019 })];
  av._ghComments.set(av._ghCommentsKey('example', 6019), { truncated: false, comments });
  return av._requestThreadRows(6019).rows;
}

test('#6020: Homeroom\'s plan comments leave a request\'s stream where their own line is; Read stays', () => {
  const specs = require('../src/services/request-specs');
  const gh = threadRows([
    // The old shape, clipped by the comments route as it was on #6019.
    { id: 11, author: 'homeroom', createdAt: '2026-10-28T22:06:19.737Z', body: oldMirror('evan', 1) },
    // The new shape, exactly as a post writes it now.
    { id: 12, author: 'homeroom', createdAt: '2026-10-28T22:31:07.201Z',
      body: specs.specCommentText({ username: 'evan', version: 2, markdown: '# Discussions become threads\n\nBody', webPath: URL6019 }) },
    { id: 13, author: 'priya', createdAt: '2026-10-28T22:40:00Z', body: '**evan** posted a plan for this request (version 9) is what I would say' },
  ]);
  assert.deepEqual({ ...gh[0].planMirror }, { author: 'evan', version: 1 });
  assert.equal(gh[0].githubSpec.title, 'Discussions become threads', 'the old fold is read as a plan, not as words');
  assert.equal(gh[0].bodyHtml, '');
  assert.deepEqual({ ...gh[1].planMirror }, { author: 'evan', version: 2 });
  assert.equal(gh[1].githubSpec, null, 'the new comment carries no plan');
  assert.equal(gh[2].planMirror, null, 'a person\'s comment is never taken for one');

  const messages = [
    row({ id: 1, kind: 'spec_share', specShare: specShare(1), at: '2026-10-28T22:06:19.700Z' }),
    { ...gh[0] },
    row({ id: 2, kind: 'spec_share', specShare: specShare(2), at: '2026-10-28T22:31:07.198Z' }),
    { ...gh[1] },
    { ...gh[2], bodyHtml: '<p>I agree</p>' },
  ];
  const { requestStream } = loadTsx(MODEL);
  const out = requestStream(messages);
  assert.deepEqual(out.rows.map((m) => m.kind), ['spec_share', 'spec_share', 'github']);
  assert.equal(out.specs.length, 1, 'one card, the posting\'s own');

  const html = renderComponent(TRANSCRIPT, 'RequestRows', { view: { lead: LEAD, messages } });
  assert.doesNotMatch(html, /&lt;details&gt;|&lt;summary&gt;/, 'no raw markers');
  assert.doesNotMatch(html, /posted a plan for this request/, 'the comment is not drawn under its own line');
  assert.equal((html.match(/data-request-event="spec"/g) || []).length, 2, 'each version keeps its line');
  assert.match(html, /<b>evan<\/b> posted plan v2[\s\S]*?>Read</);
  assert.match(html, /<span>1 reply<\/span>/, 'only the person counts as a reply');
});

test('#6020: one person\'s plan line never hides another\'s comment, nor another version\'s', () => {
  const specs = require('../src/services/request-specs');
  // Priya's line went out; evan's did not, so his comment carries his plan
  // (specCommentText's announced: false) and is the only word of it.
  const gh = threadRows([
    { id: 21, author: 'homeroom', createdAt: '2026-10-28T22:00:01Z',
      body: specs.specCommentText({ username: 'priya', version: 1, markdown: '# Priya plan\n\nP', webPath: URL6019 }) },
    { id: 22, author: 'homeroom', createdAt: '2026-10-28T22:10:01Z',
      body: specs.specCommentText({ username: 'evan', version: 3, markdown: '# Evan plan\n\nThe body', webPath: URL6019, announced: false }) },
    { id: 23, author: 'homeroom', createdAt: '2026-10-28T22:20:01Z',
      body: specs.specCommentText({ username: 'priya', version: 2, markdown: '# Priya plan\n\nP2', webPath: URL6019 }) },
  ]);
  const messages = [
    row({ id: 1, kind: 'spec_share', specShare: specShare(1, { sharedBy: 'priya', sessionId: 1, title: 'Priya plan' }), at: '2026-10-28T22:00:00Z' }),
    { ...gh[0] },
    { ...gh[1] },
    { ...gh[2], bodyHtml: '<p>priya v2 link</p>' },
  ];
  const { requestStream } = loadTsx(MODEL);
  const out = requestStream(messages);
  assert.deepEqual(out.rows.map((m) => m.key || m.kind), ['spec_share', '22', '23'],
    'only priya\'s v1 comment, whose line is there, leaves');
  const evan = out.specs.find((c) => c.title === 'Evan plan');
  assert.ok(evan, 'evan\'s plan is a card of its own');
  assert.equal(evan.by, 'evan', 'by the person who posted it, not by `homeroom`');
  assert.equal(evan.read.kind, 'text');
  assert.equal(evan.read.markdown, 'The body', 'readable from the comment itself');

  const html = renderComponent(TRANSCRIPT, 'RequestRows', { view: { lead: LEAD, messages } });
  assert.match(html, /<b>evan<\/b> posted plan v3[\s\S]*?>Read</, 'evan\'s plan line, with its Read');
  assert.match(html, /priya v2 link/, 'a link-only comment with no line of its own stays');
});

test('#6020: Homeroom bot\'s own plan comment keeps its questions before the fold', () => {
  // Homeroom bot writes its plan with the choices it is asking about before
  // the fold (homeroom-bot-live.js planCommentText). On a native request it
  // is `homeroom` too; it is not a posted plan's comment, so it stays whole.
  const live = require('../src/services/homeroom-bot-live');
  const body = live.planCommentText({
    spec: '# Leaderboard\n\nThe body',
    questions: [{ question: 'Who shows on the leaderboard?', answers: ['Everyone who played this week'] }],
  });
  const gh = threadRows([{ id: 31, author: 'homeroom', createdAt: '2026-10-28T22:00:01Z', body }]);
  assert.equal(gh[0].planMirror, null);
  assert.equal(gh[0].githubSpec, null);
  assert.match(gh[0].bodyHtml, /Who shows on the leaderboard\?/);
  assert.match(gh[0].bodyHtml, /Everyone who played this week/);
  const { requestStream } = loadTsx(MODEL);
  const out = requestStream([row({ id: 1, kind: 'spec_share', specShare: specShare(1) }), gh[0]]);
  assert.equal(out.rows.length, 2, 'not taken for a person\'s plan comment');
});

test('#6020: with no posting in the thread, Homeroom\'s plan comment stays, as its one line and link', () => {
  const specs = require('../src/services/request-specs');
  const { requestStream } = loadTsx(MODEL);
  const mirror = row({ kind: 'github', key: '12', username: 'homeroom', planMirror: { author: 'evan', version: 1 },
    bodyHtml: '<p>link</p>', text: specs.specCommentText({ username: 'evan', version: 1, markdown: '# T', webPath: 'https://h.example/x' }) });
  const out = requestStream([row({ id: 1 }), mirror]);
  assert.equal(out.rows.length, 2, 'it is the only word of the plan, so it is kept');
});

function groupChat() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'group-chat.js'), 'utf8');
  const sandbox = {
    location: { search: '', protocol: 'http:', host: 'localhost' }, URLSearchParams,
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: () => ({ style: {} }) },
    window: { matchMedia: () => ({ matches: false }) }, navigator: {},
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    App: { user: { id: 1, username: 'alice' } }, console,
    setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, JSON,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(`${src}\nglobalThis.__M = { GroupChat };`, sandbox);
  return sandbox.__M.GroupChat;
}

test('GitHub comments are slotted into the thread by time, and the thread\'s own order is kept', () => {
  const GroupChat = groupChat();
  const hr = [
    { id: 1, at: '2026-10-08T09:00:00Z' },
    { id: 2, at: '2026-10-08T11:00:00Z' },
    // Same instant as the one before it, and then an older one: a run the
    // repeat fold reads in the server's order.
    { id: 3, at: '2026-10-08T11:00:00Z' },
    { id: 4, at: '2026-10-08T10:59:00Z' },
  ];
  const gh = [{ key: 'b', at: '2026-10-08T12:00:00Z' }, { key: 'a', at: '2026-10-08T10:00:00Z' }];
  const merged = JSON.parse(JSON.stringify(GroupChat._mergeByTime(hr, gh).map((r) => r.id || r.key)));
  assert.deepEqual(merged, [1, 'a', 2, 3, 4, 'b']);
});

// #6497: a request's first page is read whole (the server's 500 ceiling) and
// carries its comments, which are taken before the one render — no separate
// comments fetch after paint.
test('#6497: a request\'s first page takes its comments in the same read', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'group-chat.js'), 'utf8');
  const taken = [];
  const urls = [];
  const payload = {
    truncated: false,
    comments: [{ id: 7, author: 'maztrilover', body: 'in dribs', createdAt: '2026-11-09T10:00:00Z' }],
  };
  const sandbox = {
    location: { search: '', protocol: 'http:', host: 'localhost' }, URLSearchParams,
    document: {
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      addEventListener() {}, createElement: () => ({ style: {} }), visibilityState: 'visible',
    },
    window: { matchMedia: () => ({ matches: false }) }, navigator: {},
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    App: { user: { id: 1, username: 'alice' } },
    AppView: { _takeIssueComments: (slug, ref, data) => taken.push([slug, ref, data]) },
    fetch: async (url) => {
      urls.push(url);
      return {
        ok: true, headers: { get: () => null }, text: async () => '',
        json: async () => ({
          messages: [{ id: 1, content: 'hi', msg_type: 'message', at: '2026-11-09T10:00:00Z' }],
          has_more_before: false,
          has_more_after: false,
          request_comments: payload,
        }),
      };
    },
    console, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, JSON,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(`${src}\nglobalThis.__M = { GroupChat };`, sandbox);
  const GroupChat = sandbox.__M.GroupChat;
  GroupChat.appSlug = 'homeroom';
  await GroupChat.loadThreadHistory('issue', 6497);
  const page = urls.find((u) => u.includes('/messages?'));
  assert.equal(page, '/api/apps/homeroom/messages?thread_type=issue&thread_ref=6497&limit=500',
    'one read asks for the whole discussion');
  assert.deepEqual(taken, [['homeroom', 6497, payload]],
    'the comments are in hand before the render, from that same answer');
  assert.equal(urls.filter((u) => u.includes('/github-issues/')).length, 0,
    'no separate comments request');
});

// ── F18 (#5683): the bar names the request, and the plan card wraps ────

test('the bar shows the request\'s own title under a kicker that says its number and how it ended', () => {
  const { RequestBar } = loadTsx(HEAD);
  const bar = (status) => renderToHtml(createElement(RequestBar, { r: requestView(status) }));
  const open = bar({});
  assert.match(open, /<div class="messages-thread-kicker" data-request-kicker="">Request #4417<\/div>/);
  assert.match(open, /<div class="messages-thread-name line-clamp-2 dev-request-bar-title">Add topics as discussion containers<\/div>/,
    'the request\'s own title, up to two lines');
  assert.match(open, /messages-thread-sub" data-request-category="">Communities &amp; projects<\/div>/, 'the category stays under it');
  assert.match(bar({ stage: 'voted' }), /data-request-kicker="">Request #4417 · done<\/div>/);
  // 10 Dec 2026: a closed request's pill says Closed, so its kicker does not.
  assert.match(bar({ closed: 'This request was closed by vote.' }), /data-request-kicker="">Request #4417<\/div>/);
  // The title the root post draws is unchanged (the declared check reads it).
  const page = renderComponent(HEAD, 'RequestHead', { r: requestView() });
  assert.match(page, /<h1 class="dev-request-title" data-issue-title="4417">Add topics as discussion containers<\/h1>/);
});

test('the request bar publishes the page\'s pill and its ⋯ key for the column beside the bot page (#6431)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', HEAD), 'utf8');
  // The bar itself does not change: the column's heading draws the pill and
  // the rows beside the bot page, and this is what tells it which.
  assert.match(src, /const menuKey = r\.menuKey \|\| threadMenu \? requestMenuKey\(r\.menuKey, r\.number\) : null;/);
  assert.match(src, /usePanelHead\(\{ kind: 'request', pill, menuKey, title: closing \? shown : null \}\);/);
  assert.match(src, /<CardMenuButton menuKey=\{menuKey\} label=\{t\('project:topic\.request\.bar\.more'\)\} \/>/, 'the page\'s ⋯ carries the same key it publishes');
  const store = fs.readFileSync(path.join(__dirname, '..', 'frontend/src/features/side-panel/head-store.ts'), 'utf8');
  assert.match(store, /if \(!isEmbeddedPanel\(\)\) return undefined;/,
    'and nothing is published where the page keeps its own bar');
});

test('the plan card\'s title and byline wrap in full rather than being cut off', () => {
  const html = renderComponent(HEAD, 'SpecCard', { card: {
    key: 's7296', title: 'Let cashiers split one bill between two payment methods', version: 1,
    by: 'Homeroom bot', at: '2026-10-08T14:01:11Z', time: '2 days ago', timeTitle: 'Oct 8, 2026',
    read: { kind: 'text', title: 'x', markdown: '', html: '' },
  } });
  assert.doesNotMatch(html, /line-clamp-2|truncate/, 'nothing is clamped or ellipsised');
  assert.match(html, /class="text-base font-semibold text-zinc-900 dark:text-zinc-100 break-words">Let cashiers split/);
  assert.match(html, /dark:text-zinc-400 break-words">by Homeroom bot · <time/, 'Homeroom bot by name');
});

test('a plan Homeroom bot shared reads "Homeroom bot", not "homeroom_bot"', () => {
  const { requestStream } = loadTsx(MODEL);
  const out = requestStream([row({ id: 1, kind: 'spec_share', specShare: specShare(1, { sharedBy: 'homeroom_bot' }) })]);
  assert.equal(out.specs[0].by, 'Homeroom bot');
});

// #6439: a vote to close a request is read on the request's page. Once it
// has ended the card stays there and says how it ended, so the layout keeps
// the latest ended close (the open one always wins) out of the list below.
test('#6439 a request\'s page keeps the latest vote to close, open or ended', () => {
  const { threadLayout, requestPill } = loadTsx('frontend/src/features/dev-board/topic/thread-model.ts');
  const here = { type: 'request', id: 1 };
  const payload = (items) => ({
    thread: { id: 1, number: 4417, kind: 'work', lead: 'request', title: 'Add topics', state: 'open' },
    items, follow: null,
  });
  const old = { type: 'close', id: 40, number: null, title: 'Close #4417', status: 'closed', replies: 2, outcome: 'closed' };
  const newer = { type: 'close', id: 41, number: null, title: 'Close it again', status: 'closed', replies: 0, outcome: 'kept' };
  const open = { type: 'close', id: 42, number: null, title: 'Close it', status: 'open', replies: 0, outcome: null };

  const ended = threadLayout(payload([old]), here);
  assert.equal(ended.close && ended.close.id, 40, 'an ended vote keeps its card');
  assert.ok(!ended.listed.some((i) => i.id === 40), 'and is not listed a second time');
  assert.equal(requestPill(ended, null, (id) => id), null, 'the header does not say a vote is on');

  const many = threadLayout(payload([old, newer]), here);
  assert.equal(many.close && many.close.id, 41, 'the latest ended vote is the one drawn');
  assert.deepEqual(many.listed.map((i) => i.id), [40], 'older ended votes stay in the list below');

  const live = threadLayout(payload([old, open]), here);
  assert.equal(live.close && live.close.id, 42, 'an open vote wins over an ended one');
  assert.deepEqual(live.listed.map((i) => i.id), [40]);
  assert.equal(requestPill(live, null, (id) => id).key, 'close', 'the header says a vote is on');
});

// #6594: once a change has the votes its rule needs, the request's header
// says Approved (in Going live's tone) instead of asking for a vote, and the
// change's row in the thread says Approved too.
test('#6594 an approved change says Approved in the header and the list', () => {
  const { threadLayout, requestPill, threadRows } = loadTsx('frontend/src/features/dev-board/topic/thread-model.ts');
  const here = { type: 'request', id: 1 };
  const payload = (items) => ({
    thread: { id: 1, number: 4417, kind: 'work', lead: 'request', title: 'Add topics', state: 'open' },
    items, follow: null,
  });
  const change = {
    type: 'change', id: 7, number: 6569, title: 'Sort every project', status: 'promoted',
    state: 'review', replies: 0, approved: true, ready: true,
  };
  const layout = threadLayout(payload([change]), here);
  const pill = requestPill(layout, null, (id) => id);
  assert.equal(pill.key, 'approved');
  assert.equal(pill.label, 'project:topic.thread.pill.approved');
  assert.equal(pill.tone, 'progress', 'Approved takes Going live’s look');
  assert.equal(pill.spinner, true);
  const rows = threadRows(payload([change]), here);
  assert.ok(rows[0].facts.some((f) => f.id === 'project:topic.thread.state.approved'), 'the row says Approved');
  // 11 Nov 2026 (one model): the header reads the request's standing.
  // #6695: while its own tests run it says Checking; Approved is kept for
  // waiting on GitHub's required checks. A change merely going live keeps
  // Going live.
  const standing = (stage, code) => ({
    stage, why: null, reason: null, line: { code }, whoseMove: null, since: null,
    words: { stage: { id: code === 'github_checks' ? 'core:work.stage.approved'
      : code === 'approved_checking' ? 'core:work.stage.checking' : 'core:work.stage.goingLive' },
      stageOthers: { id: 'core:work.stage.approved' }, line: null },
    change: { id: 7, number: 6569, status: 'promoted', voteOpen: false },
  });
  const checking = requestPill(layout, standing('checking', 'approved_checking'), (id) => id);
  assert.equal(checking.key, 'checking');
  // 19 Nov 2026, the one rule: in the row's own words.
  assert.equal(checking.label, 'core:work.stage.checking');
  assert.equal(checking.tone, 'progress', 'Checking takes the in-progress look');
  assert.equal(checking.spinner, true);
  assert.equal(requestPill(layout, standing('going_live', 'github_checks'), (id) => id).key, 'approved');
  assert.equal(requestPill(layout, { ...standing('going_live', 'none'), line: null }, (id) => id).key, 'going_live');
  // A change still asking for its vote keeps today's pill and row.
  const voting = threadLayout(payload([{ ...change, approved: false }]), here);
  assert.equal(requestPill(voting, null, (id) => id).key, 'vote');
  assert.ok(threadRows(payload([{ ...change, approved: false }]), here)[0].facts
    .some((f) => f.id === 'project:topic.thread.state.voting'));
});

test('#6439 a close vote\'s home is its request, and a rename keeps its own page', async () => {
  const seen = [];
  const av = sandboxAppView({ hash: '#app/example/dev/workshop', pathname: '/app/example/dev/workshop' }, {}, async (url) => {
    seen.push(url);
    if (url.includes('/governance/40')) {
      return { ok: true, json: async () => ({ proposal: { kind: 'close_issue', payload: { issueNumber: 4417 } } }) };
    }
    if (url.includes('/governance/41')) {
      return { ok: true, json: async () => ({ proposal: { kind: 'rename', payload: { newName: 'Topics' } } }) };
    }
    return { ok: false, json: async () => null };
  });
  assert.equal(await av._closeVoteHomeOf(40), 4417, 'a close vote opens the request');
  assert.equal(await av._closeVoteHomeOf(41), null, 'a rename keeps its governance page');
  assert.match(seen.find((u) => u.includes('/governance/40')), /^\/api\/apps\/example\/governance\/40$/);
  // The row is read once; asking again is the same answer, not a second call.
  assert.equal(await av._closeVoteHomeOf(40), 4417);
  assert.equal(seen.filter((u) => u.includes('/governance/40')).length, 1);
});

// #6439: once a vote to close has ended its card stays on the request's page
// and says how it ended, with no vote buttons and its replies under it.
test('#6439 an ended vote to close says how it ended and keeps its replies', () => {
  const changes = 'frontend/src/features/dev-board/topic/thread-changes.tsx';
  const view = (outcome, status = 'closed') => {
    const close = {
      type: 'close', id: 40, number: null, title: 'Close it', status,
      reason: 'Covered by #6438.', by: 'evan', myVote: 'yes', replies: 3, outcome,
      folded: [
        { id: 1, username: 'evan', text: '#6438 covers the rename and the link.' },
        { id: 2, username: 'ada', text: 'Agreed, closing makes sense.' },
      ],
    };
    const data = {
      thread: { id: 1, number: 4417, kind: 'work', lead: 'request', title: 'Add topics', state: 'closed' },
      items: [close], follow: null,
    };
    return renderComponent(changes, 'ThreadChanges', {
      slug: 'example', data, number: 4417, changes: [], close, onChanged() {},
    });
  };
  const closed = view('closed');
  assert.match(closed, /data-done="true"/, 'the card is drawn as done');
  assert.doesNotMatch(closed, /data-vote-btn=/, 'no Vote once it has ended');
  assert.match(closed, /<div class="dev-thread-foot" data-thread-foot="close"/, 'the change page\'s bar, saying how it ended');
  assert.match(closed, /Closed by vote\./, 'it says how it ended');
  assert.match(closed, /data-thread-fold="close:40"/, 'its replies are shown under it');
  assert.match(closed, /msgx-thread-line/);
  assert.match(closed, /#6438 covers the rename and the link\./);
  assert.match(closed, /Show all replies/, 'the rest are one tap away');
  assert.match(closed, /Covered by #6438\./, 'the reason stays');
  assert.doesNotMatch(closed, /<button[^>]*>Covered by #6438\./, 'and is plain text, not a link back to the old page');
  assert.match(view('kept'), /Kept open\./);
  assert.match(view('elsewhere'), /Ended: the request closed another way\./);
  // While it is open, the bar carries the change page's one Vote, which
  // opens the same picker and sends castIssueVote.
  const open = view(undefined, 'open');
  assert.match(open, /data-change-gate="close" data-done="false"/);
  assert.match(open, /<div class="dev-thread-foot" data-thread-foot="close"[\s\S]*class="dev-vote-btn dev-vote-btn-yes" data-vote-btn="yes" aria-haspopup="dialog"/,
    'the viewer\'s Yes is the Vote\'s face');
  assert.doesNotMatch(open, /data-close-vote=/, 'no Yes and No of its own');
});

// T2.5 (19 Nov 2026): a person's own session on a request dropped the stored
// row's words whatever the row said: a request whose change was taking its
// screenshots read "Somebody started on this" from a session that had
// stopped moving. The person's sentence stands only where the row says the
// same (somebody is building it) or that nobody has started.
test('T2.5: a person\'s session no longer hides the stored row\'s words', () => {
  const av = appView();
  const session = (status) => ({
    count: 1, users: ['maya'], peopleTotal: 1, mine: false, claims: [], target: null,
    sessions: [{ sessionId: 100, username: 'maya', mine: false, status, busy: false, lastActivityAt: '2026-11-05T11:00:00Z' }],
  });
  const shots = av._requestStatusView(issue({
    in_progress: session('paused'),
    standing: standing('checking', { line: { code: 'shots' } }),
  }));
  assert.equal(shots.lead, 'Taking screenshots · Tests passed: only the before and after screenshots are left');
  // The row says a person has it: their own sentence.
  const theirs = av._requestStatusView(issue({
    in_progress: session('active'),
    standing: standing('building', { line: { code: 'claimed', by: 'maya' }, whoseMove: 'builder' }),
  }));
  assert.doesNotMatch(theirs.lead, /maya is building it/);
  assert.match(theirs.lead, /maya/);
  // Nobody has started on it, by the row: their sentence too.
  const idle = av._requestStatusView(issue({ in_progress: session('active'), standing: standing('reading', { line: { code: 'waiting' } }) }));
  assert.match(idle.lead, /maya/);
});

// #7216: a vote's reason on a request's thread is the voter's ordinary post,
// with the change page's own vote line above it ("evan voted no"), never the
// words swallowed into the vote line or shown with no sign they came with a
// vote. A No on Homeroom bot's change is handed to the bot as the voter's own
// reply (routes/votes.js), and the vote row names it (`event.reasonMessageId`);
// a Yes (or a No that stayed) keeps its reason on the vote row itself.
const changeOf7213 = { sessionId: 7213 };
const onChange = (patch) => row({ changeOf: changeOf7213, ...patch });
const voteEvent = (patch) => ({
  sessionId: '7213', prNumber: '7213', title: '', actor: '', sender: '', mine: false,
  force: false, votes: '', icon: null, here: true, ...patch,
});
const noVote = (patch) => onChange({
  id: 12, kind: 'vote', username: '', systemText: 'evan voted no on PR #7213',
  at: '2026-10-08T10:12:30Z', bodyHtml: '', text: '',
  event: voteEvent({ type: 'vote', actor: 'evan', vote: 'no', reason: '', ...patch }),
});
const reasonReply = (patch) => onChange({
  id: 11, kind: 'message', username: 'evan', at: '2026-10-08T10:12:00Z',
  text: 'I do not agree with the approach. Sorting should happen on the server.',
  bodyHtml: '<p>I do not agree with the approach. Sorting should happen on the server.</p>',
  ...patch,
});

test('#7216 requestVotePosts: a handed-off No becomes its note above the voter\'s own reply', () => {
  const { requestVotePosts } = loadTsx(CHANGE_MODEL);
  const reply = reasonReply({});
  const vote = noVote({ reasonMessageId: 11 });
  const out = requestVotePosts([reply, vote]);
  assert.equal(out.length, 2, 'the reply is drawn once, under its note');
  assert.equal(out[0].voteNote, true, 'the vote row is the note');
  assert.equal(out[0].id, 12);
  assert.equal(out[0].event.reason, '', 'the reason is not swallowed into the line');
  assert.equal(out[1], reply, 'the reply itself is the post, unchanged');
});

test('#7216 requestVotePosts: a vote whose reason is on its row becomes a note and a post', () => {
  const { requestVotePosts } = loadTsx(CHANGE_MODEL);
  const vote = onChange({
    id: 14, kind: 'vote', username: '', systemText: 'ana voted yes: “Small and right.”',
    at: '2026-10-08T10:30:00Z', bodyHtml: '', text: '',
    event: voteEvent({ type: 'vote', actor: 'ana', vote: 'yes', reason: 'Small and right.' }),
  });
  const out = requestVotePosts([vote]);
  assert.equal(out.length, 2);
  assert.equal(out[0].voteNote, true);
  assert.equal(out[0].event.reason, '');
  assert.equal(out[1].kind, 'message');
  assert.equal(out[1].username, 'ana');
  assert.equal(out[1].text, 'Small and right.');
  assert.equal(out[1].bodyHtml, '<p>Small and right.</p>');
  assert.equal(out[1].voteReasonPost, true, 'a post made from a vote is not a reply of the thread');
  assert.equal(out[1].id, null, 'it is no message of its own');
  // #7221: the note above names the change, so the post is not tagged again.
  assert.equal(out[1].changeOf, null, 'the note carries the change');
});

test('#7216 requestVotePosts: an older No pairs with the voter\'s message directly before it, within two minutes', () => {
  const { requestVotePosts } = loadTsx(CHANGE_MODEL);
  const joinable = requestVotePosts([reasonReply({}), noVote({})]);
  assert.equal(joinable.length, 2);
  assert.equal(joinable[0].voteNote, true);
  assert.equal(joinable[1].id, 11);

  const keep = (rows) => {
    const out = requestVotePosts(rows);
    assert.equal(out.length, rows.length, 'nothing is paired');
    assert.ok(out.every((m, i) => m === rows[i]), 'every row keeps its object');
    assert.ok(!out.some((m) => m.voteNote || m.voteReasonPost), 'no note and no post');
  };
  // Somebody else wrote it.
  keep([reasonReply({ username: 'maya' }), noVote({})]);
  // Too old to be the vote's reason.
  keep([reasonReply({ at: '2026-10-08T10:09:00Z' }), noVote({})]);
  // Written on another change.
  keep([reasonReply({ changeOf: { sessionId: 9999 } }), noVote({})]);
  // Another row sits between them.
  keep([reasonReply({}), onChange({ id: 13, at: '2026-10-08T10:12:10Z' }), noVote({})]);
  // A Yes with no id is never paired from position alone.
  keep([reasonReply({}), noVote({ vote: 'yes' })]);
  // A deleted message is never a reason.
  keep([reasonReply({ deleted: true }), noVote({})]);
  // A vote with no reason, and a plain message, are left as they are.
  keep([reasonReply({}), noVote({ vote: 'yes' })]);
});

test('#7216 requestVotePosts: a plain message with no vote is returned as the same object', () => {
  const { requestVotePosts } = loadTsx(CHANGE_MODEL);
  const alone = reasonReply({});
  const out = requestVotePosts([alone]);
  assert.equal(out.length, 1);
  assert.equal(out[0], alone);
});

test('#7216 RequestRows: a vote reason is the voter\'s own post, with the vote line above it and the change tag', () => {
  const model = loadTsx(MODEL);
  model.publishRequestChanges(7213, [{ id: 7213, number: 7213, title: 'Tidy the request rows' }]);
  const view = {
    lead: { earlier: false, placeholder: null, language: 'request', request: { loaded: true, githubMore: null } },
    messages: [
      row({ id: 10, kind: 'message', username: 'maya', text: 'Could the list keep its order after a refresh?',
        bodyHtml: '<p>Could the list keep its order after a refresh?</p>', at: '2026-10-08T09:40:00Z' }),
      reasonReply({}),
      noVote({ reasonMessageId: 11 }),
      onChange({ id: 14, kind: 'vote', username: '', systemText: 'ana voted yes: “Small and right.”',
        at: '2026-10-08T10:30:00Z',
        event: voteEvent({ type: 'vote', actor: 'ana', vote: 'yes', reason: 'Small and right.' }) }),
      onChange({ id: 15, kind: 'message', username: 'maya', text: 'Looks fine on my phone.',
        bodyHtml: '<p>Looks fine on my phone.</p>', at: '2026-10-08T10:35:00Z' }),
    ],
  };
  const html = renderComponent(TRANSCRIPT, 'RequestRows', { view }, { stubs: { '../dev-board/topic/request-model': model } });
  // #7221: the note above the post names the change in its own sentence, and
  // still carries no reason of its own.
  assert.match(html, /class="gc-msg-system dev-request-event dev-request-vote-note" data-msg-id="12"[^>]*data-change-event="vote"[\s\S]*?<b>evan<\/b> voted no[\s\S]*?dev-request-vote-note-on[^>]*> · on Change #7213</);
  assert.doesNotMatch(html, /dev-request-vote-note[\s\S]{0,240}dev-change-event-reason/, 'the reason is not drawn inside the line');
  // The reason is evan's ordinary post, name and all; the change is named on
  // the note above it, so the post shows only its time.
  // Dedupe step 2: a post is Messages' own row (an <article>, the chat's
  // hooks among its attributes).
  assert.match(html, /<article data-msg-id="11"[^>]*data-username="evan"[^>]*class="[^"]*\bgc-msg\b[\s\S]*?I do not agree with the approach\. Sorting should happen on the server\./);
  assert.doesNotMatch(html.split('data-msg-id="11"')[1].split('data-msg-id="14"')[0], /gc-msg-on-change/, 'evan\'s post is not tagged twice');
  // The vote row itself is not a bubble.
  assert.doesNotMatch(html, /<article data-msg-id="12"[^>]*class="[^"]*\bgc-msg\b/, 'the vote is a note, not a bubble');
  // A Yes that kept its reason on its row reads the same way.
  assert.match(html, /data-msg-id="14"[^>]*data-change-event="vote"[\s\S]*?<b>ana<\/b> voted yes[\s\S]*?dev-request-vote-note-on[^>]*> · on Change #7213</);
  assert.match(html, /<article data-msg-id=""[^>]*data-username="ana"[^>]*class="[^"]*\bgc-msg\b[\s\S]*?Small and right\./);
  assert.doesNotMatch(html.split('data-msg-id=""')[1].split('data-msg-id="15"')[0], /gc-msg-on-change/, 'ana\'s post is not tagged twice');
  // A plain reply on the change is still a message, with its tag.
  assert.match(html, /data-msg-id="15" data-username="maya"[\s\S]*?gc-msg-on-change[^>]*>on Change #7213<[\s\S]*?Looks fine on my phone\./);
  // The change is named once per entry: the two notes and maya's reply.
  assert.equal((html.match(/on Change #7213/g) || []).length, 3, 'the reason post never repeats the note\'s tag');
});

// #7221: the change on a vote's line wraps as one piece, so a narrow line
// never begins with a lone "·".
test('#7221: the change on a vote\'s note never breaks onto its own line', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'app.css'), 'utf8');
  assert.match(css, /\.dev-request-vote-note-on\s*\{[^}]*white-space:\s*nowrap/);
});


// 10 Dec 2026 (the opened iPhone Duo, about 890px wide): a request's or a
// change's page sat in the project page's 24px gutter with its own 12px
// inside it, 36px of bare page each side of one column. From 768px it keeps
// 16px each side, up to its two columns' 1132px; only the sides move, so the
// reply box widens with the column and its foot is untouched.
test('a request\'s or a change\'s page keeps 16px each side from 768px', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'app.css'), 'utf8');
  const at = css.indexOf('/* A REQUEST\'S OR A CHANGE\'S PAGE KEEPS 16PX EACH SIDE');
  assert.ok(at > 0, 'the rule is in app.css');
  const block = css.slice(at, css.indexOf('\n}\n', at) + 3);
  assert.match(block, /@media \(min-width: 768px\) \{/);
  assert.match(block, /#app-view\[data-app-surface="platform"\] > #app-content:has\(#dev-topic-thread:not\(\.dev-ws-side-page\) > \.dev-request:is\(\[data-thread-page="request"\], \[data-thread-page="change"\]\)\) \{ padding-inline: 0; \}/,
    'the project page\'s gutter steps aside for the thread page');
  assert.match(block, /#dev-topic-thread:not\(\.dev-ws-side-page\) > \.dev-request:is\(\[data-thread-page="request"\], \[data-thread-page="change"\]\) \{ padding-inline: 16px; \}/,
    'and the page keeps 16px each side');
  assert.doesNotMatch(block, /padding-(?:block|bottom)|margin-(?:block|bottom)|composer/, 'nothing about the reply box or its foot');
});
