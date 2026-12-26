// Home's Get started section: two groups of first steps, of equal standing
// (frontend/src/features/home/panels/get-started.tsx, its checklist in
// ./get-started-sheet.tsx, and HomePanels.startedView, which decides what
// both say).
//
// What this pins:
//
//   1. The view: a card a group; "First: …" and no count with nothing done
//      ("0 of 3" is never said, and nothing adds the seven together);
//      "Next: …" and a count once something is; "All 4 done" at the end.
//   2. Hide is always offered (the welcome hero, 18 Dec 2026). With both
//      groups finished nothing is drawn; with one finished and the other
//      untouched it is still the two cards (the one line is gone).
//   3. The section is hidden in the prerender and until the first paint, so
//      hydration agrees and members who never see it get nothing. It holds
//      its own shape until then, drawn only where the last visit showed it.
//   4. A card is one button that opens the group's checklist; the checklist
//      lists every step with its description, a tick on the done ones and a
//      button on the rest, filled on the first step still to do.
//   5. Where each step's button goes, and that Hide leaves at once, is
//      kept by the account, and writes nothing in the staging demo.
//   6. Its place on the page: the welcome hero's right column, and aside
//      while searching.
//
// The server's half (which steps are done, when the section shows) is
// tests/get-started.test.js.
//
// Run with: node --test tests/home-get-started.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { PANELS_SRC, PANELS_RAW } = require('./helpers/home-modules');
const { installPanelsStore } = require('./helpers/home-grid-store');
const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { englishPlatformI18n, message } = require('./lib/platform-i18n');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const SECTION = 'frontend/src/features/home/panels/get-started.tsx';
const SHEET = 'frontend/src/features/home/panels/get-started-sheet.tsx';
const CSS = read('public/css/app.css');
const ISLAND = read('frontend/src/features/home/index.tsx');

const EXPLORE = ['try', 'join', 'vote', 'suggest'];
const BUILD = ['start', 'improve', 'invite'];

