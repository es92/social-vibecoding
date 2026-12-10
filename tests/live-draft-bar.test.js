'use strict';

// A live draft's bar in its private thread with Homeroom bot
// (frontend/src/features/messages/live-draft-bar.tsx): its first render is
// nothing (the draft is read in an effect), the status line's words for each
// state of the preview, where the messages pane mounts it (an open thread of
// theirs that is about a project), and the socket frame app.js hands it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderComponent } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const BAR = 'frontend/src/features/messages/live-draft-bar.tsx';

const draft = (over = {}) => ({
  id: 1, state: 'open', live: 'live', sessionId: 5, rootId: 9, app: { slug: 'gym', name: 'Gym Tracker' },
  edits: 0, headSha: null, prNumber: null, error: null, ...over,
});

test('there is no bar (G): what it did besides drawing is a part that draws nothing, read in an effect', () => {
  assert.equal(renderComponent(BAR, 'LiveDraftWatch', { rootId: 9 }), '');
  assert.equal(renderComponent(BAR, 'LiveDraftControls', { draft: null }), '', 'no controls for a preview that is not a draft\'s');
  assert.doesNotMatch(read(BAR), /export function LiveDraftBar/);
  assert.doesNotMatch(read(BAR), /data-live-draft-open/, 'a draft is opened by asking Homeroom bot, never by a button on every thread');
  assert.match(read(BAR), /fetch\(path, \{ credentials: 'same-origin'/);
  assert.match(read(BAR), /\/api\/live-drafts\?rootId=/);
});

test('the status line says where the preview stands', () => {
  const { draftLine } = loadTsx(BAR);
  assert.deepEqual(draftLine(draft({ live: 'starting' })), { id: 'messages:liveDraft.starting' });
  assert.deepEqual(draftLine(draft({ live: 'rebuilding', edits: 2 })), { id: 'messages:liveDraft.rebuilding' });
  assert.deepEqual(draftLine(draft({ live: 'failed' })), { id: 'messages:liveDraft.failed' });
  assert.deepEqual(draftLine(draft()), { id: 'messages:liveDraft.liveNone' });
  assert.deepEqual(draftLine(draft({ edits: 3 })), { id: 'messages:liveDraft.live', values: { count: 3 } });
  assert.equal(message('messages:liveDraft.live_other').replace('{{count}}', '3'), 'Live preview · 3 changes');
});

test('the preview\'s header says where the draft stands in one short line, and offers its one action (G, C)', () => {
  const { draftHeadLine, draftAction, liveDraftShown } = loadTsx(BAR);
  assert.deepEqual(draftHeadLine(draft({ live: 'failed' })), { id: 'messages:liveDraft.head.failed', bad: true }, 'a preview that could not start is still said');
  assert.deepEqual(draftHeadLine(draft({ live: 'starting' })), { id: 'messages:liveDraft.head.starting', bad: false });
  assert.deepEqual(draftHeadLine(draft()), { id: 'messages:liveDraft.head.none', bad: false });
  assert.deepEqual(draftHeadLine(draft({ edits: 2 })), { id: 'messages:liveDraft.head.edits', values: { count: 2 }, bad: false });
  const proposed = (pending) => draft({ state: 'proposed', editable: true, edits: 4, proposal: { sessionId: 50, prNumber: 142, open: true, pending, headSha: null } });
  assert.deepEqual(draftHeadLine(proposed(1)), { id: 'messages:liveDraft.head.pending', values: { count: 1 }, bad: false });
  assert.equal(message('messages:liveDraft.head.pending_one').replace('{{count}}', '1'), '1 change not in the proposal yet');
  assert.deepEqual(draftHeadLine(proposed(0)), { id: 'messages:liveDraft.head.inProposal', bad: false });
  assert.equal(draftAction(draft()), null, 'nothing to propose before an edit');
  assert.equal(draftAction(draft({ edits: 1 })), 'propose');
  assert.equal(draftAction(proposed(2)), 'update');
  assert.equal(draftAction(proposed(0)), null);
  assert.equal(message('messages:liveDraft.update'), 'Update proposal');
  assert.equal(liveDraftShown(proposed(0)), true, 'a draft up for a vote is still shown');
  assert.equal(liveDraftShown(draft({ state: 'proposed' })), false, 'one proposed before drafts survived Propose is not');
});

test('a draft started on their own proposal says it is on that PR until it has a change of its own', () => {
  const { draftHeadLine } = loadTsx(BAR);
  const onTheirs = (over = {}) => draft({
    state: 'proposed', editable: true, edits: 0,
    proposal: { sessionId: 50, prNumber: 142, open: true, pending: 0, headSha: null },
    builtOn: { sessionId: 50, prNumber: 142, open: true, merged: false, linked: true },
    ...over,
  });
  assert.deepEqual(draftHeadLine(onTheirs()), { id: 'messages:liveDraft.head.onProposal', values: { number: 142 }, bad: false },
    'not "Up for a vote with every change" before any change');
  assert.equal(message('messages:liveDraft.head.onProposal').replace('{{number}}', '142'), 'On PR #142 · no changes yet');
  // A change of its own, not in the proposal yet, then put in it.
  assert.deepEqual(draftHeadLine(onTheirs({ edits: 1, proposal: { sessionId: 50, prNumber: 142, open: true, pending: 1, headSha: null } })),
    { id: 'messages:liveDraft.head.pending', values: { count: 1 }, bad: false });
  assert.deepEqual(draftHeadLine(onTheirs({ edits: 1 })), { id: 'messages:liveDraft.head.inProposal', bad: false });
  // No number to say: no changes yet, which is still true.
  assert.deepEqual(draftHeadLine(onTheirs({
    proposal: { sessionId: 50, prNumber: null, open: true, pending: 0, headSha: null },
    builtOn: { sessionId: 50, prNumber: null, open: true, merged: false, linked: true },
  })), { id: 'messages:liveDraft.head.none', bad: false });
  // On someone else's proposal the draft is open and linked to nothing: as before.
  assert.deepEqual(draftHeadLine(draft({ builtOn: { sessionId: 60, prNumber: 150, open: true, merged: false, linked: false } })),
    { id: 'messages:liveDraft.head.none', bad: false });
  assert.deepEqual(draftHeadLine(onTheirs({ live: 'starting' })), { id: 'messages:liveDraft.head.starting', bad: false }, 'a start is still said first');
});

test('a draft\'s preview opens look-only and waits for a start, so it never lands on "isn\'t running"', () => {
  const { draftPreviewOpts, openLivePreview } = loadTsx(BAR);
  for (const live of ['starting', 'live', 'rebuilding']) {
    assert.deepEqual(draftPreviewOpts(draft({ live })), { readOnly: true, app: { slug: 'gym' }, waitForStart: true }, live);
  }
  assert.deepEqual(draftPreviewOpts(draft({ live: 'failed' })), { readOnly: true, app: { slug: 'gym' } },
    'one that could not start is not waited for: the header says it failed');

  // Pressed in the Artifacts column: AppView.ensureStaging is asked with them.
  const asked = [];
  const had = { window: globalThis.window, fetch: globalThis.fetch };
  globalThis.window = { AppView: { ensureStaging: (...args) => { asked.push(args); return Promise.resolve(); } } };
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ draft: null }) });
  try {
    openLivePreview(draft({ live: 'starting', sessionId: 41 }));
  } finally {
    globalThis.window = had.window;
    globalThis.fetch = had.fetch;
  }
  assert.deepEqual(asked, [[41, null, null, { readOnly: true, app: { slug: 'gym' }, waitForStart: true }]]);
  assert.match(read(BAR), /void view\.ensureStaging\(draft\.sessionId, null, null, draftPreviewOpts\(draft\)\);/,
    'the reload frame\'s open (draftPreviewStep \'open\') goes the same way');
});

