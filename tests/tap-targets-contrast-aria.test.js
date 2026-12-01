'use strict';

// QA 2026-09-24, Q19 and Q20: phone tap targets under 32px, small text under
// WCAG AA contrast, and a handful of ARIA structure faults, all found by an
// automated audit (axe plus a hit-test sweep at 390px).
//
// These are static assertions over source text, the cheap half: they pin the
// spellings that fixed each finding, so a later edit that drops one fails here
// rather than in the next sweep. The contrast half does real arithmetic on the
// token values it reads out of the sources, so a token nudged back under 4.5:1
// fails too, whatever it is nudged to.
//
// Run with: node --test tests/tap-targets-contrast-aria.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { message } = require('./lib/platform-i18n');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const CSS = read('public/css/app.css');

// ── WCAG 2 contrast, on #rrggbb ─────────────────────────────────────────

function rgb(hex) {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
function luminance(hex) {
  const [r, g, b] = rgb(hex).map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** `fg` at `alpha` over `bg`, as #rrggbb — a translucent tint's painted colour. */
function over(fg, alpha, bg) {
  const f = rgb(fg);
  const g = rgb(bg);
  return '#' + g.map((c, i) => Math.round(c * (1 - alpha) + f[i] * alpha).toString(16).padStart(2, '0')).join('');
}

/** A `{ ... }` block's body, starting at the first match of `marker`. */
function block(marker, from = 0) {
  const i = CSS.indexOf(marker, from);
  assert.ok(i >= 0, `expected ${marker} in app.css`);
  const open = CSS.indexOf('{', i);
  return CSS.slice(open, CSS.indexOf('\n}', open));
}
// A dark token may name one of THE DARK INK CEILING's --dark-* tokens, which
// app.css declares once on :root; read through to that hex.
const CEILING = CSS.slice(CSS.indexOf('THE DARK INK CEILING (Dec 2026)'));
function token(body, name) {
  const viaCeiling = body.match(new RegExp(`\\n\\s*${name}:\\s*var\\((--dark-[\\w-]+)\\)\\s*;`));
  if (viaCeiling) return token(CEILING.slice(CEILING.indexOf(':root {')), viaCeiling[1]);
  const m = body.match(new RegExp(`\\n\\s*${name}:\\s*(#[0-9a-f]{6})\\s*;`, 'i'));
  assert.ok(m, `expected ${name} as a hex colour`);
  return m[1].toLowerCase();
}

const LIGHT = block(':root {');
const DARK = block('.dark {');

// ── Q20: contrast ───────────────────────────────────────────────────────

test('Q20: the muted ink clears 4.5:1 on the raised surfaces it sits on, in both themes', () => {
  const lightMuted = token(LIGHT, '--text-muted');
  const darkMuted = token(DARK, '--text-muted');
  // Light: the theme toggle's idle segments sit on the zinc-100 track.
  assert.ok(contrast(lightMuted, '#eaeaea') >= 4.5, `${lightMuted} on #eaeaea`);
  // Dark: the Workshop tabs, the Messages filter track, the theme toggle and
  // the category cards all sit on --bg-tertiary.
  const darkRaised = token(DARK, '--bg-tertiary');
  assert.ok(contrast(darkMuted, darkRaised) >= 4.5, `${darkMuted} on ${darkRaised}`);
  // Still a secondary ink: quieter than --text-secondary in both themes.
  assert.ok(contrast(lightMuted, '#ffffff') < contrast(token(LIGHT, '--text-secondary'), '#ffffff'));
  assert.ok(contrast(darkMuted, '#0b0b0c') < contrast(token(DARK, '--text-secondary'), '#0b0b0c'));
});

test('Q20: an app tone carries the same muted ink as the theme it stands in for', () => {
  // app-tone.test.js pins the brand tokens' parity; the muted ink moved in
  // this change, so its two tone copies are pinned to the theme blocks here.
  const darkTone = block('[data-app-tone="dark"]:not(.dark) #platform-header,');
  const lightTone = block('.dark[data-app-tone="light"] #platform-header,');
  assert.equal(token(darkTone, '--text-muted'), token(DARK, '--text-muted'));
  assert.equal(token(lightTone, '--text-muted'), token(LIGHT, '--text-muted'));
});

test('Q20: the card band labels read on the accent tint', () => {
  const ink = token(LIGHT, '--accent-tint-ink');
  const accent = token(LIGHT, '--accent');
  const tint = over(accent, 0.08, '#ffffff');
  assert.ok(contrast(ink, tint) >= 4.5, `${ink} on ${tint}`);
  const darkInk = token(DARK, '--accent-tint-ink');
  assert.equal(darkInk, token(DARK, '--accent'), 'dark keeps the accent itself, which already passed');
  const band = block('\n:is(.dev-card-dense, .dev-card-topic) .gc-card-actions > .gc-vote-btn {');
  assert.match(band, /color: var\(--accent-tint-ink\);/);
  const hover = block('\n:is(.dev-card-dense, .dev-card-topic) .gc-card-actions > .gc-vote-btn:hover {');
  assert.match(hover, /color: var\(--accent-tint-ink\);/, 'and hover keeps the same ink');
});

test('Q20: the Workshop count chips clear AA', () => {
  // --state-neutral-bg over a dark category card measures #3e3f43.
  const chip = CSS.match(/\n\.dark \.dev-ws-cnt \{ color: (#[0-9a-f]{6}); \}/);
  assert.ok(chip, 'the dark chip label has its own ink');
  assert.ok(contrast(chip[1], '#3e3f43') >= 4.5, `${chip[1]} on #3e3f43`);
  // The GitHub tag that rode a request's comment bubbles went with them
  // (#4453): a GitHub reply says "on GitHub" after its time, in the row's
  // own muted ink.
});

test('Q20: the bell badge, the Discover meta line and the list subtitles use the passing shades', () => {
  const header = read('frontend/src/features/header/platform-header.tsx');
  const badge = header.match(/id="notifications-badge"[\s\S]*?className="([^"]+)"/);
  assert.ok(badge, 'the bell badge renders');
  assert.match(badge[1], /\bbg-red-600\b/, 'white 10.4px on red-500 was 3.76:1');
  assert.ok(contrast('#ffffff', '#dc2626') >= 4.5, 'red-600 carries white text');

  const discover = read('frontend/src/features/home/panels/discover.tsx');
  assert.match(discover, /className="home-discover-meta [^"]*\btext-zinc-600 dark:text-zinc-400"/,
    'the meta line takes the blurb\'s ink on the pastel tints');

  const list = read('frontend/@/components/ui/grouped-list.tsx');
  assert.match(list, /'ui-lrow-s mt-0\.5 truncate text-sm leading-\[1\.1875rem\] text-zinc-500 dark:text-zinc-400',/,
    'a list row\'s subtitle is zinc-400 in dark, not zinc-500 (3.54:1 on the page)');
});

// ── Q19: tap targets ────────────────────────────────────────────────────

test('Q19: the dense-row hit-slop helper is the kit\'s trick at 32px, on touch only', () => {
  const at = CSS.indexOf('@media (pointer: coarse) {\n  :where(.touch-target-32) { position: relative; }');
  assert.ok(at > 0, 'a coarse-pointer block defines .touch-target-32');
  const body = CSS.slice(at, CSS.indexOf('\n}\n', at));
  assert.match(body, /\.touch-target-32::after \{[\s\S]*?width: max\(100%, 32px\);[\s\S]*?height: max\(100%, 32px\);/);
});

test('Q19: each small control named by the audit wears a hit-slop', () => {
  const has = (file, re, why) => assert.match(read(file), re, why);
  const KIT = 'un-touch-target';
  has('frontend/src/features/dev-board/topic/topic-head.tsx', new RegExp(`className="voting-help-link ${KIT}"`), 'How voting works');
  has('frontend/src/features/dev-board/topic/topic-head.tsx', new RegExp(`className="voting-help-btn ${KIT}"`), 'the ? beside it');
  // "Fold the card" (the open card's fold mark) went with the unfolded board card.
  // "Show past week" went with the walk: the weeks head the since list now,
  // and Show an earlier week below them steps back a week (#3524 renamed it
  // from "Show older").
  // #4457: the reveals under a list (Earlier weeks, Show N more) sit 4px
  // under its last row, so they take the dense 32px slop rather than the
  // kit's 44px, as Your work's does.
  const weeks = 'frontend/src/features/dev-board/workshop/week-pages.tsx';
  has(weeks, /className="dev-ws-reveal touch-target-32"\s+data-ws-weeks-more=""/, 'Earlier weeks');
  has(weeks, /className="dev-ws-reveal touch-target-32" data-ws-week-group-more=""/, 'a week group\'s Show all N');
  has(weeks, new RegExp(`className="dev-ws-since-clear ${KIT}"`), 'Mark all seen');
  // New for you folded into What happened (5 Nov 2026): one Mark all seen,
  // and no Show N more of its own.
  // After-Workshop-B: the Overview's Rules wear the kit's slop.
  has('frontend/src/features/dev-board/workshop/community-card.tsx', new RegExp(`className="dev-ws-hub-open dev-ws-ov-rule-edit ${KIT}"`), 'Rules');
  has('frontend/src/features/dev-board/workshop/page-back.tsx', new RegExp(`className="dev-ws-page-back ${KIT}"`), 'the way back from a page to the hub');
  // The hub's Recently live: All in Workshop, the door beside its label
  // (the since card's Week by week was that door, #3510). The For you rows
  // are the grouped list's rows, a full row tall each.
  has('frontend/src/features/dev-board/workshop/hub-cards.tsx', new RegExp(`className="dev-ws-hub-open ${KIT}" data-ws-recent-all=""`), 'Recently live\'s All in Workshop');
  has('frontend/src/features/home/panels/discover.tsx', new RegExp(`card-add-btn absolute [^$]*${KIT} \\$\\{`), 'the Discover +');
  for (const f of ['grants-list.tsx', 'app-permissions-list.tsx', 'cli-tokens-list.tsx']) {
    has(`frontend/src/features/settings/${f}`, /bg-red-50 [^"]*touch-target-32"/, `Revoke in ${f}`);
  }
});

test('Q19: where a slop cannot hang off the control, the control or its row grows on touch', () => {
  // The card band clips at one row, so its pills cannot carry an overhang.
  const band = CSS.indexOf('@media (pointer: coarse) {\n  :is(.dev-card-dense, .dev-card-topic) .gc-card-actions { min-height: 32px; max-height: 32px; }');
  assert.ok(band > 0, 'the band is 32px on a coarse pointer');
  const bandBody = CSS.slice(band, CSS.indexOf('\n}\n', band));
  assert.match(bandBody, /\.gc-card-actions > :is\(\.gc-vote-btn, \.dev-vote-btn\),[\s\S]*?\{ height: 32px; \}/);
  assert.match(bandBody, /\.gc-card-actions > \.dev-card-menu-btn \{ width: 32px; \}/);
  // The dev chat composer's model <select> (a select draws no ::after, so it
  // grew instead) is gone with the dev chat, and the agent-session
  // composer's shown-line picker with the agent session.
  assert.doesNotMatch(CSS, /\.dc-model-select/);
});

test('Q19: chip and Save slops never cover a neighbour\'s own box', () => {
  // Chips wrap into rows a few px apart: the slop sits UNDER the chips, in
  // the isolated row's own stacking context.
  const chips = CSS.slice(CSS.indexOf('  :is(.dev-card-meta, .dev-topic-hero-chips) { isolation: isolate; }'));
  assert.ok(chips.length < CSS.length, 'the chip rows are isolated');
  assert.match(chips, /button\.attr-chip::after \{[\s\S]*?z-index: -1;[\s\S]*?height: max\(100%, 32px\);/);
  // Dedupe step 2: the Save mark that followed a vote row's No button is
  // gone with the module's own row controls; a notice's Save is the shared
  // hover bar's (message-actions/action-bar.tsx), which a phone does not
  // draw (a long press opens the sheet instead), so it has no slop to cover
  // a neighbour with.
  assert.ok(!CSS.includes('.gc-msg-save'), 'no Save mark of the module\'s own');
});

// ── Q20: ARIA structure ─────────────────────────────────────────────────

test('Q20: form controls the audit found unnamed have names', () => {
  // The country select moved to the waiting room with #5261.
  const about = read('frontend/src/features/auth/waiting-about.tsx');
  assert.match(about, /<label htmlFor="waiting-about-country"[^>]*>\s*\{t\('auth:waiting\.about\.country'\)\}/,
    'the Country label points at its select');
  assert.equal(message('auth:waiting.about.country'), 'Country');
  assert.match(about, /id="waiting-about-country"/);
  // Four text boxes that took focus announcing only "edit text". The message
  // box follows what is typed (`dir="auto"`), so an Arabic or English message
  // keeps its own direction.
  assert.match(read('frontend/src/features/messages/message-row.tsx'),
    /<textarea ref=\{editRef\} dir="auto" aria-label=\{t\('messages:row\.editLabel'\)\}/, 'the message edit box');
  assert.equal(message('messages:row.editLabel'), 'Edit message');
  assert.match(read('frontend/src/features/dev-board/card/dev-card.tsx'),
    /id=\{`dev-\$\{kind\}-title-input`\}\n\s*aria-label=\{session \? msg\('project:card\.title\.proposalInput'\) : msg\('project:card\.title\.requestInput'\)\}/,
    'the card title editor, named by kind');
  assert.deepEqual([message('project:card.title.proposalInput'), message('project:card.title.requestInput')], ['Proposal title', 'Request title']);
  const topicHead = read('frontend/src/features/dev-board/topic/topic-head.tsx');
  assert.match(topicHead, /<h4 id="dev-issue-body-heading" className="dev-topic-h">\{t\('project:topic\.request\.body\.title'\)\}<\/h4>/);
  assert.equal(message('project:topic.request.body.title'), 'About this request');
  assert.match(topicHead, /id="dev-issue-body-input"\n\s*aria-labelledby="dev-issue-body-heading"/,
    'the issue body editor is named after its heading');
  const wallet = read('frontend/src/features/header/wallet-sheet-body.tsx');
  assert.match(wallet, /placeholder=\{t\('wallet:send\.recipientPlaceholder'\)\} aria-label=\{t\('wallet:send\.recipientLabel'\)\}/);
  assert.match(wallet, /placeholder=\{t\('wallet:send\.amountPlaceholder'\)\} aria-label=\{t\('wallet:send\.amountLabel'\)\}/);
  assert.equal(message('wallet:send.recipientPlaceholder'), 'Recipient address (ut1…)');
  assert.equal(message('wallet:send.recipientLabel'), 'Recipient address');
  assert.equal(message('wallet:send.amountPlaceholder'), 'Amount');
  assert.equal(message('wallet:send.amountLabel'), 'Amount');
});

test('Q20: the setup guide\'s scrolling code blocks are focusable, named regions', () => {
  const guide = read('frontend/src/features/settings/cli-setup-guide.tsx');
  assert.match(guide, /<pre\n\s*tabIndex=\{0\}\n\s*role="region"\n\s*aria-label=\{label\}/);
  assert.match(guide, /focus-visible:ring-2/, 'with a visible focus ring');
});

test('Q20: the kit modal shell takes its name from the dialog\'s heading', () => {
  const modal = read('frontend/src/lib/static-modal.ts');
  assert.match(modal, /adoptionRef\.current = present\(root, dismissFromKit, stillOwns\);\n\s*nameKitShell\(adoptionRef\.current\);/);
  const fn = modal.slice(modal.indexOf('function nameKitShell('));
  assert.match(fn, /querySelector\('h1, h2, h3'\)/);
  assert.match(fn, /if \(heading\.id\) shell\.setAttribute\('aria-labelledby', heading\.id\);/);
  // (Create app's heading was the example here; that dialog is retired.)
  const secrets = read('frontend/src/features/dialogs/app-secrets.tsx');
  assert.match(secrets, /<h2 id="app-secrets-title"/, 'App secrets\' heading has the id the shell points at');
});

test('Q20: the app frame is titled with the app\'s name, and keeps it when kept alive', async () => {
  const storeMod = await import(
    new URL('../frontend/src/features/app-frame/app-frame-store.js', `file://${__filename}`).href
  );
  const { appFrameBridge: bridge } = await import(
    new URL('../frontend/src/features/app-frame/app-frame-bridge.js', `file://${__filename}`).href
  );
  const store = storeMod.appFrameStore;
  assert.equal(store.get().title, '', 'no frame, no name');
  // Named by the launch cover.
  bridge.mount({ slug: 'a', cover: { name: 'Alpha' } });
  assert.equal(store.get().title, 'Alpha');
  // A remount of the same app without a name keeps the one it had.
  bridge.mount({ slug: 'a', faded: false });
  assert.equal(store.get().title, 'Alpha');
  // The plain render names it explicitly.
  store.set({ navigatedAt: Date.now() });
  bridge.mount({ slug: 'b', faded: false, title: 'Beta' });
  assert.equal(store.get().title, 'Beta');
  const kept = store.get().kept.find((k) => k.slug === 'a');
  assert.ok(kept, 'the first app is kept alive behind the second');
  assert.equal(kept.title, 'Alpha', 'and its hidden frame keeps its name');
  bridge.evictAll();
  assert.equal(store.get().title, '');

  const frame = read('frontend/src/features/app-frame/app-frame.tsx');
  assert.match(frame, /title=\{look\.title \|\| undefined\}/, 'the island renders it');
  assert.match(read('public/js/app-view.js'),
    /frame\.mount\(\{ slug: appData\.slug, faded: false, title: appData\.name \|\| '' \}\)/);
});

// ── Phone audit, request 7164, page by page: five small controls ────────
// Challenges' tabs, a thread's reaction chips, the Workshop's head links and
// All items' menu button and category chip were 22 to 32px tall on a phone.
// Each keeps its drawn size and is pressed at 44px or more.

/** The phone block those five live in. */
const PHONE_TAPS = (() => {
  const i = CSS.indexOf('PHONE AUDIT (request 7164, page by page): FIVE SMALL CONTROLS PRESSED AT 44PX');
  assert.ok(i >= 0, 'expected the five controls\' block in app.css');
  const open = CSS.indexOf('@media (max-width: 767.98px) {', i);
  assert.ok(open > i, 'the block is for phone widths only');
  return CSS.slice(open, CSS.indexOf('\n}', open));
})();
const ALL_ITEMS = 'html:root #dev-workshop \\.dev-ws\\[data-ws-tab="all"\\] #dev-kanban';

test('7164: Challenges\' tabs are pressed at 44px and the track is drawn where it was', () => {
  const tab = CSS.match(/html:root #leaderboard-screen #standings-tabs\.one-seg > button \{ height: (\d+)px;/);
  assert.ok(tab, 'the tabs have one drawn height');
  const reach = PHONE_TAPS.match(/#standings-tabs\.one-seg > button::after \{ content: ""; position: absolute; inset: -(\d+)px 0; \}/);
  assert.ok(reach, 'each tab has a tap box above and below itself');
  assert.ok(Number(tab[1]) + 2 * Number(reach[1]) >= 44, 'tall enough');
  // The strip scrolls sideways, so it clips at its padding box: the reach has
  // to be padding, and the margins take back what the padding added.
  const strip = PHONE_TAPS.match(/#standings-tabs\.one-seg \{ padding-block: (\d+)px; margin-block: -(\d+)px (\d+)px; background: none; \}/);
  assert.ok(strip, 'the strip makes the room inside itself');
  assert.equal(strip[1], reach[1], 'the tab\'s box ends at the strip\'s padding edge, so nothing is clipped');
  const grown = Number(strip[1]) - 2; // the control's own padding is 2px
  assert.equal(Number(strip[2]), grown, 'pulled up by what was added above');
  assert.equal(Number(strip[3]), 12 - grown, 'and the 12px under the strip stays 12px');
  assert.match(CSS, /html:root #leaderboard-screen #standings-tabs\.one-seg \{ display: grid; width: 100%; margin-bottom: 12px; \}/);
  const track = PHONE_TAPS.match(/#standings-tabs\.one-seg::after \{ content: ""; position: absolute; z-index: -1; inset: (\d+)px 0; border-radius: 9999px; background: var\(--one-seg-track\); \}/);
  assert.ok(track, 'the track is drawn by the strip\'s ::after, under the tabs');
  assert.equal(Number(track[1]), grown, 'at the size it had');
  assert.match(PHONE_TAPS, new RegExp(`#standings-tabs\\.one-seg\\[style\\*="--one-seg-i"\\]::before \\{ top: ${strip[1]}px; bottom: ${strip[1]}px; \\}`),
    'the sliding pill keeps its 2px from the track\'s edge');
});

test('7164: a thread\'s reaction chips are pressed at 44px, and a chip never loses a tap to its neighbour', () => {
  // Dedupe step 2: the chip is the one every message row draws
  // (message-actions/reactions.tsx, the feed primitive's ReactionPill),
  // still 32px tall.
  assert.match(read('frontend/@/components/ui/feed.tsx'), /reaction: 'h-8 px-3 /, 'drawn 32px tall, as before');
  assert.match(read('frontend/src/features/messages/message-row.tsx'), /<MessageReactions className="messages-reactions"/);
  assert.match(PHONE_TAPS, /html:root \.messages-reactions button \{ position: relative; \}/);
  assert.match(PHONE_TAPS, /html:root \.messages-reactions button::after \{ content: ""; position: absolute; z-index: -1; inset-inline: 0; top: 50%; height: 44px; transform: translateY\(-50%\); \}/,
    'the box is 44px tall and sits under the chips');
  assert.match(PHONE_TAPS, /html:root \.messages-reactions \{ isolation: isolate; \}/,
    'under the chips of its own row only, never under the message');
});

test('7164: the Workshop\'s head links (Open the board) are pressed at 44px', () => {
  assert.match(CSS, /html:root #dev-workshop \.dev-ws-front-go \{[^}]*min-height: 2rem;/, 'drawn 32px tall, as before');
  assert.match(read('frontend/src/features/dev-board/workshop/front-page.tsx'),
    /className="dev-ws-front-go" data-ws-all-open=""/, 'Open the board is one of them');
  assert.match(PHONE_TAPS, /html:root #dev-workshop \.dev-ws-front-go \{ position: relative; \}/);
  assert.match(PHONE_TAPS, /html:root #dev-workshop \.dev-ws-front-go::after \{ content: ""; position: absolute; inset-inline: 0; top: 50%; height: 44px; transform: translateY\(-50%\); \}/);
});

test('7164: All items\' menu button and category chip are pressed at 44px', () => {
  const menu = CSS.match(/\.dev-ws-wrow-menu > \.gc-vote-btn\.dev-card-menu-btn \{\s*width: (\d+)px; height: (\d+)px;/);
  assert.ok(menu, 'the menu button has one drawn size');
  const reach = PHONE_TAPS.match(new RegExp(`${ALL_ITEMS} \\.dev-ws-wrow-menu > \\.dev-card-menu-btn::after \\{ content: ""; position: absolute; inset: -(\\d+)px; \\}`));
  assert.ok(reach, 'the menu button has a tap box beyond itself');
  assert.match(PHONE_TAPS, new RegExp(`${ALL_ITEMS} \\.dev-ws-wrow-menu > \\.dev-card-menu-btn \\{ position: relative; \\}`));
  assert.ok(Number(menu[1]) + 2 * Number(reach[1]) >= 44, 'wide enough');
  assert.ok(Number(menu[2]) + 2 * Number(reach[1]) >= 44, 'tall enough');
  // The chip: only the one that is pressed (a button), under its own words.
  assert.match(PHONE_TAPS, new RegExp(`${ALL_ITEMS} \\.dev-ws-wrow-status > button\\.attr-chip::after \\{ content: ""; position: absolute; z-index: -1; inset-inline: 0; top: 50%; height: 44px; transform: translateY\\(-50%\\); \\}`));
  assert.doesNotMatch(PHONE_TAPS, /span\.attr-chip|\.dev-ws-wrow-status > \.attr-chip/, 'a chip that is only a label gets no box');
  assert.match(read('frontend/src/features/dev-board/card/dev-card.tsx'),
    /if \(b\.readonly\) \{\s*return <span className=\{`attr-chip dev-badge/, 'which is a span');
});

// ── Phone audit, request 7164, points 2 and 5 ───────────────────────────
// The header's controls reach 44px through .un-touch-target; a conversation's
// discs on its title card get their own reach; and no text box named by the
// audit is under 16px on a phone, so iOS does not zoom the page on focus.

/** The phone block the audit's fixes live in, and the rule for `selector` in it. */
const PHONE_AUDIT = (() => {
  const i = CSS.indexOf("PHONE AUDIT (request 7164, points 2 and 5)");
  assert.ok(i >= 0, 'expected the phone audit block in app.css');
  const open = CSS.indexOf('@media (max-width: 767.98px) {', i);
  assert.ok(open > i, 'the block is for phone widths only');
  return CSS.slice(open, CSS.indexOf('\n}', open));
})();

test('7164: the bar\'s controls keep their 44px tap box, and neighbours do not overlap', () => {
  const kit = read('public/usernode-native/v1/native.css');
  assert.match(kit, /\.un-touch-target::after \{[^}]*width: max\(100%, 44px\);\s*height: max\(100%, 44px\);/,
    'the kit grows a small control to 44px');
  const header = read('frontend/src/features/header/platform-header.tsx');
  const drawer = read('frontend/src/features/nav-drawer/header-drawer.tsx');
  const mark = read('frontend/src/features/header/platform-mark.tsx');
  assert.match(header, /const BACK_BTN_CLASS = [^;]*un-touch-target';/, 'Back');
  assert.match(drawer, /const BACK_CLASS = [^;]*un-touch-target';/, 'a community page\'s Back');
  assert.match(header, /id="notifications-btn"[\s\S]{0,120}className="relative w-7 h-7 [^"]*un-touch-target/, 'the bell');
  assert.match(mark, /id="platform-mark-btn"[\s\S]{0,900}className="[^"]*un-touch-target/, 'the Homeroom menu');
  // The bell is 28px, so its box reaches 8px to each side: the gap to the
  // menu (which is wider than 44px and reaches nowhere) has to be more.
  const gap = CSS.match(/html:root #platform-header > \.ms-auto \{ gap: (\d+)px; \}/);
  assert.ok(gap, 'the standard look sets the bar\'s gap on a phone');
  assert.ok(Number(gap[1]) >= 8, `a ${gap[1]}px gap holds the bell's 8px of reach`);
});

test('7164: a conversation\'s discs reach 44px on a phone without touching each other', () => {
  const size = CSS.match(/html:root #messages-screen \.messages-thread-header \.messages-thread-action \{\s*width: (\d+)px;\s*height: (\d+)px;/);
  assert.ok(size, 'the title card\'s discs have one size');
  const reach = PHONE_AUDIT.match(/#messages-screen \.messages-thread-header \.messages-thread-action::after \{ content: ''; position: absolute; inset: -(\d+)px; \}/);
  assert.ok(reach, 'each disc has a tap box beyond itself');
  assert.match(PHONE_AUDIT, /#messages-screen \.messages-thread-header \.messages-thread-action \{ position: relative; \}/,
    'the box is measured from the disc, not from the card');
  assert.ok(Number(size[1]) + 2 * Number(reach[1]) >= 44, 'wide enough');
  assert.ok(Number(size[2]) + 2 * Number(reach[1]) >= 44, 'tall enough');
  const card = CSS.match(/> \.messages-thread-header \{\s*position: relative;\s*inset: auto;\s*z-index: auto;\s*justify-content: flex-start;\s*gap: (\d+)px;/);
  assert.ok(card, 'the title card sets the gap between its parts');
  assert.ok(2 * Number(reach[1]) <= Number(card[1]), 'two neighbours\' boxes do not overlap');
});

test('7164: the text boxes the audit named are 16px on a phone', () => {
  const rule = PHONE_AUDIT.match(/([^{}]*)\{ font-size: max\(1rem, 16px\); \}/);
  assert.ok(rule, 'one rule sets the size: rem so Text size scales it, never under 16px');
  const selectors = rule[1];
  for (const box of [
    '#notifications-search-input',
    '#settings-screen :is(input:not(',
    ':is(#profile-root, #settings-root) .profile-details-card .profile-details-input',
    '#dev-kanban-search',
  ]) assert.ok(selectors.includes(`html:root ${box}`), `${box} is in the rule`);
  assert.match(selectors, /#settings-screen :is\(input:not\(\[type="checkbox"\], \[type="radio"\][^)]*\), textarea\)/,
    'Settings: every field you type in, and no tick box');
  assert.doesNotMatch(selectors, /admin/, 'the admin console keeps its own density');
  // The ones One look already made 16px stay so under 768px.
  assert.match(CSS, /html:root :is\(#home-search-input, #communities-search-input\) \{[^}]*font-size: 16px;/);
  assert.match(CSS, /html:root #messages-screen \.messages-search-input \{[^}]*font-size: 16px;/);
  // The zoom lock is a separate decision: this change leaves the viewport alone.
  assert.match(read('frontend/src/head.html'), /<meta name="viewport"[^>]*user-scalable=no/);
});
