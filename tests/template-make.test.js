'use strict';

// MAKING YOUR OWN FROM A TEMPLATE, on screen.
//
// An app can say it is a template (dapp.json `template`). Its "Use as
// template" calls App.showCreateModal({ template: { slug, name } }), and the
// make screen opens as "Make your <template>": the name, up to three lines
// with Change (what it starts with, who can get in, who approves), and Make
// it, which makes a version of the template through POST
// /api/apps/:slug/fork with the three answers. The made screen then says
// "Made from <template>" and reads the version as set up, then ready.
//
// Pins:
//   1. the picks logic (frontend/src/features/first-session/template-picks.ts):
//      reading the block, holding picks to it as the server does, where the
//      picks start, and the one line that says them;
//   2. the three sheets (frontend/src/features/who-decides/template-sheets.tsx)
//      and the three lines (template-lines.tsx), in the frame "Who can
//      change it?" leaves by;
//   3. the form (first-session/make-template.tsx), the make screen in
//      from-template mode (make.tsx), and the door that opens it (index.tsx);
//   4. the made screen for a version made from a template (made.tsx).
//
// Run with: node --test tests/template-make.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { createElement, loadTsx, renderComponent, renderToHtml } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const DIR = 'frontend/src/features/first-session';
const WHO = 'frontend/src/features/who-decides';
const PICKS = `${DIR}/template-picks.ts`;
const SHEETS = `${WHO}/template-sheets.tsx`;
const LINES = `${WHO}/template-lines.tsx`;
const FORM = `${DIR}/make-template.tsx`;

// The first template's block, as its dapp.json writes it (the contract).
const BLOCK = {
  enabled: true,
  options: [
    { id: 'tools', label: 'Tools', pick: 'many',
      choices: [
        { id: 'gettogethers', label: 'Get-togethers', note: 'Who\'s coming', default: true },
        { id: 'signups', label: 'Sign-ups', note: 'Who brings what', default: true },
        { id: 'polls', label: 'Polls', note: 'Quick votes', default: true },
        { id: 'findatime', label: 'Find a time', note: 'When works for all', default: true },
        { id: 'people', label: 'People', note: 'Names and details', default: true },
        { id: 'dues', label: 'Dues', note: 'Who has chipped in', default: true },
        { id: 'fundraiser', label: 'Fundraiser', note: 'A goal to reach', default: true },
        { id: 'rides', label: 'Rides', note: 'Carpool together', default: true },
      ] },
    { id: 'look', label: 'Look', pick: 'one',
      choices: [
        { id: 'porch', label: 'Porch', note: 'Warm and calm', swatch: ['#F7C89C', '#9FB88E'], default: true },
        { id: 'noticeboard', label: 'Noticeboard', note: 'Pinned and handmade', swatch: ['#DDBF96', '#FFE873'] },
        { id: 'fieldday', label: 'Field day', note: 'Bright and loud', swatch: ['#FF6B5E', '#FFD23F'] },
      ] },
  ],
  asks: { getIn: true, approval: true },
  organizers: 'Organizers',
};
const ALL_TOOLS = BLOCK.options[0].choices.map((c) => c.id);

async function withGlobals(globals, fn) {
  const prior = {};
  for (const key of Object.keys(globals)) {
    prior[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value: globals[key], configurable: true, writable: true });
  }
  try {
    return await fn();
  } finally {
    for (const key of Object.keys(globals)) {
      if (prior[key]) Object.defineProperty(globalThis, key, prior[key]);
      else delete globalThis[key];
    }
  }
}

// ── 1. The block and the picks ─────────────────────────────────────────

test('the block is read by the contract\'s rules: a malformed part is dropped, never the whole block', () => {
  const picks = loadTsx(PICKS);
  const block = picks.readTemplateBlock(BLOCK);
  assert.deepEqual(block, BLOCK, 'the contract\'s own example reads as it is written');

  // An app is a template when the block is an object and is not switched off.
  assert.equal(picks.readTemplateBlock(null), null);
  assert.equal(picks.readTemplateBlock('yes'), null);
  assert.equal(picks.readTemplateBlock([]), null);
  assert.equal(picks.readTemplateBlock({ ...BLOCK, enabled: false }), null, 'switched off: not a template');
  assert.deepEqual(picks.readTemplateBlock({ enabled: true }), { enabled: true, options: [], asks: { getIn: false, approval: false } },
    'a template with no options, asking nothing');

  const messy = picks.readTemplateBlock({
    extra: 'dropped',
    options: [
      { id: 'Tools!', label: 'Bad id', pick: 'many', choices: [{ id: 'a', label: 'A' }] },
      { id: 'kind', label: 'Kind', pick: 'several', choices: [{ id: 'a', label: 'A' }] },
      { id: 'empty', label: 'Empty', pick: 'one', choices: [] },
      { id: 'long', label: 'x'.repeat(41), pick: 'one', choices: [{ id: 'a', label: 'A' }] },
      { id: 'ok', label: ' Ok ', pick: 'one', choices: [
        { id: 'a', label: 'A', note: 'n'.repeat(81), default: 'yes' },
        { id: 'a', label: 'A again' },
        { id: 'B', label: 'Upper' },
        { id: 'b', label: '' },
        { id: 'c', label: 'C', note: 'A note', default: true, colour: 'red', swatch: ['red', '#FFD23F'] },
      ] },
      'nonsense',
    ],
    asks: { getIn: 'true', approval: true },
    organizers: 'o'.repeat(41),
  });
  assert.deepEqual(messy, {
    enabled: true,
    options: [{ id: 'ok', label: 'Ok', pick: 'one', choices: [{ id: 'a', label: 'A' }, { id: 'c', label: 'C', note: 'A note', default: true }] }],
    asks: { getIn: false, approval: true },
  });

  // A swatch is one or two #RRGGBB colours in a list. Anything else is no swatch.
  assert.deepEqual(picks.readSwatch(['#F7C89C', '#9FB88E']), ['#F7C89C', '#9FB88E']);
  assert.deepEqual(picks.readSwatch(['#ff6b5e']), ['#ff6b5e'], 'one colour, in either case');
  for (const bad of [
    undefined, null, '#F7C89C', [], ['#F7C89C', '#9FB88E', '#FFD23F'], ['#FFF'], ['#F7C89C80'], ['F7C89C'], ['red'], ['#F7C89C', 'red'],
    ['#F7C89C', 7], [['#F7C89C']], ['#F7C89C; background: url(x)'], ['rgb(0,0,0)'], ['var(--accent)'], { 0: '#F7C89C', length: 1 },
  ]) assert.equal(picks.readSwatch(bad), null, JSON.stringify(bad));
  const swatched = (swatch) => picks.readTemplateBlock({ options: [{ id: 'look', label: 'Look', pick: 'one', choices: [{ id: 'a', label: 'A', swatch }] }] }).options[0].choices[0];
  assert.deepEqual(swatched(['#DDBF96']), { id: 'a', label: 'A', swatch: ['#DDBF96'] });
  assert.deepEqual(swatched(['#DDBF96', 'yellow']), { id: 'a', label: 'A' }, 'a bad colour drops the swatch, never the choice');
  // Drawn: one colour solid, two split on a 135 degree diagonal at 60%.
  assert.equal(picks.swatchBackground(['#DDBF96']), '#DDBF96');
  assert.equal(picks.swatchBackground(['#F7C89C', '#9FB88E']), 'linear-gradient(135deg, #F7C89C 0 60%, #9FB88E 60% 100%)');

  // At most four groups, and twelve choices in one.
  const many = picks.readTemplateBlock({
    options: Array.from({ length: 6 }, (_, g) => ({
      id: `g${g}`, label: `G${g}`, pick: 'many',
      choices: Array.from({ length: 14 }, (_, c) => ({ id: `c${c}`, label: `C${c}` })),
    })),
  });
  assert.equal(many.options.length, picks.MAX_GROUPS);
  assert.equal(many.options[0].choices.length, picks.MAX_CHOICES);
  assert.equal(picks.MAX_GROUPS, 4);
  assert.equal(picks.MAX_CHOICES, 12);
});

