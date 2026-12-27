// The three screens that were still showing the WORD "Loading…".
//
// ── What they showed, and why it is worse than nothing ────────────────
//
// A spinner or a line of grey text says "busy, somewhere". A skeleton says
// WHERE the content is going and roughly how much of it there is, which is
// the part that stops a half-drawn screen reading as a finished one — the
// argument card/skeleton.tsx made for the Dev board and that these three had
// never had applied to them:
//
//   Messages     a spinner beside "Loading conversations…", centred in an
//                otherwise empty list pane.
//   Leaderboard  "Loading…" on the standings — the pane the bare
//                `#leaderboard` address landed on until #2374, so the
//                screen's first impression — and again on the Kudos lists.
//   Profile      "Loading profile…" on an otherwise blank screen. The worst
//                of the three: unlike a list there is no chrome around it to
//                say what is coming.
//
// #2440 adds the fourth, and it is the Leaderboard screen's THIRD pane: the
// Challenges tab, which #2374 made that screen's default section, so its
// three lines ("Loading challenges…", "Loading participants…", "Loading…")
// were what the screen opened on while the two tabs beside it had already
// been fixed. Its section is at the foot of this file.
//
// ── The shared part is the GREYS, not the row ─────────────────────────
//
// @/components/ui/skeleton.tsx is the greys and a wrapper. The row shapes
// stay local, because a 66px conversation row, a bordered leaderboard row, a
// standings table and a profile identity card have nothing in common except
// the colour — and each borrows the REAL class of the thing it stands in for,
// so a placeholder cannot drift from its row when that row changes.
//
// Run with: node --test tests/screen-skeletons.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { message } = require('./lib/platform-i18n');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const PRIMITIVE = read('frontend/@/components/ui/skeleton.tsx');
const MESSAGES = read('frontend/src/features/messages/index.tsx');
const KUDOS = read('frontend/src/features/leaderboard/kudos-pane.tsx');
const STANDINGS = read('frontend/src/features/leaderboard/topochain-standings.tsx');
const PROFILE = read('frontend/src/features/profile/profile-view.tsx');
const CHALLENGES_PATH = 'frontend/src/features/leaderboard/challenges-pane.tsx';
const CHALLENGES = read(CHALLENGES_PATH);
const CHALLENGE_CARD = read('frontend/src/features/leaderboard/challenge-card.tsx');

/** Source with comments stripped — prose names the strings these ban. */
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

// ── The primitive ──────────────────────────────────────────────────────