test('a draft\'s header opens its proposal, and only once it has one (request 7119)', () => {
  const { draftChangeHref } = loadTsx(BAR);
  // An open draft has its own preview change (`sessionId`), but nothing to
  // open until it is proposed: with or without saved edits.
  assert.equal(draftChangeHref(draft()), null, 'no proposal yet');
  assert.equal(draftChangeHref(draft({ edits: 2 })), null, 'edits are not a proposal');
  const proposed = (over = {}) => draft({
    state: 'proposed', editable: true,
    proposal: { sessionId: 8, prNumber: 142, open: true, pending: 1, headSha: null },
    builtOn: { sessionId: 7, prNumber: 141, open: true, merged: false, linked: false },
    ...over,
  });
  assert.equal(draftChangeHref(proposed()), '#app/gym/dev/proposals/8', 'its proposal\'s page, never the draft\'s own change or the one it was started on');
  // A draft started on the person's own proposal is on it from the start.
  assert.equal(draftChangeHref(proposed({
    proposal: { sessionId: 7, prNumber: 141, open: true, pending: 0, headSha: null },
    builtOn: { sessionId: 7, prNumber: 141, open: true, merged: false, linked: true },
  })), '#app/gym/dev/proposals/7');
  assert.equal(draftChangeHref(proposed({ app: { slug: '', name: 'Gym Tracker' } })), null);
  assert.equal(draftChangeHref(proposed({
    proposal: { sessionId: 8, prNumber: 142, open: false, pending: 0, headSha: null },
  })), '#app/gym/dev/proposals/8', 'its proposal\'s page even once it has ended');
  assert.equal(draftChangeHref(null), null);

  const acts = { busy: null, error: null, act: async () => {}, discard: async () => {}, discardItem: null };
  // An open draft: no way through, and Propose still drawn once there are edits.
  for (const edits of [0, 2]) {
    const open = renderComponent(BAR, 'LiveDraftControls', { draft: draft({ edits }), acts });
    assert.doesNotMatch(open, /data-live-draft-change=""/, `no change to open: ${edits} edits`);
    if (edits) assert.match(open, /data-live-draft-propose=""/);
  }
  for (const live of ['live', 'starting', 'failed']) {
    const open = renderComponent(BAR, 'LiveDraftControls', { draft: draft({ edits: 0, live }), acts });
    assert.doesNotMatch(open, /data-live-draft-change=""/, `no change to open: ${live}`);
  }
  // Proposed: Open change comes before the header's one filled action.
  const header = renderComponent(BAR, 'LiveDraftControls', { draft: proposed(), acts });
  assert.match(header, /data-live-draft-change=""/);
  assert.equal(message('messages:liveDraft.openChange'), 'Open change');
  assert.match(header, new RegExp(message('messages:liveDraft.openChange')));
  assert.match(header, /data-live-draft-update=""/);
  assert.ok(header.indexOf('data-live-draft-change') < header.indexOf('data-live-draft-update'),
    'the way through comes before the header\'s one filled action');
  assert.equal(renderComponent(BAR, 'LiveDraftControls', { draft: null, acts }), '');

  // An outlined button, and the preview goes before the page does.
  const bar = read(BAR);
  assert.match(bar, /className="staging-draft-quiet" data-live-draft-change=""/);
  assert.match(bar, /if \(stagingStore\.get\(\)\.open\) \(window as any\)\.AppView\?\.closeStagingOverlay\?\.\(\);\s*window\.location\.hash = changeHref;/,
    'the preview closes as its change page opens');
});