test('picks are held to the block as the server holds them', () => {
  const picks = loadTsx(PICKS);
  const block = picks.readTemplateBlock(BLOCK);
  assert.deepEqual(picks.defaultPicks(block), { tools: ALL_TOOLS, look: 'porch' });
  // A "one" group with no default uses its first choice.
  const noDefault = picks.readTemplateBlock({ options: [{ id: 'look', label: 'Look', pick: 'one', choices: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] }] });
  assert.deepEqual(picks.defaultPicks(noDefault), { look: 'a' });

  // Unknown groups and unknown choices are dropped; the ids keep the block's order, each once.
  assert.deepEqual(
    picks.validPicks(block, { tools: ['people', 'nope', 'polls', 'polls'], look: 'fieldday', theme: 'dark' }),
    { tools: ['polls', 'people'], look: 'fieldday' },
  );
  // A missing group gets its defaults, and so does one whose value is the wrong kind.
  assert.deepEqual(picks.validPicks(block, { look: 'noticeboard' }), { tools: ALL_TOOLS, look: 'noticeboard' });
  assert.deepEqual(picks.validPicks(block, { tools: 'polls', look: ['porch'] }), { tools: ALL_TOOLS, look: 'porch' });
  assert.deepEqual(picks.validPicks(block, { tools: ['polls'], look: 'unknown' }), { tools: ['polls'], look: 'porch' });
  // A "many" group may be empty.
  assert.deepEqual(picks.validPicks(block, { tools: [], look: 'porch' }), { tools: [], look: 'porch' });
  for (const junk of [null, undefined, 'x', 3, []]) {
    assert.deepEqual(picks.validPicks(block, junk), picks.defaultPicks(block), String(junk));
  }
});

test('the picks start from what the demo reported, else from the block\'s defaults', () => {
  const picks = loadTsx(PICKS);
  const block = picks.readTemplateBlock(BLOCK);
  assert.equal(picks.picksKey('community-organizer'), 'hr:template-picks:community-organizer');
  const store = (value) => ({ getItem: (key) => (key === 'hr:template-picks:community-organizer' ? value : null) });
  assert.deepEqual(picks.readStoredPicks('community-organizer', store('{"tools":["polls"],"look":"fieldday"}')), { tools: ['polls'], look: 'fieldday' });
  assert.equal(picks.readStoredPicks('community-organizer', store('{not json')), null);
  assert.equal(picks.readStoredPicks('community-organizer', store(null)), null);
  assert.equal(picks.readStoredPicks('another-app', store('{"look":"porch"}')), null, 'kept per app');
  assert.equal(picks.readStoredPicks('community-organizer', { getItem() { throw new Error('storage is off'); } }), null);
  assert.equal(picks.readStoredPicks('community-organizer', null), null);

  assert.deepEqual(picks.startingPicks(block, { tools: ['polls', 'nope'], look: 'fieldday' }),
    { picks: { tools: ['polls'], look: 'fieldday' }, fromDemo: true });
  assert.deepEqual(picks.startingPicks(block, { look: 'noticeboard' }),
    { picks: { tools: ALL_TOOLS, look: 'noticeboard' }, fromDemo: true }, 'what the demo did not say is the default');
  for (const nothing of [null, 'porch', ['polls'], {}, { theme: 'dark' }]) {
    assert.deepEqual(picks.startingPicks(block, nothing), { picks: picks.defaultPicks(block), fromDemo: false }, JSON.stringify(nothing));
  }
});

test('the Starts with line says the picks, each part a whole message', () => {
  const picks = loadTsx(PICKS);
  const block = picks.readTemplateBlock(BLOCK);
  assert.equal(picks.picksLine(block, picks.defaultPicks(block)), '8 tools, Porch look', 'the reviewed design\'s line');
  assert.equal(picks.picksLine(block, { tools: ['polls', 'people', 'rides'], look: 'fieldday' }), '3 tools, Field day look');
  // One switched on is said by its own name: the group's label has no singular.
  assert.equal(picks.picksLine(block, { tools: ['polls'], look: 'porch' }), 'Polls, Porch look');
  assert.equal(picks.picksLine(block, { tools: [], look: 'noticeboard' }), 'no tools, Noticeboard look');
  assert.deepEqual(picks.picksParts(block, { tools: ['polls', 'people'], look: 'porch' }), [
    { kind: 'count', count: 2, label: 'tools' },
    { kind: 'one', choice: 'Porch', label: 'look' },
  ]);
  assert.equal(picks.picksLine(picks.readTemplateBlock({ enabled: true }), {}), '', 'no options: nothing to say');
  // The parts are catalog messages, and a count has both forms.
  assert.equal(message('onboarding:firstSession.template.picks.count', { count: 8, label: 'tools' }), '8 tools');
  assert.equal(message('onboarding:firstSession.template.picks.one', { choice: 'Porch', label: 'look' }), 'Porch look');
  const catalog = JSON.parse(read('frontend/locales/en/onboarding.json'));
  for (const key of ['picks.count_one', 'picks.count_other', 'picks.all.line_one', 'picks.all.line_other', 'picks.some.title_one', 'picks.some.title_other']) {
    assert.ok(catalog[`firstSession.template.${key}`], key);
  }
  const src = read(PICKS);
  assert.match(src, /return listText\(picksParts\(block, picks\)\.map\(partText\)\);/, 'joined by the catalog\'s own joiner, never a comma in code');
});

