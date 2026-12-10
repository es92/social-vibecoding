// Short and odd-shaped screens (overnight UI audit, 1 to 2 November 2026,
// batch 4). Each test names the finding it pins; the layout itself is
// checked on every shape by `npm run audit:layout` (scripts/layout-audit),
// whose made-up world now carries a request page and an install strip.
//
// Run with: node --test tests/short-screens.test.js

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const APP_CSS = read('public/css/app.css');

// The declarations of the first rule whose selector is exactly `selector`.
function rule(selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = APP_CSS.match(new RegExp(`(?:^|\\n)\\s*${esc}\\s*\\{([^}]*)\\}`));
  assert.ok(m, `no rule for ${selector}`);
  return m[1];
}

test('L01: the strips above the header are reserved on every screen, not only a paged one', () => {
  // Communities, Messages, the bot and a request are the fixed shell: the
  // token was 0 there, so the rail started a strip's height too high and its
  // Home row was printed over the page's title.
  assert.match(rule('body.has-install-strip'), /--browser-banner-h: var\(--install-strip-h\);/);
  assert.match(rule('body.is-offline'), /--browser-banner-h: var\(--offline-strip-h\);/);
  assert.match(rule('body.is-offline.has-install-strip'), /--browser-banner-h: calc\(var\(--offline-strip-h\) \+ var\(--install-strip-h\)\);/);
  // Declared before the paged rules, which say the same and outrank it.
  assert.ok(APP_CSS.indexOf('body.has-install-strip { --browser-banner-h') < APP_CSS.indexOf('html[data-browser-scroller] body.has-install-strip {'));
  // The rail reads it, as it always did.
  assert.match(APP_CSS, /\.platform-tabs \{[\s\S]{0,400}top: calc\(var\(--browser-banner-h, 0px\) \+ var\(--platform-header-h\)/);
});

test('the layout audit\'s world has a request page and a phone browser\'s install strip', async () => {
  const { answer, SCREENS } = await import(path.join(ROOT, 'scripts/layout-audit/fixtures.mjs'));
  const { PROFILES } = await import(path.join(ROOT, 'scripts/layout-audit/profiles.mjs'));
  const get = (p) => answer('GET', new URL(`https://homeroom.test${p}`));
  assert.equal(get('/api/public/mobile-app').status, 200);
  assert.equal(get('/api/apps/audit-garden/github-issues/21').json.issue.number, 21);
  const request = SCREENS.find((s) => s.id === 'request');
  assert.ok(request && request.composer, 'the keyboard pass types a reply on it');
  const android = PROFILES.find((p) => p.id === 'android-chrome');
  assert.deepEqual([android.width, android.height, android.native, android.keyboard > 0], [360, 560, false, true]);
});

test('B13: the bot list\'s heading keeps its line where the list is narrow', () => {
  // 10 Dec 2026 (one Workshop shell): the heading is the Workshop's title
  // line, its name the project picker; the name shortens and the tile keeps
  // its place, and under 768px the line steps aside for the switch's pill,
  // as on a project's Workshop.
  const lists = read('frontend/src/features/ai/lists.tsx');
  assert.doesNotMatch(lists, /data-ai-hero=""/, 'the old hero is gone');
  assert.match(lists, /hero=\{<AllProjectsHero face=\{face\} \/>\}/);
  const head = read('frontend/src/features/ai/all-projects-head.tsx');
  assert.match(head, /<span className="min-w-0 truncate">\{face\.words\}<\/span>/, 'the name is what shortens');
  assert.match(head, /<span className="dev-ws-switch-name min-w-0 truncate">\{face\.words\}<\/span>/, 'and so does the pill\'s');
});

test('L06: the bot\'s Needs you card shows its rows\' shape until the lists are read', () => {
  const src = read('frontend/src/features/ai/lists.tsx');
  // A project picked from a link that has nothing of yours says so (the
  // filter in the address, 5 Nov 2026); with no project picked it is the
  // band's own line (24 Nov 2026: Nothing needs you, and what is in progress).
  assert.match(src, /<p className="[^"]*" data-ai-empty="project">\n\s+\{t\('messages:ai\.filter\.emptyProject', \{ project: onlyApp\.name \|\| onlyApp\.slug \}\)\}/);
  assert.match(src, /id=\{progressCount \? 'messages:ai\.band\.clear' : 'messages:ai\.band\.clearAlone'\}/);
  assert.match(src, /failed \? null : <LoadingLines label=\{t\('messages:ai\.work\.loading'\)\} data-ai-loading="" \/>/);
  assert.match(src, /<SkeletonGroup label=\{label\} className="flex flex-col gap-8 px-3 py-4" \{\.\.\.props\}>\n\s+<Skeleton className="w-1\/2" \/>\n\s+<Skeleton className="w-2\/5" \/>\n\s+<\/SkeletonGroup>/, 'two bars and no more');
  const catalog = JSON.parse(read('frontend/locales/en/messages.json'));
  assert.equal(catalog['ai.work.loading'].text, 'Loading what needs you');
});

test('the layout audit has the Android app\'s shape, with its navigation bar', async () => {
  const { PROFILES } = await import(path.join(ROOT, 'scripts/layout-audit/profiles.mjs'));
  const android = PROFILES.find((p) => p.id === 'android-small');
  assert.deepEqual([android.width, android.height, android.native, android.platform, android.insets.bottom], [360, 640, true, 'android', 48]);
  assert.ok(android.system.some((z) => z.name === 'navigation bar' && z.severity === 'error'));
  assert.match(read('scripts/layout-audit/run.mjs'), /un-platform=\$\{profile\.platform \|\| 'ios'\}/);
});

test('M01: on a narrow phone the lit Messages pill clears its neighbours, four seats since 1 Dec 2026', () => {
  // Home's and You's short words give Communities' and Messages' seats room.
  // Four seats: the Homeroom bot tab left the bar (its page is under
  // Communities); the Communities tab is second, next to Home.
  assert.match(APP_CSS, /@media \(max-width: 767\.98px\) \{[\s\S]{0,600}#platform-tabs \{ grid-template-columns: 1fr 1\.3fr 1\.15fr 1fr; \}/);
  assert.match(APP_CSS, /@media \(max-width: 374\.98px\) \{[\s\S]{0,300}#platform-tabs \{ grid-template-columns: 1fr 1\.25fr 1\.15fr 1fr; \}/);
  // Communities' seat is the widest, then Messages', then Home's and You's.
  const seats = /#platform-tabs \{ grid-template-columns: ([^;]+); \}/.exec(APP_CSS)[1].split(' ').map(parseFloat);
  assert.equal(seats.length, 4);
  assert.ok(seats[1] > seats[2] && seats[2] > seats[0] && seats[0] === seats[3],
    'Communities, then Messages, then Home and You');
});

test('U03: the header\'s title is on the left from 640px, as on phones and the iPad', () => {
  // Between 640 and 768 the hook centred; the Duo upright (669px) had Home and
  // the bot centred and Messages (the drawer's absolutely-laid title,
  // measured 0px wide) cut to nothing.
  assert.match(APP_CSS, /@media \(min-width: 640px\) \{\n  #header-title\.is-centered \{\n    position: static;\n    transform: none;\n    flex: 1 1 auto;\n    text-align: start;/);
  assert.doesNotMatch(APP_CSS, /@media \(min-width: 768px\) \{\n  #header-title\.is-centered \{/);
  assert.match(read('frontend/src/features/header/use-header-layout.ts'), /const CENTER_MIN_WIDTH_PX = 640;/, 'the hook never centres below it');
});

test('U02: the Duo strip\'s ✕ is pressed as 44px, and no word is drawn to overflow a pill', () => {
  // A 20px badge on the disc's corner, pressed as 44px (phone review #136).
  assert.match(APP_CSS, /html\[data-side-strip\] \.platform-side-app-x::after \{\n    content: "";\n    position: absolute;\n    inset: -12px;\n  \}/);
  assert.match(APP_CSS, /html\[data-side-strip\] \.platform-side-app-x \{[^}]*top: 0;\n    right: 0;[^}]*width: 20px;\n    height: 20px;[^}]*background: var\(--text-muted\);/, 'drawn as a 20px badge inside the disc\'s corner: 20 + 12 + 12');
  // The strip's tabs are icons only now (18 Nov 2026): the label that ran
  // past its pill is clipped to nothing, so it has no size of its own.
  assert.doesNotMatch(APP_CSS, /html\[data-side-strip\] #platform-tab-workshop \.platform-tab-label \{/);
  assert.match(APP_CSS, /html\[data-side-strip\] :is\(\.platform-tab, \.platform-side-app\) \.platform-tab-label \{[^}]*clip-path: inset\(50%\);/);
});

test('U04: the standard look\'s Duo strip reads the page\'s ink, not the blue bar\'s white', () => {
  // The capsule is the page's own plane, so the white ink chosen for the
  // phone's blue bar nearly disappeared on it in light mode. The strip inherits
  // the page's ink and keeps the standard look's sun pill for the lit place.
  const rule = /html:root\[data-side-strip\] #platform-tabs \{\n    --text-primary: inherit;\n    --text-secondary: inherit;\n    --text-muted: inherit;\n    --text-faint: inherit;\n    --lit-tint: var\(--wip-nav-on-bg\);\n    --lit-ink: var\(--wip-nav-on-ink\);\n  \}/;
  assert.match(APP_CSS, rule);
  // The unlit tab reads the page's own ink; the lit pill is left to the
  // standard look's own sun rule.
  assert.match(APP_CSS, /html:root\[data-side-strip\] \.platform-tab:not\(\[aria-current="page"\]\) \{\n    color: var\(--text-muted\);\n  \}/);
  // It is the Duo strip's rule, inside that block's phone media query.
  const at = APP_CSS.search(rule);
  const media = APP_CSS.lastIndexOf('@media (max-width: 767px) {', at);
  assert.ok(media !== -1 && media < at, 'inside the Duo strip phone media query');
  assert.doesNotMatch(APP_CSS.slice(media, at), /\n@media /, 'not a media query of its own');
});