test('the primitive is a shell component, in the shell palette', () => {
  // It lives in @/components/ui/, which is the platform surface — so it is
  // zinc, and tests/admin-ui-registry.test.js's palette rule covers it for
  // free. Named here because the alternative (a fourth bespoke skeleton) is
  // what this file exists to prevent.
  assert.match(PRIMITIVE, /from 'class-variance-authority'/,
    'variants are a cva table, like every other primitive here');
  assert.ok(!/\bgray-|\bindigo-/.test(PRIMITIVE),
    'no stock hues: zinc and violet are overridden in tailwind.config.js, so '
    + 'a gray-* here renders an untuned shade beside the platform’s');
  // Complete literals: Tailwind's extractor is a regex over source text.
  // Comment-stripped, because the note above the cva table explains the rule
  // by writing out the very shape it bans.
  assert.ok(!/bg-zinc-\$\{|\bh-\$\{|\bw-\$\{/.test(code(PRIMITIVE)),
    'no computed class names — a computed class is one that never compiles');
});

test('the mark of a page still loading and the label belong to the GROUP, not to each bar', () => {
  const group = PRIMITIVE.slice(PRIMITIVE.indexOf('export function SkeletonGroup'));
  assert.match(group, /cn\(className, 'loading-shape'\)/, 'the group carries the mark');
  assert.match(group, /role="status"/, 'and one live-region label');
  assert.match(group, /aria-hidden="true"/,
    'over geometry that is hidden from assistive tech — a reader should hear '
    + 'the label once, not a description of the rectangles');
  assert.doesNotMatch(code(PRIMITIVE), /animate-(?!none)/, 'and nothing here moves');
});

// ── A placeholder stands still ─────────────────────────────────────────
//
// What stands for content still loading does not move, on any screen (evan,
// 27 Dec 2026). A pulse is drawn again with every frame while the page is
// working to draw what it is waiting for. Motion is for something that is
// running, and those are named below, each with what it says.

/** Every use of the pulse that is not a placeholder: file, how many, what it says is running. */
const RUNNING = {
  'frontend/@/components/ui/chat.tsx': [3, 'Homeroom bot\'s three dots: it is working on a reply'],
  'frontend/src/features/comment-pin/comment-pin.tsx': [2, '"Writing a title…": a title is being written; "Taking a screenshot…": the picture\'s place while it is taken'],
  'frontend/src/features/first-session/index.tsx': [2, 'the ring of the tour, round what to press next'],
  'frontend/src/features/header/node-pill-row.tsx': [1, 'the node\'s dot while it connects'],
  'frontend/src/features/messages/bot-track.tsx': [1, 'the step of a change being worked on now'],
};
/** Placeholders that may still pulse until their own change is in. Remove the line with that change. */
const NOT_YET = new Set(['frontend/src/features/dev-board/workshop/topic-figures.tsx']);

test('no loading placeholder moves: what pulses says that something is running, and is on this list', () => {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(__dirname, '..', dir), { withFileTypes: true })) {
      const at = `${dir}/${entry.name}`;
      if (entry.isDirectory()) { if (!/^(node_modules|dist)$/.test(entry.name)) walk(at); } else if (/\.(tsx?|jsx?|html)$/.test(entry.name)) files.push(at);
    }
  };
  ['frontend/src', 'frontend/@', 'public/js'].forEach(walk);
  const pulses = {};
  for (const file of files) {
    const n = (code(read(file)).match(/animate-(?:pulse|\[pulse)/g) || []).length;
    if (n && !NOT_YET.has(file)) pulses[file] = n;
  }
  assert.deepEqual(pulses, Object.fromEntries(Object.entries(RUNNING).map(([file, [n]]) => [file, n])),
    'a placeholder for content still loading stands still: draw it with SkeletonGroup, or give it `loading-shape` '
    + '(frontend/@/components/ui/skeleton.tsx). Only something that says work is running may pulse: add it to RUNNING, with what it says');

  // The stylesheet's own: an animation that never ends is no placeholder's.
  const css = read('public/css/app.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const endless = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => /animation(?:-iteration-count)?:[^;]*\binfinite\b/.test(body)).map(([, selector]) => selector.trim());
  assert.ok(endless.length > 10, 'the rules are read');
  for (const selector of endless) {
    assert.doesNotMatch(selector, /skel|loading|placeholder|page-ph|needs-wait|:empty/, `${selector}: a placeholder stands still`);
  }
  assert.doesNotMatch(css, /\.loading-shape(?![^{,]*::before)[^{]*\{/, 'the mark itself draws nothing');
});

// ── Each screen borrows the real thing's geometry ──────────────────────

test('every one of the three uses the primitive, and none still says "Loading…"', () => {
  for (const [name, src] of [['messages', MESSAGES], ['kudos', KUDOS],
    ['standings', STANDINGS], ['profile', PROFILE], ['challenges', CHALLENGES]]) {
    assert.match(src, /from '@\/components\/ui\/skeleton'/,
      `${name} imports the shared primitive rather than rolling its own greys`);
    assert.match(src, /<SkeletonGroup/, `${name} renders one`);
  }
  // The literal placeholder text is gone from the LOADING branches. Checked on
  // code, since each file's comment records the string it replaced.
  assert.ok(!/Loading conversations…/.test(code(MESSAGES)),
    'messages no longer renders the words');
  assert.ok(!/>Loading…</.test(code(KUDOS).replace(/'Loading…' : 'Load more'/, '')),
    'the kudos LIST no longer renders the words — the Load-more BUTTON still '
    + 'may, and should: a button that is working is not a skeleton');
  assert.ok(!/Loading profile…/.test(code(PROFILE)), 'profile no longer renders them');
});

test('the placeholders borrow the REAL row classes, so they cannot drift', () => {
  // THE POINT OF THE WHOLE FILE. A hand-rolled imitation of a row is a second
  // definition of that row's geometry, and it goes wrong silently the first
  // time the real one moves. Each of these names the same class the loaded
  // row is drawn with.
  assert.match(MESSAGES, /<GroupedList className="mx-0">\s*\{Array\.from\(\{ length: 6 \}, \(_, i\) => \(\s*<ListRow\s+key=\{i\}/,
    'messages: the shared row in the shared card, the same ListRow the loaded '
    + 'rows are, which owns the padding, the gap and the inset separator');
  assert.match(KUDOS, /<div key=\{i\} className=\{ROW\}>/,
    'kudos: ROW, the constant all four of that pane’s lists draw with');
  assert.match(STANDINGS, /className=\{`overflow-hidden \$\{CARD\}`\}/,
    'standings: CARD, the white card the table itself sits on (#4869)');
  assert.match(STANDINGS, /className=\{`\$\{RULE\} px-4 py-3 flex items-center gap-3`\}/,
    'and RULE, the hairline between the real rows');
  assert.match(PROFILE, /\$\{PLANE_CARD\} p-4 mb-3/,
    'profile: the identity card’s face, verbatim (the plane colour, like Discover)');
  assert.match(PROFILE, /\$\{PLANE_CARD\} px-2 py-3/,
    'and the stat cards’ face');
});

test('each stands in for what that screen actually renders', () => {
  // Not "some grey rectangles" — the shapes a viewer is about to see.
  assert.match(MESSAGES, /shape="block" className="w-11 h-11 shrink-0 rounded-full"/,
    'messages: the lg UserAvatar’s 44px box — a person’s round picture '
    + '(PersonAvatar), as a direct conversation’s row draws it');
  assert.match(MESSAGES, /trailing=\{<Skeleton shape="muted" className="w-8 self-start" \/>\}/,
    'and the timestamp, on the trailing edge where the real row’s <time> is');
  assert.match(KUDOS, /shape="circle" className="w-9 h-9"/, 'kudos: the 36px avatar');
  assert.match(KUDOS, /shape="block" className="w-12 h-6 rounded-full"/,
    'and the kudos pill — a row whose right edge is empty and then suddenly '
    + 'is not is the jump this avoids');
  // Your profile is drawn by its own parts while it loads, with your picture,
  // name and bio already in them (tests/me-page.test.js). Another person's is
  // one card, in that card's boxes.
  const card = read('frontend/src/features/profile/public-profile-card.tsx');
  const person = card.slice(card.indexOf('export function PublicProfilePlaceholder('), card.indexOf('export function PublicProfileCard('));
  assert.match(person, /shape="circle" className="h-20 w-20"/, 'profile: the card’s 80px picture');
  assert.match(person, /className="profile-banner-band /, 'under the band');
  assert.match(PROFILE, /<PublicProfilePlaceholder other=\{view\.other\} \/>/);
  assert.doesNotMatch(PROFILE, /<Skeleton /, 'and no second drawing of your own page');
});

// ── The fourth: the Challenges pane (#2440) ────────────────────────────
//
// The Leaderboard screen's three tabs are one strip (features/leaderboard/
// index.tsx), and after the two above were fixed the Challenges tab was still
// the odd one out — on the tab that #2374 made the screen's DEFAULT section,
// so its grey lines ("Loading challenges…" and the detail page's "Loading
// participants…" and "Loading…") were the screen's first impression rather
// than an inner state. The participant list and the profile overlay retired
// with the Semi design (2026-10-16), so the grid's is the one loading branch
// left, and the test below holds that no other came back as a line of text.

/** The source between two markers, asserted to exist. */
function slot(src, from, to) {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a + 1);
  assert.ok(a !== -1 && b > a, `source slot ${from} … ${to} located`);
  return src.slice(a, b);
}

/** The pane, rendered over one store value. */
function paneHtml(state) {
  const api = loadTsx('tests/fixtures/challenges-pane-api.ts');
  api.topochainChallengesStore.set({ mounted: true, grid: null, detail: null, ...state });
  return renderToHtml(createElement(api.ChallengesPane));
}

/**
 * The rendered markup with the group's sr-only label removed.
 *
 * That label SHOULD say "Loading …" — it is the one thing a screen reader is
 * meant to hear. What must be gone is the VISIBLE line, and stripping the
 * label is what lets a plain `Loading` assertion mean exactly that.
 */
const visible = (html) => html.replace(/<div class="sr-only" role="status">[^<]*<\/div>/g, '');

test('challenges: the grid stands in for the CARDS, at the card’s own face', () => {
  const src = slot(CHALLENGES, 'function GridSkeleton(', 'function Grid({');
  assert.match(src, /<SkeletonGroup label=\{t\('leaderboard:challenges\.loading'\)\}>/, 'one group, one label');
  assert.equal(message('leaderboard:challenges.loading'), 'Loading challenges');
  assert.match(src, /<div className=\{GRID\}>/,
    'the pane’s own grid constant, so the placeholders stand in the columns the cards will');
  assert.match(src, /className=\{CHALLENGE_CARD_FACE\}/,
    'and the SHARED card’s face, exported from ./challenge-card.tsx rather than '
    + 'copied — a second copy goes wrong silently the first time the card moves');
  assert.match(CHALLENGE_CARD, /export const CHALLENGE_CARD_FACE = /, 'which that file exports');
  assert.match(CHALLENGE_CARD, /const CARD = CHALLENGE_CARD_FACE\n?\s*\+ ' cursor-pointer/,
    'and the real card is that face plus the affordances, so neither can drift');
  // The card's three parts, at their real sizes.
  assert.match(src, /shape="block" className="h-20 w-20 rounded-2xl"/,
    'the 5rem artwork tile — IconTile’s `xl`');
  assert.match(src, /shape="block" className="h-9 w-full rounded-\[0\.6875rem\]"/,
    'and the rail at the card’s 36px height and 11px corners (RAIL_SIZE.md)');
  assert.match(src, /<Skeleton shape="muted" className="h-\[5px\] w-full rounded-full" \/>/,
    'the summary’s line and bar lead, as they do in the loaded grid: without them the '
    + 'whole grid jumps up by that block’s height when the payload lands');
  assert.match(src, /<div className="flex min-w-0 items-center justify-between gap-2">/,
    'the title stands with its points at the right of the same line, as on the card');

  const html = visible(paneHtml({ grid: { kind: 'loading' } }));
  assert.doesNotMatch(html, /Loading/, 'and no visible line of text is left');
  assert.match(html, /loading-shape/, 'the placeholders are drawn instead');
});

test('challenges: the grid is the one loading branch, and it hands off to the skeleton', () => {
  // The branch itself, so a component that exists but is never returned
  // cannot pass the test above.
  const body = slot(CHALLENGES, 'function Grid({', 'function Cta(');
  assert.ok(body.includes("if (view.kind === 'loading') return <GridSkeleton />;"),
    'the grid: its loading branch returns the skeleton');
  for (const gone of ['EntriesSkeleton', 'ProfileSkeleton', 'loadingParticipants', 'profile.loading']) {
    assert.ok(!CHALLENGES.includes(gone), `${gone} is gone with the participants and the profile overlay`);
  }
  // The strings this replaced, gone from the code. Comment-stripped, because
  // the component's note records the line it stands in for.
  for (const gone of ['Loading challenges…', 'Loading participants…']) {
    assert.ok(!code(CHALLENGES).includes(gone), `"${gone}" is no longer rendered`);
  }
  assert.ok(!/>Loading…</.test(code(CHALLENGES)), 'nor a bare "Loading…"');
  // Two since #3650: the grid's, and the challenge page's "Your invites"
  // list, which holds three row placeholders while its own read is in flight.
  assert.equal((CHALLENGES.match(/<SkeletonGroup/g) || []).length, 2,
    'the pane’s skeleton groups: the grid’s and the invite list’s');
});

test('a skeleton is never a tap target', () => {
  // The launcher's placeholder learned this the hard way (see
  // features/apps/tile-skeleton.tsx): anything answering the queries a real
  // row answers is a row that can be clicked, dragged or opened, with nothing
  // behind it. These are plain divs — no href, no onClick, no data-* the
  // controllers select on.
  for (const [name, src] of [['messages', MESSAGES], ['kudos', KUDOS],
    ['standings', STANDINGS], ['profile', PROFILE], ['challenges', CHALLENGES]]) {
    // EVERY group in the file, not the first: a file with several would
    // otherwise be checked by its first alone.
    let at = src.indexOf('<SkeletonGroup');
    assert.ok(at !== -1, `${name}: has a skeleton at all`);
    for (let n = 0; at !== -1; n += 1, at = src.indexOf('<SkeletonGroup', at + 1)) {
      const body = src.slice(at, src.indexOf('</SkeletonGroup>', at));
      assert.ok(!/onClick|href=|data-lb-|data-slug|tc-se-card|tc-se-entry/.test(body),
        `${name}: placeholder group ${n} is inert`);
    }
  }
});