// home-panels.js in a vm, with what its actions reach for recorded.
function makeHomePanels({ search = '' } = {}) {
  const calls = { fetch: [], create: 0, feedback: [], directory: 0, landed: [] };
  const sandbox = {
    console,
    App: {
      user: { id: 1 },
      showCreateModal: () => { calls.create += 1; },
      openFeedbackModal: (opts) => { calls.feedback.push({ ...opts }); },
      _announceRefreshIntent: () => {},
    },
    Home: { showCommunitiesToJoin: () => { calls.directory += 1; } },
    AppView: { _landOnHub: (slug) => { calls.landed.push(slug); } },
    document: {
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {},
    },
    fetch: async (url, init = {}) => {
      calls.fetch.push(`${init.method || 'GET'} ${url}`);
      if (String(url).startsWith('/api/home-panels')) {
        return { ok: true, json: async () => ({ registry: [], hidden: [], panels: [{ key: 'started', done: [], hidden: true, app: null }] }) };
      }
      return { ok: true, json: async () => ({ ok: true }) };
    },
    setTimeout, clearTimeout, URLSearchParams, Date,
    location: { search, hash: '' },
    addEventListener: () => {},
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.PlatformI18n = englishPlatformI18n();
  vm.createContext(sandbox);
  installPanelsStore(sandbox);
  vm.runInContext(`${PANELS_SRC}\n;globalThis.__HP = HomePanels;`, sandbox);
  return { HP: sandbox.__HP, sandbox, calls };
}

const started = (done, over = {}) => ({ key: 'started', title: 'Get started', done, hidden: false, app: null, ...over });
const plain = (value) => JSON.parse(JSON.stringify(value));
const viewOf = (done, over) => plain(makeHomePanels().HP.startedView(started(done, over)));

const section = (state) => renderToHtml(createElement(loadTsx(SECTION).StartedSectionView, state));
const sectionOf = (done, over) => section({ painted: true, challenges: null, started: viewOf(done, over) });

// ── The view ──────────────────────────────────────────────────────────

test('nothing done: each card names its first step, and counts nothing', () => {
  const view = viewOf([]);
  assert.equal(view.heading, 'Get started');
  assert.equal(view.mode, 'cards');
  assert.equal('line' in view, false, 'the one line is gone');
  assert.equal('closable' in view, false, 'Hide is always offered: nothing decides it');
  assert.deepEqual(view.groups.map((g) => g.key), ['explore', 'build']);
  const [explore, build] = view.groups;
  assert.equal(explore.title, 'Explore & contribute');
  assert.equal(build.title, 'Build & collaborate');
  assert.deepEqual(explore.steps.map((s) => s.id), EXPLORE);
  assert.deepEqual(build.steps.map((s) => s.id), BUILD);
  assert.deepEqual([explore.state, explore.stateLabel, explore.count, explore.nextId],
    ['new', 'First: Try an app', null, 'try']);
  assert.deepEqual([build.state, build.stateLabel, build.count, build.nextId],
    ['new', 'First: Start an app', null, 'start']);
  assert.ok(view.groups.every((g) => g.steps.every((s) => s.done === false)));
});

test('part-way: the step to do next, and a count of the group\'s own', () => {
  const view = viewOf(['try', 'join', 'start']);
  const [explore, build] = view.groups;
  assert.deepEqual([explore.state, explore.stateLabel, explore.count, explore.progress, explore.nextId],
    ['progress', 'Next: Vote on a change', '2 of 4', '2 of 4', 'vote']);
  assert.deepEqual([build.state, build.stateLabel, build.count, build.progress, build.nextId],
    ['progress', 'Next: Make your first improvement', '1 of 3', '1 of 3', 'improve']);
  assert.equal(view.mode, 'cards');
  // Steps can be done in any order: the next one is the first not done.
  assert.equal(viewOf(['join', 'suggest']).groups[0].stateLabel, 'Next: Try an app');
});

test('one group finished and the other under way: the cards', () => {
  const view = viewOf([...EXPLORE, 'start', 'improve']);
  const [explore, build] = view.groups;
  assert.deepEqual([explore.state, explore.stateLabel, explore.count, explore.progress, explore.nextId],
    ['done', 'All 4 done', null, 'All 4 done', null]);
  assert.equal(build.stateLabel, 'Next: Invite someone to collaborate');
  assert.equal(view.mode, 'cards');
});

test('both groups finished: nothing to draw; one finished and the other untouched: the cards', () => {
  const both = viewOf([...EXPLORE, ...BUILD], { app: { slug: 'trail-log', name: 'Trail log' } });
  assert.equal(both.mode, 'done');
  assert.deepEqual(both.groups.map((g) => g.state), ['done', 'done']);

  const explore = viewOf(EXPLORE);
  assert.equal(explore.mode, 'cards');
  assert.deepEqual(explore.groups.map((g) => [g.state, g.stateLabel]),
    [['done', 'All 4 done'], ['new', 'First: Start an app']]);

  const build = viewOf(BUILD);
  assert.equal(build.mode, 'cards');
  assert.deepEqual(build.groups.map((g) => [g.state, g.stateLabel]),
    [['new', 'First: Try an app'], ['done', 'All 3 done']]);
  // The one line's words are gone from the catalog with it.
  assert.ok(!/started\.line\./.test(read('frontend/locales/en/home.json')));
});

test('hidden by the server, or no panel at all: no section', () => {
  const { HP } = makeHomePanels();
  assert.equal(HP.startedView(started([...EXPLORE, ...BUILD], { hidden: true })), null);
  assert.equal(HP.startedView(null), null);
  // A step id this client does not know is ignored, not drawn.
  assert.deepEqual(viewOf(['try', 'teleport']).groups.map((g) => g.doneCount), [1, 0]);
  assert.doesNotThrow(() => HP.startedView({ key: 'started' }));
});

test('render() pushes the section\'s view with the Challenges block\'s, and only once painted', () => {
  const { HP, sandbox } = makeHomePanels();
  assert.equal(sandbox.panelsStore.get().started, null);
  HP._data = { registry: [], hidden: [], panels: [started(['try'])] };
  HP.render();
  const state = sandbox.panelsStore.get();
  assert.equal(state.painted, true);
  assert.equal(state.started.groups[0].count, '1 of 4');
  // A private member's answer has no such panel (routes/home-panels.js): no section.
  HP._data = { registry: [], hidden: [], panels: [] };
  HP.render();
  assert.equal(sandbox.panelsStore.get().started, null);
});

// ── The section ───────────────────────────────────────────────────────

test('the prerender is the section hidden with its own shape in it, and every paint with no view is empty', () => {
  // The shape is drawn only on a device whose last visit showed the section
  // (<html data-home-hold>, tests/home-first-paint.test.js).
  const hidden = section({ painted: false, challenges: null, started: null });
  assert.match(hidden, /^<section id="home-started-section" data-panel-slot="started" class="hidden home-started home-beside-wait" aria-hidden="true">/);
  // Painted with nothing to draw says so, so a check can tell it from the prerender.
  assert.equal(section({ painted: true, challenges: null, started: null }),
    '<section id="home-started-section" data-panel-slot="started" data-started-mode="none" class="hidden home-started"></section>');
  // Both groups finished: nothing drawn either, and it says why.
  assert.equal(sectionOf([...EXPLORE, ...BUILD]),
    '<section id="home-started-section" data-panel-slot="started" data-started-mode="done" class="hidden home-started"></section>');
  // A view that arrives before the first paint waits for it, as Challenges' does.
  assert.equal(section({ painted: false, challenges: null, started: viewOf(['try']) }), hidden);
  assert.ok(read('public/index.html').includes(hidden), 'the document ships it that way');
});

test('the cards: a heading with Hide, then one white card a group: its tile, its line, its meter and count', () => {
  const html = sectionOf(['try', 'join', 'start']);
  assert.match(html, /^<section id="home-started-section" data-panel-slot="started" data-started-mode="cards" class="home-started"><h2 class="home-area-label[^"]*"><span [^>]*>Get started<\/span><button type="button" data-started-close="" class="home-started-close un-touch-target" aria-label="Hide Get started">Hide<\/button><\/h2><div class="home-started-cards" data-started-cards="">/);
  const cards = [...html.matchAll(/<button type="button" class="home-started-card" data-started-group="(explore|build)" data-state="(\w+)" aria-haspopup="dialog">([\s\S]*?)<\/button>/g)];
  assert.deepEqual(cards.map((m) => [m[1], m[2]]), [['explore', 'progress'], ['build', 'progress']]);
  const [explore, build] = cards.map((m) => m[3]);
  assert.match(explore, /<span class="home-started-words"><b class="home-started-name">Explore &amp; contribute<\/b><span class="home-started-next">Next: Vote on a change<\/span><\/span><span class="home-started-progress"><span class="home-started-meter" aria-hidden="true"><span style="width:50%"><\/span><\/span><span class="home-started-count">2 of 4<\/span><\/span>$/);
  assert.match(build, /Next: Make your first improvement<\/span><\/span><span class="home-started-progress">/);
  assert.match(build, /<span style="width:33%"><\/span><\/span><span class="home-started-count">1 of 3<\/span>/);
  // Each has a tile on a tone of its own, decorative.
  assert.match(explore, /^<span class="home-started-tile home-started-tile-explore" aria-hidden="true"><svg /);
  assert.match(build, /^<span class="home-started-tile home-started-tile-build" aria-hidden="true"><svg /);
  assert.equal((html.match(/data-started-close/g) || []).length, 1, 'Hide, once, before anything is finished');
  // The button's own words are its name: nothing overrides them.
  assert.doesNotMatch(html, /<button[^>]*data-started-group[^>]*aria-label/);
});

test('nothing done: no count and no meter; nothing says "0 of"', () => {
  const html = sectionOf([]);
  assert.match(html, /First: Try an app/);
  assert.match(html, /First: Start an app/);
  assert.doesNotMatch(html, /home-started-count|home-started-meter|0 of|of 7/);
  assert.equal((html.match(/data-state="new"/g) || []).length, 2);
  assert.match(html, /data-started-close/, 'Hide is offered all the same');
});

test('a finished group has no line: a green tick and "All 4 done" instead', () => {
  const html = sectionOf([...EXPLORE, 'start']);
  assert.match(html, /data-started-group="explore" data-state="done" aria-haspopup="dialog"><span [^>]*><svg [\s\S]*?<\/span><span class="home-started-words"><b class="home-started-name">Explore &amp; contribute<\/b><\/span><span class="home-started-done"><span class="home-started-done-mark" aria-hidden="true"><svg [\s\S]*?<\/span>All 4 done<\/span><\/button>/);
  assert.equal((html.match(/data-started-close/g) || []).length, 1);
});

// ── The checklist ─────────────────────────────────────────────────────

const checklist = (group) => renderToHtml(createElement(loadTsx(SHEET).StartedChecklist, {
  group, onGo: () => {}, onClose: () => {},
}));

test('the checklist: every step with its description, ticks on the done ones, a button on the rest', () => {
  const [explore] = viewOf(['try', 'join']).groups;
  const html = checklist(explore);
  assert.match(html, /^<div data-started-sheet="explore" data-state="progress" class="home-started-sheet">/);
  assert.match(html, /<h2 [^>]*>Explore &amp; contribute<\/h2><p [^>]*>Discover apps and help shape what they become\.<\/p>/);
  assert.match(html, /<span class="wip-meter" aria-hidden="true"><span style="width:50%"><\/span><\/span><span class="home-started-count">2 of 4<\/span>/);
  const steps = [...html.matchAll(/<li data-started-step="(\w+)" data-done="(true|false)">([\s\S]*?)<\/li>/g)];
  assert.deepEqual(steps.map((m) => [m[1], m[2]]), [['try', 'true'], ['join', 'true'], ['vote', 'false'], ['suggest', 'false']]);
  const body = Object.fromEntries(steps.map((m) => [m[1], m[3]]));
  // A done step keeps its place, its name and its description, with a tick and no button.
  assert.match(body.try, /^<span class="home-started-tick" role="img" aria-label="Done"><svg /);
  assert.match(body.try, /<p class="home-started-step-name">Try an app<\/p><p class="home-started-step-text">Every app here is built by people like you\./);
  assert.doesNotMatch(body.try, /<button/);
  // A step still to do: an empty ring, and its button. The first one is the filled one.
  assert.match(body.vote, /^<span class="home-started-tick" role="img" aria-label="Not done"><\/span>/);
  assert.match(body.vote, /<p class="home-started-step-text">An app changes when its community votes yes\. Vote yes or no on any change that isn&#x27;t your own\.<\/p>/);
  assert.match(body.vote, /<button type="button" data-started-go="vote" class="[^"]*bg-violet-600[^"]*">Find a vote<\/button>/);
  assert.match(body.suggest, /<button type="button" data-started-go="suggest" class="[^"]*bg-zinc-100[^"]*">Give feedback<\/button>/);
  assert.doesNotMatch(body.suggest, /bg-violet-600/, 'one filled button, on the step it suggests');
  assert.match(html, /<button type="button" data-started-sheet-close="" [^>]*aria-label="Close" title="Close">/);
});

test('the Build checklist, with nothing done and with all of it', () => {
  const [, build] = viewOf([]).groups;
  const fresh = checklist(build);
  assert.match(fresh, /Bring an idea to life and make it better together\./);
  assert.deepEqual([...fresh.matchAll(/data-started-go="(\w+)"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]]),
    [['start', 'Start an app'], ['improve', 'Ask for a change'], ['invite', 'Invite']]);
  assert.match(fresh, /<span class="home-started-count">0 of 3<\/span>/, 'its own meter may say zero: it is the group\'s, opened on purpose');

  const [, done] = viewOf(BUILD).groups;
  const all = checklist(done);
  assert.match(all, /data-state="done"/);
  assert.match(all, /<span style="width:100%"><\/span><\/span><span class="home-started-count">All 3 done<\/span>/);
  assert.doesNotMatch(all, /data-started-go/, 'nothing left to press');
});

test('who presents the checklist: the kit, as a sheet on a phone and a card from 640px', () => {
  const src = read(SHEET);
  assert.match(src, /const present = narrow\(\)\s*\? \[kit\.sheet, kit\.modal\]\s*: \[kit\.modal, kit\.sheet\];/);
  assert.match(src, /import \{ NARROW_QUERY \} from '\.\.\/\.\.\/\.\.\/lib\/layout';/);
  assert.match(src, /mountLegacyPortal\(panel, \(/);
  assert.match(src, /unmountLegacyPortal\(panel\)/);
  // The kit's card has no name of its own.
  assert.match(src, /handle\.el\?\.setAttribute\('aria-label', message\('home:started\.sheet\.label', \{ group: group\.title \}\)\)/);
  assert.equal(message('home:started.sheet.label').replace('{{group}}', 'Explore & contribute'), 'Get started: Explore & contribute');
  // A step's button closes the checklist, then goes.
  assert.match(src, /onGo=\{\(stepId\) => \{\s*leave\(\);\s*panels\(\)\?\.startedGo\?\.\(stepId\);\s*\}\}/);
});

// ── What the buttons do ───────────────────────────────────────────────

test('each step\'s button goes to where the step is done', () => {
  const go = (id, panel = started(['start'], { app: { slug: 'trail log', name: 'Trail log' } })) => {
    const h = makeHomePanels();
    h.HP._data = { registry: [], hidden: [], panels: [panel] };
    h.HP.startedGo(id);
    return { calls: h.calls, hash: h.sandbox.location.hash };
  };
  assert.equal(go('try').calls.directory, 1, 'the directory on Home');
  assert.equal(go('join').calls.directory, 1);
  assert.equal(go('vote').hash, '#needs', 'Needs you');
  assert.deepEqual(go('suggest').calls.feedback, [{ mode: 'form' }], 'the feedback form');
  assert.equal(go('start').calls.create, 1, '"What do you want to make?"');
  assert.equal(go('improve').hash, '#workshop/new?project=trail%20log', 'a new change on their own project');
  const invite = go('invite');
  assert.equal(invite.hash, '#app/trail%20log/dev/hub', 'their project\'s hub, where Invite is');
  assert.deepEqual(invite.calls.landed, ['trail log']);
  // With no project yet, both Build steps start with making one.
  for (const id of ['improve', 'invite']) {
    const none = go(id, started([]));
    assert.equal(none.calls.create, 1);
    assert.equal(none.hash, '');
  }
  assert.doesNotThrow(() => go('teleport'));
});

test('Hide takes the section away at once, is kept by the account, and then reads again', async () => {
  const { HP, sandbox, calls } = makeHomePanels();
  HP._data = { registry: [], hidden: [], panels: [started([...EXPLORE, 'start'])] };
  HP._fetchedAt = Date.now();
  HP.render();
  assert.ok(sandbox.panelsStore.get().started);
  const settled = HP.closeStarted();
  assert.equal(sandbox.panelsStore.get().started, null, 'gone before the write answers');
  await settled;
  assert.deepEqual(calls.fetch, ['POST /api/me/get-started/close', 'GET /api/home-panels'],
    'the write, then a fresh read past the minute so a reload does not draw the old answer');
  assert.equal(sandbox.panelsStore.get().started, null);
});

test('in the staging demo Hide writes nothing and reads nothing', async () => {
  const { HP, sandbox, calls } = makeHomePanels({ search: '?demo=1&started=onward' });
  HP._data = { registry: [], hidden: [], panels: [started([...EXPLORE, 'start'])] };
  HP.render();
  await HP.closeStarted();
  assert.deepEqual(calls.fetch, []);
  assert.equal(sandbox.panelsStore.get().started, null);
});

test('the demo\'s state rides the block\'s read, beside the Challenges variant', () => {
  assert.match(PANELS_RAW, /const started = here\.get\('started'\);\s*if \(started\) params\.set\('started', started\);/);
});

// ── Its place on the page ─────────────────────────────────────────────

test('Get started is the welcome hero\'s right column, and steps aside while searching', () => {
  assert.match(ISLAND, /<div className="home-hero-aside" data-home-hero-aside="">\s*<StartedSection \/>\s*<HeroLatest \/>\s*<\/div>/);
  // Challenges keeps its row (not drawn while point challenges are paused).
  assert.match(ISLAND, /<div id="home-row" className="home-row">\s*\{CHALLENGES_PAUSED \? null : <ChallengesSection \/>\}\s*<\/div>/);
  assert.ok(!CSS.includes('.home-row > #home-started-section'), 'no rule places it in the row any more');
  assert.match(CSS, /#home-screen:has\(#home-search-input\[placeholder\]:not\(\[placeholder=""\]\):not\(:placeholder-shown\)\) #home-started-section \{\s*display: none;\s*\}/);
  // The two cards are one column in the hero's right column, 60px each
  // whatever the words beside them do (never stretched), under a heading that
  // is 14px above them: 180px, which the words beside them spread to.
  assert.ok(CSS.includes('html:root #home-screen .home-started-cards { display: flex; flex-direction: column; gap: 10px; }'));
  assert.match(CSS, /\n\.home-started-card \{[^}]*min-height: 60px;/);
  assert.doesNotMatch(CSS, /\.home-hero-aside \.home-started-card \{ height:/);
  assert.ok(CSS.includes('html:root #home-screen #home-started-section.home-started { display: flex; flex-direction: column; gap: 14px; }'));
  assert.doesNotMatch(CSS, /\.home-started-card \{ flex: 1 1 0; \}/);
});