test('what Make it sends, and what the door takes', () => {
  const picks = loadTsx(PICKS);
  const block = picks.readTemplateBlock(BLOCK);
  assert.deepEqual([...picks.GET_IN_KEYS], ['link', 'ask', 'listed']);
  assert.deepEqual([...picks.APPROVAL_KEYS], ['organizers', 'group']);
  assert.equal(picks.DEFAULT_GET_IN, 'link');
  assert.equal(picks.DEFAULT_APPROVAL, 'organizers');
  assert.deepEqual(
    picks.templateSetup(block, { picks: { tools: ['polls', 'nope'], look: 'fieldday' }, getIn: 'listed', approval: 'group' }),
    { picks: { tools: ['polls'], look: 'fieldday' }, getIn: 'listed', approval: 'group' },
  );
  // An answer the template does not ask goes as its default, as does one that is not an answer.
  const quiet = picks.readTemplateBlock({ ...BLOCK, asks: {} });
  assert.deepEqual(picks.templateSetup(quiet, { picks: {}, getIn: 'listed', approval: 'group' }),
    { picks: picks.defaultPicks(block), getIn: 'link', approval: 'organizers' });
  assert.deepEqual(picks.templateSetup(block, { picks: {}, getIn: 'everyone', approval: 'nobody' }),
    { picks: picks.defaultPicks(block), getIn: 'link', approval: 'organizers' });

  assert.deepEqual(picks.templateSource({ slug: 'community-organizer', name: ' Community Organizer ' }), { slug: 'community-organizer', name: 'Community Organizer' });
  assert.deepEqual(picks.templateSource({ slug: 'community-organizer' }), { slug: 'community-organizer', name: '' });
  for (const bad of [null, undefined, 'community-organizer', {}, { slug: '' }, { slug: 'Has Spaces' }, { slug: '../etc' }, { slug: 7 }, { name: 'No slug' }]) {
    assert.equal(picks.templateSource(bad), null, JSON.stringify(bad));
  }

  // GET /api/apps/:slug answers `{ app }`; its `template` is the block.
  const from = picks.templateOf({ app: { slug: 'community-organizer', name: 'Community Organizer', icon_url: '/app-icons/41', icon_emoji: null, template: BLOCK } });
  assert.deepEqual(from, { block: BLOCK, name: 'Community Organizer', iconUrl: '/app-icons/41', iconEmoji: null });
  assert.equal(picks.templateOf({ app: { slug: 'book-club', name: 'Book Club', template: null } }), null, 'not a template');
  assert.equal(picks.templateOf({ app: { slug: 'x', template: { enabled: false } } }), null);
  assert.equal(picks.templateOf({}), null);
  assert.equal(picks.templateOf(null), null);
  // An icon is drawn only from a path on this origin.
  for (const elsewhere of ['https://example.test/i.png', '//example.test/i.png', 'javascript:alert(1)', '']) {
    assert.equal(picks.templateOf({ app: { slug: 'x', template: BLOCK, icon_url: elsewhere } }).iconUrl, null, elsewhere);
  }
  assert.equal(picks.templateOf({ app: { slug: 'x', name: 'x', icon_emoji: '🗓️', template: BLOCK } }).name, null, 'a slug standing in for a name is no name');
});

// ── 2. The sheets and the lines ────────────────────────────────────────

