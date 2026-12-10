'use strict';

// The thread's card on a request's and a change's page (frontend/src/features/dev-board/topic/
// thread-card.tsx, card-model.ts and step-store.ts; app.css "THE THREAD'S
// CARD"): a kicker over the title, whose words the summary is, the picture,
// and a foot that says where the thread stands once, with its action. A step
// of "How it got here" opens its content over the card.
//
// The foot's model is pure: which of a change's votes, tests and merge it
// speaks for, and a request's standing in words. These tests read it in
// words, hold the step store's rules, and pin the places that draw the card:
// the two heads, a lone change under a
// request, and the stylesheet.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx } = require('./lib/render-tsx');
const { withWords } = require('./lib/work-words');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const MODEL = 'frontend/src/features/dev-board/topic/card-model.ts';
const RAIL_MODEL = 'frontend/src/features/dev-board/topic/rail-model.ts';
const STORE = 'frontend/src/features/dev-board/topic/step-store.ts';
const CARD = 'frontend/src/features/dev-board/topic/thread-card.tsx';
const CHANGE = 'frontend/src/features/dev-board/topic/change-head.tsx';
const REQUEST = 'frontend/src/features/dev-board/topic/request-head.tsx';
const CHANGES = 'frontend/src/features/dev-board/topic/thread-changes.tsx';

const words = (p) => (p == null ? null : typeof p === 'string' ? p : message(p.id, p.values));
const gate = (over = {}) => ({ name: 'Votes', figure: '', tone: 'muted', done: false, note: [], ...over });
const votes = (over = {}) => gate({ name: 'Votes', figure: 'Needs 2 more yes', ...over });
const testing = (over = {}) => gate({ name: 'Tested', figure: 'All checks passed', tone: 'done', done: true, ...over });
const standing = (state) => withWords({ since: '2026-11-08T12:00:00Z', ...state });

test("a change's foot speaks for the vote once its tests have passed", () => {
  const { changeFoot, changePhase } = loadTsx(MODEL);
  const input = {
    status: { key: 'needs_vote', label: 'Vote · 0/2', yes: 0, majority: 2 },
    votes: votes({ tone: 'ask', facts: [{ key: 'tally', text: '3 waiting' }, { key: 'mine', text: 'You haven’t voted.', ask: true }], note: ['Any of the 3 members can give it.'] }),
    testing: testing(),
  };
  assert.equal(changePhase(input), 'vote');
  const foot = changeFoot(input);
  assert.equal(foot.gate, 'votes');
  assert.equal(foot.key, 'vote');
  assert.equal(foot.headline, 'Needs 2 more yes');
  assert.equal(foot.title, null);
  assert.deepEqual(JSON.parse(JSON.stringify(foot.facts)), ['3 waiting', 'You haven’t voted.'], 'the card already counts, so no second count');
  assert.deepEqual(JSON.parse(JSON.stringify(foot.sub)), ['Any of the 3 members can give it.']);
  assert.equal(foot.tone, null);
  // With no count of the card's own, the foot counts: "0 of 2", then the viewer's line.
  const bare = changeFoot({ ...input, votes: votes({ tone: 'ask', facts: [{ key: 'mine', text: 'You haven’t voted.', ask: true }] }) });
  assert.deepEqual(bare.facts.map(words), ['0 of 2', 'You haven’t voted.']);
});

test('failed tests lead even over a vote the viewer can cast, and so do tests still running', () => {
  const { changeFoot, changePhase, fixStanding } = loadTsx(MODEL);
  // 17 Nov 2026: nothing can go live until its tests pass, so the foot says
  // that first, in red. Vote stays in the foot beside See what failed
  // (change-head.tsx), a white pill; the sun pill is what moves it on.
  const bad = testing({ name: 'Testing', figure: 'The preview didn’t start', tone: 'bad', done: false, note: ['Could not parse repo URL'] });
  const foot = changeFoot({ status: { key: 'needs_vote', label: 'Vote · 0/2' }, votes: votes({ tone: 'ask' }), testing: bad });
  assert.equal(foot.key, 'failed');
  assert.equal(foot.tone, 'bad');
  assert.equal(words(foot.title), 'Tests failed');
  assert.deepEqual(JSON.parse(JSON.stringify(foot.facts)), ['The preview didn’t start']);
  assert.deepEqual(JSON.parse(JSON.stringify(foot.sub)), ['Could not parse repo URL']);
  // Whether a fix is on its way decides the headline: a bot that stopped says so.
  assert.equal(fixStanding(bad), 'waiting');
  assert.equal(fixStanding({ ...bad, botFix: 'fixing' }), 'fixing');
  assert.equal(fixStanding({ ...bad, botFix: 'queued' }), 'fixing');
  const stopped = changeFoot({ status: { key: 'needs_vote', label: 'Vote · 0/2' }, votes: votes({ tone: 'ask' }), testing: { ...bad, botFix: 'stopped' } });
  assert.equal(words(stopped.title), 'Stopped: its tests still fail');
  // Tests still running lead too (they used to ride under the vote as a
  // third line): Testing, how far they are, and the bar. Vote sits beside
  // See progress.
  const running = testing({ name: 'Testing', figure: 'About 2 min left', tone: null, done: false, note: ['412 of 738 checks done'] });
  const input = { status: { key: 'needs_vote', label: 'Vote · 0/2' }, votes: votes({ tone: 'ask' }), testing: running };
  assert.equal(changePhase(input), 'testing');
  const testingFoot = changeFoot(input);
  assert.equal(testingFoot.key, 'testing');
  assert.equal(testingFoot.headline, 'Testing');
  assert.deepEqual(JSON.parse(JSON.stringify(testingFoot.facts)), ['About 2 min left']);
  assert.deepEqual(JSON.parse(JSON.stringify(testingFoot.sub)), [], 'what the tests are doing is the note under the timeline\'s Testing step');
  // The foot's parts, in the page.
  const change = read(CHANGE);
  assert.match(change, /headline=\{foot\.title \? t\(foot\.title\.id, foot\.title\.values\) : foot\.headline\}/);
  assert.match(change, /\{failed && !ballot && v\.votes\.tone === 'ask' \? voteAction : null\}/);
  assert.match(change, /\{failed \? null : testAction\}\s*\{\/\* Tests still running: the vote is open meanwhile, beside See progress\. \*\/\}\s*\{failed \|\| ballot \|\| decided \? null : voteAction\}/);
  assert.doesNotMatch(read(MODEL), /alsoTests/, 'no line of tests under a vote any more');
  assert.equal(message('project:topic.rail.testsFailedPlain'), 'Tests failed');
});

