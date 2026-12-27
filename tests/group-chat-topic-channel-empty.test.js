'use strict';

// #5683 (UX audit F18/F19): what a request's chat says, and what an empty
// topic channel says.
//
//   * an empty topic channel invites the first post, centred, with its name
//     and what it is for — and the same block without the invitation for a
//     viewer who cannot post;
//   * Homeroom bot's rows wear its name and logo, not "homeroom_bot" and a
//     letter tile;
//   * (the inline vote card's tally-in-words test lived here until #6236
//     retired that row; the vote card that replaced it is pinned in
//     tests/vote-row-card.test.js.)
//
// Run with: node --test tests/group-chat-topic-channel-empty.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { loadTsx, renderComponent, renderToHtml, createElement } = require('./lib/render-tsx');
const { englishPlatformI18n, message } = require('./lib/platform-i18n');

const TRANSCRIPT = 'frontend/src/features/group-chat/transcript.tsx';

const rowBase = {
  id: 5, kind: 'message', username: 'evan', time: '10:00', timeTitle: 't', bodyHtml: '<p>hi</p>', systemText: '',
  mine: false, editedTitle: null, unread: false, bookmarked: false, canEdit: false, flash: false,
  showEdit: false, showBookmark: false, showReact: false, quote: null, reactions: [],
  attachments: [], voteRowClass: '', voteRef: null, specShare: null, event: null, eventHref: null,
};

const lead = (emptyChannel) => ({
  earlier: false, placeholder: null, emptyChannel, markers: null, unread: null, error: null,
});