test('the three sheets share the frame "Who can change it?" leaves by', () => {
  const rule = read(`${WHO}/make-rule.tsx`);
  const sheets = read(SHEETS);
  assert.match(rule, /export function MakeSheet\(\{ attrs, titleId, title, intro, onGone, children \}/);
  assert.match(rule, /\{children\(close\)\}/, 'what a sheet draws is handed the one way out');
  assert.match(rule, /<MakeSheet\s+attrs=\{\{ 'data-make-rule-sheet': '' \}\}\s+titleId="make-rule-sheet-title"/, 'the presets sheet is in it too');
  assert.equal((sheets.match(/<MakeSheet\s/g) || []).length, 3);
  for (const which of ['picks', 'getIn', 'approval']) {
    assert.match(sheets, new RegExp(`attrs=\\{\\{ 'data-make-template-sheet': '${which}' \\}\\}`), which);
  }
  // Nothing of the leaving is written again: no scrim, no slide, no Escape of their own.
  assert.doesNotMatch(sheets, /transitionend|translate-y-full|addEventListener|createPortal|pane-scrim/);
  // Starts with: Done keeps the picks. The other two: the pick lands only when it changed.
  assert.match(sheets, /<SheetButton which="picks" onClick=\{\(\) => \{ onPick\(draft\); close\(\); \}\}>/);
  assert.equal((sheets.match(/onClick=\{\(\) => \{ if \(changed\) onPick\(picked\); close\(\); \}\}/g) || []).length, 2);
  // The button takes the page's face, as the presets' Done does (app.css `[data-make-rule-done]`).
  assert.match(sheets, /data-make-rule-done=""\s+data-make-template-done=\{which\}/);
  // The lines open them through a portal on <body>, one at a time.
  const lines = read(LINES);
  assert.match(lines, /\{sheet && typeof document !== 'undefined' \? createPortal\(sheet, document\.body\) : null\}/);
  assert.match(lines, /onGone=\{gone\}/);
});

test('What it starts with: each group under its label, a many-group one row until Choose, a one-group as tiles', () => {
  const sheets = loadTsx(SHEETS);
  const block = loadTsx(PICKS).readTemplateBlock(BLOCK);
  const draw = (props) => renderToHtml(createElement(sheets.StartsWithSheet, { block, now: { tools: ALL_TOOLS, look: 'porch' }, fromDemo: true, onPick() {}, onGone() {}, ...props }));
  const html = draw();
  assert.match(html, /data-make-template-sheet="picks"/);
  assert.match(html, /<h2 id="make-template-sheet-title"[^>]*>What it starts with<\/h2>/);
  assert.match(html, />Your picks from the demo\. You can change them later in the app\.<\/p>/);
  assert.match(draw({ fromDemo: false }), />Pick what it starts with\. You can change this later in the app\.<\/p>/, 'never "from the demo" when they are the defaults');
  // The groups, in the block's order, each under its own label.
  const tools = html.indexOf('>Tools</h2>');
  const look = html.indexOf('>Look</h2>');
  assert.ok(tools > 0 && tools < look, 'Tools, then Look');
  // Tools: one row that says how much is on, and Choose.
  assert.match(html, /data-make-template-group="tools"/);
  assert.match(html, /<button[^>]*data-make-template-choose="tools"[^>]*aria-expanded="false"[^>]*aria-label="Choose which tools it starts with"/);
  assert.ok(html.includes('>Everything<'), 'Everything');
  assert.ok(html.includes('>All 8 tools, switched on<'), 'All 8 tools, switched on');
  assert.ok(html.includes('>Choose<'), 'Choose');
  assert.doesNotMatch(html, /data-make-template-switch/, 'no switches until Choose');
  // Some, and none.
  const some = draw({ now: { tools: ['polls', 'people', 'rides'], look: 'porch' } });
  assert.ok(some.includes('>3 of 8 tools<'), '3 of 8 tools');
  assert.ok(some.includes('>Polls, People, Rides<'), 'which ones');
  const none = draw({ now: { tools: [], look: 'porch' } });
  assert.ok(none.includes('>None<') && none.includes('>No tools switched on<'));
  // Look: a tile for each choice, one picked.
  assert.match(html, /role="radiogroup" aria-labelledby="make-template-group-look" data-make-template-choices="look"/);
  assert.match(html, /class="grid grid-cols-3 gap-2" role="radiogroup"/, 'three looks, three to a row');
  assert.match(html, /role="radio" aria-checked="true" tabindex="0" data-make-template-choice="porch"/);
  assert.match(html, /role="radio" aria-checked="false" tabindex="-1" data-make-template-choice="noticeboard"/);
  assert.match(html, /role="radio" aria-checked="false" tabindex="-1" data-make-template-choice="fieldday"/);
  for (const name of ['Porch', 'Noticeboard', 'Field day']) assert.ok(html.includes(`>${name}</span>`), name);
  // Each look as the picture has it: its swatch, its name, its note under it.
  // The colours are the template's data, so they are a style, never a class.
  for (const [id, name, note, background] of [
    ['porch', 'Porch', 'Warm and calm', 'linear-gradient(135deg, #F7C89C 0 60%, #9FB88E 60% 100%)'],
    ['noticeboard', 'Noticeboard', 'Pinned and handmade', 'linear-gradient(135deg, #DDBF96 0 60%, #FFE873 60% 100%)'],
    ['fieldday', 'Field day', 'Bright and loud', 'linear-gradient(135deg, #FF6B5E 0 60%, #FFD23F 60% 100%)'],
  ]) {
    const tile = html.slice(html.indexOf(`data-make-template-choice="${id}"`)).split('</button>')[0];
    assert.match(tile, new RegExp(`^[^>]*><span data-make-template-swatch="" aria-hidden="true" class="block h-8 w-8 shrink-0 rounded-lg" style="background:${background.replace(/[()]/g, '\\$&')}"></span>`
      + `<span class="[^"]*text-\\[14px\\] font-\\[650\\][^"]*">${name}</span><span class="[^"]*text-\\[12\\.5px\\][^"]*">${note}</span>$`), id);
  }
  assert.equal((html.match(/data-make-template-swatch/g) || []).length, 3);
  assert.doesNotMatch(read(SHEETS), /(?:bg|from|to|via)-\[#\$\{|className=\{`[^`]*\$\{[^`]*swatch/, 'no class built from a colour');
  // One colour is the square, solid; no swatch, no square.
  const solid = renderToHtml(createElement(sheets.StartsWithSheet, {
    block: loadTsx(PICKS).readTemplateBlock({ options: [{ id: 'look', label: 'Look', pick: 'one', choices: [{ id: 'ink', label: 'Ink', swatch: ['#1F2937'] }, { id: 'plain', label: 'Plain', swatch: ['#1F2937', 'blue'] }] }] }),
    now: {}, fromDemo: false, onPick() {}, onGone() {},
  }));
  assert.match(solid, /data-make-template-choice="ink"[^>]*><span data-make-template-swatch=""[^>]*style="background:#1F2937"><\/span>/);
  assert.match(solid, /data-make-template-choice="plain"[^>]*><span class="[^"]*">Plain<\/span><\/button>/);
  assert.match(draw({ now: { tools: ALL_TOOLS, look: 'fieldday' } }), /aria-checked="true" tabindex="0" data-make-template-choice="fieldday"/);
  // A choice's note is said under its name when the template gives one.
  const noted = renderToHtml(createElement(sheets.StartsWithSheet, {
    block: loadTsx(PICKS).readTemplateBlock({ options: [{ id: 'look', label: 'Look', pick: 'one', choices: [{ id: 'porch', label: 'Porch', note: 'Warm and calm' }, { id: 'fieldday', label: 'Field day' }] }] }),
    now: {}, fromDemo: false, onPick() {}, onGone() {},
  }));
  assert.ok(noted.includes('>Warm and calm</span>'));
  assert.match(noted, /class="grid grid-cols-2 gap-2" role="radiogroup"/);
  // Done, last.
  assert.match(html, /<button type="button" data-make-rule-done="" data-make-template-done="picks"[^>]*>Done<\/button>/);
  assert.ok(html.lastIndexOf('data-make-template-done') > look);

  // Choose opens the group into a row and a switch for each choice, its note under its name.
  const src = read(SHEETS);
  assert.match(src, /onOpen=\{\(\) => setOpened\(\(was\) => \(\{ \.\.\.was, \[group\.id\]: true \}\)\)\}/);
  const open = renderToHtml(createElement(sheets.ManyGroup, { group: block.options[0], value: ['polls', 'rides'], open: true, onOpen() {}, onSwitch() {} }));
  assert.equal((open.match(/<label /g) || []).length, 8, 'the whole row is the switch\'s label');
  assert.equal((open.match(/data-make-template-switch="/g) || []).length, 8);
  assert.match(open, /<input[^>]*data-make-template-switch="polls"[^>]*checked=""/);
  assert.doesNotMatch(open, /<input[^>]*data-make-template-switch="dues"[^>]*checked=""/);
  assert.match(open, /class="un-switch"/, 'the platform\'s own switch');
  assert.ok(open.includes('Get-togethers') && open.includes('Who&#x27;s coming'), 'label and note');
  assert.ok(open.includes('Carpool together'));
  // A switch flipped is held to the block again, so the ids keep its order.
  assert.match(src, /return validPicks\(block, \{ \.\.\.was, \[group\.id\]: next \}\);/);
});

test('Who can get in?: three ways through one link, and how the picked one plays out', () => {
  const sheets = loadTsx(SHEETS);
  const draw = (now) => renderToHtml(createElement(sheets.GetInSheet, { now, onPick() {}, onGone() {} }));
  const html = draw('link');
  assert.match(html, /data-make-template-sheet="getIn"/);
  assert.match(html, /<h2 id="make-template-sheet-title"[^>]*>Who can get in\?<\/h2>/);
  assert.match(html, />You share one link\. Pick what happens when someone follows it\. You can change this later in the app\.<\/p>/);
  // The three, in order, with one line each (the reviewed design's words).
  const tiles = [
    ['link', 'Anyone with the link', 'They join, and they’re in.'],
    ['ask', 'Ask first', 'They ask. You or an organizer lets them in.'],
    ['listed', 'Ask first, and listed', 'Your group also shows on Homeroom, so new people can find you and ask.'],
  ];
  let at = 0;
  for (const [key, name, line] of tiles) {
    const next = html.indexOf(`data-make-template-choice="${key}"`);
    assert.ok(next > at, `${key} in order`);
    at = next;
    assert.ok(html.includes(`>${name}</span>`), name);
    assert.ok(html.includes(`>${line}</span>`), line);
    assert.equal(message(sheets.GET_IN_NAME[key]), name);
    assert.equal(message(sheets.GET_IN_LINE[key]), line);
  }
  assert.match(html, /aria-checked="true" tabindex="0" data-make-template-choice="link"/);
  assert.match(html, /data-make-template-choice="listed"[^>]*class="[^"]* col-span-2"/, 'the third takes the last row whole');
  // How it plays out, for each.
  assert.ok(html.includes('>How it plays out</h2>'));
  const plays = {
    link: ['Sam opens your link', 'They see who invited them.', 'Sam taps Join', 'A name and a code. Then they’re in.'],
    ask: ['Sam opens your link', 'They see who invited them.', 'Sam asks to join', 'You or an organizer lets them in.'],
    listed: ['Sam finds your group', 'On Homeroom, or through your link.', 'Sam asks to join', 'You or an organizer lets them in.'],
  };
  for (const [key, words] of Object.entries(plays)) {
    const drawn = draw(key);
    assert.match(drawn, new RegExp(`data-make-template-plays="${key}"`));
    let from = drawn.indexOf('data-make-template-plays');
    for (const w of words) {
      const next = drawn.indexOf(`>${w}<`, from);
      assert.ok(next > from, `${key}: ${w}`);
      from = next;
    }
  }
  // Done while nothing changed; the pick is named once it has (the presets' rule).
  assert.match(html, /<button type="button" data-make-rule-done="" data-make-template-done="getIn"[^>]*>Done<\/button>/);
  assert.equal(message('onboarding:firstSession.template.sheet.use', { choice: 'Ask first' }), 'Use Ask first');
  assert.match(read(SHEETS), /\{changed \? t\('onboarding:firstSession\.template\.sheet\.use', \{ choice: t\(GET_IN_NAME\[picked\]\) \}\) : t\('onboarding:firstSession\.template\.sheet\.done'\)\}/);
});

test('Who approves changes?: you and other organizers, or the group', () => {
  const sheets = loadTsx(SHEETS);
  const draw = (now, name = 'Community Organizer') => renderToHtml(createElement(sheets.ApprovesSheet, { now, who: 'dana', name, onPick() {}, onGone() {} }));
  const html = draw('organizers');
  assert.match(html, /data-make-template-sheet="approval"/);
  assert.match(html, /<h2 id="make-template-sheet-title"[^>]*>Who approves changes\?<\/h2>/);
  assert.match(html, />Anyone in the group can suggest a change to the app\. Pick who says yes\. You can change this later on the project’s page\.<\/p>/);
  const tiles = [
    ['organizers', 'You and other organizers', 'One yes from you, or from anyone you make an organizer.'],
    ['group', 'The group', 'Most active members say yes, or it goes live after a wait if nobody objects.'],
  ];
  for (const [key, name, line] of tiles) {
    assert.ok(html.includes(`>${name}</span>`), name);
    assert.ok(html.includes(`>${line}</span>`), line);
    assert.equal(message(sheets.APPROVAL_NAME[key]), name);
  }
  assert.ok(html.indexOf('data-make-template-choice="organizers"') < html.indexOf('data-make-template-choice="group"'));
  assert.match(html, /aria-checked="true" tabindex="0" data-make-template-choice="organizers"/);
  // You and other organizers: the maker's own change, then anyone else's.
  assert.match(html, /data-make-template-plays="organizers"/);
  for (const w of ['You make a change', 'Your yes is enough. Live once its checks pass.', 'Anyone else suggests one', 'Live when you or an organizer says yes.']) {
    assert.ok(html.includes(`>${w}<`), w);
  }
  // The group: one row, for anyone.
  const group = draw('group');
  assert.match(group, /data-make-template-plays="group"/);
  assert.ok(group.includes('>Anyone suggests a change<'));
  assert.ok(group.includes('>Live when most active members say yes, or after a wait if nobody objects.<'));
  assert.doesNotMatch(group, /You make a change/);
  // The template's updates arrive as changes too: Make it sends follow: true.
  assert.match(html, /<p data-make-template-updates=""[^>]*>Updates from Community Organizer arrive as changes too\.<\/p>/);
  assert.doesNotMatch(draw('organizers', null), /data-make-template-updates/, 'not without a name to say');
  assert.match(html, /<button type="button" data-make-rule-done="" data-make-template-done="approval"[^>]*>Done<\/button>/);
  assert.ok(html.indexOf('data-make-template-updates') < html.indexOf('data-make-template-done'));
});

test('the three lines: Starts with, Who can get in, Who approves, each with Change', () => {
  const lines = loadTsx(LINES);
  const picks = loadTsx(PICKS);
  const block = picks.readTemplateBlock(BLOCK);
  const draw = (b, props = {}) => renderToHtml(createElement(lines.TemplateLines, {
    block: b, name: 'Community Organizer', who: 'dana', picks: picks.defaultPicks(b), fromDemo: false,
    getIn: 'link', approval: 'organizers', onPicks() {}, onGetIn() {}, onApproval() {}, ...props,
  }));
  const html = draw(block);
  assert.match(html, /<p data-make-template-line="picks"[^>]*>.*?Starts with: <b[^>]*>8 tools, Porch look<\/b>/);
  assert.match(html, /<p data-make-template-line="getIn" data-make-template-value="link"[^>]*>.*?Who can get in: <b[^>]*>Anyone with the link<\/b>/);
  assert.match(html, /<p data-make-template-line="approval" data-make-template-value="organizers"[^>]*>.*?Who approves: <b[^>]*>You and other organizers<\/b>/);
  const at = ['picks', 'getIn', 'approval'].map((k) => html.indexOf(`data-make-template-line="${k}"`));
  assert.ok(at[0] > -1 && at[0] < at[1] && at[1] < at[2], 'in the screen\'s order');
  // Drawn as today's rule line is: the same inks, size and inset.
  const rule = renderToHtml(createElement(loadTsx(`${WHO}/make-rule.tsx`).MakeRuleLine, { preset: 'you_or_the_group', onPick() {}, who: 'dana' }));
  const lineClass = /<p data-make-rule="you_or_the_group" class="([^"]*)"/.exec(rule)[1];
  assert.ok(html.includes(`<p data-make-template-line="picks" class="${lineClass}"`), 'the rule line\'s own classes');
  const changeClass = /data-make-rule-change="" class="([^"]*)"/.exec(rule)[1];
  // The answer is the point of the line, so it wraps and is never cut off.
  assert.equal((html.match(/<span data-make-template-words="" class="min-w-0 text-pretty">/g) || []).length, 3);
  // Change, three times, each with a spoken name of its own that starts with the word shown.
  const spoken = { picks: 'Change what it starts with', getIn: 'Change who can get in', approval: 'Change who approves' };
  for (const [which, label] of Object.entries(spoken)) {
    assert.ok(html.includes(`<button type="button" data-make-template-change="${which}" aria-label="${label}" class="${changeClass}">Change</button>`), which);
  }
  // The (i) is Who approves' own, after its words and before Change; its tip is closed until asked for.
  assert.equal((html.match(/data-make-template-info/g) || []).length, 1);
  const info = html.indexOf('data-make-template-info');
  assert.ok(html.indexOf('You and other organizers') < info && info < html.indexOf('data-make-template-change="approval"'));
  assert.match(html, /data-make-template-info="" aria-expanded="false" aria-controls="make-template-tip" aria-label="What happens next"/);
  assert.doesNotMatch(html, /data-make-template-tip|data-make-template-sheet/, 'nothing open on the first render');
  // The picks and the answers as they stand.
  assert.match(draw(block, { picks: { tools: ['polls', 'rides'], look: 'fieldday' }, getIn: 'listed', approval: 'group' }),
    /Starts with: <b[^>]*>2 tools, Field day look<\/b>.*data-make-template-value="listed".*<b[^>]*>Ask first, and listed<\/b>.*data-make-template-value="group".*<b[^>]*>The group<\/b>/s);
  // A line is there only when the template has it to say.
  assert.deepEqual(lines.templateLineKeys(block), ['picks', 'getIn', 'approval']);
  const bare = picks.readTemplateBlock({ enabled: true });
  assert.deepEqual(lines.templateLineKeys(bare), []);
  assert.doesNotMatch(draw(bare), /data-make-template-line/);
  const onlyGetIn = picks.readTemplateBlock({ asks: { getIn: true } });
  assert.deepEqual(lines.templateLineKeys(onlyGetIn), ['getIn']);
  const drawn = draw(onlyGetIn);
  assert.match(drawn, /data-make-template-line="getIn"/);
  assert.doesNotMatch(drawn, /data-make-template-line="(picks|approval)"|data-make-template-info/);
  // The tip closes the way the rule line's does, and Change closes it.
  const src = read(LINES);
  assert.match(src, /if \(e\.key === 'Escape'\) setTipOpen\(false\);/);
  assert.match(src, /document\.addEventListener\('pointerdown', onDown\);/);
  assert.match(src, /onClick=\{\(\) => \{ hoverOpened\.current = false; setTipOpen\(false\); onChange\(\); \}\}/);
  for (const key of ['make', 'invite', 'changesOrganizers', 'changesGroup']) {
    assert.match(message(`onboarding:firstSession.template.next.${key}`), /^<0>[^<]+<\/0> /, `${key}: a bold lead-in, then its sentence`);
  }
});

// ── 3. The form, the make screen and the door ──────────────────────────

test('Make your <template>: the name, the Instant line, the three lines, Make it, and what it starts as', () => {
  const picks = loadTsx(PICKS);
  const form = loadTsx(FORM);
  const loaded = { block: picks.readTemplateBlock(BLOCK), name: 'Community Organizer', iconUrl: '/app-icons/41', iconEmoji: null };
  const source = { slug: 'community-organizer', name: 'Community Organizer' };
  const draw = (props) => renderToHtml(createElement(form.TemplateForm, { className: 'the-make-form', source, loaded, who: 'dana', onMade() {}, allowance: null, ...props }));
  const html = draw();
  assert.match(html, /<form data-make-template="community-organizer" class="the-make-form">/);
  assert.match(html, /<h1 id="first-session-make-title" class="mt-2\.5 text-balance text-\[30px\] font-extrabold leading-\[34px\]">Make your Community Organizer<\/h1>/);
  // No idea box and no examples: only the name is asked.
  assert.doesNotMatch(html, /first-session-brief|data-first-session-example|What should it do\?|Start from an idea|textarea/);
  assert.match(html, /<label for="first-session-name"[^>]*>What should we call it\?<\/label><input id="first-session-name" type="text" autoComplete="off" enterKeyHint="go" maxLength="64"/);
  assert.match(html, /<p data-make-speed="instant"[^>]*>.*?<b[^>]*>Instant<\/b> · ready to use in about a minute/);
  // The order the reviewed design draws: name, Instant, the three lines, Make it, the line under it.
  const order = ['id="first-session-name"', 'data-make-speed="instant"', 'data-make-template-line="picks"', 'data-make-template-line="getIn"',
    'data-make-template-line="approval"', 'data-make-submit=""', 'data-make-template-empty=""'].map((mark) => html.indexOf(mark));
  for (let i = 0; i < order.length; i += 1) assert.ok(order[i] > (i ? order[i - 1] : -1), `in order: #${i}`);
  assert.match(html, /<button type="submit" data-make-submit=""[^>]*>Make it<\/button>/);
  assert.doesNotMatch(html, /<button type="submit" data-make-submit="" disabled/);
  assert.match(html, /<p data-make-template-empty=""[^>]*>Starts with just you and no data\.<\/p>/);
  assert.doesNotMatch(html, /data-make-import-link|Look around first|data-make-rule=/, 'none of the ordinary screen\'s other ways');

  // Until the template is read: three quiet bars where the lines will be, and Make it waits.
  const loading = draw({ loaded: null });
  assert.match(loading, />Make your Community Organizer<\/h1>/, 'the name handed in, until the app\'s own is read');
  assert.match(loading, /<div class="sr-only" role="status">Loading what it starts with<\/div><div class="loading-shape" aria-hidden="true" data-make-template-loading="">/);
  assert.equal((loading.match(/<div class="mt-3 flex items-center gap-2 px-1 text-\[13px\] leading-\[1\.4\]">/g) || []).length, 3, 'a line\'s own height each, so nothing under them jumps');
  assert.doesNotMatch(loading, /<p[^>]*>(?:(?!<\/p>).)*<div/, 'no block inside a paragraph');
  assert.doesNotMatch(loading, /data-make-template-line/);
  assert.match(loading, /<button type="submit" data-make-submit="" disabled=""/);
  assert.match(draw({ loaded: null, source: { slug: 'community-organizer', name: '' } }), />Make your own<\/h1>/);
  assert.match(draw({ blocked: true }), /<button type="submit" data-make-submit="" disabled=""/, 'pale at the allowance\'s limit');

  assert.equal(form.templateTitle('Community Organizer'), 'Make your Community Organizer');
  assert.equal(form.nameGap(''), 'name');
  assert.equal(form.nameGap('  ab '), 'short');
  assert.equal(form.nameGap('Riverside Run Club'), null);
  assert.equal(form.nameGapLine('name'), message('onboarding:firstSession.make.needed.name'));
  assert.equal(form.nameGapLine('short'), 'Name must be at least 3 characters.');
  assert.equal(form.nameGapLine('short'), message('dialogs:fork.error.nameShort'), 'the words "Make your own" has always said');
  assert.equal(form.nameGapLine(null), null);

  const src = read(FORM);
  // The picks start from the demo's, read once the template is, and are then the screen's.
  assert.match(src, /\(\) => \(loaded \? startingPicks\(loaded\.block, readStoredPicks\(source\.slug\)\) : null\),/);
  assert.match(src, /const picks = changed \?\? start\?\.picks \?\? null;/);
  // One request at a time, as the ordinary Make it.
  assert.match(src, /if \(busy \|\| makingRef\.current \|\| !loaded \|\| !picks\) return;/);
  assert.match(src, /\} finally \{\s+makingRef\.current = false;\s+setBusy\(false\);\s+\}/);
  // What it hands the made screen: nothing for the bot to build, and where it came from.
  assert.match(src, /conversationId: null,\s+madeFrom: \{ slug: source\.slug, name: templateName \|\| source\.slug \},/);
});

test('Make it posts the three answers to the route "Make your own" uses, and says what that route says back', async () => {
  const form = loadTsx(FORM);
  const body = { name: 'Riverside Run Club', follow: true, template: { picks: { tools: ['polls'], look: 'porch' }, getIn: 'link', approval: 'organizers' } };
  const calls = [];
  const reply = (status, data) => async (url, init) => { calls.push({ url, init }); return { ok: status < 400, status, json: async () => data }; };

  await withGlobals({ fetch: reply(201, { app: { slug: 'riverside-run-club-1a2b3c', name: 'Riverside Run Club' } }) }, async () => {
    assert.deepEqual(await form.postTemplateVersion('community-organizer', body), { ok: true, app: { slug: 'riverside-run-club-1a2b3c', name: 'Riverside Run Club' } });
  });
  assert.equal(calls[0].url, '/api/apps/community-organizer/fork');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(calls[0].init.body), body);

  // Refused: the server's own sentence (a name taken, the allowance, a maker who has not allowed it).
  for (const [status, error] of [[409, 'An app with that name already exists'], [403, 'All your app slots are used.'], [400, 'Name must be at least 3 characters']]) {
    await withGlobals({ fetch: reply(status, { error, code: 'whatever' }) }, async () => {
      assert.deepEqual(await form.postTemplateVersion('community-organizer', body), { ok: false, error });
    });
  }
  // Refused with nothing to say, or made with nothing to open: the screen's own line.
  await withGlobals({ fetch: reply(500, {}) }, async () => {
    assert.deepEqual(await form.postTemplateVersion('community-organizer', body), { ok: false, error: message('onboarding:firstSession.make.error.notMade') });
  });
  await withGlobals({ fetch: reply(201, {}) }, async () => {
    assert.deepEqual(await form.postTemplateVersion('community-organizer', body), { ok: false, error: message('onboarding:firstSession.make.error.notMade') });
  });
  await withGlobals({ fetch: async () => ({ ok: false, status: 502, json: async () => { throw new Error('not JSON'); } }) }, async () => {
    assert.deepEqual(await form.postTemplateVersion('community-organizer', body), { ok: false, error: message('onboarding:firstSession.make.error.notMade') });
  });
  // Never arrived.
  await withGlobals({ fetch: async () => { throw new Error('offline'); } }, async () => {
    assert.deepEqual(await form.postTemplateVersion('community-organizer', body), { ok: false, error: 'Network error. Please try again.' });
  });
  assert.equal(message('onboarding:firstSession.template.error.network'), message('dialogs:fork.error.network'));

  const src = read(FORM);
  assert.match(src, /await postTemplateVersion\(source\.slug, \{\s+name: name\.trim\(\),\s+follow: true,\s+template: templateSetup\(loaded\.block, \{ picks, getIn, approval \}\),\s+(?:\/\/[^\n]*\n\s*)*\.\.\.\(also\.length \? \{ also \} : \{\}\),\s+\}\);/);
  assert.match(src, /void invalidateAppAllowance\(\);\s+if \(!reply\.ok\) \{\s+setError\(reply\.error\);/, 'made or refused, the allowance is read again');
});

test('the make screen opened from a template draws that form, and falls back to itself when the template is gone', () => {
  const template = { slug: 'community-organizer', name: 'Community Organizer' };
  const html = renderComponent(`${DIR}/make.tsx`, 'MakeScreen', { who: 'dana', entry: 'create', underHeader: true, template, onMade() {}, onClose() {} });
  // The same frame: the door's root, its ✕ and its scroller.
  assert.match(html, /data-first-session-make="" data-make-entry="create"/);
  assert.match(html, /<button type="button" data-make-close="" aria-label="Close"/);
  assert.match(html, /data-first-session-make-scroll=""/);
  assert.match(html, /<form data-make-template="community-organizer" class="mx-auto flex w-full max-w-sm grow flex-col px-4 pb-\[max\(34px,env\(safe-area-inset-bottom\)\)\] md:max-w-xl [^"]*">/, 'the make form\'s own classes, so it stands where that one does');
  assert.match(html, />Make your Community Organizer<\/h1>/);
  // The template is read in an effect, never the first render: the lines' place is held.
  assert.match(html, /data-make-template-loading=""/);
  assert.doesNotMatch(html, /What do you want to make\?|first-session-brief|data-first-session-example|data-make-import-link|data-make-rule=|data-make-template-gone/);
  // Without one, the screen is as it was.
  const plain = renderComponent(`${DIR}/make.tsx`, 'MakeScreen', { who: 'dana', entry: 'create', onMade() {}, onClose() {} });
  assert.doesNotMatch(plain, /data-make-template/);
  assert.match(plain, /What do you want to make\?/);

  const src = read(`${DIR}/make.tsx`);
  assert.match(src, /const \[read, setRead\] = useState<TemplateRead \| null>\(source \? \{ state: 'loading' \} : null\);/);
  // Asked of the server itself: the worker's saved copy may be from before the app was a template.
  assert.match(src, /fetch\(templateUrl\(sourceSlug\), \{ credentials: 'same-origin', cache: 'no-store' \}\)/);
  assert.match(src, /const from = templateOf\(body\);\s+setRead\(from \? \{ state: 'ready', from \} : \{ state: 'gone' \}\);/);
  assert.match(src, /\.catch\(\(\) => \{ if \(live\) setRead\(\{ state: 'gone' \}\); \}\);/);
  assert.match(src, /const templating = !!source && !!read && read\.state !== 'gone';/);
  assert.match(src, /\{templating && source \? \(\s+<TemplateForm/);
  // Gone: the ordinary screen, with one line saying why.
  assert.match(src, /\{source && read && read\.state === 'gone' \? \(\s+<p data-make-template-gone="" role="status"[^>]*>\{templateGoneLine\(source\.name\)\}<\/p>/);
  const make = loadTsx(`${DIR}/make.tsx`);
  assert.equal(make.templateUrl('community-organizer'), '/api/apps/community-organizer?manifest=summary');
  assert.equal(make.templateGoneLine('Book Club'), 'Book Club can’t be used as a starting point right now. You can still make something of your own.');
  assert.equal(make.templateGoneLine(''), 'That app can’t be used as a starting point right now. You can still make something of your own.');
  // The form kept from Create is not written over by a template's.
  assert.match(src, /if \(!fromCreate \|\| templatingRef\.current\) return;/);
});

test('"Use as template" opens the door on the template, and anything else opens the ordinary screen', async () => {
  const island = loadTsx(`${DIR}/index.tsx`);
  await withGlobals({
    window: { App: { user: { id: 3, username: 'dana' } }, addEventListener() {} },
    fetch: async () => ({ ok: true, json: async () => ({}) }),
  }, async () => {
    let state = { kind: 'none' };
    const setMode = (fn) => { state = typeof fn === 'function' ? fn(state) : fn; };
    const template = { slug: 'community-organizer', name: 'Community Organizer' };
    assert.equal(island.openCreate(setMode, false, { template }), true);
    assert.deepEqual(state, { kind: 'make', entry: 'create', template });
    // Something already up stays: a made screen, a tour.
    const made = { kind: 'made', made: { slug: 'x' }, entry: 'create' };
    state = made;
    assert.equal(island.openCreate(setMode, false, { template }), false);
    assert.equal(state, made);
  });
  const src = read(`${DIR}/index.tsx`);
  assert.match(src, /const template = opts\?\.import \? null : templateSource\(opts\?\.template\);\s+if \(template\) return openCreate\(setMode, false, \{ template \}\);/);
  assert.match(src, /key=\{mode\.template \? `template:\$\{mode\.template\.slug\}` : mode\.startImport \? 'import' : 'make'\}/);
  assert.match(src, /template=\{mode\.template \?\? null\}/);
  // App.showCreateModal hands its argument on whole; the call is the interface.
  assert.match(read('public/js/app.js'), /showCreateModal\(opts\) \{\s+const front = window\.UsernodeReact\?\.firstSession;\s+return !!\(front && typeof front\.create === 'function' && front\.create\(opts\)\);\s+\},/);
});

// ── 4. The made screen ─────────────────────────────────────────────────

test('a version made from a template is set up, then ready to use, and says where it came from', () => {
  const made = loadTsx(`${DIR}/made.tsx`);
  const MADE = {
    slug: 'riverside-run-club-1a2b3c', name: 'Riverside Run Club', emoji: null, description: null, example: null, conversationId: null,
    madeFrom: { slug: 'community-organizer', name: 'Community Organizer' }, iconUrl: '/app-icons/41',
  };
  assert.equal(made.setUpThenReady(MADE), true);
  assert.equal(made.setUpThenReady({ readyMade: true }), true);
  assert.equal(made.setUpThenReady({}), false);
  const src = read(`${DIR}/made.tsx`);
  assert.match(src, /const readyMade = setUpThenReady\(made\);/, 'every line, the setup card and the way on read it as a ready-made app');
  // So its words are a ready-made app's: set up, then ready. Never Homeroom bot building it.
  assert.equal(made.buildLine(null, 'creating', false, false, made.setUpThenReady(MADE)), 'Setting it up…');
  assert.equal(made.buildLine(null, 'running', false, false, made.setUpThenReady(MADE)), 'Ready to use.');
  assert.equal(made.waitsToRun('create', made.setUpThenReady(MADE)), true, 'the way on waits for it to run, from Create too');

  const html = renderToHtml(createElement(made.MadeScreen, { made: MADE, me: 'dana', entry: 'create', onContinue() {}, onOpenChat() {}, onClose() {} }));
  assert.ok(html.includes('>Your new community</h1>'));
  // Its card: the template's icon, its name, and "Made from …" where a description would be.
  assert.match(html, /<span class="app-icon-tile [^"]*overflow-hidden[^"]*" aria-hidden="true"><img src="\/app-icons\/41" alt="" class="h-full w-full object-cover"\/><\/span>/);
  assert.match(html, /<p class="mt-3 text-\[22px\] font-extrabold leading-tight">Riverside Run Club<\/p><p data-made-from="community-organizer" class="mt-1 text-\[15px\] text-zinc-500 dark:text-zinc-400">Made from Community Organizer<\/p>/);
  // While it is set up: the setup card, and nothing about a build.
  assert.match(html, /data-made-setup="started"/);
  assert.doesNotMatch(html, /Homeroom bot|data-first-session-sketch|data-first-session-build=""/);
  // Share invite and Invite people later stay as they are.
  assert.ok(html.includes('>Invite people to use it and help improve it together.</p>'));
  assert.ok(html.includes('>Share invite</button>'));
  assert.match(html, /<button type="button" data-first-session-continue="" disabled=""[^>]*>Invite people later<\/button>/, 'off until it runs, as a ready-made app\'s');
  // Once it runs, the card in place says so (READY IN PLACE).
  const done = renderToHtml(createElement(made.SetupProgress, { step: 4, slow: false, waitedOut: false, done: { line: made.buildLine(null, 'running', false, false, true), busy: false, finished: true } }));
  assert.ok(done.includes('>Ready to use.</p>') && done.includes('>It’s running now.</p>'));

  // The plain card on its own: an ordinary project still shows its description and its tile.
  const card = (m) => renderToHtml(createElement(made.PlainCard, { made: m, tile: 'R', emoji: null }));
  assert.match(card(MADE), /data-made-from="community-organizer"/);
  const ordinary = card({ slug: 'groceries-1', name: 'Grocery List', description: 'A grocery list' });
  assert.doesNotMatch(ordinary, /data-made-from|<img/);
  assert.ok(ordinary.includes('>A grocery list</p>') && ordinary.includes('aria-hidden="true">R</span>'));
  assert.equal(message(made.MADE_FROM, { name: 'Community Organizer' }), 'Made from Community Organizer');
});

// ── The words ──────────────────────────────────────────────────────────

test('the words: whole messages with descriptions, in the versions vocabulary', () => {
  const catalog = JSON.parse(read('frontend/locales/en/onboarding.json'));
  const mine = Object.entries(catalog).filter(([key]) => key.startsWith('firstSession.template.') || key === 'firstSession.made.madeFrom');
  assert.ok(mine.length > 50);
  for (const [key, entry] of mine) {
    assert.ok(entry.description && entry.description.length > 20, `${key} has a description`);
    assert.doesNotMatch(entry.text, /—|–/, `${key}: no dashes`);
    assert.doesNotMatch(entry.text, /\b(remix|cop(y|ies|ied)|fork)/i, `${key}: the versions words`);
    assert.doesNotMatch(entry.text, /^\s|\s$/, `${key}: no space at an edge`);
  }
  // "Template" is said only where the app says it is one; these screens say its name.
  for (const [key, entry] of mine) assert.doesNotMatch(entry.text, /template/i, key);
  // The reviewed design's headings, word for word.
  assert.equal(message('onboarding:firstSession.template.title', { name: 'Community Organizer' }), 'Make your Community Organizer');
  assert.equal(message('onboarding:firstSession.template.startsEmpty'), 'Starts with just you and no data.');
  // Nothing in the new modules writes English into code.
  for (const file of [SHEETS, LINES, FORM]) {
    const code = read(file).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    assert.doesNotMatch(code, />\s*[A-Z][a-z]+ [a-z]+[^<{]*</, `${file}: text between tags comes from the catalog`);
  }
});