test('the controls are the preview header\'s, beside its way out; Discard draft is the title menu\'s and asks first', () => {
  const overlay = read('frontend/src/features/staging/staging-overlay.tsx');
  assert.match(overlay, /const liveDraft = useDraftForSession\(state\.open \? state\.sessionId : null\);/);
  assert.match(overlay, /const draftActs = useLiveDraftActs\(liveDraft\);/);
  assert.match(overlay, /<LiveDraftControls draft=\{liveDraft\} acts=\{draftActs\} \/>\s*<div className="staging-tools">/);
  const bar = read(BAR);
  assert.match(bar, /data-live-draft-propose=""/);
  assert.match(bar, /data-live-draft-update=""/);
  // 24 Nov 2026: beside Propose, "Close draft" read as the preview's ×, which
  // only hides the preview. The header's row keeps its line and its one
  // action; ending the draft is Discard draft, the title menu's last entry.
  const acts = { busy: null, error: null, act: async () => {}, discard: async () => {}, discardItem: null };
  const header = renderComponent(BAR, 'LiveDraftControls', { draft: draft({ edits: 2 }), acts });
  assert.match(header, /data-live-draft-propose=""/);
  assert.doesNotMatch(header, /data-live-draft-close|Close draft|Discard draft/, 'no way to end the draft beside Propose');
  assert.match(bar, /data: \{ 'data-live-draft-close': '' \},/, 'the check hook moves with it, to the menu entry');
  assert.match(bar, /label: t\('messages:liveDraft\.discard'\),/);
  assert.match(bar, /const ok = await confirmAction\(\{\s*title: t\('messages:liveDraft\.closeConfirm\.title'\)/);
  assert.match(bar, /confirmLabel: t\('messages:liveDraft\.close'\),\s*danger: true,/);
  assert.match(bar, /await call\(`\/api\/live-drafts\/\$\{draft\.id\}\/close`, \{ method: 'POST' \}\);/, 'it ends the draft as Close draft did');
  assert.equal(message('messages:liveDraft.discard'), 'Discard draft');
  assert.equal(message('messages:liveDraft.close'), 'Discard draft', 'the confirm button says the menu entry\'s words');
  assert.equal(message('messages:liveDraft.closeConfirm.title'), 'Discard this draft?');
  // The menu is there whenever the preview is a draft's, beside a thread or
  // in the whole window (a phone), where Discard draft is its only entry.
  assert.match(overlay, /const menuHere = pickHere \|\| !!liveDraft;/);
  assert.match(overlay, /return menuHere \? \(/);
  assert.match(overlay, /end=\{draftActs\.discardItem\}>/);
  const card = read('frontend/src/features/detail/detail-card.tsx');
  assert.match(card, /<div className="detail-card-menu-end" data-alone=\{rows\.length \? undefined : ''\}>/);
  assert.match(card, /role="menuitem"[\s\S]{0,200}data-danger=\{end\.danger \? '' : undefined\}[\s\S]{0,200}\{\.\.\.end\.data\}/);
  assert.match(read('frontend/src/features/staging/placement.ts'), /sessionId: Number\(input\.sessionId\) \|\| null,/);
});

test('the draft\'s acts share one busy state, and Approve is the ready card\'s own Yes', () => {
  const bar = read(BAR);
  // 7 Dec 2026: the draft card's Approve is one of the draft's own acts, so
  // it shares the card's one-call-at-a-time busy and error.
  assert.match(bar, /busy: 'propose' \| 'update' \| 'undo' \| 'close' \| 'approve' \| null;/);
  assert.match(bar, /act: \(what: 'propose' \| 'update' \| 'undo' \| 'approve', approve\?: \{ sessionId: number; epoch: number \| null \}\) => Promise<void>;/);
  assert.match(bar, /if \(what === 'approve'\) \{[\s\S]{0,300}setBusy\('approve'\);[\s\S]{0,400}api\.approveChange\(sessionId, epoch\)/);
  assert.match(bar, /noteApprovedHere\(sessionId, epoch, out\.goesLive \|\| null\);\s*await loadBotActivity\(\);/);
  assert.match(bar, /if \(alive\.current\) setError\(t\('messages:bot\.ready\.line\.updated'\)\);/);
});

test('a refusal on the header\'s line goes once the draft is proposed (24 Nov 2026: two Proposes at once)', () => {
  // The Propose under the bot's reply and this one, tapped together: this one
  // is told the draft is being put up for a vote, and that line goes once the
  // other has proposed it, rather than standing in for "Up for a vote".
  assert.match(read(BAR), /useEffect\(\(\) => \{ setError\(null\); \}, \[draft\?\.id, draft\?\.state\]\);/);
  const acts = { busy: null, error: 'It is being put up for a vote right now.', act: async () => {}, discard: async () => {}, discardItem: null };
  assert.match(renderComponent(BAR, 'LiveDraftControls', { draft: draft({ edits: 2 }), acts }), /It is being put up for a vote right now\./);
});

test('the messages pane reads the draft on an open thread of theirs, with no bar; a newly opened draft brings its preview up', () => {
  const pane = read('frontend/src/features/messages/index.tsx');
  assert.doesNotMatch(pane, /<LiveDraftBar/);
  // 4 Dec 2026 (one thread, every step): the draft is read in every state of
  // their own thread, with whether one can start there, for the head's Editor
  // button and the draft's card (editor-button.tsx, draft-changes-card.tsx).
  assert.match(pane, /import \{ useLiveDraftState \} from '\.\/live-draft-bar';/);
  assert.match(pane, /const \{ draft: liveDraft, enabled: draftsOn \} = useLiveDraftState\(privateMine && privateRoot \? privateRoot : null\);/);
  const { draftPreviewStep } = loadTsx(BAR);
  const step = (over) => draftPreviewStep({ draft: draft(), last: null, paneHere: false, framed: false, ...over });
  assert.equal(step({ opened: true, draft: draft({ live: 'starting' }) }), 'open');
  assert.equal(step({ opened: true, draft: draft({ state: 'closed' }) }), null, 'not one that is closed');
  const bar = read(BAR);
  assert.match(bar, /const step = draftPreviewStep\(\{[\s\S]{0,200}paneHere: paneOn\(next\.sessionId\), framed: frameShowsPreview\(\),\s*\}\);/);
  assert.match(bar, /if \(step === 'open'\) openPreview\(next\);\s*else if \(step === 'reload'\) void reloadPreview\(next\.sessionId, next\.app\.slug\);/);
  // The reloaded draft is framed with a preview identity, never the app's own.
  assert.match(bar, /await view\._mintToken\(slug, \{ preview: true \}\)/);
  assert.doesNotMatch(bar, /_mintToken\(slug\)/);
});

// 24 Nov 2026: a cleared frame's `src` property reads back as Homeroom's own
// page, so the old "has it a src" guard never fired. Only an address on the
// preview's own origin is a preview in the frame.
test('a frame shows a preview only when its src attribute is an address on another origin', () => {
  const { showsPreview } = loadTsx(BAR);
  const HOME = 'https://app.onhomeroom.com';
  assert.equal(showsPreview(null, HOME), false, 'no attribute');
  assert.equal(showsPreview('', HOME), false, 'cleared');
  assert.equal(showsPreview('about:blank', HOME), false);
  assert.equal(showsPreview('https://app.onhomeroom.com/', HOME), false, 'Homeroom\'s own page');
  assert.equal(showsPreview('https://app.onhomeroom.com/app/gym/dev?x=1#chat', HOME), false);
  assert.equal(showsPreview('/app/gym', HOME), false, 'a path is Homeroom\'s own');
  assert.equal(showsPreview('javascript:void(0)', HOME), false);
  assert.equal(showsPreview('https://gym--s41.onhomeroom.dev/?token=x', HOME), true);
  assert.equal(showsPreview('http://localhost:4100/', 'http://localhost:3000'), true, 'a local preview on its own port');
  assert.equal(showsPreview('not a url', HOME), false);
  const bar = read(BAR);
  assert.match(bar, /showsPreview\(frame\.getAttribute\('src'\), home\)/, 'the attribute is read, never the property');
  assert.doesNotMatch(bar, /frame\.src\b/);
  // reloadPreview never points the frame at Homeroom's own page.
  assert.match(bar, /if \(!frame \|\| !frameShowsPreview\(frame\)\) return;\s*let src = frame\.getAttribute\('src'\) as string;/);
});

test('a preview still starting when its pane opened comes up by itself when it goes live', () => {
  const { draftPreviewStep } = loadTsx(BAR);
  const step = (over) => draftPreviewStep({ draft: draft(), last: 'live', paneHere: true, framed: true, ...over });
  // The pane opened on a dead end, or a loader: the frame holds no preview.
  assert.equal(step({ last: 'starting', reload: true, framed: false }), 'open', 'deployed: the pane is opened on it again');
  assert.equal(step({ last: 'starting', framed: false }), 'open', 'starting to live, with no reload asked');
  assert.equal(step({ last: 'rebuilding', framed: false }), 'open');
  assert.equal(step({ reload: true, framed: false }), 'open', 'a saved edit while the frame holds none');
  // The frame shows the preview: it is reloaded, as before.
  assert.equal(step({ reload: true }), 'reload');
  assert.equal(step({ last: 'rebuilding' }), 'reload', 'built again');
  assert.equal(step({ last: 'starting' }), 'reload');
  // Not on this draft's pane: the reload is left to reloadPreview's own guard.
  assert.equal(step({ last: 'starting', reload: true, paneHere: false, framed: false }), 'reload');
  // Nothing came up and nothing was asked.
  assert.equal(step({}), null);
  assert.equal(step({ last: 'starting', draft: draft({ live: 'starting' }), framed: false }), null);
  assert.equal(step({ last: 'live', draft: draft({ live: 'rebuilding' }), framed: false }), null);
  assert.equal(step({ last: 'starting', draft: draft({ live: 'failed' }), framed: false }), null);
  assert.equal(step({ reload: true, framed: false, draft: draft({ state: 'closed' }) }), 'reload', 'a closed draft is never opened again');
});

test('app.js hands the draft\'s socket frame on as the bar\'s window event', () => {
  const { LIVE_DRAFT_EVENT } = loadTsx(BAR);
  const app = read('public/js/app.js');
  assert.match(app, new RegExp(`case 'live_draft_changed':\\s*(//[^\\n]*\\n\\s*)*window\\.dispatchEvent\\(new CustomEvent\\('${LIVE_DRAFT_EVENT}', \\{ detail: data \\}\\)\\);`));
});

test('New chat offers a live preview once a project of its own is picked: a button that starts it, and types nothing for the person', () => {
  const NEW = 'frontend/src/features/messages/new-thread.tsx';
  const { LIVE_START, offersLive, NEW_THREAD_STARTS, startOf } = loadTsx(NEW);
  assert.equal(offersLive('', {}), false, 'not for Any project');
  assert.equal(offersLive('gym', {}), true);
  assert.equal(offersLive('gym', { gym: { selfHosted: false } }), true);
  // #6961: Homeroom's own app is offered to its admins, and only to them.
  assert.equal(offersLive('homeroom', { homeroom: { selfHosted: true } }), false, 'never to a non-admin');
  assert.equal(offersLive('homeroom', { homeroom: { selfHosted: true } }, { platformSlug: 'homeroom' }), false);
  assert.equal(offersLive('homeroom', { homeroom: { selfHosted: true } }, { platformSlug: 'homeroom', isAdmin: true }), true);
  assert.equal(offersLive('homeroom', {}, { platformSlug: 'homeroom', isAdmin: true }), true, 'even before the project is described');
  assert.equal(offersLive('other-self', { 'other-self': { selfHosted: true } }, { platformSlug: 'homeroom', isAdmin: true }), false,
    'another self-hosted app is never offered, admins included');
  assert.equal(offersLive('gym', { gym: { selfHosted: false } }, { platformSlug: 'homeroom', isAdmin: true }), true);
  const words = message(LIVE_START.text, { app: 'Gym' });
  assert.equal(words, 'I want to make changes to a live preview of Gym');
  // 26 Nov 2026: it is no pill any more. 4 Dec 2026: nor does the head's Live
  // preview button send its words; they stay a start a person may write.
  assert.equal(LIVE_START.label, undefined, 'the live start has no pill to label');
  assert.equal(message('messages:newThread.live.button'), 'Live preview');
  assert.equal(message('messages:newThread.live.startLabel', { app: 'Gym' }), 'Start a live preview of Gym');
  assert.equal(LIVE_START.kind, 'any');
  assert.ok(!NEW_THREAD_STARTS.some((s) => s.key === 'live'), 'the five starts stay five; the live one is the button');
  const starts = [...NEW_THREAD_STARTS, LIVE_START].map((s) => ({ ...s, text: message(s.text, { app: 'Gym' }) }));
  assert.equal(startOf('I want to make changes to a live preview of Gym: make the button bigger', starts).key, 'live');
  assert.equal(startOf('I want to change an app live: make the button bigger', starts), null, 'the old words are no longer a start');
  assert.match(read(NEW), /offersLive\(project, scope\.info[\s\S]*?platformSlug: platformSlug\(\),[\s\S]*?isAdmin: typeof window !== 'undefined' && !!\(window as any\)\.App\?\.user\?\.isAdmin,/);
  // The pill and the box say the picked project's name, falling back to its slug.
  assert.match(read(NEW), /const appName = \(project && scope\.info\[project\]\?\.name\) \|\| project \|\| '';/);
  assert.match(read(NEW), /text: t\(start\.text, \{ app: appName \}\)/);
  assert.match(read(NEW), /<RichMessage id=\{start\.label\} values=\{\{ app: appName \}\}/);
  // Only the five are drawn as pills; the live start is still read, and written when a door carries it.
  assert.match(read(NEW), /const pills = NEW_THREAD_STARTS\.map\(\(start\) => \(\{ \.\.\.start, text: t\(start\.text, \{ app: appName \}\) \}\)\);/);
  assert.match(read(NEW), /const liveWords = t\(LIVE_START\.text, \{ app: appName \}\);\s+const starts = live \? \[\.\.\.pills, \{ \.\.\.LIVE_START, text: liveWords \}\] : pills;/);
  assert.match(read(NEW), /\{pills\.map\(\(start\) => \(/);
  // 4 Dec 2026: the button starts the preview itself. The thread is made, its
  // draft is opened for the person (`start`: the thread says so), and what
  // the box held goes as their own message, in their own words. It used to
  // send "I want to make changes to a live preview of <app>" in their name.
  const src = read(NEW);
  assert.equal(loadTsx(NEW).leadWith, undefined, 'nothing leads the person\'s words any more');
  const startLive = src.slice(src.indexOf('const startLive = async () => {'), src.indexOf('const holding = busy || dictating || uploading > 0;'));
  assert.match(startLive, /const made = await api\.startBotThread\(\{ project: project \|\| null, kind: 'any' \}\);\s+await startLiveDraft\(made\.rootId\);/);
  assert.match(startLive, /if \(carries\) \{\s+await api\.sendMessage\(conversationId, \{\s+content, threadRootId: made\.rootId,/);
  assert.match(startLive, /const content = words\.trim\(\);/);
  assert.doesNotMatch(startLive, /liveWords/, 'the live start\'s words are never sent for the person');
  assert.match(startLive, /closeNewThread\(\);\s+openThread\(made\.rootId\);/);
  assert.doesNotMatch(startLive, /liveOpeningStore/, 'no column waits beside the thread to say it is opening (10 Dec 2026)');
  assert.match(src, /const send = async \(event\?: FormEvent\) => \{\s+event\?\.preventDefault\(\);\s+const content = words\.trim\(\);/);
  // The draft is asked of the server, which says in the thread that it is starting; its watcher brings the preview up.
  const bar = read(BAR);
  assert.match(bar, /export async function startLiveDraft\(rootId: number\): Promise<LiveDraft \| null> \{\s+const out = await call<\{ draft\?: LiveDraft \| null \}>\('\/api\/live-drafts', \{\s+method: 'POST', body: JSON\.stringify\(\{ rootId, start: true \}\),/);
  assert.match(bar, /if \(startedRoot === Number\(rootId\)\) \{\s+startedRoot = null;\s+if \(next && liveDraftShown\(next\)\) openPreview\(next\);/);
  const route = read('src/routes/live-drafts.js');
  assert.match(route, /if \(req\.body\?\.start === true\) await liveDrafts\.sayStarted\(pool, \{ user: req\.user, rootId, out \}\);/);
  const drafts = require('../src/services/live-drafts');
  const opened = { status: 200, body: { draft: { id: 4, live: 'starting', app: { slug: 'gym', name: 'Gym' } } } };
  assert.match(drafts.startedLine(opened), /^The live preview of Gym is starting beside this chat \(a minute or two the first time\)\. Tell me what to change/);
  assert.doesNotMatch(drafts.startedLine(opened), /paused/);
  assert.match(drafts.startedLine({ status: 200, body: { ...opened.body, paused: [{ app: { name: 'Saved Places' } }] } }),
    /To make room, your live preview of Saved Places in another thread was paused: nothing in it is lost, and it starts again when you open it\.$/);
  assert.equal(drafts.startedLine({ status: 200, body: { draft: { ...opened.body.draft, live: 'failed' } } }),
    'The live preview of Gym could not start just now. Ask me to open it again in a minute.');
  assert.equal(drafts.startedLine({ status: 409, body: { message: 'That project has no code yet.' } }),
    'The live preview could not be opened. That project has no code yet.');
  assert.match(read(NEW), /\{liveInHead \? \(\s+<Button type="button" variant="unstyled" size="none" ink="none" className="messages-live-start" data-bot-new-thread-live="" disabled=\{holding\}/);
  assert.match(read(NEW), /onClick=\{startLiveNow\}>\s+<PlayIcon aria-hidden="true" \/>\s+<span>\{t\('messages:newThread\.live\.button'\)\}<\/span>/);
  // A secondary action, flat in the sky tint: Send stays the one sun.
  assert.match(read('public/css/app.css'), /html:root \[data-bot-new-thread-pane\] \.messages-live-start \{\s+display: inline-flex;[^}]*background: var\(--one-sky-tint\); color: var\(--one-sky-ink\);/);
  // Homeroom bot is what opens it: the chat's tool, named for that start.
  const mayor = require('../src/services/homeroom-bot-mayor');
  const tool = mayor.TOOLS.find((t) => t.function.name === 'open_app_preview').function;
  assert.match(tool.description, /I want to make changes to a live preview of/);
  // Step 6 (#6864): opening it loads the draft's tools into the same turn,
  // so the change they asked for is made then, and replied to.
  assert.match(tool.description, /It gives you the draft's tools for the rest of this turn: when they asked for a change, make it then, and reply\./);
});

test('the column that waited beside New chat went with the bot tab\'s own shell: Live preview is in New chat\'s head, as on the Workshop (10 Dec 2026)', () => {
  // From 1500px the bot tab drew a column beside New chat that waited for a
  // project to preview (live-start-pane.tsx), which could be closed
  // (live-column.ts). All workshop threads is the Workshop now, whose New
  // chat says Live preview in its own head, so neither is drawn anywhere.
  for (const gone of ['frontend/src/features/messages/live-start-pane.tsx', 'frontend/src/features/ai/live-column.ts']) {
    assert.ok(!fs.existsSync(path.join(ROOT, gone)), gone);
  }
  const ai = read('frontend/src/features/ai/index.tsx');
  assert.doesNotMatch(ai, /LiveStartBeside|LiveStartPane|liveOpeningStore|data-ai-live-wait/);
  // New chat no longer speaks to a column beside it: the head has the button
  // wherever a live preview can be started.
  const fresh = read('frontend/src/features/messages/new-thread.tsx');
  assert.doesNotMatch(fresh, /LiveStartBeside|LiveStartReopen|liveStartStore|liveOpeningStore|startLivePreview|pickLiveProject/);
  assert.match(fresh, /const liveInHead = liveReady;/);
  // Its words went with it.
  const catalog = JSON.parse(read('frontend/locales/en/messages.json'));
  for (const id of Object.keys(catalog)) assert.ok(!id.startsWith('newThread.live.pane.'), id);
  assert.equal(catalog['newThread.live.showLabel'], undefined);
});

test('a draft that main has moved past says what went live, and offers one button (request 7506)', () => {
  const { draftHeadLine, draftCatchUp } = loadTsx(BAR);
  const behind = (over = {}) => draft({ edits: 2, behind: { changes: 2, conflicts: [] }, ...over });
  // It comes after a failed, starting or rebuilding preview, as those are.
  assert.deepEqual(draftHeadLine(behind({ live: 'failed' })), { id: 'messages:liveDraft.head.failed', bad: true });
  assert.deepEqual(draftHeadLine(behind({ live: 'starting' })), { id: 'messages:liveDraft.head.starting', bad: false });
  assert.deepEqual(draftHeadLine(behind()), { id: 'messages:liveDraft.head.behind', values: { count: 2 }, bad: false });
  assert.deepEqual(draftHeadLine(behind({ behind: { changes: 0, conflicts: [] } })),
    { id: 'messages:liveDraft.head.behindSome', bad: false });
  // A proposed draft with changes not in the proposal still says that: the
  // catch-up never touches the proposal (review).
  const proposedBehind = behind({
    state: 'proposed', editable: true, proposal: { sessionId: 50, prNumber: 142, open: true, pending: 2, headSha: null },
  });
  assert.deepEqual(draftHeadLine(proposedBehind), { id: 'messages:liveDraft.head.pending', values: { count: 2 }, bad: false });
  const conflict = draftHeadLine(behind({ behind: { changes: 2, conflicts: ['app.js', 'styles.css'] } }));
  assert.deepEqual(conflict, { id: 'messages:liveDraft.head.conflict', values: { files: 'app.js, styles.css' }, bad: true });
  assert.equal(message('messages:liveDraft.head.behind_one').replace('{{count}}', '1'), '1 change went live since this draft started');
  assert.equal(message('messages:liveDraft.head.behind_other').replace('{{count}}', '2'), '2 changes went live since this draft started');
  assert.match(message('messages:liveDraft.head.conflict').replace('{{files}}', 'app.js'), /app\.js.*Ask Homeroom bot/);

  // The button: an edited draft while main is ahead and nothing conflicts.
  assert.equal(draftCatchUp(behind()), true);
  assert.equal(draftCatchUp(behind({ edits: 0 })), false, 'the server catches an empty draft up by itself');
  assert.equal(draftCatchUp(behind({ behind: { changes: 2, conflicts: ['app.js'] } })), false, 'a conflict has no button');
  assert.equal(draftCatchUp(draft({ edits: 2 })), false, 'not when it is not behind');

  const acts = { busy: null, error: null, act: async () => {}, discard: async () => {}, discardItem: null };
  const header = renderComponent(BAR, 'LiveDraftControls', { draft: behind(), acts });
  assert.match(header, /data-live-draft-catch-up=""/);
  assert.match(header, new RegExp(message('messages:liveDraft.catchUp')));
  // The quiet button, before Propose, which stays the one filled action.
  assert.match(read(BAR), /className="staging-draft-quiet" data-live-draft-catch-up=""/);
  assert.ok(header.indexOf('data-live-draft-catch-up') < header.indexOf('data-live-draft-propose'));
  assert.match(read(BAR), /const out = await call<\{ draft: LiveDraft \}>\(`\/api\/live-drafts\/\$\{draft\.id\}\/catch-up`, \{ method: 'POST', body: '\{\}' \}\);/);
  // A conflict says the files, in bad news, and offers no button. Its
  // tooltip is its own advice, not the failed preview's.
  const bad = renderComponent(BAR, 'LiveDraftControls', { draft: behind({ behind: { changes: 2, conflicts: ['app.js'] } }), acts });
  assert.doesNotMatch(bad, /data-live-draft-catch-up=""/);
  assert.match(bad, /data-bad=""/);
  assert.match(bad, new RegExp(`title="${message('messages:liveDraft.head.conflictTitle').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
  assert.doesNotMatch(bad, new RegExp(message('messages:liveDraft.foot.failedSub').slice(0, 30)));
});