test('an empty topic channel invites the first post: its name, what it is for, and why', () => {
  const html = renderComponent(TRANSCRIPT, 'TranscriptRows', {
    source: 'main',
    view: { lead: lead({ handle: 'onboarding', about: 'How new people get going', canPost: true }), messages: [] },
  });
  assert.match(html, /<div class="gc-channel-empty" data-channel-empty="onboarding">/);
  assert.match(html, /class="gc-channel-empty-hash" aria-hidden="true">#<\/span>/);
  assert.match(html, /gc-channel-empty-title">Start #onboarding<\/div>/);
  assert.match(html, /gc-channel-empty-about">How new people get going<\/p>/);
  assert.match(html, /gc-channel-empty-invite">Ideas posted here can become requests\.<\/p>/);
  assert.doesNotMatch(html, /Nothing said here yet/, 'the corner line is gone');
});

test('someone who cannot post reads the same block, saying nothing is there yet', () => {
  const html = renderComponent(TRANSCRIPT, 'TranscriptRows', {
    source: 'main',
    view: { lead: lead({ handle: 'onboarding', about: 'How new people get going', canPost: false }), messages: [] },
  });
  assert.match(html, /<div class="gc-channel-empty" data-channel-empty="onboarding">/);
  assert.match(html, /gc-channel-empty-title">Nothing said here yet\.<\/div>/);
  assert.match(html, /gc-channel-empty-about">How new people get going<\/p>/);
  assert.doesNotMatch(html, /Start #onboarding|can become requests/);
});

test('a channel with rows draws no invitation', () => {
  const html = renderComponent(TRANSCRIPT, 'TranscriptRows', {
    source: 'main',
    view: { lead: lead({ handle: 'onboarding', about: '', canPost: true }), messages: [rowBase] },
  });
  assert.doesNotMatch(html, /gc-channel-empty/);
});

test('Homeroom bot\'s row wears its name and its logo, and keeps the raw username in data-username', () => {
  const { MessageRow } = loadTsx(TRANSCRIPT);
  for (const username of ['homeroom_bot', 'usernode-bot']) {
    const html = renderToHtml(createElement(MessageRow, { msg: { ...rowBase, username } }));
    assert.match(html, /data-username="(?:homeroom_bot|usernode-bot)"/, 'data-username stays raw');
    assert.match(html, /<img[^>]*src="\/brand\/homeroom-mark\.png"[^>]*data-bot-avatar=""/, `${username}: the Homeroom mark`);
    // Dedupe step 2: the row is Messages' own, so the bot also wears its AI badge.
    assert.match(html, /<span dir="auto" class="messages-message-author ">Homeroom bot<\/span><span class="messages-bot-badge">AI<\/span>/, `${username}: named as Messages names it`);
  }
  const person = renderToHtml(createElement(MessageRow, { msg: rowBase }));
  assert.doesNotMatch(person, /data-bot-avatar|Homeroom bot|messages-bot-badge/);
  assert.match(person, /<span dir="auto" class="messages-message-author ">evan<\/span>/);
});

function appView() {
  const c = {
    console,
    App: { user: { id: 42, username: 'evan' }, currentApp: 'example', currentTab: 'dev' },
    relTime: () => 'just now',
    document: {
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      addEventListener() {}, createElement: () => ({ style: {} }),
    },
    localStorage: { getItem: () => null },
    addEventListener() {}, dispatchEvent() {},
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    setTimeout, clearTimeout, setInterval, clearInterval,
    location: { search: '', hash: '' }, URLSearchParams,
    PlatformI18n: englishPlatformI18n(),
  };
  c.window = c;
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/app-view.js'), 'utf8'), c);
  vm.runInContext('globalThis.av = AppView', c);
  c.av.appData = { slug: 'example', can_collaborate: true };
  return c.av;
}

test('V05: the board and the panel keep "4 / 3"; the chat\'s row no longer draws the tally pill at all', () => {
  const av = appView();
  const pr = { id: 7, pr_number: 700, status: 'promoted', yes_count: 4, no_count: 0, votes_required: 3 };
  const pair = av.voteCountPill(pr, 3);
  assert.match(pair, /<span class="gc-vote-count-label">4 \/ 3<\/span>/);
  assert.doesNotMatch(pair, /yes votes/);
  // #6236: the chat's inline row (tally pill, Yes, No, Admin merge) is
  // retired; a line about a change draws the vote card instead
  // (tests/vote-row-card.test.js), and nothing fills a `.gc-vote-inline`.
  const gc = fs.readFileSync(path.join(__dirname, '../public/js/group-chat.js'), 'utf8');
  const code = gc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
  assert.doesNotMatch(code, /voteCountPill|voteButtonsHtml|_voteInnerHtml/, 'the module calls none of the row\'s renderers (its retirement notes may name them)');
  const css = fs.readFileSync(path.join(__dirname, '../public/css/app.css'), 'utf8');
  assert.doesNotMatch(css, /\.gc-vote-inline \{/);
});

// ── While the channel loads ───────────────────────────────────────────
//
// A topic's channel while it loads.
//
// It opened as an empty white sheet, the shape of a channel nobody has
// written in, and its figures then arrived above it and pushed it down, by a
// line on one topic and by most of a phone's screen on another. Now:
//   - the sheet has rows of messages still to come from the first frame, in
//     the place the pane then draws them, until the first page is answered;
//   - the figures' room is held, at the height this device last drew them or
//     at as many tiles as the topic names figures;
//   - no placeholder is left up: the first page is read without the chat
//     socket when that cannot open, a failed read says so, and trying again
//     waits once more.
{
  const topicFigures = require('../src/services/topic-figures');

  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const settle = () => new Promise((resolve) => setImmediate(resolve));

  // ── The pane: public/js/group-chat.js decides, the transcript draws ──────

  function chat() {
    const reads = [];
    const sockets = [];
    const timers = [];
    const published = [];
    const pane = { scrollHeight: 0, scrollTop: 0, clientHeight: 0, dataset: {}, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
    const document = {
      visibilityState: 'visible', body: { appendChild() {} }, activeElement: null,
      createElement: () => ({ style: {} }), addEventListener() {},
      getElementById: (id) => (id === 'gc-messages' ? pane : null),
      querySelector: () => null, querySelectorAll: () => [],
    };
    const sandbox = {
      console: { warn() {}, log() {}, error() {} }, document, URL, URLSearchParams, Date, Math, JSON,
      location: { search: '', protocol: 'http:', host: 'localhost', origin: 'http://localhost', hash: '' },
      navigator: {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      App: { user: { id: 1, username: 'alice' } },
      PlatformI18n: englishPlatformI18n(), relTime: () => 'now', addEventListener() {},
      setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
      clearTimeout: (id) => { if (id) timers[id - 1].fn = null; },
      setInterval: () => 0, clearInterval() {},
      WebSocket: class { constructor() { this.readyState = 0; sockets.push(this); } close() { this.readyState = 3; } send() {} },
      fetch: (url) => new Promise((resolve, reject) => {
        if (!/thread_type=category/.test(url)) return resolve({ ok: true, headers: { get: () => null }, json: async () => ({}) });
        reads.push({
          answer: async (messages) => { resolve({ ok: true, headers: { get: () => null }, json: async () => ({ messages }) }); await settle(); await settle(); },
          lose: async () => { reject(new TypeError('Failed to fetch')); await settle(); await settle(); },
        });
        return undefined;
      }),
      UsernodeReact: {
        groupChat: {
          mountTranscript() {}, unmountTranscript() {}, publishChatStatus() {},
          publishTranscript: (messages, source, lead) => { if (source === 'main') published.push({ messages, lead }); },
        },
      },
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(`${read('public/js/group-chat.js')}\nglobalThis.GroupChat = GroupChat;`, sandbox);
    const GroupChat = sandbox.GroupChat;
    const open = () => GroupChat.mount('demo', { slug: 'demo', name: 'Demo', channel: { type: 'category', ref: 1, handle: 'onboarding', about: '' } });
    return { GroupChat, open, reads, sockets, timers, last: () => published[published.length - 1] };
  }
  const rowsOf = ({ messages, lead }) => renderComponent('frontend/src/features/group-chat/transcript.tsx', 'TranscriptRows', {
    source: 'main', view: { lead, messages },
  });
  // The pane around the transcript, whose place the waiting rows take.
  const STORE = 'frontend/src/features/group-chat/transcript-store.ts';
  const paneOf = (main) => {
    const store = { get: () => ({ ready: true, byKey: { main } }), subscribe: () => () => {} };
    const { GeneralChat } = loadTsx('frontend/src/features/group-chat/general-chat.tsx', {
      stubs: { './transcript-store': { ...loadTsx(STORE), transcriptStore: store } },
    });
    return renderToHtml(createElement(GeneralChat, { slug: 'demo', readOnly: true }));
  };
  const LOADING = /<div class="gc-channel-waiting[^"]*"><div class="sr-only" role="status">[^<]*<\/div><div class="[^"]*loading-shape" aria-hidden="true" data-transcript-loading="">[\s\S]*<div id="gc-messages"/;
  const EMPTY = /data-channel-empty=/;

  test('a channel waits for its first page from its first frame, and only an answer says it is empty', async () => {
    const c = chat();
    c.open();
    assert.equal(c.last().lead.waiting, true, 'drawn before the socket has opened');
    assert.match(paneOf(c.last()), LOADING);
    assert.doesNotMatch(rowsOf(c.last()), EMPTY);
    assert.ok(!c.last().lead.quiet, 'nor the quiet card, which says nobody has written');
    assert.match(read('public/css/app.css'), /\.gc-channel-waiting ~ #gc-messages \{ display: none; \}/,
      'in the stream\'s place, not above it');
    c.sockets[0].readyState = 1;
    c.sockets[0].onopen();
    assert.equal(c.reads.length, 1);
    await c.reads[0].answer([]);
    assert.equal(c.last().lead.waiting, false);
    assert.match(rowsOf(c.last()), EMPTY);
    assert.doesNotMatch(paneOf(c.last()), LOADING);
  });

  test('a socket that is refused, or never opens, does not leave the placeholder up', async () => {
    const refused = chat();
    refused.open();
    refused.sockets[0].onclose({ code: 1006 });
    assert.equal(refused.reads.length, 1, 'the page is read anyway');
    await refused.reads[0].answer([]);
    assert.equal(refused.last().lead.waiting, false);
    const count = refused.reads.length;
    refused.sockets[0].onclose({ code: 1006 });
    assert.equal(refused.reads.length, count, 'and once read, not again for each retry of the socket');

    const silent = chat();
    silent.open();
    assert.equal(silent.reads.length, 0);
    const wait = silent.timers.find((t) => t.fn === silent.GroupChat._readWithoutSocket);
    assert.ok(wait && wait.ms <= 5000, 'a socket that says nothing is waited for a few seconds');
    wait.fn();
    assert.equal(silent.reads.length, 1);
  });

  test('a first page that fails says so, and trying again waits once more', async () => {
    const c = chat();
    c.open();
    c.sockets[0].onclose({ code: 1006 });
    await c.reads[0].lose();
    assert.equal(c.last().lead.waiting, false);
    assert.equal(c.last().lead.error, message('chat:group.history.failed'));
    assert.doesNotMatch(paneOf(c.last()), LOADING);
    assert.match(rowsOf(c.last()), /role="alert" class="gc-history-error[\s\S]*Try again<\/button>/);
    void c.GroupChat.loadHistory();
    assert.equal(c.last().lead.waiting, true);
    assert.equal(c.last().lead.error, null);
    assert.match(paneOf(c.last()), LOADING);
  });

  test('another channel of the same project waits for its own first page', async () => {
    const c = chat();
    c.open();
    c.sockets[0].readyState = 1;
    c.sockets[0].onopen();
    await c.reads[0].answer([]);
    c.GroupChat.mount('demo', { slug: 'demo', name: 'Demo', channel: { type: 'category', ref: 2, handle: 'infra', about: '' } });
    assert.equal(c.last().lead.waiting, true);
    assert.match(paneOf(c.last()), LOADING);
    await c.reads[1].answer([]);
    assert.equal(c.last().lead.waiting, false);
  });

  // ── The sheet before the pane is mounted ─────────────────────────────────

  const PLACE = 'frontend/src/features/dev-board/workshop/project-discussion.tsx';

  test('before the project\'s record is read the channel has its sheet and its rows; refused, it says so', () => {
    const real = loadTsx('frontend/src/features/dev-board/workshop/community-card.tsx');
    const draw = (failed) => renderToHtml(createElement(loadTsx(PLACE, {
      stubs: { './community-card': { ...real, communityFailed: () => failed } },
    }).ProjectDiscussion, { slug: 'demo', name: 'Demo', data: null, channel: 'onboarding' }));
    const waiting = draw(false);
    assert.match(waiting, /<section class="dev-ws-discussion dev-ws-topic-channel" data-topic-channel-loading="onboarding"/);
    assert.match(waiting, /<div class="dev-ws-topic-sheet dc-lift dc-lift-session">[\s\S]*data-transcript-loading=""/);
    assert.doesNotMatch(waiting, /messages-spinner/);
    const failed = draw(true);
    assert.doesNotMatch(failed, /data-transcript-loading/);
    assert.match(failed, /role="alert" data-topic-channel-failed=""/);
    assert.ok(failed.includes(message('project:discussion.topic.failed')));
    assert.match(failed, />Try again<\/button>/);
  });

  test('the sheet stands in for the host only while the host is empty', () => {
    const src = read(PLACE);
    assert.match(src, /<div ref=\{host\} className="dev-ws-discussion-host dev-ws-topic-host"[^>]*\/>\s*\{\/\*[\s\S]*?\*\/\}\s*<div className="dev-ws-topic-sheet dc-lift dc-lift-session"><TranscriptLoading \/><\/div>/,
      'right after the host, on the pane\'s own sheet');
    const css = read('public/css/app.css');
    assert.match(css, /\.dev-ws-topic-host:empty \{ display: none; \}/);
    assert.match(css, /\.dev-ws-topic-host:not\(:empty\) \+ \.dev-ws-topic-sheet \{ display: none; \}/);
  });

  // ── The figures' room ────────────────────────────────────────────────────

  const STRIP = 'frontend/src/features/dev-board/workshop/topic-figures.tsx';
  const TOPICS = JSON.parse(read('dapp.json')).topics.filter((t) => (t.figures || []).length);
  const strip = (props, kept = null) => {
    const asked = [];
    const mod = loadTsx(STRIP, { stubs: { '../../../lib/kept-room': { keptRoom: (name) => { asked.push(name); return kept; } } } });
    return { mod, asked, html: renderToHtml(createElement(mod.TopicFiguresLoading, props)) };
  };
  const cells = (html) => (html.match(/<div class="dev-ws-fig"><\/div>/g) || []).length;

  test('a topic with figures holds their room while they are read: a tile each, or what was drawn last', () => {
    assert.ok(TOPICS.length >= 4);
    for (const topic of TOPICS) {
      const { mod, html } = strip({ slug: 'demo', handle: topic.key, ids: topic.figures });
      assert.equal(cells(html), topic.figures.length, topic.key);
      // The shape is the server's to choose; the client's guess has to agree.
      const { layout } = topicFigures.layoutFor(topic.figures);
      assert.equal(mod.figuresAsGrid(topic.figures), layout === 'grid', topic.key);
      assert.match(html, new RegExp(`aria-hidden="true" data-topic-figures-loading="${layout}" data-strip-gives=""`));
      assert.doesNotMatch(html, /style=/, 'a height it has never drawn is not made up');
    }
    const props = { slug: 'demo', handle: 'onboarding', ids: ['a', 'b', 'c'] };
    const folded = strip(props, { height: 74, as: 'folded:3' });
    assert.deepEqual([...new Set(folded.asked)], ['topic-figures:demo/onboarding']);
    assert.match(folded.html, /style="--strip-kept:74px"[^>]*data-topic-figures-loading="folded">/);
    const css = read('public/css/app.css');
    assert.match(css, /\n\.dev-ws-topic-strip-loading \{ height: var\(--strip-kept, auto\); \}/, 'which app.css gives a wide page');
    assert.equal(cells(folded.html), 0, 'the one line they were folded into');
    assert.equal(cells(strip(props, { height: 381, as: 'tiles:3' }).html), 3);
    assert.match(strip({ ...props, ids: ['bot.answered'] }, { height: 0, as: 'none:0' }).html, /data-topic-figures-loading="grid"/, 'one that had none and has some now');
  });

  test('before the record is read only a device that drew the strip holds its room; a topic with none has none', () => {
    assert.equal(strip({ slug: 'demo', handle: 'x', ids: null }).html, '');
    assert.equal(cells(strip({ slug: 'demo', handle: 'x', ids: null }, { height: 632, as: 'tiles:11' }).html), 11);
    assert.equal(strip({ slug: 'demo', handle: 'x', ids: [] }, { height: 632, as: 'tiles:11' }).html, '');
    const { TopicFigures } = loadTsx(STRIP);
    const topic = { key: 'x', handle: 'x', state: 'live', figures: [] };
    assert.equal(renderToHtml(createElement(TopicFigures, { slug: 'demo', topic })), '');
    assert.match(renderToHtml(createElement(TopicFigures, { slug: 'demo', topic: { ...topic, figures: ['infra.apps-up'] } })),
      /data-topic-figures-loading="tiles"/);
  });

  test('on a phone the room held is the line the figures fold into, on a first visit to Homeroom\'s own topics too', () => {
    const LINE = /<div class="dev-ws-topic-strip-line"><div class="[^"]*\bloading-shape\b[^"]*"><\/div><\/div>/;
    for (const topic of TOPICS) assert.match(strip({ slug: 'demo', handle: topic.key, ids: topic.figures }).html, LINE, topic.key);
    const unread = { slug: 'demo', handle: 'infra', ids: null };
    const had = global.window;
    const on = (appData, kept) => {
      global.window = { AppView: { appData } };
      try { return strip(unread, kept).html; } finally { if (had === undefined) delete global.window; else global.window = had; }
    };
    // Every figure is the platform's, so its own topics are taken to have
    // some; no other project's are, nor one this device knows has none.
    const homeroom = on({ slug: 'demo', self_hosted: true }, null);
    assert.match(homeroom, LINE);
    assert.match(homeroom, /class="dev-ws-topic-strip dev-ws-topic-strip-loading dev-ws-topic-strip-line-only dev-ws-figs"/, 'which a wider page does not draw');
    assert.equal(cells(homeroom), 0);
    assert.equal(on({ slug: 'demo', self_hosted: false }, null), '');
    assert.equal(on({ slug: 'other', self_hosted: true }, null), '');
    assert.equal(on({ slug: 'demo', self_hosted: true }, { height: 0, as: 'none:0' }), '');
  });

  test('figures that could not be read leave a phone their line, which reads them again', () => {
    const src = read(STRIP);
    assert.match(src, /if \(failed === url\) return <FiguresFailed onRetry=\{\(\) => \{ setFailed\(null\); again\(\); \}\} \/>;/);
    assert.match(src, /\}, \[url, figureList, tries\]\);/, 'trying again reads again');
    assert.match(src, /className="dev-ws-topic-strip dev-ws-topic-strip-line-only dev-ws-figs"[^>]*data-topic-figures-failed=""/);
    assert.equal(message('project:places.topicFigures.failed'), 'Couldn’t load the figures. <0>Try again</0>');
  });
}