test('in a side panel the thread is the same three cards, and the picture is one picture with one switch', () => {
  const css = read('public/css/app.css');
  const panel = 'html:root :is(.dev-ws-side, .in-side-panel body, .gc-tab-body:has(> .gc-spec-side-panel-open)) #dev-topic-thread .dev-request:has(.dev-request-rail:not(:empty))';
  const esc = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 20 Nov 2026: a private thread in the bot tab's column is the same page, and its two cards the same cards.
  const priv = 'html:root :is(#ai-screen, #dev-ws-chat) .dev-private-thread';
  assert.match(css, new RegExp(`${esc(panel)} :is\\(#gc-thread-head, #gc-thread-messages, \\.dev-request-rail\\),\\n${esc(priv)} :is\\(\\[data-thread-page-post\\], \\[data-thread-page-replies\\]\\) \\{\\s*min-width: 0;\\s*border-radius: var\\(--thread-card-r\\);\\s*background: var\\(--thread-card\\);`));
  // 25 Nov 2026 (#7122): the panel's sheet paints no ground, as a private
  // thread's does: the cards lie on whatever is behind the panel.
  assert.match(css, new RegExp(`${esc(panel)} \\.dev-request-sheet \\{ background: transparent; \\}`));
  assert.doesNotMatch(css, /--thread-ground-look/, 'no look names a ground for the thread sheet');
  // A private thread's page lies on the page's own ground, as a request
  // opened in the column (the side panel, which paints nothing) does: no
  // ground of its own, and the column's pane paints nothing round it.
  assert.doesNotMatch(css, new RegExp(`${esc(priv)} > \\.dev-request-sheet \\{ background: var\\(--thread-ground-look`));
  assert.match(css, /:is\(#ai-screen, #dev-ws-chat\) \.dev-private-thread > \.dev-request-sheet \{\n  background: transparent;/);
  assert.match(css, /#dev-ws-chat\[data-ws-side-chat\] \.ai-main-pane:has\(\.dev-private-thread\) \{\n  background: none;\n  border: 0;\n  border-radius: 0;\n\}/);
  assert.match(css, /html\.in-side-panel\.side-panel-beside-ai \.dev-thread-kicker \{ display: none; \}/, 'the panel\'s head already names the project and the number');
  // The picture: one picture with one switch (the slider), and under it each
  // change is one quiet line; the expanded viewer says more.
  assert.match(css, /\.dev-thread-tiles-legend \.shots-change strong \{[^}]*font-weight: 400;/);
  assert.match(read('frontend/src/features/review-flow/shots-viewer.tsx'),
    /className=\{expanded \|\| steps \? 'shots-changes-wrap' : 'shots-changes-wrap dev-thread-tiles-legend'\}/);
  // 26 Nov 2026 (#7180): the caption is never squeezed to a column of single
  // letters by a row of tiles. The row wraps and the caption asks for 12rem
  // of its own, so in a side panel it takes the line under the tiles.
  assert.match(css, /\.dev-thread-tiles \{ display: flex; flex-wrap: wrap;/, 'the tile row wraps');
  assert.match(css, /\.dev-thread-tiles-cap \{ flex: 1 1 12rem; min-width: min\(12rem, 100%\); \}/, 'the caption keeps a readable width');
  assert.doesNotMatch(css, /\.dev-thread-tiles-cap \{ flex: 1 1 auto; min-width: 0; \}/, 'the caption no longer absorbs all the shrinkage');
  // Under the card look the plan is the timeline's Planned step, not a line over the picture.
  assert.match(read(CHANGES), /\{plan && !thread\.card \? <PlanLine plan=\{plan\} builtFrom=\{item\.builtFrom\} \/> : null\}/);
});

test('a request with one change says it once: the card\'s summary covers the change, and the timeline is a white card', () => {
  const head = read('frontend/src/features/dev-board/topic/request-head.tsx');
  const changes = read(CHANGES);
  // The card's summary, written from the request and its change, is the one summary.
  assert.match(head, /const covers = !editing && summary\?\.basis === 'change';/);
  assert.match(head, /useMemo\(\(\) => \(\{ card: true, page, covers, row, next \}\), \[page, covers, row, next\]\)/);
  assert.match(changes, /covered=\{thread\.card && sole && !!thread\.covers\}/);
  assert.match(changes, /const summary = covered \? '' : view\?\.body\.summaryHtml \|\| '';/);
  assert.equal(message('project:topic.card.summaryByBotChange'), 'Summary by Homeroom bot, from the request and its change.');
  // The page with the reader open beside it is the three cards too, and the
  // step's note is a pale wash, not the header's yellow.
  const css = read('public/css/app.css');
  assert.match(css, /\.gc-tab-body:has\(> \.gc-spec-side-panel-open\) \.dev-request:has\(\.dev-request-rail:not\(:empty\)\) \.dev-request-sheet \{ border-top-color: transparent; box-shadow: none;/);
  assert.match(css, /:where\(#dev-topic-thread\) \.dev-rail \{[^}]*--rail-note: color-mix\(in srgb, var\(--bl-wash\) 50%, var\(--bl-card\)\);/);
});

test('with no vote to cast, failed tests lead in red; running tests lead with how far they are', () => {
  const { changeFoot, barProgress } = loadTsx(MODEL);
  const failed = changeFoot({
    status: { key: 'checks', label: 'Checks failing' },
    votes: votes({ tone: 'muted' }),
    testing: testing({ name: 'Testing', figure: '2 checks failed', tone: 'bad', done: false, note: ['Homeroom bot is fixing it.'] }),
  });
  assert.equal(failed.key, 'failed');
  assert.equal(failed.gate, 'testing');
  assert.equal(failed.headline, '2 checks failed');
  assert.equal(failed.tone, 'bad');
  const segments = [{ weight: 1, pct: 100, state: 'done' }, { weight: 3, pct: 20, state: 'moving' }];
  const running = changeFoot({
    status: null,
    votes: votes({ tone: 'muted' }),
    testing: testing({ name: 'Testing', figure: 'about 6 min left', tone: 'muted', done: false, note: ['Running checks, 3 of 15'], segments }),
  });
  assert.equal(running.key, 'testing');
  assert.equal(running.headline, 'Testing');
  assert.deepEqual(JSON.parse(JSON.stringify(running.facts)), ['about 6 min left']);
  assert.equal(running.progress, 0.4, 'the bar is weighted as the Testing card draws it');
  assert.equal(barProgress([]), null);
  assert.equal(barProgress(undefined), null);
});

test('approved, going live, live and closed each say so, and one phase decides it for the foot and the timeline', () => {
  const { changeFoot, changePhase } = loadTsx(MODEL);
  const { changeRail } = loadTsx(RAIL_MODEL);
  const done = votes({ tone: 'done', done: true, figure: '2 yes votes, 2 needed', note: ['You and sam said yes.'] });
  // Approved: it has the yes it needs and its tests passed. The foot used to
  // stay a vote ("2 yes votes, 2 needed") over a timeline step titled "2 / 2".
  const approved = { status: { key: 'approvals', label: '2 / 2', yes: 2, majority: 2 }, votes: done, testing: testing() };
  assert.equal(changePhase(approved), 'approved');
  const approvedFoot = changeFoot(approved);
  assert.equal(approvedFoot.key, 'approved');
  assert.equal(words(approvedFoot.title), 'Approved');
  assert.equal(approvedFoot.tone, 'ok');
  assert.deepEqual(JSON.parse(JSON.stringify(approvedFoot.sub)), ['You and sam said yes.']);
  const approvedRail = changeRail({ id: 7, author: 'evan', at: null, plan: null, ...approved });
  const approvedNow = approvedRail[approvedRail.length - 1];
  assert.equal(words(approvedNow.title), 'Approved', 'never the pill\'s "2 / 2"');
  assert.equal(words(approvedNow.note), 'It has the yes it needs. Homeroom syncs it with main, then it goes live.');
  // The merge held by GitHub: one short fact in the foot, its account in the timeline's note.
  const held = { ...approved, merge: gate({ name: 'Merging', figure: 'Waiting on GitHub', note: ['GitHub is building and scanning the release images.'] }) };
  const heldFoot = changeFoot(held);
  assert.equal(heldFoot.key, 'approved');
  assert.deepEqual(JSON.parse(JSON.stringify(heldFoot.facts)), ['Waiting on GitHub']);
  assert.deepEqual(JSON.parse(JSON.stringify(heldFoot.sub)), []);
  const heldRail = changeRail({ id: 7, author: 'evan', at: null, plan: null, ...held });
  assert.equal(words(heldRail[heldRail.length - 1].note), 'Waiting on GitHub. GitHub is building and scanning the release images.');
  // Going live: the merge leads, even over tests that have not reported
  // (the foot used to say "Testing · Not started" under a step titled "Going live…").
  const going = { status: { key: 'merging', label: 'Going live…', yes: 2, majority: 2 }, votes: done, testing: testing({ name: 'Testing', figure: 'Not started', tone: 'muted', done: false }) };
  assert.equal(changePhase(going), 'going');
  const goingFoot = changeFoot(going);
  assert.equal(goingFoot.key, 'merging');
  assert.equal(words(goingFoot.title), 'Approved');
  assert.deepEqual(goingFoot.facts.map(words), ['Going live']);
  const goingRail = changeRail({ id: 7, author: 'evan', at: null, plan: null, ...going });
  assert.deepEqual(goingRail.slice(-2).map((s) => words(s.title)), ['Approved', 'Going live']);
  assert.equal(words(goingRail[goingRail.length - 1].note), 'It has the yes it needs and is on its way to everyone.');
  // Live and closed.
  const live = changeFoot({ status: { key: 'merged', label: '✓ Live' }, votes: votes({ tone: 'done', done: true, note: ['Merged.'] }), testing: testing() });
  assert.equal(live.key, 'live');
  assert.equal(words(live.title), 'Live', 'the word alone: the check mark is the pill\'s');
  assert.equal(live.tone, 'ok');
  const reload = changeFoot({ status: { key: 'merged_reload', label: 'Live · Reload' }, votes: votes({ tone: 'done', done: true }), testing: testing() });
  assert.equal(reload.key, 'live');
  assert.equal(reload.title, null, 'a pill that says more than Live keeps its own words');
  const closed = changeFoot({ status: { key: 'closed', label: 'Closed' }, votes: votes({ tone: 'bad', note: ['Set aside.'] }), testing: testing({ tone: 'bad', done: false }) });
  assert.equal(closed.key, 'closed', 'a closed change says closed, whatever its tests said');
  assert.equal(closed.tone, 'muted');
  // A stalled release is a stop, in red, in the pill's own words.
  const stuck = changeFoot({ status: { key: 'deployment_stalled', label: 'Stuck' }, votes: votes({ tone: 'done', done: true, note: ['Its release is stuck.'] }), testing: testing() });
  assert.equal(stuck.key, 'merging');
  assert.equal(stuck.tone, 'bad');
  assert.equal(stuck.headline, 'Stuck');
  // The page reads the day it went live, and offers no vote once the group has decided.
  const change = read(CHANGE);
  assert.match(change, /if \(foot\.key === 'live' && v\.liveAt\) facts\.unshift\(t\('project:topic\.card\.foot\.since', \{ when: shortDate\(v\.liveAt\) \}\)\);/);
  assert.match(change, /const decided = foot\.key === 'approved' \|\| foot\.key === 'merging' \|\| foot\.key === 'live' \|\| foot\.key === 'closed';/);
  assert.match(read('public/js/app-view.js'), /liveAt: item\.status === 'merged' \? \(item\.live_at \|\| item\.merged_at \|\| null\) : null,/);
});

test('the card keeps to itself: the menu on its first line, a reason where a picture is missing, layers under the title, the reply box after the replies', () => {
  const css = read('public/css/app.css');
  const card = read(CARD);
  // The sheet's header row takes no height; its ⋯ sits on the kicker's line
  // and the topic is said in the kicker.
  assert.match(css, /\.dev-request:has\(\.dev-thread-card\) \.dev-request-bar \{ height: 0; position: relative; z-index: 5; box-shadow: none; \}/);
  assert.match(css, /\.dev-request:has\(\.dev-thread-card\) \.dev-request-bar \.messages-thread-action \{ pointer-events: auto; \}/);
  assert.match(css, /\.dev-request:has\(\.dev-request-bar \[data-card-menu\]\) \.dev-thread-kicker \{ padding-inline-end: 44px; \}/);
  assert.match(card, /\{dotLine\(\[app \? app\.name : null, what, category\]\)\}/);
  assert.match(read(REQUEST), /<ThreadKicker kind="request" number=\{r\.number\} category=\{r\.category\} \/>/);
  assert.match(read(CHANGE), /<ThreadKicker kind="change" number=\{v\.number\} category=\{v\.category\} \/>/);
  // No picture: why, where it would be (#6832: the change's diagram, not
  // "What it touches", which moved to its Technical details).
  assert.match(card, /export function NoPicture\(\{ none, phase, stopped, diagram, diagramLed = false \}/);
  assert.match(read(CHANGE), /\{!v\.shots \? <NoPicture none=\{!!v\.shotsNone\} phase=\{phaseOf\(v\)\} stopped=\{fixStanding\(v\.testing\) === 'stopped'\} diagram=\{body\.diagram\} diagramLed=\{!!readDiagram\(body\.diagram\)\} \/> : null\}/);
  // #6832: a change with nothing visible draws its own picture where the box
  // was, and says it has none yet when there is none.
  assert.match(card, /if \(diagramLed\) return null;/);
  assert.match(card, /if \(picture\) return <Diagram d=\{picture\} source="author" \/>;/);
  assert.match(card, /return <ShotsWait state="no-picture" title=\{t\('project:topic\.card\.shots\.noPictureTitle'\)\} text=\{t\('project:topic\.card\.shots\.noPictureText'\)\} \/>;/);
  assert.match(read(CHANGES), /<NoPicture none=\{!!view\.v\.shotsNone\} phase=\{phaseOf\(view\.v\)\} stopped=\{fixStanding\(view\.v\.testing\) === 'stopped'\} diagram=\{view\.body\.diagram\} \/>/);
  assert.equal(message('project:topic.card.shots.notYetTitle'), 'No screenshots yet');
  assert.equal(message('project:topic.card.shots.neverTitle'), 'No screenshots');
  // A layer opens directly under the title and stays inside the card, which
  // grows to hold it; the scrim starts under the title.
  assert.match(card, /const wanted = from > floor && seen >= height \? from \+ 8 : floor;/);
  assert.match(card, /card\.style\.minHeight = need > room \? `\$\{need\}px` : card\.style\.minHeight;/);
  assert.match(css, /\.dev-step-scrim \{ position: absolute; inset: -6px; top: var\(--step-floor, -6px\);/);
  // The tests as counts and one row per failure; the Testing card is put away under them.
  const change = read(CHANGE);
  assert.match(change, /<ChecksSummary v=\{v\} actions=\{<>\{testingActions\}\{testAction\}<\/>\} \/>/);
  assert.match(css, /\[data-gates-show="checks"\]:has\(> \[data-checks-summary\]\) \.dev-change-pair \[data-change-gate="testing"\] \{ display: none; \}/);
  assert.match(read('public/js/app-view.js'), /const blocking = failures\.filter\(\(row\) => !row\.advisory\);/);
  assert.equal(message('project:topic.card.checks.failed', { count: 2 }), '2 failed');
  assert.equal(message('project:topic.card.checks.passed', { count: 736 }), '736 passed');
  // The reply box follows a short thread, and a phone's foot buttons share the row.
  assert.match(css, /\.dev-request:has\(\.dev-thread-card\) \.dev-request-scroll \{ flex-grow: 0; \}/);
  assert.match(css, /\.dev-thread-foot-acts > :is\(button, a\), \.dev-thread-foot-acts > \[data-thread-foot-next\] > :is\(button, a\) \{ flex: 1 1 auto; justify-content: center; \}/);
  // A request's foot does not repeat the timeline's note, nor show a button that only says the bot is busy.
  const request = read(REQUEST);
  assert.match(request, /const repeats = !!said2 && !!noted && \(noted\.includes\(said2\) \|\| said2\.includes\(noted\)\);/);
  assert.match(request, /const a = !mirrorOnly && s\.action && !\(s\.action\.disabled && foot\?\.busy\) \? s\.action : null;/);
  // The timeline's notes have three tones, and older steps show their day only.
  assert.match(css, /\.dev-rail-note\[data-rail-note="plain"\] \{ background: var\(--rail-note-plain, /);
  assert.match(css, /\.dev-rail-note\[data-rail-note="bad"\] \{ background: var\(--rail-bad-tint\); \}/);
  assert.match(read('frontend/src/features/dev-board/topic/thread-rail.tsx'), /: today \? stamp\.text : shortDate\(s\.at\);/);
});

test("a request's foot is its standing in words, with a sentence for every stage", () => {
  const { requestFoot, stageNote } = loadTsx(MODEL);
  const building = requestFoot(standing({ stage: 'building' }), true);
  assert.equal(building.key, 'building');
  assert.equal(words(building.headline), 'Building');
  assert.equal(building.busy, true);
  assert.equal(building.tone, null);
  assert.ok(words(building.sub), 'a line under it, the server\'s or the plain one');
  assert.equal(requestFoot(standing({ stage: 'stopped' }), true).tone, 'bad');
  assert.equal(requestFoot(standing({ stage: 'live' }), true).tone, 'ok');
  assert.equal(requestFoot(standing({ stage: 'closed' }), true).tone, 'muted');
  const stages = ['reading', 'planning', 'waiting_for_you', 'building', 'checking', 'up_for_vote', 'going_live', 'live', 'stopped', 'closed'];
  for (const stage of stages) {
    const note = stageNote({ stage });
    assert.ok(note && message(note.id), `${stage} has a sentence in the catalog`);
  }
  assert.equal(stageNote({ stage: 'waiting_for_you', why: 'question' }).id, 'project:topic.rail.note.question');
  assert.equal(stageNote({ stage: 'waiting_for_you', why: 'plan' }).id, 'project:topic.rail.note.plan');
  assert.equal(stageNote({ stage: 'checking', line: { code: 'shots' } }).id, 'project:topic.rail.note.shots');
});

test('the step store: one step open on one page, and a second press closes it', () => {
  const { sameStep, isGates, openStep, closeStep, stepStore } = loadTsx(STORE);
  assert.equal(sameStep({ kind: 'request' }, { kind: 'request' }), true);
  assert.equal(sameStep({ kind: 'plan', key: 'a' }, { kind: 'plan', key: 'b' }), false);
  assert.equal(sameStep({ kind: 'checks', changeId: 5 }, { kind: 'checks', changeId: 5 }), true);
  assert.equal(sameStep({ kind: 'checks', changeId: 5 }, { kind: 'votes', changeId: 5 }), false);
  assert.equal(sameStep(null, { kind: 'request' }), false);
  assert.equal(isGates({ kind: 'checks', changeId: 5 }, 5), true, "a change's tests and its votes are one layer");
  assert.equal(isGates({ kind: 'votes', changeId: 5 }, 5), true);
  assert.equal(isGates({ kind: 'votes', changeId: 6 }, 5), false);
  assert.equal(isGates({ kind: 'plan', key: 'a' }, 5), false);
  openStep('request:7', { kind: 'request' });
  assert.equal(stepStore.get().page, 'request:7');
  assert.equal(stepStore.get().open.kind, 'request');
  openStep('request:7', { kind: 'plan', key: 'a' });
  assert.equal(stepStore.get().open.kind, 'plan', 'another step replaces the open one');
  openStep('request:7', { kind: 'plan', key: 'a' });
  assert.equal(stepStore.get().open, null, 'pressing the open step closes it');
  openStep('change:9', { kind: 'votes', changeId: 9 });
  closeStep();
  assert.equal(stepStore.get().open, null);
});

test('the timeline: a passed test opens its checks, and the last step opens its votes, its tests or the bot\'s progress', () => {
  const { requestRail, changeRail, stepOpens } = loadTsx(RAIL_MODEL);
  const plain = (v) => JSON.parse(JSON.stringify(v));
  const built = changeRail({
    id: 51, author: 'evan', at: '2026-11-13T15:16:00Z', plan: null,
    testing: testing(),
    status: { key: 'needs_vote', label: 'Vote · 0/1', yes: 0, majority: 1 },
    votes: votes({ figure: 'Needs 1 more yes', tone: 'ask' }),
  });
  const tested = built.find((s) => s.key === 'tested');
  assert.equal(words(tested.link.label), 'See checks');
  assert.deepEqual(plain(stepOpens(tested)), { kind: 'checks', changeId: 51 });
  const now = built[built.length - 1];
  assert.deepEqual(plain(stepOpens(now)), { kind: 'votes', changeId: 51 });
  assert.equal(stepOpens(built.find((s) => s.key === 'built')), null, 'a step with nothing to show is not a press');
  const live = changeRail({ id: 51, author: 'evan', at: null, plan: null, testing: testing(), status: { key: 'merged', label: 'Live', yes: 1 }, votes: votes({ tone: 'done', done: true }), liveAt: '2026-11-14T09:02:00Z' });
  const liveNow = live[live.length - 1];
  assert.equal(words(liveNow.title), 'Live');
  assert.equal(liveNow.at, '2026-11-14T09:02:00Z', 'the Live step has its date');
  assert.equal(words(liveNow.desc), 'Everyone has it now.', 'one plain line: nothing is waited for, so no note box');
  assert.equal(liveNow.note, null);
  assert.deepEqual(live.map((s) => words(s.title)), ['Built', 'Tested', 'Approved', 'Live']);
  const asked = requestRail({ asker: 'maya', askedAt: '2026-11-07T09:12:00Z', specs: [], changes: [], standing: standing({ stage: 'building' }), track: true });
  const last = asked[asked.length - 1];
  assert.deepEqual(plain(stepOpens(last)), { kind: 'track' });
  assert.ok(words(last.note), 'the last step always says what happens next');
  const untracked = requestRail({ asker: 'maya', askedAt: '2026-11-07T09:12:00Z', specs: [], changes: [], standing: standing({ stage: 'building' }) });
  assert.equal(stepOpens(untracked[untracked.length - 1]), null);
});

test('both heads draw the card, and keep Votes, Testing and the progress card in the page', () => {
  const change = read(CHANGE);
  const request = read(REQUEST);
  for (const src of [change, request]) {
    assert.match(src, /<ThreadKicker kind="(change|request)"/);
    assert.match(src, /useEffect\(\(\) => closeStep, \[page\]\);/, 'a step left open does not follow the reader to the next page');
    assert.match(src, /<ThreadRail steps=\{railSteps\} onOpen=\{openRail\} current=\{openNow\} \/>/);
  }
  // A change: the pair wraps itself in a layer that stays mounted, so the
  // declared checks and the doors to the vote still find the cards; shut,
  // the cards carry no buttons, so the page offers each action once.
  assert.match(change, /const layer = thread\.card && !ballot;/);
  assert.match(change, /const shut = layer && !isGates\(openNow, id\);/);
  assert.match(change, /if \(!stick \|\| layer\) return;/, 'the pair never floats under the header from inside the layer');
  assert.match(change, /if \(!layer\) return drawn;\s*return \(\s*<GatesShut\.Provider value=\{shut\}>\s*<StepLayer\s+keep\s+open=\{isGates\(openNow, id\)\}\s+name="gates"/);
  assert.match(change, /const voteAction = shut \? null : acts\.voteAction;/);
  assert.match(change, /if \(useContext\(GatesShut\)\) return null;/, 'Fix it is the foot\'s while the layer is shut');
  // The private suggestion rides at the foot's end, inside its band, so the
  // foot is the last thing in the card. The change's own page is the one
  // that folds its vote into the header (the test below).
  assert.match(change, /<ChangeFoot id=\{id\} card=\{card\} v=\{v\} page=\{page\} tail=\{workWithBot\} float \/>/);
  assert.doesNotMatch(change, /[^=]\{workWithBot\}/, 'the suggestion is drawn only inside the foot');
  assert.match(change, /\{body\.summaryBy \? <WordsBy who=\{body\.summaryBy\}/);
  assert.match(change, /<ThreadCardContext\.Provider value=\{cardContext\}>/);
  // A request: the old status box gives way to the foot, and the bot's
  // progress card is the content of the last step's layer.
  assert.doesNotMatch(request, /<RequestStatus\b/);
  assert.match(request, /<StepLayer keep open=\{openNow\?\.kind === 'track'\} name="track"[\s\S]*?<div className="dev-request-track"/);
  assert.match(request, /<WordsBy who="asker" name=\{r\.asker \|\| null\} \/>/);
  assert.match(request, /<ThreadCardContext\.Provider value=\{cardContext\}>/);
  // A lone change under a request draws the same foot, over the same pair.
  const changes = read(CHANGES);
  assert.match(changes, /const lone = thread\.card && !ballot;/);
  assert.match(changes, /\{lone && view && item\.state !== 'underway' && hasCards\(item\)\s*\? <ChangeFoot id=\{item\.id\} card=\{view\.card\} v=\{view\.v\} page=\{thread\.page\} tail=\{tail\} row=\{row\} mirror=\{mirror\} \/> : null\}/);
});

test('the layer: over the card, × on its right, Escape and the dimmed card close it', () => {
  const src = read(CARD);
  assert.match(src, /closest<HTMLElement>\('\[data-thread-card\]'\)/, 'it measures the card it lies over');
  assert.match(src, /if \(event\.key === 'Escape'\) \{ event\.stopPropagation\(\); onClose\(\); \}/);
  assert.match(src, /className="dev-step-scrim" tabIndex=\{-1\}[^>]*onClick=\{onClose\}/);
  assert.match(src, /className="dev-step-close" data-step-close=""/);
  assert.match(src, /if \(!open && !keep\) return null;/);
  assert.match(src, /data-step-layer=\{name\} data-open=\{open \? 'true' : 'false'\} hidden=\{!open\}/);
  const head = src.slice(src.indexOf('className="dev-step-head"'), src.indexOf('className="dev-step-body"'));
  assert.ok(head.indexOf('dev-step-title') < head.indexOf('dev-step-close'), 'the × is the header\'s last thing, on its right');
  assert.doesNotMatch(head, /ChevronLeft|ArrowLeft/, 'no back arrow');
});

test('the stylesheet: the card\'s block sits after the rail\'s and before the faces, with a twin for reduced motion', () => {
  const css = read('public/css/app.css');
  const rail = css.indexOf("THE THREAD'S RAIL");
  const card = css.indexOf("THE THREAD'S CARD");
  // The bell's sheet, which followed it, was drawn only under the frame's
  // looks and went with them (26 Nov 2026); the fonts' block follows now.
  const faces = css.indexOf('THE FACES THE PAGES NAME');
  assert.ok(rail > 0 && card > rail && faces > card);
  const block = css.slice(card, faces);
  assert.match(block, /\.dev-thread-card > :first-child:not\(\.min-w-0\) \{ display: none; \}/, 'the author\'s avatar gives way to the kicker');
  assert.match(block, /\.dev-thread-card \{ position: relative; --foot-x: 16px; --foot-b: 16px; \}/, 'the card is the layer\'s containing block, and names its own gutters');
  assert.match(block, /\.dev-step-layer \{ position: absolute; inset: 0;/, 'the layer lies over the card and adds no height');
  assert.match(block, /@media \(prefers-reduced-motion: reduce\) \{ \.dev-step-sheet \{ animation: none; \} \}/);
  assert.match(block, /:where\(html\[data-motion="reduce"\]\) \.dev-step-sheet \{ animation: none; \}/);
  assert.match(block, /\.dev-thread-foot\[data-thread-foot-tone="bad"\] \.dev-thread-foot-head \{ color: var\(--state-blocked\); \}/);
  assert.doesNotMatch(block, /gray-|indigo-/);
});

test('two competing changes are seeded on a staging copy only, as fake rows for the demo request', async () => {
  const { seedStagingCompetingChanges } = require('../src/db/migrate');
  const was = process.env.USERNODE_ENV;
  process.env.USERNODE_ENV = 'production';
  try {
    await seedStagingCompetingChanges({ query() { assert.fail('must not seed production'); } });
  } finally {
    if (was === undefined) delete process.env.USERNODE_ENV; else process.env.USERNODE_ENV = was;
  }
  const calls = [];
  process.env.USERNODE_ENV = 'staging';
  try {
    await seedStagingCompetingChanges({ query: async (sql, args) => { calls.push({ sql, args }); return { rows: [] }; } });
  } finally {
    if (was === undefined) delete process.env.USERNODE_ENV; else process.env.USERNODE_ENV = was;
  }
  assert.equal(calls.length, 2, 'two changes');
  for (const call of calls) {
    assert.match(call.sql, /ON CONFLICT \(id\) DO NOTHING/, 'idempotent');
    assert.match(call.sql, /ARRAY\[900001\]/, 'both for the demo request');
    assert.match(call.args[2], /^\[Mock\] Staging demo: /, 'obviously fake');
    assert.match(call.args[7], /^staging-demo-/, 'by fake people, never whoever opened the preview');
  }
});

test('the ballot\'s foot says who leads, that the leaders are level, or that the group is choosing', () => {
  const { ballotHeadline } = loadTsx(MODEL);
  const say = (id, values) => message(id, values);
  assert.equal(ballotHeadline([{ label: 'A', yes: 0 }, { label: 'B', yes: 0 }], say), 'Choosing between 2 changes');
  assert.equal(ballotHeadline([{ label: 'A', yes: 2 }, { label: 'B', yes: 1 }], say), 'A leads, 2 to 1');
  assert.equal(ballotHeadline([{ label: 'A', yes: 1 }, { label: 'B', yes: 3 }], say), 'B leads, 3 to 1');
  assert.equal(ballotHeadline([{ label: 'A', yes: 2 }, { label: 'B', yes: 2 }], say), 'A and B are level');
  assert.equal(ballotHeadline([{ label: 'A', yes: 2 }, { label: 'B', yes: 2 }, { label: 'C', yes: 2 }], say), 'The leading changes are level');
  assert.equal(ballotHeadline([{ label: 'A', yes: 1 }], say), 'A leads, 1 to 0');
  // One Vote button; the question comes after the press.
  const changes = read(CHANGES);
  assert.match(changes, /\{thread\.card \? \([\s\S]*?<ThreadFoot\s+what="ballot"/);
  assert.match(changes, /className="dev-vote-btn" data-ballot-vote="" onClick=\{\(\) => setAsking\(true\)\}/);
  assert.match(changes, /<p className="dev-thread-foot-q">\{t\('project:topic\.card\.ballot\.which'\)\}<\/p>/);
  assert.match(changes, /setBusy\(false\);\s*setAsking\(false\);/, 'a vote cast puts the question away');
  assert.equal(message('project:topic.card.ballot.which'), 'Which one should go live?');
});

test('#6832: a change with nothing visible shows its picture where the empty box was, and a box saying it has none yet', () => {
  const { renderComponent } = require('./lib/render-tsx');
  const seen = {
    version: 1, kind: 'seen', where: "A stuck change's status", look: 'status',
    before: { title: 'Tests failed', lines: ['#22 ERROR: exit code: 1'] },
    after: { title: 'Needs a catch-up with main', lines: ['Your edit and a newer one changed the same text.'] },
  };
  const none = { none: true, phase: 'live', stopped: false };
  const drawn = renderComponent(CARD, 'NoPicture', { ...none, diagram: seen });
  assert.match(drawn, /data-ws-diagram="seen"/, 'the change counts its own picture, never "What it touches"');
  assert.match(drawn, /Needs a catch-up with main/);
  assert.doesNotMatch(drawn, /data-ws-touches/, 'that picture lives in Technical details now');
  assert.doesNotMatch(drawn, /data-thread-wait/, 'the empty box is not drawn under the picture');
  assert.equal(renderComponent(CARD, 'NoPicture', { ...none, diagram: seen, diagramLed: true }), '',
    'the author’s diagram already leads the page');
  const box = renderComponent(CARD, 'NoPicture', { ...none, phase: 'vote' });
  assert.match(box, /data-thread-wait="no-picture"/, 'nothing on screen changes and there is no picture');
  assert.match(box, /No picture yet/);
  // Phone review #42 (23 Nov 2026): once it is live nothing is being added.
  for (const phase of ['live', 'going', 'stuck', 'closed']) {
    const ended = renderComponent(CARD, 'NoPicture', { ...none, phase });
    assert.match(ended, /data-thread-wait="no-picture-taken"/, phase);
    assert.match(ended, /No picture was taken for this change/, phase);
    assert.doesNotMatch(ended, /No picture yet|is adding one/, phase);
  }
});

test('a request with a summary shows it on the card, says what it was written from, and keeps the asker\'s words a press away', () => {
  const { renderComponent } = require('./lib/render-tsx');
  const view = (over = {}) => ({
    number: 4417, category: null, menuKey: '', asker: 'maya', askedAt: null, askedTime: '', askedTitle: '',
    title: 'Dark mode switch', titleEditing: null, bodyHtml: '<div class="dev-issue-body"><p>Settings is three taps away.</p></div>',
    bodyMarkdown: 'Settings is three taps away.',
    editor: { issue: 4417, markdown: '', source: null, canEdit: false },
    status: { stage: 'spec', lead: null, note: null, fine: null, action: null, closed: null },
    ...over,
  });
  const own = renderComponent(REQUEST, 'RequestHead', { r: view() });
  assert.match(own, /Settings is three taps away\./);
  assert.match(own, /<p class="dev-thread-by" data-thread-by="asker"><span>Written by maya\.<\/span><\/p>/);
  const withSummary = renderComponent(REQUEST, 'RequestHead', { r: view({ summary: { text: 'maya asked for a switch. <b>Homeroom bot</b> has a plan.', basis: 'plan' } }) });
  assert.match(withSummary, /<p>maya asked for a switch\. &lt;b&gt;Homeroom bot&lt;\/b&gt; has a plan\.<\/p>/, 'plain text, escaped');
  assert.doesNotMatch(withSummary, /Settings is three taps away\./, 'the asker\'s words are the Asked step\'s, not the card\'s');
  assert.match(withSummary, /data-thread-by="bot">.*?<span>Summary by Homeroom bot, from the request and the plan\.<\/span><\/p>/);
  assert.equal(message('project:topic.card.summaryByBotChange'), 'Summary by Homeroom bot, from the request and its change.');
  assert.equal(message('project:topic.card.summaryByBotChanges'), 'Summary by Homeroom bot, from the request and its changes.');
  const request = read(REQUEST);
  assert.match(request, /const summary = r\.summary\?\.text \? r\.summary : null;/);
  assert.match(request, /const \{ plans \} = useMemo\(\(\) => plansByChange\(/);
  assert.doesNotMatch(request, /unbuilt\.map/, 'the plan card gives way to Read plan in the foot');
  // 1 Dec 2026: Read plan opens the reader beside the thread, as every other way to read a plan does.
  assert.match(request, /data-thread-foot-plan=\{plan\.key\} onClick=\{\(\) => \{ void openRequestSpec\(plan\); \}\}/);
  // The view takes it from the request's read, and only a basis it knows.
  // 1 Dec 2026: the row the page draws from, else the request's own read
  // when that row is the board list's copy (tests/topic-open-reads.test.js).
  const av = read('public/js/app-view.js');
  assert.match(av, /const summarySrc = issue\.summary \|\| \(own && own\.summary\) \|\| null;/);
  assert.match(av, /summary: summarySrc && typeof summarySrc\.text === 'string' && summarySrc\.text\.trim\(\)/);
  assert.match(av, /\['plan', 'change', 'changes'\]\.includes\(summarySrc\.basis\)/);
});

test('the card\'s picture is the one before & after viewer: the slider, tiles for its screens, the changes beside them', () => {
  const change = read(CHANGE);
  assert.match(change, /<ShotsCard s=\{v\.shots\} single status=\{v\.status\?\.key \|\| null\} \/>/);
  const viewer = read('frontend/src/features/review-flow/shots-viewer.tsx');
  assert.match(viewer, /className="dev-thread-tile"\s+data-shots-screen=\{one\.viewport\}\s+aria-pressed=\{i === at\}/);
  assert.match(viewer, /onClick=\{\(\) => setPicked\(i\)\}/, 'a tile picks its screen');
  assert.equal(message('project:topic.card.shots.screenOf', { index: 2, total: 3 }), '2 of 3 screens');
  // No viewer of radios and labels is laid over the picture any more.
  const css = read('public/css/app.css');
  const block = css.slice(css.indexOf("THE THREAD'S CARD"), css.indexOf('THE FACES THE PAGES NAME'));
  assert.ok(block.length > 0);
  assert.doesNotMatch(block, /\.dev-change-viewer/);
});

// ── 17 Nov 2026: closer to the prototype ────────────────────────────────

test('a request with competing changes is one card: a row each with Look, one foot, and each change opened over the card', () => {
  const changes = read(CHANGES);
  // The row: its picture (the After shot, else its letter), its letter and
  // name, who built it, its tests and its yes votes, and Look. The whole row
  // is the press, and it opens the change through the step store.
  assert.match(changes, /function OptionRow\(\{ item, i, view, yes, on, onLook \}/);
  assert.match(changes, /const pic = shots \? \(shots\.after \|\| shots\.before \|\| null\) : null;/);
  assert.match(changes, /<button\s+type="button"\s+role="listitem"\s+className="dev-thread-opt"\s+data-change-row=\{letter\}\s+data-thread-change-row=\{item\.id\}\s+data-change-row-open=\{item\.id\}\s+aria-expanded=\{on\}\s+onClick=\{onLook\}/);
  assert.match(changes, /onLook=\{\(\) => openStep\(thread\.page, \{ kind: 'change', changeId: o\.id \}\)\}/);
  // Nothing is drawn under the foot: the folds are the standard page's, and
  // under the card look each change is a layer kept in the page while shut,
  // so a door to it still finds it.
  assert.match(changes, /\{thread\.card \? \(\s*\/\/ The card look: nothing under the foot\.[\s\S]*?<StepLayer\s+key=\{o\.id\}\s+keep\s+open=\{looked === o\.id\}\s+name="look"/);
  assert.match(changes, /<LookedChange item=\{o\} i=\{i\} view=\{views\[i\]\}/);
  assert.match(changes, /data-thread-look=\{item\.id\} data-thread-fold=\{open \? 'open' : 'shut'\}/);
  // It is voted on in the ballot, the card's foot: the opened change draws
  // its section as a ballot's change, whose Votes card has no button.
  assert.match(changes, /\{open \? <ChangeBody item=\{item\} view=\{view\} plan=\{plan\} ballot look request=\{request\} \/> : null\}/);
  // Opened, it is its summary, two facts and its picture: no Votes card and
  // no status pill, since the vote is the card's one Vote button.
  assert.match(changes, /\{look && view \? <LookFacts v=\{view\.v\} \/> : null\}/);
  assert.match(changes, /\) : look \? null : view \? \(\s+<ChangeGates /);
  assert.equal(message('project:topic.card.look.yes', { count: 2 }), '2 yes');
  // The timeline names a competing change by its letter, as the card does,
  // and its step opens it over the card.
  const { requestRail } = loadTsx('frontend/src/features/dev-board/topic/rail-model.ts');
  const steps = requestRail({
    asker: 'maya', askedAt: '2026-11-07T10:00:00Z', specs: [], standing: null, yours: false,
    changes: [
      { type: 'change', id: 7, number: 70, by: 'sam', at: '2026-11-08T10:00:00Z', state: 'review' },
      { type: 'change', id: 8, number: 80, by: 'ana', at: '2026-11-09T10:00:00Z', state: 'review' },
    ],
    letters: new Map([[7, 'A'], [8, 'B']]),
  });
  const built = steps.filter((s) => s.icon === 'built');
  assert.deepEqual(built.map((s) => s.title), [
    { id: 'project:topic.rail.builtLettered', values: { letter: 'A' } },
    { id: 'project:topic.rail.builtLettered', values: { letter: 'B' } },
  ]);
  assert.deepEqual(built[0].link.open, { kind: 'change', changeId: 7 });
  assert.equal(message('project:topic.rail.builtLettered', { letter: 'A' }), 'Change A built');
  const request = read(REQUEST);
  assert.match(request, /if \(open\.kind === 'change' && competes\(open\.changeId\)\) \{\s*openStep\(page, open\);/);
  assert.match(request, /else if \(competes\(open\.changeId\)\) openStep\(page, \{ kind: 'change', changeId: open\.changeId \}\);/);
});

test('a request\'s one change is the card\'s own: one picture with the switch, no second title and no pill', () => {
  const changes = read(CHANGES);
  assert.match(changes, /\{view\?\.v\.shots \? \(thread\.card\s*\? <ShotsCard s=\{view\.v\.shots\} single status=\{view\.v\.status\?\.key \|\| null\} \/>\s*: <ShotsPair/);
  assert.match(changes, /const footed = thread\.card && !!view && item\.state !== 'underway' && hasCards\(item\);/);
  assert.match(changes, /<ChangeLine item=\{item\} view=\{view\} propose=\{propose\} footed=\{footed\} sole=\{thread\.card && sole\} \/>/);
  assert.match(changes, /\{status && pill && !footed \? <span className="shrink-0" data-thread-change-status=/, 'the foot says where it stands');
  assert.match(changes, /<h3 className=\{sole \? 'sr-only' :/, 'the title stays for a screen reader and the declared checks');
  assert.match(changes, /sole=\{!ballot && changes\.length === 1\}/);
});

test('one step, one thing: the Tested step shows the tests, the vote\'s step the votes', () => {
  const change = read(CHANGE);
  assert.match(change, /sub=\{openNow\?\.kind === 'checks' \? t\('project:topic\.card\.layer\.checksSub'\) : t\('project:topic\.card\.layer\.votesSub'\)\}/);
  assert.match(change, /<div data-gates-show=\{isGates\(openNow, id\) \? \(openNow\?\.kind === 'checks' \? 'checks' : 'votes'\) : undefined\}>/);
  const css = read('public/css/app.css');
  assert.match(css, /\[data-gates-show="checks"\] \.dev-change-pair \[data-change-gate="votes"\],\s*\[data-gates-show="votes"\] \.dev-change-pair :is\(\[data-change-gate="testing"\], \[data-change-gate="merge"\]\) \{ display: none; \}/);
  assert.equal(message('project:topic.card.layer.checksSub'), 'The tests on this version');
  assert.equal(message('project:topic.card.layer.votesSub'), 'The votes so far');
});

test('a step\'s layer never covers the card\'s title', () => {
  const card = read('frontend/src/features/dev-board/topic/thread-card.tsx');
  assert.match(card, /const title = card\.querySelector<HTMLElement>\('\.dev-request-title'\);/);
  assert.match(card, /const floor = title \? Math\.max\(8, Math\.round\(title\.getBoundingClientRect\(\)\.bottom - rect\.top\) \+ 8\) : 8;/);
  assert.match(card, /const top = Math\.round\(Math\.max\(floor, Math\.min\(wanted, Math\.max\(floor, room - height - 8\)\)\)\);/);
});

test('the foot is a band that runs to the card\'s end when it ends the card, with the one action as a full pill', () => {
  const card = read('frontend/src/features/dev-board/topic/thread-card.tsx');
  // The foot reads whether anything drawn follows it, up to the card.
  assert.match(card, /el\.toggleAttribute\('data-thread-foot-end', end\);/);
  assert.match(card, /if \(next\.hidden \|\| next\.classList\.contains\('dev-step-layer'\)\) continue;/);
  const css = read('public/css/app.css');
  const block = css.slice(css.indexOf("THE THREAD'S CARD"), css.indexOf('THE FACES THE PAGES NAME'));
  assert.match(block, /\.dev-request-root\.dev-thread-card \{ padding: 4px var\(--foot-x\) var\(--foot-b\); \}/);
  assert.match(block, /\.dev-thread-foot \{[^}]*margin: 16px calc\(-1 \* var\(--foot-x\)\) 0; padding: 14px var\(--foot-x\);[^}]*background: var\(--thread-foot, transparent\);\s*\}/);
  assert.match(block, /\.dev-thread-foot\[data-thread-foot-end\] \{\s*margin-bottom: calc\(-1 \* var\(--foot-b\)\);/);
  assert.match(block, /\.dev-thread-foot-acts :is\(button, a\):not\(\.dev-change-gate-link\) \{\s*height: 40px;/);
  assert.match(block, /\.dev-thread-foot-acts \.dev-vote-caret \{ display: none; \}/, 'one Vote, and the question after');
  // The thread page (the brand look's rules, kept for it): the sun pill, white pills beside it, the foot's band.
  const brand = css.slice(css.indexOf('THE THREAD PAGE: a request'), css.indexOf('END OF THE THREAD PAGE.'));
  assert.match(brand, /--thread-foot: color-mix\(in srgb, var\(--bl-sun\) 9%, var\(--bl-card\)\);/);
  assert.match(brand, /\.dev-thread-foot-acts \.dev-request-primary \{ background: var\(--bl-sun\); color: var\(--bl-on-sun\); box-shadow: var\(--bl-pill-edge\); \}/);
  assert.match(brand, /\.dev-rail \{ --rail-now-box: var\(--bl-page\); --rail-now-box-line: var\(--app-sheet-line\); --rail-note-plain: transparent; \}/);
});

test('the Vote button is one paint wherever it is drawn: the bar\'s yellow, and a cast Yes the bar\'s quiet raised pill', () => {
  const css = read('public/css/app.css');
  // The tokens are the bar's own values (light, then dark), declared once
  // for the whole app rather than on the thread page alone.
  const brand = css.slice(css.indexOf('THE THREAD PAGE: a request'), css.indexOf('END OF THE THREAD PAGE.'));
  assert.match(brand, /--bl-sun: #ffee6f; --bl-sun-lit: #fff6ac;/, 'the bar\'s light sun and its hover');
  assert.match(brand, /--bl-pill-edge: inset 0 0 0 1px #121a0e, 0 2px 0 #121a0e;/);
  assert.match(css, /html:root\.dark:not\(\[data-app-tone="light"\]\) body #dev-topic-thread \{ --bl-sun: var\(--wip-btn-1-bg, #ffee6f\); --bl-sun-lit: var\(--wip-btn-1-hover, #fff59f\); \}/, 'the bar\'s dark sun and its hover');
  const tokens = css.match(/\nhtml:root \{\n  --vote-btn-bg:[^}]*\}/);
  assert.ok(tokens, 'the vote tokens are declared on html:root');
  assert.match(tokens[0], /--vote-btn-bg: var\(--wip-btn-1-bg\);/);
  assert.match(tokens[0], /--vote-btn-ink: var\(--wip-btn-1-ink\);/);
  assert.match(tokens[0], /--vote-btn-hover: #fff6ac;/);
  assert.match(tokens[0], /--vote-btn-edge: inset 0 0 0 1px var\(--wip-btn-1-line\), 0 2px 0 var\(--wip-btn-1-line\);/);
  assert.match(tokens[0], /--vote-btn-done-bg: #ffffff;/);
  assert.match(tokens[0], /--vote-btn-done-edge: inset 0 0 0 1px rgba\(18, 26, 14, 0\.1\), 0 1px 2px rgba\(18, 26, 14, 0\.06\);/);
  const dark = css.match(/\nhtml:root\.dark:not\(\[data-app-tone="light"\]\) \{\n  --vote-btn-hover:[^}]*\}/);
  assert.ok(dark, 'and again for dark');
  assert.match(dark[0], /--vote-btn-hover: var\(--wip-btn-1-hover\);/);
  assert.match(dark[0], /--vote-btn-edge: 0 0 0 transparent;/);
  assert.match(dark[0], /--vote-btn-done-bg: #243047;/);
  // One rule on the button, whatever holds it.
  const base = css.slice(css.indexOf('\n.dev-vote-btn {'), css.indexOf('\n}', css.indexOf('\n.dev-vote-btn {')));
  assert.match(base, /background: var\(--vote-btn-bg\);\s*color: var\(--vote-btn-ink\);\s*box-shadow: var\(--vote-btn-edge\);/);
  assert.match(css, /\n\.dev-vote-btn:hover \{ background: var\(--vote-btn-hover\); \}/);
  assert.match(css, /\n\.dev-vote-btn-yes, \.dev-vote-btn-yes:hover \{ background: var\(--vote-btn-done-bg\); color: var\(--text-primary\); box-shadow: var\(--vote-btn-done-edge\); \}/);
  // No and a Yes on an earlier version keep their meanings, and neither is blue.
  assert.match(css, /\n\.dev-vote-btn-no, \.dev-vote-btn-no:hover \{ background: var\(--state-blocked-bg\); color: var\(--state-blocked\); box-shadow: none; \}/);
  assert.match(css, /\n\.dev-vote-btn-prior, \.dev-vote-btn-prior:hover \{ background: var\(--state-attention-bg\); color: var\(--state-attention\); box-shadow: none; \}/);
  // No page paints its own Vote: the only other rule that colours the
  // button is the failed change's foot, where Vote is not the next step.
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const THREAD = 'html:root:is(:not(.dark):not([data-app-tone="dark"]), .dark:not([data-app-tone="light"])) :where(#dev-topic-thread) ';
  const painted = [...bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({ sel: m[1].trim().replace(/\s+/g, ' '), body: m[2] }))
    .filter(({ sel, body }) => /\.dev-vote-btn(-(yes|no|prior))?(?![-\w])/.test(sel.replace(/:not\([^()]*\)/g, ''))
      && /(^|;)\s*background(-color)?:/.test(body))
    .map(({ sel }) => sel.split(THREAD).join(''));
  assert.deepEqual(painted, [
    '.dev-vote-btn',
    '.dev-vote-btn:hover',
    '.dev-vote-btn-yes, .dev-vote-btn-yes:hover',
    '.dev-vote-btn-no, .dev-vote-btn-no:hover',
    '.dev-vote-btn-prior, .dev-vote-btn-prior:hover',
    '.dev-thread-foot[data-thread-foot="failed"] .dev-thread-foot-acts .dev-vote-btn',
  ]);
  assert.doesNotMatch(bare, /\.dev-vote-btn[^{,]*\{[^}]*var\(--accent/, 'no accent on the button');
  // The picker it opens wears the bar's look wherever it opens: the board's
  // own picker block is gone.
  assert.doesNotMatch(css, /data-vote-look="board"/);
  // In a channel, See the vote is the card's main action while the vote is
  // open, so it is the same button; once settled it is a plain pill.
  const card = read('frontend/src/features/group-chat/vote-card.tsx');
  assert.match(card, /className=\{settled \? 'gc-vote-btn' : 'dev-vote-btn'\} data-vote-open=""/);
});

test('a foot with a vote to cast folds into the header once it has gone up behind it, and moves nothing', () => {
  const card = read(CARD);
  const change = read(CHANGE);
  // The foot hands its row to FootFloat, which watches the foot itself in
  // the thread's own scroller, with the header pill's lower edge as the top.
  assert.match(card, /\{float \? <FootFloat foot=\{box\} what=\{what\} tone=\{tone\} headline=\{headline\} sub=\{float\.sub\} actions=\{float\.actions\} \/> : null\}/);
  const body = card.slice(card.indexOf('function FootFloat('));
  assert.match(body, /const scroller = el\?\.closest<HTMLElement>\('\.dev-request-scroll'\) \|\| null;/, 'found from the foot, never by a document-wide id');
  assert.match(body, /scroller\?\.parentElement\?\.querySelector<HTMLElement>\(':scope > \.dev-request-bar'\)/);
  assert.match(body, /const under = Math\.max\(0, Math\.round\(pill\.getBoundingClientRect\(\)\.bottom - scroller\.getBoundingClientRect\(\)\.top\)\);/);
  assert.match(body, /setShown\(!entry\.isIntersecting && entry\.boundingClientRect\.bottom <= top \+ 1\);/, 'only once the foot is behind the pill, never while it is still below');
  assert.match(body, /\{ root: scroller, rootMargin: `-\$\{under\}px 0px 0px 0px` \}/);
  // Rendered only while it shows, into the bar outside the scroller, and in
  // none of the foot's own classes, so whatever looks for the foot finds it.
  assert.match(body, /if \(!bar \|\| !shown\) return null;\s*return createPortal\(\(\s*<div className="dev-thread-float" data-thread-float=\{what\}/);
  assert.doesNotMatch(body, /dev-thread-foot|data-thread-foot/);
  // What a change's foot folds in: its Vote by the foot's own rules, with
  // Preview; nothing once the group has settled it or under a ballot.
  assert.match(change, /const footVote = ballot \? null : \(failed \? \(v\.votes\.tone === 'ask' \? voteAction : null\) : \(decided \? null : voteAction\)\);/);
  assert.match(change, /const floating = float && footVote \? \{\s*sub: dotLine\(facts\.map\(\(f\) => f\.replace\(\/\[\.\\s\]\+\$\/, ''\)\)\) \|\| null,\s*actions: <>\{failed \? null : testAction\}\{footVote\}<\/>,/);
  // One card: the header's lower corners go square and its drop shadow
  // gives way while the row is there; the row ends the card. On a wide page
  // the head ends where the card does (20 Nov 2026), so the timeline beside
  // it no longer steps down for the row.
  const css = read('public/css/app.css');
  const block = css.slice(css.indexOf('THE VOTE FOLDS INTO THE HEADER'), css.indexOf("/* THE PAGE'S WAY BACK, AT THE PILL'S START."));
  assert.ok(block.length > 0, 'the fold sits in the header pill\'s own block');
  assert.match(block, /\.dev-request-bar:has\(> \.dev-thread-float\) \.messages-thread-header \{\s*border-end-start-radius: 0;\s*border-end-end-radius: 0;\s*box-shadow: inset 0 0 0 1px var\(--app-sheet-line\);/);
  // 19 Nov 2026: at the head card's 20px corners, no longer the capsule's ends.
  assert.match(block, /\.dev-thread-float \{[^}]*border-radius: 0 0 20px 20px;/);
  assert.match(block, /\.dev-request-bar \.messages-thread-header \{\s*position: relative;\s*z-index: 1;\s*\/\* The head's corners, as a length they can ease from\. \*\/\s*border-radius: 20px;/);
  assert.match(block, /\.dev-request-bar > \.messages-thread-header \{ transition: border-radius 180ms ease, padding 180ms ease, box-shadow 180ms ease; \}/);
  assert.doesNotMatch(css, /:has\(\.dev-thread-float\) \.dev-request-rail \{/, 'the row is in the card\'s column, beside the timeline');
});

test('the picture\'s two sides say what each is for this change', () => {
  const change = read(CHANGE);
  // Live or closed, the page's own words; up for a vote, the slider's own.
  assert.match(change, /\? \{ before: t\('project:topic\.card\.shots\.chipWas'\), after: t\('project:topic\.card\.shots\.chipLive'\) \}/);
  assert.match(change, /\? \{ before: t\('project:topic\.card\.shots\.chipToday'\), after: t\('project:topic\.card\.shots\.chipProposed'\) \}\s*: null;/);
  assert.match(change, /<ShotsViewer source=\{source\} captions=\{chips\} onExpand=\{expand\} \/>/);
  assert.equal(message('project:topic.card.shots.chipLive'), 'Live now');
  assert.equal(message('communities:review.compare.captionAfter'), '<0>If it passes ·</0> After');
});

test('a verified run is drawn with the Needs you slider, not the tinted viewer', () => {
  const PICTURE = 'frontend/src/features/review-flow/shots-viewer.tsx';
  const change = read(CHANGE);
  // Every verified run is the slider's: one viewer, wherever it is drawn.
  assert.match(change, /if \(s\.state === 'verified' && s\.source\) \{/);
  const picture = read(PICTURE);
  assert.match(picture, /import \{ CAP_STRIP, CompareSlider, FOOT_STRIP, withinStrips \} from '\.\/compare';/);
  // Phone review #27: the caption's strip and the switch's are part of the
  // picture's height, and the screen is placed between them.
  assert.match(picture, /return \{ height: room \+ CAP_STRIP \+ FOOT_STRIP, place: withinStrips\(placeBox\(screen, focus, \{ w: width, h: room \}, 1\)\) \};/);
  // The ground is the well's (app.css "WHERE THE PICTURE GOES"): the same box
  // before the shots come in and around a screen narrower than the picture.
  assert.match(picture, /ground="var\(--thread-well, var\(--messages-surface-2\)\)"/, 'the ground is the well\'s, never a tint');
  assert.doesNotMatch(picture, /shots-box|shots-flip-chip|groundFor/);
  assert.match(read('frontend/src/features/dev-board/topic/shots-detail.ts'), /kind: 'shots',\s*ref: \{ changeId: source\.sessionId \}/, 'Expand opens the same viewer in the detail column');
  // The slider prints the page's own words for a change that is live or closed.
  const compare = read('frontend/src/features/review-flow/compare.tsx');
  assert.match(compare, /\{captions \? captions\.after : <RichMessage id="communities:review\.compare\.captionAfter"/);
  assert.match(compare, /\{captions \? captions\.before : <RichMessage id="communities:review\.compare\.captionBefore"/);
  // The page's model carries the shots themselves, which the viewer shapes as Needs you does.
  assert.match(read('public/js/app-view.js'), /return \{ state: 'verified', source: \{ shots, sessionId: Number\(item\.id\) \}, line: null, thumbs, changeId: Number\(item\.id\) \|\| null \};/);
  const css = read('public/css/app.css');
  assert.match(css, /\.dev-thread-compare \{\s*--rf-black: var\(--text-primary\); --rf-cream: var\(--bg-primary\); --rf-line: var\(--app-sheet-line\);/);

  // The frame: the changed area, never larger than life, in a picture no taller than its room.
  const { pictureFrame, PICTURE_MAX } = loadTsx(PICTURE);
  const screen = (over = {}) => ({
    viewport: 'desktop', width: 1280, before: { url: '/b', height: 800 }, after: { url: '/a', height: 800 },
    regions: [{ n: 1, b: [100, 200, 400, 60], a: [100, 200, 400, 60], bMark: null, aMark: null }], changes: [1], ...over,
  });
  const small = pictureFrame(screen(), 600);
  assert.equal(small.place.scale, 1, 'a small change is shown at life size');
  assert.ok(small.height >= 300 && small.height <= PICTURE_MAX, `height ${small.height}`);
  const tall = pictureFrame(screen({ viewport: 'mobile', width: 390, before: { url: '/b', height: 3000 }, after: { url: '/a', height: 3000 }, regions: [{ n: 1, b: [0, 0, 390, 2800], a: [0, 0, 390, 2800], bMark: null, aMark: null }] }), 600);
  assert.ok(tall.height <= PICTURE_MAX);
  assert.ok(tall.place.scale < 1, 'a tall change is fitted to the room');
  const phone = pictureFrame(screen(), 340);
  assert.ok(phone.height <= 374 && phone.height >= 200, `height ${phone.height}`);
});

// #6807: a change whose failing check is not its own, while Homeroom bot gets
// that check fixed, keeps Tests failed for its foot: it is not Stopped.
test('#6807: a change the bot is getting its failing check fixed for says Tests failed', () => {
  const { changeFoot } = loadTsx(MODEL);
  const bad = testing({ name: 'Testing', figure: 'Found a problem', tone: 'bad', done: false, note: [] });
  const foot = changeFoot({
    status: { key: 'needs_vote', label: 'Vote · 0/2' }, votes: votes({ tone: 'ask' }),
    testing: { ...bad, botFix: 'fixing', authorNote: message('changes:page.testing.note.botFixingCheck', { number: 6805 }) },
  });
  assert.equal(foot.key, 'failed');
  assert.equal(words(foot.title), 'Tests failed', 'not "Stopped: its tests still fail"');
});

// #6821: the foot says where the change stands in the stored status's words
// (the row every list draws), so the page and the Homeroom bot tab cannot
// disagree: an approved change catching up with main reads "Syncing with
// main", never "Up for a vote", and the viewer's own yes is their line.
test('#6821: a change’s foot words its headline from the stored status', () => {
  const { changeFoot } = loadTsx(MODEL);
  const input = {
    // The live gates still say a vote is open: its yes votes are in and its
    // page used to draw that, while the lists read the stored row.
    status: { key: 'needs_vote', label: 'Vote · 1/2', yes: 1, majority: 2 },
    votes: votes({ tone: 'ask' }),
    testing: testing(),
    work: standing({ stage: 'checking', line: { code: 'syncing' }, myVote: 'yes' }),
  };
  const foot = changeFoot(input);
  assert.equal(foot.key, 'vote', 'its buttons stay on the live gates');
  assert.equal(words(foot.title), 'Syncing with main', 'the headline is the stored stage');
  assert.deepEqual(foot.facts.map(words), ['You said yes.'], 'and the line under it is the viewer’s own yes');
  assert.deepEqual(foot.sub, []);

  // Still up for a vote: the vote’s own foot, tally and words.
  const voting = changeFoot({ ...input, work: standing({ stage: 'up_for_vote' }) });
  assert.equal(voting.title, null);
  assert.equal(voting.headline, 'Needs 2 more yes');

  // A stored row with no words this build knows still says its stage.
  const plain = changeFoot({ ...input, work: { stage: 'going_live' } });
  assert.equal(words(plain.title), 'Going live');
  assert.deepEqual(plain.facts, []);

  // No stored row: today’s foot, from the live gates.
  const live = changeFoot({ ...input, work: null });
  assert.equal(live.title, null);
  assert.equal(live.headline, 'Needs 2 more yes');
  const sayNo = changeFoot({ ...input, work: standing({ stage: 'checking', line: { code: 'syncing' }, myVote: 'no' }) });
  assert.deepEqual(sayNo.facts.map(words), ['You voted no.']);
});

// ── The one rule: the stored row gives the word, the live gates the detail ──
//
// (frontend/src/lib/work-state.ts, 19 Nov 2026.) These feed the foot the
// row the server would send (tests/lib/stored-row.js: the server's own
// shaping and words), beside the live cards the page has.

const { storedRow, storedChange } = require('./lib/stored-row');
const { renderComponent } = require('./lib/render-tsx');

const failed = () => testing({
  name: 'Testing', figure: '2 tests failed', tone: 'bad', done: false,
  note: ['Homeroom bot tried to fix these and stopped at its own limit.'], botFix: 'stopped',
});

test('the row words the foot and the live cards keep their explanation under it', () => {
  const { changeFoot } = loadTsx(MODEL);
  // Its tests failed: the change's own row says Checking and how many fail,
  // and who fixes them now stays, from the Testing card.
  const foot = changeFoot({
    status: { key: 'needs_vote', label: 'Vote · 0/2', yes: 0, majority: 2 }, votes: votes({ tone: 'ask' }), testing: failed(),
    work: storedRow({ stage: 'checking', line: { code: 'checks_failing', failing: 2 } }, { kind: 'change' }),
  });
  assert.equal(words(foot.title), 'Checking');
  assert.deepEqual(foot.facts.map(words), ['2 tests failing']);
  assert.deepEqual([...foot.sub], ['Homeroom bot tried to fix these and stopped at its own limit.'], 'the card\'s own account is the detail');
  assert.equal(foot.tone, 'bad');
  assert.equal(foot.key, 'failed', 'what there is to press stays the live gates\'');
  // An update on its way: the Votes card's sentence says a yes cast now is cleared.
  const update = changeFoot({
    status: { key: 'needs_vote', label: 'Vote · 1/2', yes: 1, majority: 2 },
    votes: votes({ tone: 'ask', note: [message('changes:page.votes.note.updateComing')] }), testing: testing(),
    work: storedRow({ stage: 'building', line: { code: 'update_queued' } }, { kind: 'change', myVote: 'yes' }),
  });
  assert.equal(words(update.title), 'Building');
  assert.deepEqual(update.facts.map(words), ['An update is on its way', 'You said yes.']);
  assert.deepEqual([...update.sub], [message('changes:page.votes.note.updateComing')]);
  // The row tints it too. Homeroom bot is fixing the failed tests: the
  // Testing card is red, the foot that says "Building" is not.
  const fixing = changeFoot({
    status: { key: 'needs_vote', label: 'Vote · 0/2', yes: 0, majority: 2 }, votes: votes({ tone: 'ask' }),
    testing: { ...failed(), note: ['Homeroom bot is fixing these.'], botFix: 'fixing' },
    work: storedRow({ stage: 'building', line: { code: 'fixing' }, whoseMove: 'bot' }),
  });
  assert.equal(words(fixing.title), 'Building');
  assert.equal(fixing.tone, null, 'not red while it is being fixed');
  assert.equal(fixing.key, 'failed', 'See what failed is still there to press');
  // Approved and waiting on GitHub's checks: the ok of Approved, whatever
  // the live gates read a moment before.
  const held = changeFoot({
    status: { key: 'needs_vote', label: 'Vote · 1/2', yes: 1, majority: 2 }, votes: votes({ tone: 'ask' }), testing: testing(),
    work: storedRow({ stage: 'going_live', line: { code: 'github_checks' } }, { kind: 'change' }),
  });
  assert.equal(words(held.title), 'Approved');
  assert.equal(held.tone, 'ok');
  // Its screenshots are still being taken: plain, nobody's fault.
  const shots = changeFoot({
    status: { key: 'needs_vote', label: 'Vote · 0/2', yes: 0, majority: 2 }, votes: votes({ tone: 'bad' }), testing: testing(),
    work: storedRow({ stage: 'checking', line: { code: 'shots' } }, { kind: 'change' }),
  });
  assert.equal(words(shots.title), 'Taking screenshots');
  assert.equal(shots.tone, null);
});

test('a change that has since gone live, closed or stuck keeps its own foot whatever an older row says', () => {
  const { changeFoot } = loadTsx(MODEL);
  // The row is a few seconds behind: it still says the screenshots are being taken.
  const stale = storedRow({ stage: 'checking', line: { code: 'shots' } }, { kind: 'change' });
  const base = { votes: votes({ tone: 'done', done: true, figure: '2 yes' }), testing: testing(), work: stale };
  const live = changeFoot({ ...base, status: { key: 'merged', label: '✓ Live', yes: 2, majority: 2 } });
  assert.equal(live.key, 'live');
  assert.equal(words(live.title), 'Live', 'never "Taking screenshots" over a change that is live');
  assert.equal(live.tone, 'ok');
  const going = changeFoot({ ...base, status: { key: 'merging', label: 'Going live…', yes: 2, majority: 2 } });
  assert.equal(words(going.title), 'Approved');
  assert.deepEqual(going.facts.map(words), ['Going live']);
  // Closed: why it was closed is the line under it.
  const closed = changeFoot({
    ...base, status: { key: 'closed', label: 'Closed' },
    votes: votes({ figure: 'Closed', note: ['Closed without going live.', 'Its request was already built by another change.'] }),
  });
  assert.equal(closed.key, 'closed');
  assert.equal(closed.headline, 'Closed');
  assert.deepEqual([...closed.sub], ['Closed without going live.', 'Its request was already built by another change.']);
  // GitHub refuses the merge: the Merging card's name, figure and account.
  const merge = gate({ name: 'Couldn\'t merge', figure: 'GitHub refused it', tone: 'bad', note: ['A required check never reported. Push again to restart it.'] });
  const stuck = changeFoot({
    ...base, status: { key: 'needs_vote', label: 'Vote · 2/2', yes: 2, majority: 2 }, merge,
    work: storedRow({ stage: 'going_live' }, { kind: 'change' }),
  });
  assert.equal(stuck.headline, 'Couldn\'t merge');
  assert.equal(stuck.title, null);
  assert.deepEqual([...stuck.sub], ['A required check never reported. Push again to restart it.'], 'the note of a stuck merge is not dropped');
  assert.equal(stuck.tone, 'bad');
});

test('a request\'s page with one change: the foot is worded from the REQUEST\'s row', () => {
  const { normalizeWorkState } = loadTsx('frontend/src/lib/work-state.ts');
  // Homeroom bot gave up fixing the change's tests. The request's row says
  // so; the change's own row only knows its tests fail.
  const change = storedChange({ checks: { state: 'failing', phase: 'done', failing: 2 } });
  const sent = storedRow({ stage: 'stopped', reason: 'fix_stopped', change });
  // As the request's head hands it on (request-head.tsx): normalized, with whose it is.
  const row = { ...normalizeWorkState(sent), mine: sent.mine };
  const v = {
    status: { key: 'needs_vote', label: 'Vote · 0/2', yes: 0, majority: 2, tone: 'progress' },
    votes: votes({ tone: 'ask' }), testing: failed(), merge: null,
    work: storedRow({ stage: 'checking', line: { code: 'checks_failing', failing: 2 } }, { kind: 'change' }),
  };
  const props = { id: 51, card: { actions: [] }, v, page: 'request:7' };
  const html = renderComponent(CHANGE, 'ChangeFoot', { ...props, row });
  assert.match(html, /<b class="dev-thread-foot-head">Stopped: its tests still fail<\/b>/);
  assert.match(html, /data-thread-foot-tone="bad"/);
  assert.match(html, /Homeroom bot tried to fix these and stopped at its own limit\./, 'the Testing card\'s account stays under it');
  assert.match(html, /data-thread-foot-see="checks"/, 'and See what failed is still there to press');
  assert.doesNotMatch(html, /Checking/, 'not the change\'s own row');
  // The change's own page (no request's row) reads the change's row.
  assert.match(renderComponent(CHANGE, 'ChangeFoot', props), /<b class="dev-thread-foot-head">Checking<\/b>/);

  // A question asked about it, read by somebody who did not ask for it.
  const asked = storedRow({ stage: 'waiting_for_you', why: 'question', change: storedChange({ voteOpen: true }) }, { mine: false });
  const others = renderComponent(CHANGE, 'ChangeFoot', {
    ...props, v: { ...v, testing: testing(), work: storedRow({ stage: 'up_for_vote' }, { kind: 'change' }) },
    row: { ...normalizeWorkState(asked), mine: asked.mine },
  });
  assert.match(others, new RegExp(`<b class="dev-thread-foot-head">${message('core:work.whyOthers.question')}</b>`));
  assert.doesNotMatch(others, new RegExp(message('core:work.why.question')), 'the requester\'s wording is theirs alone');
});

// 1 Dec 2026 (the decision sits at the foot): a plan had two viewers, the
// reader beside the thread and a layer over the card, and which one opened
// depended on which of four buttons was pressed. Every way to read a plan
// now opens the reader (the detail column: ../ai/detail.ts), and the layer
// that drew a plan is gone.
test('every way to read a plan opens the reader beside the thread, and no layer draws one', () => {
  const card = read(CARD);
  const request = read(REQUEST);
  const change = read(CHANGE);
  const plan = read('frontend/src/features/dev-board/topic/request-plan.tsx');
  const transcript = read('frontend/src/features/group-chat/transcript.tsx');
  // The reader is the detail column's plan.
  assert.match(read('frontend/src/features/dev-board/topic/request-model.ts'), /detail\.open\(\{\s+kind: 'plan',/);
  // The foot's Read plan, and the timeline's Planned step on a request's and a change's page.
  assert.match(request, /data-thread-foot-plan=\{plan\.key\} onClick=\{\(\) => \{ void openRequestSpec\(plan\); \}\}/);
  assert.match(request, /if \(open\.kind === 'plan'\) \{\s+const card = specs\.find\(\(spec\) => spec\.key === open\.key\);\s+if \(card\) void openRequestSpec\(card\);\s+return;\s+\}/);
  assert.match(change, /if \(open\.kind === 'plan'\) \{\s+if \(body\.plan\) void openRequestSpec\(body\.plan\);\s+return;\s+\}/);
  // The plan's card's Read the whole plan, and the line in the replies.
  assert.match(plan, /data-request-plan-read="" onClick=\{\(\) => \{ void openRequestSpec\(spec\); \}\}/);
  assert.match(transcript, /card \? \(\) => openRequestSpec\(card\) : undefined/);
  // No layer draws a plan any more.
  for (const src of [card, request, change]) {
    assert.doesNotMatch(src, /PlanWords|data-step-plan|name="plan"/);
  }
  for (const id of ['planFailed', 'planLoading', 'planBy']) {
    assert.equal(require('../frontend/locales/en/project.json')[`topic.card.layer.${id}`], undefined, `topic.card.layer.${id} went with the layer`);
  }
});
