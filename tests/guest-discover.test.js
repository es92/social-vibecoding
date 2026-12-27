'use strict';
// The guest Discover and a public project's guest page (frontend/src/features/
// guest): what a visitor with no account sees on the landing
// (frontend/src/features/auth/landing.tsx).
//
//   - the pure sorting, filtering and featuring Discover does (guest-data.ts);
//   - the signed-out Home rendered (version H, 8 Dec 2026; guest-home.tsx):
//     the menu, the hero, Open apps (the signed-in Home's, one link per
//     project to its own page, no card locked and no button on a card), How
//     it works and the footer; the bar's search; a pinned tile's picture
//     growing into the page as it opens (card-morph.ts);
//   - the project page rendered: Try it or Sign in to use it, Join, counts
//     and never a name;
//   - the hero over Open apps, which keeps the landing's declared checks;
//   - the bar's one quiet Sign in, and the sheets titled for what a visitor
//     tried to do.
//
// Run with: node --test tests/guest-discover.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderComponent } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const DATA = 'frontend/src/features/guest/guest-data.ts';
const DISCOVER = 'frontend/src/features/guest/guest-discover.tsx';
const PROJECT = 'frontend/src/features/guest/guest-project.tsx';
const STORY = 'frontend/src/features/auth/story.tsx';
const LANDING = 'frontend/src/features/auth/landing.tsx';
const GUEST_CONTRIB = 'frontend/src/features/guest/guest-contributors.tsx';
const JOIN = 'frontend/src/features/home/communities-to-join.tsx';
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const text = (html) => html.replace(/<[^>]+>/g, '\n').split('\n').map((t) => t.trim()).filter(Boolean)
  .map((t) => t.replace(/&#x27;/g, "'").replace(/&amp;/g, '&'));

const TWO_DAYS_AGO = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
const APPS = [
  {
    slug: 'game-corner', name: 'Game Corner', description: 'Classic games, fresh every day.', category: 'games',
    featured: true, featured_order: 2, active_users: 43, open_votes: 7, created_at: '2026-06-19T00:00:00.000Z',
    member_count: 87, merged_count: 40, latest_change: 'Weekly leaderboard',
    contributors: [{}, {}, {}], guest_ready: true, requires_login: true, url: 'https://game-corner.example',
  },
  {
    slug: 'todo-list', name: 'Todo List', description: 'A shared todo app.', category: 'tools',
    featured: true, featured_order: 1, active_users: 12, open_votes: 0, created_at: '2026-06-10T00:00:00.000Z',
    member_count: 1, merged_count: 3, latest_change: null, last_merged_at: TWO_DAYS_AGO,
    contributors: [{}], guest_ready: false, requires_login: true, url: 'https://todo-list.example',
  },
  {
    slug: 'fresh-one', name: 'Fresh', description: null, category: null,
    featured: false, featured_order: null, active_users: 1, open_votes: 2, created_at: TWO_DAYS_AGO,
    member_count: 0, merged_count: 1, latest_change: 'Add a dark theme',
    contributors: [{}, {}, {}, {}, {}], guest_ready: true, requires_login: false, url: 'https://fresh-one.example',
  },
];

// ─── guest-data.ts ────────────────────────────────────────────────

// HOW THIS APP WORKS says what is true of the project it is on (15 Dec
// 2026). The mockup's three pairs were the same everywhere, and two were
// wrong on some projects: "Anyone can change it" where only people let in
// take part, and "Votes make it live" where one person's yes does.
test('How this app works follows the project: who may take part, and its approval rule', () => {
  const { howPoints } = loadTsx(DATA);
  const words = (app) => {
    const how = howPoints(app);
    return ['run', 'change', 'votes'].map((k) => [message(how[k].title), message(how[k].sub)]);
  };
  const RUN = ['Run by its collaborators', 'No company decides'];
  const OPEN = ['Anyone can change it', 'Describe it, Homeroom builds it'];
  const INVITED = ['Its collaborators change it', 'They describe it, Homeroom builds it'];
  // Who runs it is the same everywhere; who can change it is anybody on a
  // project open to join, and its collaborators on any other.
  assert.deepEqual(words({ collab_visibility: 'public', approval_rule: 'group_vote' }).slice(0, 2), [RUN, OPEN]);
  assert.deepEqual(words({ collab_visibility: 'private', approval_rule: 'group_vote' }).slice(0, 2), [RUN, INVITED]);
  assert.deepEqual(words({ collab_visibility: 'members', approval_rule: 'group_vote' })[1], INVITED,
    'any value but public is people let in, as the server reads the column');
  assert.deepEqual(words({ approval_rule: 'group_vote' })[1], OPEN, 'not told: the line the page always had');
  // What makes a change live, by the rule. Nobody is named: the creator is "its creator".
  for (const [rule, title, sub] of [
    ['you_or_the_group', 'Its creator or the group says yes', 'Their yes ships it, or most of the group’s'],
    ['two_yeses', 'Two yeses make it live', 'Any two collaborators say yes'],
    ['open_floor', 'One yes makes it live', 'Any collaborator can approve a change'],
    ['group_vote', 'Votes make it live', 'Most active collaborators say yes'],
    ['custom', 'Its approvers make it live', 'The project sets who says yes'],
  ]) {
    assert.deepEqual(words({ collab_visibility: 'public', approval_rule: rule })[2], [title, sub], rule);
  }
  // A rule the page was not told, or does not know, reads as the line true of every rule.
  const ANY = ['Votes make it live', 'Enough yes votes and it ships'];
  assert.deepEqual(words({ collab_visibility: 'public' })[2], ANY);
  assert.deepEqual(words({ collab_visibility: 'public', approval_rule: null })[2], ANY);
  assert.deepEqual(words({ collab_visibility: 'public', approval_rule: 'toString' })[2], ANY);
  // The page reads the overview's card where it has come, else the directory's.
  assert.match(read(PROJECT), /const how = howPoints\(overview\?\.app \?\? app\);/);
  // Its three rows are those points; a template's page says its own three
  // in their place (tests/template-page.test.js).
  assert.match(read(PROJECT), /\{ key: 'run', Icon: UserGroupIcon, title: t\(how\.run\.title\), sub: t\(how\.run\.sub\) \},/);
  assert.match(read(PROJECT), /\{howRows\.map\(\(\{ key, Icon, title, sub \}\) => \(/);
});

test('the sorts: most active, newest, most built, most members, alphabetical, ties in the directory\'s order', () => {
  const { sortApps } = loadTsx(DATA);
  const slugs = (sort) => sortApps(APPS, sort).map((a) => a.slug);
  assert.deepEqual(slugs('trending'), ['game-corner', 'todo-list', 'fresh-one']);
  assert.deepEqual(slugs('new'), ['fresh-one', 'game-corner', 'todo-list']);
  assert.deepEqual(slugs('built'), ['fresh-one', 'game-corner', 'todo-list']);
  assert.deepEqual(slugs('popular'), ['game-corner', 'todo-list', 'fresh-one'], 'the most members first');
  assert.deepEqual(slugs('name'), ['fresh-one', 'game-corner', 'todo-list'], 'A to Z by name');
  // Case and accents do not move a name along: "Álpha" sorts with "alpha".
  assert.deepEqual(sortApps([{ slug: 'b', name: 'beta' }, { slug: 'a', name: 'Álpha' }], 'name').map((a) => a.slug), ['a', 'b']);
  assert.deepEqual(sortApps([{ slug: 'x', name: 'Same' }, { slug: 'y', name: 'same' }], 'name').map((a) => a.slug), ['x', 'y'],
    'two equal names keep the directory order');
  const tie = [{ slug: 'a', active_users: 1 }, { slug: 'b', active_users: 1 }];
  assert.deepEqual(sortApps(tie, 'trending').map((a) => a.slug), ['a', 'b']);
  const memberTie = [{ slug: 'a', member_count: 2 }, { slug: 'b', member_count: 2 }];
  assert.deepEqual(sortApps(memberTie, 'popular').map((a) => a.slug), ['a', 'b'], 'a tie keeps the directory order');
  // Popular is people active and nothing else: a project a visitor can try
  // does not jump a busier one it cannot (Evan, 21 Oct 2026).
  assert.equal(sortApps.length, 2, 'no tryable-first argument');
  const tryableTest = { slug: 'echo-diagnostic', active_users: 0, requires_login: false, guest_ready: true };
  assert.deepEqual(sortApps([tryableTest, ...APPS], 'trending').map((a) => a.slug), ['game-corner', 'todo-list', 'fresh-one', 'echo-diagnostic']);
});

test('search reads the name and the description; a kind narrows to its apps', () => {
  const { filterApps } = loadTsx(DATA);
  assert.deepEqual(filterApps(APPS, 'shared todo', null).map((a) => a.slug), ['todo-list']);
  // Case and spaces aside, a word in the name or the description finds it,
  // and the project NAMED what was typed leads (#5891).
  assert.deepEqual(filterApps(APPS, '  FRESH ', null).map((a) => a.slug), ['fresh-one', 'game-corner']);
  assert.deepEqual(filterApps(APPS, 'fres', null).map((a) => a.slug), ['game-corner', 'fresh-one'],
    'no exact name: the directory order');
  assert.deepEqual(filterApps(APPS, '', 'games').map((a) => a.slug), ['game-corner']);
  assert.deepEqual(filterApps(APPS, 'todo', 'games'), []);
});

test('the kinds are the ones the directory has, in the manifest\'s order, and nothing for Other alone', () => {
  const { presentCategories, CATEGORIES } = loadTsx(DATA);
  assert.deepEqual([...CATEGORIES], [
    'games', 'social', 'tools', 'learning', 'creative', 'money', 'health', 'food', 'other',
  ]);
  assert.deepEqual(presentCategories(APPS), ['games', 'tools']);
  assert.deepEqual(
    presentCategories([
      { category: 'food' }, { category: 'games' }, { category: 'money' }, { category: 'other' },
    ]),
    ['games', 'money', 'food', 'other'],
    'a chip for every kind with a project, in the platform\'s order'
  );
  assert.deepEqual(presentCategories([{ category: 'other' }, { category: null }]), []);
  // The same list app-manifest.js accepts, which the server validates against.
  const { APP_CATEGORIES } = require('../src/services/app-manifest');
  assert.deepEqual([...CATEGORIES], [...APP_CATEGORIES]);
});

test('Try it where it can open here: the viewer anywhere, the app\'s own address only outside the Homeroom app', () => {
  const { canTryHere } = loadTsx(DATA);
  const noLogin = { requires_login: false, guest_ready: true };
  const guestOnly = { requires_login: true, guest_ready: true };
  const neither = { requires_login: true, guest_ready: false };
  // In a browser: the viewer, or the app's own address (a back comes home).
  assert.equal(canTryHere(noLogin, false), true);
  assert.equal(canTryHere(guestOnly, false), true);
  assert.equal(canTryHere(neither, false), false);
  // Inside the app the web view has no back, so only the viewer.
  assert.equal(canTryHere(noLogin, true), true);
  assert.equal(canTryHere(guestOnly, true), false);
  assert.equal(canTryHere(neither, true), false);
  // A signed-in waitlisted account can open every project here, inside the
  // viewer (the pinned-app tiles); the project page asks the same question.
  assert.match(read(DISCOVER), /<TryLink app=\{app\} className="flex min-w-0 flex-col items-center gap-1\.5 no-underline" onOpenInside=\{open\} inside=\{signedIn\}>/);
  assert.match(read(PROJECT), /const canTry = signedIn \|\| canTryHere\(app, inHomeroomApp\(\)\);/);
  assert.match(read(PROJECT), /const openInside = signedIn \|\| preview \|\| app\.guest_ready === true;/);
  // Open first (18 Dec 2026): where the app can be opened, Open is the main
  // button, signed in or not, and Join is the white one beside it; where it
  // cannot, Join stays the main one.
  assert.match(read(PROJECT), /\{canTry \? \(\s+<>\s+<TryLink app=\{app\} inside=\{openInside\} onOpenInside=\{onOpenInside\} className=\{CARD_MAIN_BTN\}>/);
  assert.match(read(PROJECT), /data-guest-join-project="" className=\{canTry \? CARD_SECOND_BTN : CARD_MAIN_BTN\}/);
  // The opener is handed the link that was pressed, for the app to grow out of.
  assert.match(read(DISCOVER), /e\.preventDefault\(\);\s+onOpenInside\(app, e\.currentTarget\);/);
  // Rendered as a visitor with no account: an app with a guest's view keeps
  // Open; one without keeps Sign up to open.
  const guestReady = renderComponent(PROJECT, 'GuestProject', projectProps(APPS[0]));
  assert.match(guestReady, /data-guest-try="game-corner"/);
  assert.doesNotMatch(guestReady, /data-guest-use=/);
  const accountOnly = renderComponent(PROJECT, 'GuestProject', projectProps(APPS[1]));
  assert.match(accountOnly, /data-guest-use=""/);
  assert.doesNotMatch(accountOnly, /data-guest-try=/);
  const { inHomeroomApp } = loadTsx(DATA);
  assert.equal(inHomeroomApp(), false, 'a server render is never the app');
});

test('Featured is what an admin featured that a visitor can try, and nothing else; a project page lives at its hub', () => {
  const data = loadTsx(DATA);
  const { featuredApps, projectHash, projectVotesHash, canTryHere } = data;
  const here = (a) => canTryHere(a, false);
  // Todo List is featured first, but a visitor cannot open it: left out.
  // Fresh can be tried but nobody featured it: never filled in (on
  // production the fill was a test app and a one-player demo).
  assert.deepEqual(featuredApps(APPS, here).map((a) => a.slug), ['game-corner']);
  assert.deepEqual(featuredApps(APPS).map((a) => a.slug), ['todo-list', 'game-corner']);
  assert.deepEqual(featuredApps(APPS, () => false), [], 'nothing to try, no Featured');
  assert.deepEqual(featuredApps(APPS.map((a) => ({ ...a, featured: false })), here), [], 'nothing featured, no Featured');
  assert.equal(data.FEATURED_MIN, undefined, 'no minimum to fill to');
  assert.equal(projectHash('game-corner'), '#app/game-corner/dev/hub', 'the Hub\'s own address: a bare /workshop opens the Workshop');
  assert.equal(data.projectPath('game-corner'), '/app/game-corner');
  // A card's votes line opens the page at its Workshop, a signed-in
  // person's own address for it too.
  assert.equal(projectVotesHash('game-corner'), '#app/game-corner/workshop?ws=workshop');
});

// ─── guest-discover.tsx ───────────────────────────────────────────

const discoverProps = (over = {}) => ({
  apps: APPS, failed: false, hero: null, primaryClass: 'pill', onOpenInside() {}, ...over,
});

test('every card opens its project\'s page, no card is locked, and each project is one card: Featured first, then More apps (version H, 8 Dec 2026)', () => {
  const html = renderComponent(DISCOVER, 'GuestDiscover', discoverProps());
  // The signed-out Home's Open apps is the signed-in Home's (features/home/
  // open-apps.tsx): Featured first, what an admin featured in its order, as
  // rows on the page; then More apps, the rest by people active, with the
  // featured ones left out so each project shows once.
  assert.deepEqual([...html.matchAll(/data-guest-featured="([^"]+)"/g)].map((m) => m[1]), ['todo-list', 'game-corner']);
  assert.deepEqual([...html.matchAll(/data-home-h-row="([^"]+)"/g)].map((m) => m[1]), ['fresh-one']);
  assert.ok(html.indexOf('data-home-h-strip=') < html.indexOf('data-home-h-row='), 'the row leads');
  assert.match(html, /<section id="guest-open-apps" data-home-join-section=""/, 'under its own id, never the signed-in Home\'s');
  // ONE link per card, its name, at the page's clean address a search
  // engine can follow, and nothing nested in a link.
  for (const slug of ['todo-list', 'fresh-one', 'game-corner']) {
    const card = itemOf(html, slug);
    assert.equal((card.match(/<a /g) || []).length, 1, `${slug}: one link`);
    assert.match(card, new RegExp(`<a href="/app/${slug}" [^>]*data-guest-card-link=""`));
  }
  assert.doesNotMatch(html, /href="#app\//, 'no card links by fragment');
  assert.doesNotMatch(html, /<a [^>]*>(?:(?!<\/a>).)*<a /, 'no link inside a link');
  assert.doesNotMatch(html, /Account required|grayscale|data-icon="lock"/);
  const words = text(html);
  assert.ok(words.includes('Classic games, fresh every day.'));
  assert.ok(!words.some((w) => /^Latest change/.test(w)), 'what changed lately is the project page\'s');
  assert.ok(!words.some((w) => /^0 /.test(w)), 'no zero is printed');
  // A pinned tile still opens its page in place, the picture growing into it.
  const src = read(DISCOVER);
  assert.match(src, /if \(e\.defaultPrevented \|\| e\.button !== 0 \|\| e\.metaKey \|\| e\.ctrlKey \|\| e\.shiftKey \|\| e\.altKey\) return;\s+if \(location\.pathname !== '\/'\) return;\s+e\.preventDefault\(\);\s+(?:\/\/[^\n]*\n\s+)*morph\(cardCover\(slug\), \(\) => \{ location\.hash = projectHash\(slug\); \}, \(\) => projectHero\(slug\)\);/);
  assert.match(src, /return <a href=\{projectPath\(slug\)\} onClick=\{onClick\} \{\.\.\.rest\}>\{children\}<\/a>;/);
  assert.match(src, /<OpenApps\s+apps=\{apps\}\s+all/, 'the signed-in Home\'s own section');
});

// What a card says, by its numbers (the 21 Oct 2026 review: the median
// public app has one person active, and a small count reads as dead).
const DAY = 24 * 60 * 60 * 1000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const FACT_APPS = [
  { slug: 'busy', name: 'Busy', member_count: 87, active_users: 43, open_votes: 3, last_merged_at: ago(1), merged_week: 6, latest_change: 'A leaderboard' },
  { slug: 'some', name: 'Some', member_count: 11, active_users: 5, open_votes: 0, last_merged_at: ago(1), merged_week: 4 },
  { slug: 'quiet', name: 'Quiet', member_count: 3, active_users: 4, open_votes: 0, last_merged_at: ago(60), merged_week: 0 },
].map((a) => ({ ...a, created_at: ago(200), requires_login: true, guest_ready: false, url: `https://${a.slug}.example`, contributors: [{}] }));

// A project's item on the signed-out Home: one of Featured's cards or of More apps'.
function itemOf(html, slug) {
  const at = html.search(new RegExp(`<li class="home-h-gitem"(?: data-home-h-row="${slug}")?><article data-guest-(?:card|featured)="${slug}"`));
  assert.ok(at >= 0, slug);
  return html.slice(at, html.indexOf('</li>', at));
}

function cardOf(html, slug) {
  const at = html.search(new RegExp(`<article data-guest-(?:card|featured)="${slug}"`));
  assert.ok(at >= 0, slug);
  return html.slice(at, html.indexOf('</article>', at));
}

test('a card says who it is in words: its icon, its name over the members, its sentence, its use and who built it', () => {
  const html = renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ apps: FACT_APPS.map((a, i) => ({ ...a, featured: i === 0, featured_order: 1 })) }));
  const busy = itemOf(html, 'busy');
  // Featured's card is More apps' own (9 Dec 2026; a card of its own in a
  // sideways row before): the landing's community card, at the first row's
  // larger size on a phone, its name the one link and its use in words at
  // its foot, then who built it in place of what went live (14 Dec 2026).
  assert.match(busy, /<article data-guest-featured="busy" data-guest-lead="" data-cm-size="lead" data-cm-lift=""/);
  assert.match(busy, /<a href="\/app\/busy" [^>]*class="cm-card-name[^"]*">Busy<\/a>/);
  assert.match(busy, /<span class="cm-card-week" data-cm-week=""><span class="cm-week-in"><span>43 active this week<\/span><\/span><span class="cm-card-crew" data-cm-crew="1"><span class="cm-crew-faces" aria-hidden="true"><img class="cm-crew-face" src="\/brand\/groups\/avatar-[a-z0-9]+\.webp" alt="" width="20" height="20" decoding="async" draggable="false"\/><\/span><span class="cm-crew-count">1 collaborator so far<\/span><\/span><\/span>/);
  assert.doesNotMatch(busy, /changes? live this week|cm-week-live/, 'a featured card no longer says what went live');
  assert.doesNotMatch(html, /home-h-fcard|home-h-fname|data-home-h-live/, 'no second kind of card');
  // A card of Discover more shared apps (H12, 17 Dec 2026): the small shared
  // card, its name the one link, and no Open pill. A render with no window
  // draws the phone's: the name, one line (what it is, else who was active
  // this week) and who built it.
  const quiet = itemOf(html, 'quiet');
  assert.match(quiet, /<article data-guest-card="quiet" data-cm-size="shared"/);
  assert.match(quiet, /class="cm-card-name[^"]*">Quiet<\/a>/);
  assert.match(quiet, /<span class="gh-shared-line" data-guest-card-about="">4 active this week<\/span>/);
  assert.match(quiet, /<span class="gh-shared-foot"><span class="cm-card-crew" data-cm-crew="1">[\s\S]*?<span class="cm-crew-count">1 collaborator so far<\/span><\/span><\/span>/);
  const some = itemOf(html, 'some');
  assert.match(some, /<article data-guest-card="some" data-cm-size="shared"/);
  assert.match(some, /<span class="gh-shared-line" data-guest-card-about="">5 active this week<\/span>/);
  assert.doesNotMatch(some, /changes? live this week|cm-week-live|gh-shared-live/, 'a phone\'s shared card leaves what went live to a wider screen');
  assert.doesNotMatch(quiet, /home-h-open|>Open</);
  // Votes and what changed lately are the project page's, not a card's.
  for (const slug of ['busy', 'some', 'quiet']) {
    const words = text(itemOf(html, slug));
    assert.ok(!words.some((w) => /up for a vote|voted in|Updated|Latest change/.test(w)), `${slug}: ${words}`);
  }
});

test('every card counts who built it, Featured\'s and More apps\': up to three drawn faces and the count, "so far" for one, nothing for none (14 and 15 Dec 2026)', () => {
  const crew = (n) => Array.from({ length: n }, () => ({}));
  const apps = [
    { ...FACT_APPS[0], slug: 'many', name: 'Many', featured: true, featured_order: 1, contributors: crew(39), merged_week: 20, plays: 985, hearts: 0, category: 'games' },
    { ...FACT_APPS[1], slug: 'two', name: 'Two', featured: true, featured_order: 2, contributors: crew(2) },
    { ...FACT_APPS[1], slug: 'none', name: 'None', featured: true, featured_order: 3, contributors: [], active_users: 0, merged_week: 3 },
    { ...FACT_APPS[0], slug: 'other', name: 'Other', featured: false, contributors: crew(39), merged_week: 20 },
  ];
  const html = renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ apps }));
  const faces = (card) => [...card.matchAll(/<img class="cm-crew-face" src="\/brand\/groups\/avatar-([a-z0-9]+)\.webp"/g)].map((m) => m[1]);
  // 39: the use first ("985 plays", no changes), then three faces and the count in words.
  const many = cardOf(html, 'many');
  assert.match(many, /<span class="cm-week-in"><span data-cm-plays="985">985 plays<\/span><\/span><span class="cm-card-crew" data-cm-crew="39"><span class="cm-crew-faces" aria-hidden="true">/);
  assert.match(many, /<span class="cm-crew-count">39 collaborators<\/span>/);
  assert.equal(message('home:communities.collaborators', { count: 39, formatted: '39' }), '39 collaborators');
  assert.equal(faces(many).length, 3, 'three faces at most');
  assert.equal(new Set(faces(many)).size, 3, 'three different faces');
  assert.doesNotMatch(many, /changes? live this week/);
  // Two: two faces.
  const two = cardOf(html, 'two');
  assert.match(two, /<span class="cm-crew-count">2 collaborators<\/span>/);
  assert.equal(faces(two).length, 2);
  // None: the line says nothing, and neither does what went live.
  const none = cardOf(html, 'none');
  assert.doesNotMatch(none, /cm-card-crew|collaborator|cm-card-week/);
  // Not featured, a card of Discover more shared apps (H12, 17 Dec 2026): who built it at its foot too.
  const other = cardOf(html, 'other');
  assert.match(other, /<span class="cm-card-crew" data-cm-crew="39">/);
  assert.match(other, /<span class="cm-crew-count">39 collaborators<\/span>/);
  assert.equal(faces(other).length, 3);
  assert.doesNotMatch(other, /changes? live this week|cm-week-live/);
  // The faces are the drawn portraits, decorative: the words carry the count.
  for (const f of faces(many)) assert.ok(fs.existsSync(path.join(__dirname, '..', 'public/brand/groups', `avatar-${f}.webp`)), f);
  assert.doesNotMatch(many, /<img class="cm-crew-face"[^>]*alt="[^"]/, 'no alt text on a face');
});

test('Featured apps is rows on the page under one heading and its sign-in pill, then Discover more shared apps (H12, 17 Dec 2026)', () => {
  const html = renderComponent(DISCOVER, 'GuestDiscover', discoverProps());
  // A render with no window draws the phone (#7646): every featured app is
  // one sideways row of equal cards, each at the first row's larger size and
  // a little under two thirds of the row's width, scrolled by finger, with
  // no edge fade. The probe stays, for useGridColumns. From 640px the first
  // row is larger, the rest in the card grid under it (9 Dec 2026).
  // H12: one heading, "Featured apps", and beside it the pill that opens
  // sign in; the small Featured label under it is gone, as are the kind chips
  // over it (they are Discover more shared apps' now).
  const heading = renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ account: { waitlist: false, onSignIn() {}, onSignUp() {} } }));
  assert.match(heading, /<section id="guest-open-apps"[^>]*><div class="gh-feat-head" data-guest-featured-head=""><h2 id="(guest-open-apps-featured)" class="home-area-label"><span>Featured apps<\/span><\/h2><button type="button" class="gh-feat-pill" data-guest-featured-sign-in="">Sign in to collaborate: anyone can suggest changes<\/button><\/div><div class="home-h-featured" data-home-h-featured=""><ul class="cm-grid home-h-grid" data-cm-grid="join" data-cm-probe="" aria-hidden="true"><\/ul><ul class="cm-grid home-h-grid home-h-strip" aria-labelledby="\1" data-cm-grid="lead" data-home-h-strip="">/);
  assert.equal(message('home:open.featured'), 'Featured apps');
  assert.equal(message('home:open.collaborate'), 'Sign in to collaborate: anyone can suggest changes');
  // No pill without a way to sign in (an account on the waitlist is signed in already).
  assert.doesNotMatch(html, /data-guest-featured-sign-in/);
  assert.doesNotMatch(heading, /<h3[^>]*class="home-h-cap">Featured</, 'no small Featured label');
  const featured = html.slice(html.indexOf('data-home-h-featured=""'), html.indexOf('class="home-h-split'));
  assert.deepEqual([...featured.matchAll(/<article data-guest-featured="([^"]+)"( data-guest-lead="")?( data-cm-size="lead")?/g)].map((m) => [m[1], !!m[2], !!m[3]]),
    [['todo-list', true, true], ['game-corner', true, true]], 'one row, every card the larger size');
  assert.doesNotMatch(featured, /data-home-join-featured-rest/, 'nothing in a grid under it');
  assert.doesNotMatch(html, /scrollBy|home-h-arrow|home-h-rail|data-home-h-prev|data-home-h-next/, 'no arrows on the row');
  assert.match(read('frontend/src/features/home/open-apps.tsx'), /<FeaturedRows apps=\{featured\} labelledBy=\{featuredId\}/, 'drawn by the one component');
  const rows = read('frontend/src/features/home/featured-rows.tsx');
  assert.match(rows, /const roomy = useMinWidth\(640\);/, 'the phone row under 640px');
  assert.match(rows, /return featuredGrids\(cards\.length, leadCount, cols\)\.map/, 'from 640px Featured fills its rows, signed in and signed out (tests/guest-shared-apps.test.js)');
  const css = read('public/css/app.css');
  assert.match(css, /\.home-h-grid\.home-h-strip \{[^}]*grid-auto-flow: column;[^}]*grid-auto-columns: 64%;[^}]*overflow-x: auto;/);
  assert.doesNotMatch(featured, /data-fade-/, 'no blurred edge fade on the row');
  assert.doesNotMatch(rows, /stripFade|useRailFade/, 'the strip does not fade');
  assert.doesNotMatch(css, /\.cm-week-dot\b/, 'the green dot Featured\'s cards had before what went live is gone with it');
  assert.doesNotMatch(css, /\.home-h-(?:rail|arrows?|fcard|fname)\b/);
  // Under it, in More apps' place, Discover more shared apps: its heading and
  // how many more, then the search, the kinds and the sort, then its grid.
  assert.match(html, /<div id="guest-shared-apps" class="gh-shared min-w-0" data-more-list="" data-guest-shared=""><div class="gh-shared-head"><h3 class="gh-shared-title" data-home-join-rest="">Discover more shared apps<\/h3><span class="home-h-range" data-home-h-range="">1 more<\/span><\/div><div class="gh-shared-bar"><label class="gh-shared-search">/);
  assert.match(html, /<input type="search" data-guest-search="" placeholder="Search shared apps" aria-label="Search shared apps" value=""\/>/);
  assert.match(html, /<ul class="cm-grid home-h-grid gh-shared-grid" data-cm-grid="join" data-home-h-list="">/);
  assert.doesNotMatch(html, /data-home-h-pages/, 'no page numbers: it grows instead');
  assert.doesNotMatch(html, /<h2[^>]*>(?:(?!<\/h2>).)*Discover more apps/, 'the old heading is the signed-in Home\'s alone');
  // A phone draws no Build a new app tile; from 768px it is the grid's last.
  assert.doesNotMatch(html, /data-guest-shared-build/);
  assert.equal(loadTsx('frontend/src/features/home/more-list.tsx').OPEN_PAGE, 8);
  // Its aside (the people, then Most active) is under More apps on a phone;
  // from 860px the menu holds them and app.css hides it there.
  assert.match(html, /class="home-h-split"/);
  assert.match(read('public/css/app.css'), /\[data-guest-h\] \.home-h-aside \{ display: none; \}/);
  assert.doesNotMatch(html, /blur-\[|style="background/);
});

test('a project\'s picture that cannot load falls back to the card with no picture, never a broken image', () => {
  // #6784 review: the Home card showed a broken image when a project's
  // picture file was missing. The picture hears the browser's error, stops
  // drawing it, and shows the card a project with no picture wears: its icon as the picture.
  const src = read('frontend/src/features/communities/card.tsx');
  const at = src.indexOf('export function CommunityPicture(');
  const body = src.slice(at, src.indexOf('\nexport function ', at + 10));
  assert.ok(at > 0 && body, 'CommunityPicture is found');
  assert.equal(body.match(/onError=\{\(\) => setFailed\(true\)\}/g)?.length, 2, 'both pictures say when they cannot load');
  assert.match(body, /const picture = !!url && !failed;/, 'a failed picture is not drawn');
  assert.match(body, /const wash = picture \? null : bandWash\(community\.slug, main\);/, 'the card with no picture shows instead');
  assert.match(body, /\) : \(\s*<span className=\{faceClass \? `cm-band-face \$\{faceClass\}` : 'cm-band-face'\}>\s*<CommunityIcon community=\{community\} eager=\{eager\} band \/>/, 'its icon, as the picture');
  // A preview loop plays only over a picture that is shown.
  assert.match(read(DISCOVER), /\{shown && app\.preview_url \? <CardPreview src=\{app\.preview_url\} \/> : null\}/);
  // The directory's cards fall back to the one shape (option G): the wash with the icon's mark.
  assert.match(body, /\) : mark \? \(\s*<CommunityIcon community=\{community\} eager=\{eager\} mark \/>/, 'its icon again, as the band\'s mark');
});

// Option G (15 Dec 2026): Featured and More apps draw a card with no picture
// as one with a picture, on both Homes: the icon on the band's corner beside
// the name, and the band's wash with the icon drawn again as its faint mark.
// The Communities page's Featured covers keep the icon in the band's middle.
test('a card with no picture is the same shape as one with a picture, on Featured and More apps (option G); Discover more shared apps\' small card draws its icon as the picture', () => {
  const apps = [
    { ...FACT_APPS[0], slug: 'bare-lead', name: 'Bare Lead', icon_emoji: '🔥', featured: true, featured_order: 1 },
    { ...FACT_APPS[1], slug: 'pictured', name: 'Pictured', icon_emoji: '🎲', illustration_url: '/brand/communities/club.webp', featured: true, featured_order: 2 },
    { ...FACT_APPS[2], slug: 'bare-more', name: 'Bare More', icon_emoji: null, preview_url: '/illustrations/card-previews/sample.mp4' },
  ];
  const html = renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ apps }));
  // On the signed-out Home 'bare-more' is a card of Discover more shared apps
  // (H12): with no picture its icon is the picture, in the band's middle,
  // and nothing stands beside the name; no preview loop on so small a card.
  const small = cardOf(html, 'bare-more');
  assert.match(small, /<span class="cm-card-pic" data-cm-band="(?:tint|wash|wait)"[^>]* data-guest-card-cover=""><span class="cm-band-face"><span class="cm-band-icon" data-icon="letter" aria-hidden="true">/);
  assert.doesNotMatch(small, /cm-band-mark|cm-card-face|data-card-preview|<video/);
  for (const slug of ['bare-lead']) {
    const card = cardOf(html, slug);
    // The band: its wash, marked for app.css, the icon again as its mark, for the eye alone; nothing in its middle.
    assert.match(card, /<span class="cm-card-pic" data-cm-band="(?:tint|wash|wait)"[^>]* data-guest-card-cover="" data-cm-mark=""><span class="cm-band-mark" data-icon="(?:emoji|letter)" aria-hidden="true">/, slug);
    assert.doesNotMatch(card, /cm-band-face|cm-band-icon|data-cm-bare/, `${slug}: no icon in the band's middle, something beside the name`);
    // Beside the name: the picture card's own icon, then the name and the members.
    assert.match(card, /<span class="cm-card-body"><span class="cm-card-head"><span class="cm-card-face"><span class="cm-card-icon" data-icon="(?:emoji|letter)" aria-hidden="true">/, slug);
    assert.equal((card.match(/data-icon="[^"]+" aria-hidden="true"/g) || []).length, 2, `${slug}: the icon twice, both for the eye`);
    assert.doesNotMatch(card, /<img[^>]*alt="[^"]/, `${slug}: the mark adds no second name`);
    assert.match(card, /<span class="cm-card-crew" data-cm-crew="1">/, `${slug}: the foot says who built it`);
  }
  // No preview loop over a wash: it plays only over a picture that is shown.
  const looped = { ...apps[0], preview_url: '/illustrations/card-previews/sample.mp4' };
  assert.doesNotMatch(cardOf(renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ apps: [looped] })), 'bare-lead'), /data-card-preview|<video/);
  const previewed = renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ apps: [{ ...looped, illustration_url: '/brand/communities/club.webp' }] }));
  assert.match(cardOf(previewed, 'bare-lead'), /data-card-preview=""/, 'the same card with a picture has its loop');
  // A card with a picture keeps its picture and its icon on the picture's edge: no mark.
  const pictured = cardOf(html, 'pictured');
  assert.match(pictured, /<img src="\/brand\/communities\/club\.webp"/);
  assert.doesNotMatch(pictured, /cm-band-mark|data-cm-band|data-cm-bare/);
  assert.match(pictured, /<span class="cm-card-face"><span class="cm-card-icon" data-icon="emoji"/);
  // The Communities page's Featured is Home's card too (25 Dec 2026; small covers with the icon in the band's middle before).
  const { CommunitiesToJoin } = loadTsx(JOIN);
  const { renderToHtml, createElement } = require('./lib/render-tsx');
  const page = renderToHtml(createElement(CommunitiesToJoin, { apps, failed: false, exclude: new Set(), signedIn: true, query: '', onRetry() {} }));
  assert.equal(cardOf(page, 'bare-lead'), cardOf(renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ apps })), 'bare-lead'), 'one card on both pages');
  assert.match(cardOf(page, 'bare-lead'), /cm-band-mark/);
  assert.match(cardOf(page, 'bare-more'), /<span class="cm-band-mark" data-icon="letter" aria-hidden="true">B<\/span>/);
  assert.doesNotMatch(read(DISCOVER) + read(JOIN), /bandIcon/);
});

test('a visitor\'s card has no buttons at all: Try it, Join and Pin are the project page\'s (#6433), and a waitlisted account still sees every project', () => {
  const html = renderComponent(DISCOVER, 'GuestDiscover', discoverProps());
  assert.doesNotMatch(html, /data-guest-try=/);
  assert.doesNotMatch(html, /<button[^>]*>Try it/);
  for (const slug of ['todo-list', 'game-corner', 'fresh-one']) {
    const card = itemOf(html, slug);
    assert.deepEqual(card.match(/<button/g) || [], [], `${slug}: no button`);
    assert.doesNotMatch(card, /data-home-pin=|data-home-join=|data-guest-card-footer/);
  }
  assert.doesNotMatch(read(DISCOVER), /onJoin=|onIntent\?\.\(\{ kind: 'join'/);
  // A waitlisted account is signed in: every project is still there, each once.
  const signedIn = renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ signedIn: true }));
  assert.deepEqual([...signedIn.matchAll(/data-(?:guest-featured|home-h-row)="([^"]+)"/g)].map((m) => m[1]),
    ['todo-list', 'game-corner', 'fresh-one']);
  assert.doesNotMatch(signedIn, /data-guest-join=/);
  // Signed in, the page under the list is its own: no How it works and no way to sign up at its foot.
  assert.doesNotMatch(signedIn, /data-guest-h-how-section|data-guest-h-foot-join/);
});

test('signed out with nothing pinned: no suggested apps and no hint line; Pinned apps is not drawn (#6433)', () => {
  const { renderToHtml, createElement } = require('./lib/render-tsx');
  const pins = loadTsx('frontend/src/features/guest/device-pins.ts');
  pins.devicePinsStore.set({ apps: [], communities: [], ready: true });
  const wired = loadTsx(DISCOVER, { stubs: { './device-pins': pins } });
  const html = renderToHtml(createElement(wired.GuestDiscover, discoverProps()));
  assert.doesNotMatch(html, /data-guest-pinned-apps/);
  assert.doesNotMatch(html, /data-guest-suggested-app/);
  assert.doesNotMatch(html, /Tap \+ to pin an app/);
  // The row and its line are gone from the code, not merely unrendered.
  const src = read(DISCOVER);
  assert.doesNotMatch(src, /home:guest\.appsHint|data-guest-suggested-app|home:guest\.pinApp/);
  const catalog = JSON.parse(read('frontend/locales/en/home.json'));
  assert.equal(catalog['guest.appsHint'], undefined, 'the hint went with the row');
  assert.equal(catalog['guest.pinApp'], undefined, 'the + label went with it');
});

test('signed out with an app pinned on this device: Pinned apps draws its tile and remove badge (#6433)', () => {
  const { renderToHtml, createElement } = require('./lib/render-tsx');
  const pins = loadTsx('frontend/src/features/guest/device-pins.ts');
  pins.devicePinsStore.set({ apps: ['todo-list'], communities: [], ready: true });
  const wired = loadTsx(DISCOVER, { stubs: { './device-pins': pins } });
  const html = renderToHtml(createElement(wired.GuestDiscover, discoverProps()));
  assert.match(html, /<section data-guest-pinned-apps="">/);
  const at = html.indexOf('data-guest-pinned-app="todo-list"');
  assert.ok(at >= 0, 'the pinned app is Home');
  // The − badge names it, over the tile's own link.
  assert.ok(html.includes(`aria-label="${message('home:guest.unpinApp', { app: 'Todo List' })}"`), 'the − badge names it');
  assert.match(html.slice(at), /<svg/, 'with its remove glyph');
  assert.doesNotMatch(html, /data-guest-suggested-app|Tap \+ to pin/);
});

test('a card is the same signed in or out: no Pin, no Join, no footer, one count (#6433, #6609)', () => {
  const { CommunitiesToJoin } = loadTsx(JOIN);
  const { renderToHtml, createElement } = require('./lib/render-tsx');
  const draw = (over = {}) => renderToHtml(createElement(CommunitiesToJoin, {
    apps: APPS, exclude: new Set(), signedIn: true, query: '', ...over,
  }));
  const guest = draw({ signedIn: false });
  const signedIn = draw();
  for (const html of [guest, signedIn]) {
    assert.doesNotMatch(html, /data-home-pin=|data-home-join=|data-guest-card-footer/);
    assert.doesNotMatch(html, /up for a vote/, 'no votes line on a card');
  }
  // One code path: the same community's card is drawn identically on the
  // signed-out page and on the signed-in Home (#6609), Featured's larger
  // first row included (20 Nov 2026: larger everywhere).
  for (const slug of ['game-corner', 'todo-list', 'fresh-one']) {
    assert.equal(cardOf(guest, slug), cardOf(signedIn, slug), slug);
  }
  assert.match(signedIn, /<article data-guest-featured="todo-list" data-guest-lead="" data-cm-size="lead"/, 'the larger row signed in too');
  assert.doesNotMatch(guest + signedIn, /data-guest-card-stats/);
  // The card has no footer prop at all, so a later change cannot branch it.
  assert.doesNotMatch(read(DISCOVER), /footer=\{footerFor|data-guest-card-footer/);
  assert.doesNotMatch(read(JOIN), /footerFor|home:join\.votes|home:join\.button/);
});

test('an app open for a visitor is no longer pinned from the landing\'s bar; Discover pins it, to this device, and Home shows it (#6433)', () => {
  const src = read(LANDING);
  // The bar's Pin gave way to the Homeroom mark and its menu
  // (tests/visitor-app-menu.test.js): no Pin button, no Pin words.
  assert.doesNotMatch(src, /data-landing-pin-app|toggleDevicePin|devicePinsStore|auth:landing\.pin/);
  const catalog = JSON.parse(read('frontend/locales/en/auth.json'));
  for (const key of ['landing.pinApp', 'landing.pinnedApp', 'landing.pinAppNamed']) {
    assert.equal(catalog[key], undefined, `${key} went with the button`);
  }
  // A pin is still this device's list, which Home's Pinned apps reads.
  const { renderToHtml, createElement } = require('./lib/render-tsx');
  const pins = loadTsx('frontend/src/features/guest/device-pins.ts');
  assert.equal(pins.toggleDevicePin('apps', 'todo-list'), true);
  assert.deepEqual(pins.devicePinsStore.get().apps, ['todo-list']);
  const wired = loadTsx(DISCOVER, { stubs: { './device-pins': pins } });
  assert.match(renderToHtml(createElement(wired.GuestDiscover, discoverProps())), /data-guest-pinned-app="todo-list"/);
});

test('Featured on the Communities page is every featured community, in the admin\'s order, and none of them is in the list under it too', () => {
  // It stopped at six (#7229) so that its last row was full, and a seventh
  // was only in the list below. Every row is full now whatever the count
  // (tests/guest-shared-apps.test.js), so nobody signed in sees fewer than a
  // visitor does (asked 25 Dec 2026).
  const { CommunitiesToJoin } = loadTsx(JOIN);
  const { renderToHtml, createElement } = require('./lib/render-tsx');
  const { FEATURED_HELD } = loadTsx('frontend/src/features/home/featured-rows.tsx');
  assert.doesNotMatch(read(JOIN), /FEATURED_MAX|allFeatured/, 'no limit of its own');
  const community = (slug, over = {}) => ({
    slug, name: slug, description: null, category: null,
    featured: false, featured_order: null, active_users: 10, open_votes: 0, created_at: ago(200),
    member_count: 1, merged_count: 0, latest_change: null, contributors: [],
    guest_ready: false, requires_login: true, url: `https://${slug}.example`, ...over,
  });
  const slugs = Array.from({ length: 14 }, (_, i) => `f${i + 1}`);
  const many = [community('plain'), ...slugs.map((slug, i) => community(slug, { featured: true, featured_order: i + 1 }))];
  const draw = (over = {}) => renderToHtml(createElement(CommunitiesToJoin, {
    apps: many, exclude: new Set(), signedIn: true, query: '', ...over,
  }));
  const featuredOf = (html) => [...html.matchAll(/data-guest-featured="([^"]+)"/g)].map((m) => m[1]);
  const cardsOf = (html) => [...html.matchAll(/<article data-guest-card="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(featuredOf(draw()), slugs, 'all fourteen, the most an admin can feature');
  assert.deepEqual(cardsOf(draw()), ['plain'], 'the list is what Featured does not show');
  // Less the ones you are in, which are in neither.
  const mine = draw({ exclude: new Set(['f2', 'f9']) });
  assert.deepEqual(featuredOf(mine), slugs.filter((slug) => slug !== 'f2' && slug !== 'f9'));
  assert.deepEqual(cardsOf(mine), ['plain']);
  // While a search is typed Featured is left out, so a match among them is in the list.
  const found = draw({ query: 'f12' });
  assert.deepEqual(featuredOf(found), []);
  assert.deepEqual(cardsOf(found), ['f12']);
  // While the directory is read, Featured's place is held by placeholders in
  // its own rows, as many as an admin can feature, and by the filter line's
  // own box, so the list under them moves little when they land.
  assert.equal(FEATURED_HELD, 14);
  assert.match(read('frontend/src/features/admin/admin-featured-apps.tsx'), new RegExp(`const FEATURED_MAX = ${FEATURED_HELD};`));
  const loading = draw({ apps: null });
  const held = loading.slice(loading.indexOf('data-home-join-featured="" data-loading=""'), loading.indexOf('aria-label="Loading apps"'));
  assert.equal((held.match(/class="cm-card cm-card-skel" data-cm-size="lead"/g) || []).length, FEATURED_HELD);
  assert.match(loading, /<div class="wip-filterbar loading-shape" data-loading="" aria-hidden="true">/);
  assert.ok(loading.indexOf('class="wip-filterbar loading-shape"') < loading.indexOf('data-home-join-featured=""'), 'where the real line is drawn, before Featured');
  const guestLoading = draw({ apps: null, signedIn: false });
  assert.doesNotMatch(guestLoading, /wip-filterbar|data-home-join-featured/, 'the visitor\'s landing holds neither: it draws neither this way');
  assert.deepEqual(featuredOf(draw({ signedIn: false })), slugs, 'the same list signed out');
  assert.match(
    read('frontend/src/features/communities/index.tsx'),
    /<CommunitiesToJoin\s+apps=\{directory\}[\s\S]*?\bsignedIn\b/,
    'the Communities page mounts Communities to join as a signed-in page',
  );
});

// Twenty projects, the even ones (a01, a03, …) open for a visitor.
const MANY = Array.from({ length: 20 }, (_, i) => ({
  slug: `a${String(i + 1).padStart(2, '0')}`, name: `App ${i + 1}`, active_users: 20 - i, member_count: 0,
  created_at: ago(200), requires_login: i % 2 !== 0, guest_ready: false, url: `https://a${i + 1}.example`, contributors: [],
}));

test('Featured is the first strip of Communities to join, signed in or out: the chosen kind of it, none while searching, and the rest under a More communities head', () => {
  // As the visitor's landing draws it: the signed-in pages (Home, the
  // Communities page) name Featured their own way since 20 Nov 2026, and
  // since the other looks went (26 Nov 2026) the landing is the one place
  // this drawing is left.
  const { CommunitiesToJoin } = loadTsx(JOIN);
  const { renderToHtml, createElement } = require('./lib/render-tsx');
  const draw = (over = {}) => renderToHtml(createElement(CommunitiesToJoin, {
    apps: APPS, exclude: new Set(), signedIn: false, query: '', ...over,
  }));
  const featuredOf = (html) => [...html.matchAll(/data-guest-featured="([^"]+)"/g)].map((m) => m[1]);
  const cardsOf = (html) => [...html.matchAll(/<article data-guest-card="([^"]+)"/g)].map((m) => m[1]);
  const html = draw();
  assert.deepEqual(featuredOf(html), ['todo-list', 'game-corner'], 'in the order an admin set');
  // #6584, #6597: the rest is every community of the kind, most used first,
  // the featured ones left out: a Featured row, then what it does not show.
  assert.deepEqual(cardsOf(html), ['fresh-one']);
  // FEATURED IS HOME'S OWN ROWS (25 Dec 2026; home/featured-rows.tsx), which a
  // render that knows no width draws as the phone's one sideways row of larger
  // cards, then the rest under their own heading.
  for (const [who, page, label] of [['a visitor', html, 'guest-join-featured-label'], ['signed in', draw({ signedIn: true }), 'home-join-featured-label']]) {
    const at = page.indexOf('<div data-home-join-featured=""');
    const featuredBlock = page.slice(at, page.indexOf('data-home-join-rest=', at));
    assert.match(featuredBlock, new RegExp(`^<div data-home-join-featured="" class="pb-4"><h3 id="${label}" class="text-xs font-bold uppercase tracking-\\[0\\.06em\\][^"]*">Featured</h3><ul class="cm-grid home-h-grid" data-cm-grid="join" data-cm-probe="" aria-hidden="true"></ul><ul class="cm-grid home-h-grid home-h-strip" aria-labelledby="${label}" data-cm-grid="lead" data-home-h-strip=""><li class="home-h-gitem"><article data-guest-featured="todo-list" data-guest-lead="" data-cm-size="lead"`), who);
    assert.match(featuredBlock, /<li class="home-h-gitem"><article data-guest-featured="game-corner" data-guest-lead=""/, `${who}: every card of the row the larger size`);
    assert.doesNotMatch(featuredBlock, /mask-image/, `${who}: no edge fade`);
  }
  const join = read(JOIN);
  assert.match(join, /<FeaturedRows apps=\{featured\} labelledBy=\{featuredId\}/);
  assert.doesNotMatch(join, /<Card\b|CommunityCardSkeleton|--cm-lead-cols/, 'no drawing of Featured of its own');
  const card = read('frontend/src/features/communities/card.tsx');
  assert.match(card, /return wide \? Math\.max\(2, Math\.min\(LEAD_MAX, cols - 1\)\) : 1;/, 'one fewer than a row of the rest, two to three; one on a phone');
  assert.match(card, /export const LEAD_MAX = 3;/);
  const css = read('public/css/app.css');
  assert.match(css, /\.cm-grid\[data-cm-grid="lead"\] \{ grid-template-columns: repeat\(var\(--cm-lead-cols, 3\), minmax\(0, 1fr\)\); \}/);
  // The larger card: a 68px icon 18px over the picture's edge, an 18px name, 14px words, 16px sides.
  assert.match(css, /\.cm-card\[data-cm-size="lead"\] \.cm-card-icon \{\s*width: 68px;\s*height: 68px;\s*border-radius: 17px;/);
  assert.match(css, /\.cm-card\[data-cm-size="lead"\] \.cm-card-face \{ margin-top: -18px; \}/);
  assert.match(css, /\.cm-card\[data-cm-size="lead"\] \.cm-card-name \{ font-size: 18px; line-height: 22px; \}/);
  assert.match(css, /\.cm-card\[data-cm-size="lead"\] :is\(\.cm-card-members, \.cm-card-desc, \.cm-card-week\) \{ font-size: 14px; line-height: 20px; \}/);
  assert.match(css, /\.cm-card\[data-cm-size="lead"\] \.cm-card-body \{ padding: 0 16px 18px; \}/);
  // On a phone: the larger card's icon 60px; the rest two across, icon 44px, name 14px, sides 10px.
  assert.match(css, /\.cm-card\[data-cm-size="lead"\] \.cm-card-icon \{\s*width: 60px;\s*height: 60px;\s*border-radius: 15px;/);
  assert.match(css, /\.cm-grid\[data-cm-grid="join"\] \.cm-card-icon \{\s*width: 44px;\s*height: 44px;\s*border-radius: 11px;/);
  assert.match(css, /\.cm-grid\[data-cm-grid="join"\] \.cm-card-face \{ margin-top: -11px; \}/);
  assert.match(css, /\.cm-grid\[data-cm-grid="join"\] \.cm-card-name \{ font-size: 14px; line-height: 17px; \}/);
  assert.match(css, /\.cm-grid\[data-cm-grid="join"\] \.cm-card-body \{ padding: 0 10px 12px; \}/);
  assert.equal(message('auth:guest.card.changes', { count: 34 }), '34 changes');
  assert.equal(message('auth:guest.card.changes', { count: 1 }), '1 change');
  assert.equal(message('home:join.featured'), 'Featured');
  assert.equal(message('home:join.more'), 'More communities');
  assert.equal(JSON.parse(read('frontend/locales/en/home.json'))['join.all'], undefined, 'the old heading went with it');
  // #6584: All is chosen by default, and the rest under it gets its heading,
  // so the cards after Featured do not read as featured too. #6597: it says
  // More communities, since the featured ones are no longer repeated.
  const headingAt = html.indexOf('data-home-join-rest=""');
  assert.ok(headingAt >= 0, 'the rest has its heading under All too');
  assert.ok(html.slice(headingAt).startsWith(`data-home-join-rest="">${message('home:join.more')}</h3>`), 'and it says More communities');
  assert.ok(headingAt > html.indexOf('data-guest-featured="game-corner"'), 'after Featured');
  assert.ok(headingAt < html.indexOf('<article data-guest-card="'), 'before the rest');
  // A chosen kind cannot be reached through the static renderer (its chip is
  // internal state), so pin the source: the list is Home's More apps list
  // (more-list.tsx, 15 Dec 2026), named More communities whatever the kind,
  // and handed the kind's communities less the featured ones drawn (they
  // follow the kind, like Featured does); it sorts, searches and pages them.
  const src = read(JOIN);
  assert.match(src, /<MoreList\s+apps=\{rest\}[\s\S]*?label=\{t\('home:join\.more'\)\}/, 'the head says More communities under every kind');
  assert.match(src, /return pool\.filter\(\(a\) => !shown\.has\(a\.slug\) && \(!kind \|\| a\.category === kind\)\);/, 'the list leaves out what Featured shows');
  assert.doesNotMatch(src, /restLabel|joinOrder|JOIN_SORTS|sortMenu/, 'no list, sort or label of its own');
  assert.match(read('frontend/src/features/home/more-list.tsx'), /rankCommunities\(sortOpen\(apps \|\| \[\], sort\), query, \{ description: true \}\)/, 'the search is ranked by the shared rule, after the sort (#7021)');
  // The kind chips fade at whichever edge has more chips, the AI page's own
  // rail, and a chosen kind names itself in Featured's heading (#6660).
  assert.match(src, /<FadeRail role="group" aria-label=\{ta\('auth:guest\.categories\.label'\)\}/);
  // Featured is "Featured" in every look (phone review, 23 Nov 2026): no "Featured apps / communities" beside it.
  assert.match(src, /kind \? t\('home:join\.featuredKind', \{ kind: ta\(`auth:guest\.category\.\$\{kind\}`\) \}\) : t\('home:join\.featured'\)\}/);
  assert.doesNotMatch(src, /featuredAppsCommunities/);
  assert.equal(message('home:join.featuredKind', { kind: 'Games' }), 'Featured in Games');
  // Each featured card is the visitor's card, with no Join and no footer (#6609).
  assert.doesNotMatch(cardOf(html, 'game-corner'), /data-home-join=|data-guest-card-footer/);
  // A community already on this Home is in neither.
  const mine = draw({ exclude: new Set(['todo-list']) });
  assert.deepEqual(featuredOf(mine), ['game-corner']);
  // Searching: no strip; the matches are the list, in its sort as Home's
  // search draws them (featured first until 15 Dec 2026), under a head that
  // says what was searched for.
  const found = draw({ query: 'o' });
  assert.deepEqual(featuredOf(found), []);
  assert.deepEqual(cardsOf(found), ['game-corner', 'todo-list', 'fresh-one']);
  assert.doesNotMatch(found, /data-home-join-featured/);
  assert.match(found, new RegExp(`data-home-join-rest="">${message('home:open.results', { query: 'o' })}</h3>`), 'the head says what was searched for');
  // Signed out the same strip, with its own label id (the landing and Home
  // share a document); a visitor's cards have no buttons at all (#6433).
  const guest = draw({ signedIn: false });
  assert.deepEqual(featuredOf(guest), ['todo-list', 'game-corner']);
  assert.match(guest, /id="guest-join-featured-label"/);
  assert.match(guest, /data-home-join-rest="">More communities<\/h3>/);
  assert.doesNotMatch(guest, /data-home-pin=|data-home-join=|data-guest-card-footer/);
  // Nothing featured: no strip, and the list is everything, under its head.
  const none = draw({ apps: APPS.map((a) => ({ ...a, featured: false })) });
  assert.doesNotMatch(none, /data-home-join-featured/);
  assert.match(none, /data-home-join-rest="">More communities<\/h3>/, 'nothing featured: the list keeps its head');
  assert.deepEqual(cardsOf(none), ['game-corner', 'todo-list', 'fresh-one']);
  // Every community of the kind is featured (a kind like Food & drink today
  // cannot be chosen through the static renderer, so this draws the same
  // state): Featured, then the list's own empty line, as Home's list says it.
  const onlyFeatured = draw({ apps: APPS.filter((a) => a.featured) });
  assert.match(onlyFeatured, /data-home-join-featured/);
  assert.deepEqual(cardsOf(onlyFeatured), [], 'Featured is the only group of cards');
  assert.doesNotMatch(onlyFeatured, /data-home-h-range|data-home-join-sort=/, 'no count and no sort over nothing');
  assert.match(onlyFeatured, new RegExp(`<p class="home-h-none">${message('home:join.allJoined').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, '&#x27;')}</p>`));
});

test('Discover more shared apps is the rest, most active first, eight at a time on a phone, saying how many more', () => {
  const html = renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ apps: MANY }));
  assert.deepEqual([...html.matchAll(/data-guest-featured="([^"]+)"/g)].map((m) => m[1]), [], 'nothing featured by an admin');
  assert.deepEqual([...html.matchAll(/data-home-h-row="([^"]+)"/g)].map((m) => m[1]),
    ['a01', 'a02', 'a03', 'a04', 'a05', 'a06', 'a07', 'a08'], 'in order of people active, tryable or not');
  assert.match(html, /<span class="home-h-range" data-home-h-range="">20 more<\/span>/);
  assert.match(html, /<button type="button" class="home-h-more" data-home-h-more="">Show more apps <span aria-hidden="true">→<\/span><\/button>/, 'a phone grows by eight');
  assert.equal(message('home:open.sharedMore', { count: 1, n: '1' }), '1 more');
  assert.equal(message('home:open.sharedMatches', { count: 28, n: '28' }), '28 matches');
  assert.equal(message('home:open.sharedMatches', { count: 1, n: '1' }), '1 match');
  const catalog = JSON.parse(read('frontend/locales/en/auth.json'));
  assert.equal(catalog['guest.more'], undefined, 'the old heading is gone');
});

test('the card grows into its project\'s page and back: a view transition with one name, skipped without support or with less motion', async () => {
  const { morph, HERO_NAME } = loadTsx('frontend/src/features/guest/card-morph.ts');
  assert.equal(HERO_NAME, 'guest-hero');
  const el = (top = 100) => ({ style: { viewTransitionName: '' }, getBoundingClientRect: () => ({ width: 200, top, bottom: top + 120 }) });
  const saved = { document: globalThis.document, window: globalThis.window };
  const setup = ({ vt = true, reduce = false } = {}) => {
    const log = [];
    globalThis.window = { innerHeight: 900, matchMedia: () => ({ matches: reduce }) };
    globalThis.document = vt ? {
      startViewTransition(update) {
        log.push('start');
        const done = Promise.resolve().then(update);
        return { ready: done, finished: done };
      },
    } : {};
    return log;
  };
  try {
    // Without support: the page simply changes.
    let navigated = 0;
    let from = el();
    setup({ vt: false });
    morph(from, () => { navigated++; }, () => el());
    assert.equal(navigated, 1);
    assert.equal(from.style.viewTransitionName, '');
    // Asked for less motion: the same.
    let log = setup({ reduce: true });
    morph(el(), () => { navigated++; }, () => el());
    assert.equal(navigated, 2);
    assert.deepEqual(log, []);
    // With it: the card's picture is named, then the name moves to the page's
    // band once the new view is drawn, and comes off when it finishes.
    log = setup();
    from = el();
    const to = el();
    let named = '';
    morph(from, () => { navigated++; }, () => { named = from.style.viewTransitionName; return to; });
    assert.equal(from.style.viewTransitionName, 'guest-hero', 'named before the old view is taken');
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(log, ['start']);
    assert.equal(navigated, 3);
    assert.equal(named, '', 'one element carries the name at a time');
    assert.equal(to.style.viewTransitionName, '', 'cleared once it finished');
    // A target at rest off screen is left unnamed, so nothing flies away.
    setup();
    const far = el(5000);
    const seen = [];
    far.style = new Proxy({ viewTransitionName: '' }, { set(o, k, v) { seen.push(v); o[k] = v; return true; } });
    morph(el(), () => {}, () => far);
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(seen, [], 'never named');
  } finally {
    globalThis.document = saved.document;
    globalThis.window = saved.window;
  }
  // Discover and the page's All communities chip both use it; the project
  // card's picture is its target (./project-card.tsx, on the guest page).
  const card = read('frontend/src/features/guest/project-card.tsx');
  assert.match(card, /data-project-preview="" data-guest-hero=\{hero \? '' : undefined\}/);
  assert.match(card, /<ProjectPreview app=\{app\} cover=\{cover\} hero=\{place === 'guest'\} onOpen=\{onOpenPicture\} openLabel=\{openPictureLabel\} tag=\{pictureTag\} \/>/);
  assert.match(read(PROJECT), /<ProjectCard\s+place="guest"[\s\S]*?data-guest-project-band=""/);
  assert.match(read(LANDING), /morph\(projectHero\(slug\), \(\) => \{ location\.hash = to; \}, \(\) => cardCover\(slug\)\);/);
  assert.match(read('public/css/app.css'), /::view-transition-group\(guest-hero\) \{\s+animation-duration: 0\.4s;/);
});

test('the picture you pressed is the one that flies: the page\'s comes in at the end, not cross-faded from the start', () => {
  // The page's picture starts on its still and fades its loop in once it plays, so a snapshot taken ~30ms after the
  // press is the poster. A card under the pointer is already playing the loop: cross-faded the whole way, the box
  // turned from the loop into the poster and back in mid-air (26 Nov 2026).
  const css = read('public/css/app.css');
  const card = read('frontend/src/features/guest/project-card.tsx');
  assert.match(card, /shown \? 'opacity-100' : 'opacity-0'/, 'the loop still fades in once it plays, after the snapshot');
  assert.match(css, /@keyframes guest-hero-hold-out \{\s+0%, 75% \{ opacity: 1; \}\s+100% \{ opacity: 0; \}\s+\}/);
  assert.match(css, /@keyframes guest-hero-hold-in \{\s+0%, 75% \{ opacity: 0; \}\s+100% \{ opacity: 1; \}\s+\}/);
  assert.match(css, /::view-transition-old\(guest-hero\) \{\s+animation-name: guest-hero-hold-out;\s+animation-timing-function: linear;\s+\}/);
  assert.match(css, /::view-transition-new\(guest-hero\) \{\s+animation-name: guest-hero-hold-in;\s+animation-timing-function: linear;\s+\}/);
  // It changes the two pictures only: the group's own flight keeps its 0.4s and its curve.
  assert.match(css, /::view-transition-group\(guest-hero\) \{\s+animation-duration: 0\.4s;\s+animation-timing-function: cubic-bezier\(0\.2, 0\.8, 0\.2, 1\);/);
});

test('the kinds, in the chips and in the menu, and the sort of the rest', () => {
  // Nothing featured, so all three cards are the list the sort orders.
  const html = renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ apps: APPS.map((a) => ({ ...a, featured: false })) }));
  assert.match(html, /data-home-join-kind="games"/);
  assert.match(html, /data-home-join-kind="tools"/);
  assert.doesNotMatch(html, /data-home-join-kind="learning"/, 'only kinds some app has');
  // The menu's Browse names the same kinds, All first and chosen, each a
  // button that says whether it is the one chosen (from 860px it stands in
  // for the chips, app.css).
  assert.deepEqual([...html.matchAll(/data-guest-h-kind="([^"]+)"/g)].map((m) => m[1]), ['all', 'games', 'tools']);
  assert.match(html, /aria-pressed="true" data-guest-h-kind="all"/);
  const sort = html.match(/<select[^>]*data-home-join-sort=""[^>]*>([\s\S]*?)<\/select>/);
  assert.ok(sort, 'the rest has a sort menu');
  assert.match(sort[0], new RegExp(`aria-label="${message('home:join.sort.label')}"`));
  assert.deepEqual([...sort[1].matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]), ['trending', 'new', 'week'],
    'the signed-in Home\'s sorts: Most active, New, Most built this week');
  assert.match(html, /<span class="wip-sort" data-home-join-sort-box=""><select[^>]*data-home-join-sort=""[^>]*>[\s\S]*?<\/select><svg[^>]*class="wip-sort-mark"[^>]*aria-hidden="true"/,
    'the select, then its chevron, in one box');
  // One card is nothing to order: the menu is not drawn.
  const one = renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ apps: APPS.filter((a) => a.slug === 'fresh-one') }));
  assert.doesNotMatch(one, /data-home-join-sort=/, 'one card, no sort');
  // The page shares one choice of kind between the menu and the chips.
  assert.match(read(DISCOVER), /kind=\{kind\}\s+onKind=\{setKind\}/);
  assert.doesNotMatch(html, /data-guest-join=|data-guest-join-continue=/);
});

test('while the directory loads, placeholders; when it cannot be read, a line and Try again', () => {
  const loading = renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ apps: null }));
  assert.match(loading, /aria-busy="true"/);
  assert.doesNotMatch(loading, /data-guest-card=/);
  const failed = renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ apps: null, failed: true }));
  assert.ok(text(failed).includes(message('home:join.failed')), 'the shared block names what could not load');
  // An empty list is nothing fresh to show: it gets the whole warning block,
  // not a line above empty cards (#7399).
  const failedEmpty = renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ apps: [], failed: true, onRetry() {} }));
  assert.match(failedEmpty, /data-apps-load-error=""/);
  assert.doesNotMatch(failedEmpty, /data-guest-card=/);
  // Without a way to read again, only the sentence.
  assert.doesNotMatch(failed, /data-guest-retry=/);
  // With one, the button under it says so (#6007).
  const retried = renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ apps: null, failed: true, onRetry() {} }));
  assert.ok(text(retried).includes(message('home:join.failed')), 'the shared block names what could not load');
  const button = retried.match(/<button[^>]*data-guest-retry=""[^>]*>([\s\S]*?)<\/button>/);
  assert.ok(button, 'a Try again button under the failure line');
  assert.equal(text(button[1]).join(' '), message('auth:guest.retry'));
  // And nothing to press when it did not fail.
  assert.doesNotMatch(renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ onRetry() {} })), /data-guest-retry=/);
});

// ─── guest-project.tsx ────────────────────────────────────────────

const projectProps = (app) => ({ app, primaryClass: 'pill', onIntent() {}, onOpenInside() {}, onShare() {} });

test('a project page: All communities, the banner with Open app, Join and the ⋯ that holds Share and Use as template, and no Pin or tabs', () => {
  const html = renderComponent(PROJECT, 'GuestProject', projectProps(APPS[0]));
  assert.match(html, /data-guest-project="game-corner"/);
  assert.match(html, /<button type="button" data-guest-all-communities=""[^>]*><svg[^>]*>[\s\S]*?<\/svg>All communities<\/button>/);
  // The way back is a white sticker chip: the surface's white on the ink
  // outline with the hard edge, drawn at 36px and 44px to a finger. Not the
  // header's periwinkle tint, which is the header's own ink.
  assert.match(html, /data-guest-all-communities="" class="un-touch-target inline-flex h-9 items-center gap-1 self-start rounded-full bg-\[var\(--one-surface\)\] [^"]*shadow-\[inset_0_0_0_1px_var\(--one-edge-line\),1\.5px_1\.5px_0_0_var\(--one-edge-shade\)\] mb-3\.5"/);
  assert.doesNotMatch(read(PROJECT), /--brand-tint|--brand-ink/);
  // THE BANNER (Round 2 of the app pages, 15 Dec 2026): the picture, then
  // the words, on the brand's sky. Pressing the picture opens the app, as
  // Open app does: one layer over it, for a pointer or a finger only (the
  // button beside it is the same action with a name), wearing "Open full
  // screen" in its corner.
  assert.match(html, /<section data-app-banner="guest" data-project-card="guest" data-guest-project-band="" class="apb" style="--apb-color:[^"]+"><div class="apb-pic" data-app-banner-pic=""><div data-project-preview="" data-guest-hero=""[^>]*>[\s\S]*?<button type="button" tabindex="-1" aria-hidden="true" data-project-preview-open="" class="absolute inset-0 flex h-full w-full cursor-pointer items-end justify-end rounded-2xl p-2\.5 hover:bg-white\/10"><span data-project-preview-open-label="" class="apb-open-pill [^"]*"><svg[^>]*>[\s\S]*?<\/svg>Open full screen<\/span><\/button><\/div><\/div><div class="apb-words" data-app-banner-words="">/);
  assert.equal(message('auth:guest.project.card.openFullScreen'), 'Open full screen');
  assert.match(html, /<h1 data-project-card-name="" class="apb-name [^"]*">Game Corner<\/h1>/);
  assert.match(html, /<p data-project-card-description="" class="apb-desc line-clamp-2">Classic games, fresh every day\.<\/p>/);
  // Its row (Open first, 18 Dec 2026): Open app, the main button, where the
  // app has a view for somebody with no account; Join, the white one beside
  // it; then the ⋯.
  assert.match(html, /<div data-project-card-actions="" class="apb-actions"><a href="https:\/\/game-corner\.example" data-guest-try="game-corner" class="apb-btn apb-btn-sun apb-btn-grow"><span class="truncate">Open app<\/span><\/a><button type="button" data-guest-join-project="" class="apb-btn apb-btn-white apb-btn-grow"><svg[^>]*>[\s\S]*?<\/svg>Join<\/button><div class="apb-more relative shrink-0" data-banner-more=""><button type="button" data-banner-more-button="" aria-haspopup="menu" aria-expanded="false" aria-label="More options" title="More options" class="apb-btn apb-btn-white apb-btn-round">/);
  assert.equal(message('auth:guest.project.openApp'), 'Open app');
  assert.equal(message('auth:guest.project.more'), 'More options');
  assert.doesNotMatch(html, /data-guest-use=|data-guest-needs-account=/);
  // The ⋯ holds Share and Use as template; closed, it draws no menu.
  assert.doesNotMatch(html, /data-banner-more-menu|data-guest-share=/);
  assert.match(read(PROJECT), /\{ key: 'share', icon: <ShareIcon aria-hidden="true" \/>, label: t\('auth:guest\.project\.share'\), onSelect: \(\) => onShare\(app\) \},\s*\{ key: 'template', icon: <AppWindowIcon aria-hidden="true" \/>, label: t\('auth:guest\.project\.useAsTemplate'\), onSelect: useAsTemplate \},/);
  assert.equal(message('auth:guest.project.useAsTemplate'), 'Use as template');
  // Somebody signed in (a waitlisted account) has no Join: Open, by name, is
  // their main button, and Share stands alone beside it.
  const signedIn = renderComponent(PROJECT, 'GuestProject', { ...projectProps(APPS[0]), signedIn: true });
  assert.match(signedIn, /<div data-project-card-actions="" class="apb-actions"><a [^>]*data-guest-try="game-corner" class="apb-btn apb-btn-sun apb-btn-grow"><span class="truncate">Open Game Corner<\/span><\/a><button type="button" data-guest-share="" aria-label="Share" class="apb-btn apb-btn-white apb-btn-round">/);
  assert.equal(message('auth:guest.project.openNamed', { project: 'Game Corner' }), 'Open Game Corner');
  assert.doesNotMatch(signedIn, /data-guest-join-project|data-banner-more|data-guest-template/);
  // #6433 asked for Pin to go from the signed-out page; the tabs went with
  // the rebuild (the hand-off of 11 Nov 2026).
  assert.doesNotMatch(html, /data-guest-pin-project|role="tablist"|data-guest-tab=|data-guest-members-only/);
  // Who is around: numbers only, over the buttons (Round 2), with a few
  // drawn faces that are pictures, not the people. How many built it now;
  // the week's count comes with the overview.
  const words = text(html);
  assert.match(html, /<div data-guest-people="" class="apb-people"><span class="apb-faces" aria-hidden="true">(?:<img src="\/brand\/groups\/avatar-[fm]\d\.webp" alt="" width="30" height="30" decoding="async" draggable="false"\/>){3}<\/span><span class="apb-people-words"><span data-guest-people-collaborators=""><b>3<\/b> collaborators<\/span><\/span><\/div>/);
  assert.equal(message('auth:guest.project.people.collaborators', { count: 3 }), '<0>3</0> collaborators');
  assert.equal(message('auth:guest.project.people.collaborators', { count: 1 }), '<0>1</0> collaborator');
  assert.doesNotMatch(html, /data-guest-people-active|data-guest-people-members/);
  const card = html.slice(html.indexOf('data-guest-project-band'), html.indexOf('</section>'));
  assert.ok(card.indexOf('data-guest-people=""') < card.indexOf('data-project-card-actions'), 'over the buttons, in the banner');
  // HOW THIS APP WORKS, a strip under the banner: three points, each its
  // tile, a title and a line.
  const how = html.slice(html.indexOf('<section data-guest-how=""'), html.indexOf('data-guest-cols'));
  assert.match(how, /<span data-ghp-cap="">How this app works<\/span><h2 data-ghp-serif="" class="[^"]*">Its collaborators own it<\/h2>/);
  assert.deepEqual([...how.matchAll(/<div data-guest-how-point="(\w+)"[^>]*><span data-ghp-tag="(\w+)"[^>]*aria-hidden="true">/g)].map((m) => [m[1], m[2]]),
    [['run', 'run'], ['change', 'change'], ['votes', 'votes']]);
  for (const [key, title, sub] of [
    ['run', 'Run by its collaborators', 'No company decides'],
    ['change', 'Anyone can change it', 'Describe it, Homeroom builds it'],
    ['votes', 'Votes make it live', 'Enough yes votes and it ships'],
  ]) {
    assert.equal(message(`auth:guest.project.how.${key}.title`), title);
    assert.equal(message(`auth:guest.project.how.${key}.sub`), sub);
    assert.ok(text(how).includes(title) && text(how).includes(sub), `${key} is on the strip`);
  }
  assert.ok(html.indexOf('</section>') < html.indexOf('<section data-guest-how=""'), 'under the banner');
  // The join card: Help build it, and the button that says what joining is for.
  assert.equal(message('auth:guest.project.helpBuild.title'), 'Help build it');
  assert.equal(message('auth:guest.project.helpBuild.sub'), 'Suggest changes. Vote on what ships.');
  assert.ok(words.includes('Help build it') && words.includes('Suggest changes. Vote on what ships.'));
  assert.match(html, /data-guest-made-join=""[^>]*>Sign up to contribute</);
  assert.doesNotMatch(html, /Made together|Members vote on every change|Sign up to vote and suggest/);
  // Without the directory's other apps (See what visitors see), no More open apps.
  assert.doesNotMatch(html, /data-guest-more-apps/);
});

test('a project page reads its overview: counts from the minimums in the card, no What it\'s like, two changes then the rest, what went live this month and who approved it', () => {
  const pic = (id) => `/api/public/apps/game-corner/changes/${id}/stills/a${id}`;
  const lately = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
  const overview = (over = {}) => ({
    app: { ...APPS[0], builders: 3, open_votes: 13 },
    activity: { active_week: 34, merged_month: 39 },
    votes: [1, 2, 3].map((id) => ({
      id, pr_number: id, title: `Change ${id}`, summary: `What change ${id} does.`, yes: 10 + id, no: 0,
      pictures: id === 1 ? { before: pic(100), after: pic(101) } : null,
    })),
    merged: [11, 12, 13, 14].map((id) => ({
      id, title: `Live ${id}`, summary: null, merged_at: lately, picture: pic(id),
      approved_by: { 11: 'community', 12: 'creator', 13: null, 14: 'member' }[id],
    })),
    requests: null,
    ...over,
  });
  const page = (o) => renderComponent(PROJECT, 'GuestProject', { ...projectProps(o.app), initialOverview: o });
  const html = page(overview());
  const words = text(html);
  // How many built it and the week's people, on one line in the banner, a
  // dot between; the overview's count of builders wins over the directory's.
  assert.match(html, /<span class="apb-people-words"><span data-guest-people-collaborators=""><b>3<\/b> collaborators<\/span><span aria-hidden="true"> · <\/span><span data-guest-people-active=""><b>34<\/b> active this week<\/span><\/span>/);
  assert.equal(message('auth:guest.project.people.active', { count: 34 }), '<0>34</0> active this week');
  // What it's like is gone: Recently live shows the same changes.
  assert.doesNotMatch(html, /data-guest-like/);
  // Up for a vote · 13: two rows, then the rest, which See all opens in place.
  assert.ok(words.includes(message('auth:guest.project.upForVoteCount_other', { count: 13 })));
  assert.equal([...html.matchAll(/<div data-guest-vote="/g)].length, 2);
  assert.match(html, /data-guest-votes-all=""[^>]*>See all 13</);
  assert.match(html, /<button type="button" data-guest-votes-more=""[^>]*>[\s\S]*?11 more up for a vote/);
  // A row: its small after picture, its title, the tally under it and a
  // chevron; the row opens the change, where Join to vote is. One form at
  // every width, the side column's: the rows sit in that column from 768px,
  // so the wide row (a Before · After badge, a line of the summary and a
  // Vote button, drawn from 768 to 1023.98px) has no window left.
  assert.match(html, /<div data-guest-vote="1"[^>]*><button type="button" data-guest-vote-open=""/);
  assert.match(html, new RegExp(`<span class="relative h-\\[72px\\] w-\\[72px\\] shrink-0 [^"]*"><img src="${pic(101)}"`));
  // The tally in words: how many voted yes, in green with a check, and how
  // many voted no only when somebody did (Round 2).
  assert.match(html, /<span data-guest-vote-yes="" class="inline-flex items-center gap-1 text-\[color:var\(--ghp-yes\)\]"><svg[^>]*>[\s\S]*?<\/svg>11 voted yes<\/span><\/span>/);
  assert.equal(message('auth:guest.project.votedYes', { count: 1 }), '1 voted yes');
  assert.doesNotMatch(html, /data-guest-vote-no/);
  const split = page(overview({ votes: [{ id: 5, pr_number: 5, title: 'Change 5', summary: null, yes: 12, no: 2, pictures: null }] }));
  assert.match(split, /12 voted yes<\/span><span data-guest-vote-no="" class="text-\[color:var\(--ghp-no\)\]">2 voted no<\/span>/);
  assert.doesNotMatch(html, /data-guest-vote-btn|Before · After|What change 1 does\./);
  // Two columns from 768px: a 300px side column beside the Discussion, 340px from 1024px.
  assert.match(html, /<div data-guest-cols="" class="flex flex-col md:mt-8 md:grid md:grid-cols-\[300px_minmax\(0,1fr\)\] md:items-start md:gap-5 lg:grid-cols-\[340px_minmax\(0,1fr\)\] lg:gap-6"><div data-guest-side="" class="contents md:flex md:min-w-0 md:flex-col /);
  assert.match(html, /<div data-guest-talk="" class="[^"]*order-3 min-w-0 md:order-none md:mt-0">/);
  assert.doesNotMatch(read(PROJECT), /lg:order-none|lg:hidden|md:flex-row/);
  // Recently live: three rows and how many more went live this month, each
  // saying who said yes, in words that name nobody: the community for two
  // or more people, its creator alone, nothing when no yes was counted.
  assert.equal([...html.matchAll(/data-guest-merged="/g)].length, 3);
  assert.match(html, /data-guest-merged="11"[\s\S]*?data-guest-merged-approved="community"[^>]*><svg[^>]*text-\[color:var\(--state-ok\)\][\s\S]*?Approved by community/);
  assert.match(html, /data-guest-merged="12"[\s\S]*?data-guest-merged-approved="creator"[\s\S]*?Approved by its creator/);
  const row13 = html.slice(html.indexOf('data-guest-merged="13"'), html.indexOf('data-guest-live-more'));
  assert.doesNotMatch(row13, /data-guest-merged-approved/);
  assert.match(html, /data-guest-live-more=""[\s\S]*?36 more live this month/);
  assert.doesNotMatch(html, /username|Homeroom bot/, 'no names');
  // Under its minimum the week's count says nothing (how many built it is
  // said from one, as Featured's card says it); under three pictures, no
  // strip; with nothing this month, no more row.
  const quiet = page(overview({
    activity: { active_week: 4, merged_month: 0 },
    merged: overview().merged.slice(0, 2),
    app: { ...APPS[0], member_count: 12, builders: 1, open_votes: 3 },
  }));
  assert.match(quiet, /<span data-guest-people-collaborators=""><b>1<\/b> collaborator<\/span><\/span><\/div>/);
  assert.doesNotMatch(quiet, /data-guest-people-active|data-guest-like=|data-guest-live-more/);
  const nobody = page(overview({ activity: { active_week: 4, merged_month: 0 }, app: { ...APPS[0], builders: 0 } }));
  assert.doesNotMatch(nobody, /data-guest-people/, 'no line at all with neither count to say');
});

test('the foot of a project page: Use as template in its own box, then More open apps on Homeroom', () => {
  const { moreApps } = loadTsx(PROJECT);
  // Other projects only, in the directory's order, three at most.
  assert.deepEqual(moreApps(APPS, 'game-corner').map((a) => a.slug), ['todo-list', 'fresh-one']);
  assert.deepEqual(moreApps([...APPS, { slug: 'a' }, { slug: 'b' }], 'game-corner').map((a) => a.slug), ['todo-list', 'fresh-one', 'a']);
  assert.deepEqual(moreApps(null, 'game-corner'), []);
  const html = renderComponent(PROJECT, 'GuestProject', { ...projectProps(APPS[0]), others: APPS });
  // The template box: what a copy carries and what it leaves, in a game's words.
  assert.match(html, /<section data-guest-template=""[^>]*><span data-ghp-template-tile=""[^>]*aria-hidden="true"><svg[^>]*>[\s\S]*?<\/svg><\/span><div[^>]*><h2 data-ghp-serif="" class="[^"]*">Want one for your own group\?<\/h2><p data-ghp-mut="" class="[^"]*">Use Game Corner as a template: you get the app, with none of its members, posts or game history\. This one keeps growing here\.<\/p><\/div><button type="button" data-guest-template-use="" class="apb-btn apb-btn-white apb-btn-sm shrink-0"><svg[^>]*>[\s\S]*?<\/svg>Use as template<\/button><\/section>/);
  assert.equal(message('auth:guest.project.template.body', { project: 'Todo List' }),
    'Use Todo List as a template: you get the app, with none of its members, posts or data. This one keeps growing here.');
  // It asks to sign up for that, and the sheet says so.
  const src = read(PROJECT);
  assert.match(src, /const useAsTemplate = \(\) => onIntent\(\{ kind: 'template', app \}\);/);
  assert.match(src, /data-guest-template-use=""[\s\S]{0,120}?onClick=\{useAsTemplate\}/);
  assert.match(read(LANDING), /case 'template': return waitlist \? t\('auth:guest\.sheet\.waitlistTemplate', \{ project \}\) : t\('auth:guest\.sheet\.template', \{ project \}\);/);
  assert.equal(message('auth:guest.sheet.template', { project: 'Game Corner' }), 'Sign up to use Game Corner as a template');
  assert.equal(message('auth:guest.sheet.waitlistTemplate', { project: 'Game Corner' }), 'Create your account to use Game Corner as a template');
  // More open apps: a card each, a door to that project's page, with how
  // many are in it when anybody is; Explore all is the way back to the list.
  assert.ok(html.indexOf('data-guest-template=""') < html.indexOf('data-guest-more-apps=""'), 'under the template box');
  assert.match(html, /<section data-guest-more-apps=""[^>]*><div[^>]*><h2 data-ghp-cap="">More open apps on Homeroom<\/h2><button type="button" data-guest-more-apps-all=""[^>]*>Explore all<\/button><\/div>/);
  assert.match(html, /<a href="\/app\/todo-list" data-guest-more-app="todo-list"[^>]*>[\s\S]*?<b class="[^"]*">Todo List<\/b><span data-ghp-mut="" class="[^"]*">1 member<\/span><\/span><\/a><a href="\/app\/fresh-one" data-guest-more-app="fresh-one"[^>]*>[\s\S]*?<b class="[^"]*">Fresh<\/b><\/span><\/a>/);
  assert.doesNotMatch(html, /data-guest-more-app="game-corner"/, 'never the project the page is about');
  assert.match(src, /data-guest-more-apps-all=""[\s\S]{0,120}?onClick=\{\(\) => onAllCommunities\?\.\(\)\}/);
  // Somebody signed in has their own ways to make a project: no template box.
  assert.doesNotMatch(renderComponent(PROJECT, 'GuestProject', { ...projectProps(APPS[0]), signedIn: true, others: APPS }), /data-guest-template/);
  // The landing hands the page the directory it already read.
  assert.match(read('frontend/src/features/guest/guest-project-page.tsx'), /<GuestProject \{\.\.\.project\} others=\{apps\} \/>/);
});

test('an app with no view for visitors yet: Sign up to open, with a line saying it needs a free account', () => {
  const html = renderComponent(PROJECT, 'GuestProject', projectProps(APPS[1]));
  assert.doesNotMatch(html, /data-guest-try=/);
  assert.match(html, /data-guest-use=""[^>]*><span class="truncate">Sign up to open<\/span>/);
  // Nothing to open yet: Join stays the main button, first, and Sign up to
  // open is the white one beside it.
  assert.match(html, /<div data-project-card-actions="" class="apb-actions"><button type="button" data-guest-join-project="" class="apb-btn apb-btn-sun apb-btn-grow"><svg[^>]*>[\s\S]*?<\/svg>Join<\/button><button type="button" data-guest-use="" class="apb-btn apb-btn-white apb-btn-grow">/);
  assert.match(html, /data-guest-needs-account=""[^>]*>Todo List needs a free account to use\.</);
  // A game says "to play".
  const game = renderComponent(PROJECT, 'GuestProject', projectProps({ ...APPS[1], category: 'games' }));
  assert.match(game, /needs a free account to play\.</);
});

test('a change opened from Up for a vote: its title, its before and after with a slider, the tally and Join to vote', () => {
  const vote = { id: 7, pr_number: 1, title: 'Smooth tiles', summary: 'Tiles glide.', yes: 8, no: 0, pictures: { before: '/b', after: '/a' } };
  const html = renderComponent(PROJECT, 'GuestChange', { vote, app: APPS[0], onBack() {}, onIntent() {} });
  assert.match(html, /data-guest-change-back="" aria-label="Back to Game Corner"/);
  assert.match(html, /<h2[^>]*>Smooth tiles<\/h2>/);
  assert.match(html, /<img src="\/a" alt="After"/);
  assert.match(html, /<img src="\/b" alt="Before"[^>]*style="clip-path:inset\(0 50% 0 0\)"/);
  assert.match(html, /<input type="range"[^>]*data-guest-change-slider=""/);
  assert.ok(text(html).includes(message('auth:guest.project.change.tally', { yes: 8, no: 0 })));
  assert.match(html, /data-guest-change-join=""[^>]*>Join to vote</);
  // Without pictures, the words alone.
  const bare = renderComponent(PROJECT, 'GuestChange', { vote: { ...vote, pictures: null }, app: APPS[0], onBack() {}, onIntent() {} });
  assert.doesNotMatch(bare, /data-guest-change-compare|data-guest-change-slider/);
});

test('the overview it reads carries no names; Top contributors is the one place the page names anybody', () => {
  const src = read(PROJECT);
  assert.match(src, /fetchOverview\(app\.slug\)/);
  assert.doesNotMatch(src, /username|contributors\.map|\.names\b/);
  // The server side of the same promise is pinned in tests/public-api.test.js.
  assert.doesNotMatch(read('src/services/public-project.js'), /username/);
  // Top contributors (the member hub's card, for visitors too) reads its own
  // route, which carries a username and a count and nothing else.
  assert.match(src, /<GuestContributors slug=\{app\.slug\} initial=\{initialContributors\} className=\{SECTION\} \/>/);
  assert.match(read(GUEST_CONTRIB), /fetchTopContributors\(slug\)/);
  assert.match(read(DATA), /\/api\/public\/apps\/\$\{encodeURIComponent\(slug\)\}\/top-contributors/);
});

test('Top contributors on the signed-out page: the hub\'s list and rules, This month or All time, nothing under two people', () => {
  const people = (n) => Array.from({ length: n }, (_, i) => ({ username: `p${i + 1}`, n: 10 - i }));
  const card = (data) => renderComponent(GUEST_CONTRIB, 'GuestContributorsCard', { data });
  const html = card({ month: people(3), all_time: people(5) });
  assert.match(html, /<section data-guest-contributors="month"/, 'opens on This month');
  assert.ok(text(html).includes(message('project:hub.contributors.title')));
  assert.equal([...html.matchAll(/data-guest-contributor="/g)].length, 3);
  assert.ok(text(html).includes(message('project:hub.contributors.count_other', { count: 10 })));
  // The shared strip's radio kind in its segment look (@/components/ui/tabs.tsx).
  assert.match(html, /<div role="radiogroup" aria-label="[^"]+" class="one-seg" style="--one-seg-n:2;--one-seg-i:0">/);
  assert.match(html, /aria-checked="true" data-guest-contrib-span="month"/);
  // Nobody this month: it opens on All time.
  assert.match(card({ month: [], all_time: people(4) }), /data-guest-contributors="all"/);
  // A list of one is no list, as on the hub.
  assert.equal(card({ month: people(1), all_time: people(1) }), '');
  assert.equal(card(null), '');
  const { CONTRIBUTORS_MIN } = loadTsx(DATA);
  assert.equal(CONTRIBUTORS_MIN, 2);
  assert.match(read('frontend/src/features/dev-board/workshop/hub-cards.tsx'), /export const HUB_CONTRIBUTORS_MIN = 2;/);
});

// ─── the story's short version ────────────────────────────────────

test('version H\'s hero heads the signed-out Home: the headline, its sentence, Build an app with the door to private communities, Explore apps, and the month', () => {
  const HOME = 'frontend/src/features/guest/guest-home.tsx';
  const html = renderComponent(HOME, 'GuestHero', { apps: [], month: null, onStart() {} });
  assert.deepEqual(text(html), [
    'Apps the internet builds together',
    message('auth:guest.h.sub'),
    'Build an app',
    'Just for your group?', 'Make it private →',
    'Explore apps',
    'No account needed',
  ]);
  assert.match(html, /<section data-landing-story="" data-landing-story-compact="" data-guest-h-hero="" class="gh-hero" aria-labelledby="gh-hero-title">/);
  assert.match(html, /<h1 id="gh-hero-title" class="gh-hero-title">Apps the internet builds together<\/h1>/);
  assert.equal(message('auth:guest.h.headline'), 'Apps the internet builds together');
  // Build an app is the one way to make an account here; Explore apps
  // scrolls to Open apps, and the private door is a link.
  assert.match(html, /<button type="button" class="gh-pill gh-pill-sun" data-landing-story-start=""><svg class="gh-pill-plus"[^>]*>.*?<\/svg>Build an app<\/button><a href="\/communities" class="gh-hero-small" data-landing-story-private=""><span class="gh-hero-ask">Just for your group\?<br\/><\/span><u>Make it private →<\/u><\/a>/);
  assert.match(html, /<svg class="gh-sparkle"[^>]*aria-hidden="true">/);
  assert.match(html, /<button type="button" class="gh-pill gh-pill-white" data-landing-story-explore="">Explore apps<\/button>/);
  assert.deepEqual([...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]), ['/communities']);
  assert.match(read(HOME), /onClick=\{\(\) => scrollToPart\(GUEST_APPS_ID\)\}/);
  assert.doesNotMatch(html, /data-landing-story-month/, 'no figures until the read brings them');
  // THIS MONTH, once the read has it: one pill over the headline, the
  // month's changes alone. The people are counted once on the page, by the
  // menu's people box (../home/open-apps.tsx PeopleBox).
  const lived = renderComponent(HOME, 'GuestHero', { apps: [], month: { changes: 1409, contributors: 87, allTimeContributors: 512 }, onStart() {} });
  assert.match(lived, /<span class="gh-stat" data-landing-story-month=""><i aria-hidden="true"><\/i><span><strong>1,409<\/strong> changes this month<\/span><\/span>/);
  assert.doesNotMatch(lived.match(/<span class="gh-stat"[^]*?<\/span><\/span>/)[0], /contributor|512|87/, 'no count of people in the pill');
  assert.equal(message('auth:guest.h.stat', { count: 1409, changes: '1,409' }), '<0>1,409</0> changes this month');
  const one = renderComponent(HOME, 'GuestHero', { apps: [], month: { changes: 1, contributors: 1, allTimeContributors: 30 }, onStart() {} });
  assert.match(one, /<span><strong>1<\/strong> change this month<\/span>/);
  // The wheel of apps beside the words, from five apps: the featured ones
  // first; one with no picture is a pastel card with its icon. For the eye only.
  const four = ['a', 'b', 'c', 'd'].map((slug, i) => ({ slug, name: slug.toUpperCase(), featured: true, featured_order: i + 1, illustration_url: i ? null : '/p.webp' }));
  assert.doesNotMatch(renderComponent(HOME, 'GuestHero', { apps: four, month: null, onStart() {} }), /gh-deck/, 'too few for a wheel');
  const apps = [...four, { slug: 'e', name: 'E', featured: true, featured_order: 5, illustration_url: null }];
  const deck = renderComponent(HOME, 'GuestHero', { apps, month: null, onStart() {} });
  assert.match(deck, /<div class="gh-deck"><div class="gh-wheel" aria-hidden="true">/);
  assert.equal([...deck.matchAll(/class="gh-wheel-card"/g)].length, 5);
  assert.equal([...deck.matchAll(/class="gh-wheel-plain"/g)].length, 4);
  assert.match(read(HOME), /const still = reducedMotion\(\);/, 'a still wheel under reduced motion');
  assert.match(read('public/css/app.css'), /@media \(min-width: 860px\) \{\s+\.gh-deck \{ display: block;/, 'from 860px, beside the words or along the foot of the sky');
  // A laptop with the menu up (17 Dec 2026): by the sky's own width, the
  // words and the wheel stay side by side from 720px, and under that the
  // words are centred over the wheel, which runs along the sky's foot. Never
  // the wheel wrapped under words that keep to the left of a half-empty sky.
  const heroCss = read('public/css/app.css');
  assert.match(heroCss, /\.gh-hero \{[^}]*container: gh-hero \/ inline-size;/, 'the hero is measured by its own width');
  assert.match(heroCss, /@container gh-hero \(min-width: 720px\) and \(max-width: 899\.98px\) \{\s+\.gh-hero:has\(> \.gh-deck\) \.gh-hero-words \{ flex: 0 0 384px; padding-inline: 28px; \}/, 'side by side down to 720px');
  assert.match(heroCss, /@container gh-hero \(max-width: 719\.98px\) \{[^@]*\.gh-hero:has\(> \.gh-deck\) \.gh-hero-words \{ flex: 1 1 100%; align-items: center; text-align: center;/, 'centred under that');
  assert.match(heroCss, /@container gh-hero \(max-width: 719\.98px\) \{[^@]*\.gh-hero:has\(> \.gh-deck\) \.gh-deck \{ flex: 1 1 100%; min-height: 0; height: 220px; \}/, 'the wheel along the foot of the sky');
  for (const file of ['sky.webp']) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'public/brand/bg', file)), `${file} ships with the shell`);
  }

  // The landing hands it the figures that ride beside the directory, and
  // reads them off the payload in one place: nothing for a month with no
  // change in it, a missing object, or figures that are not numbers.
  assert.match(read(LANDING), /<GuestHero apps=\{apps\} month=\{month\} welcomeEmail=\{releaseEmail\} onStart=\{startFromHome\} \/>/);
  assert.match(read(LANDING), /show\.month\?\.\(monthActivityOf\(data\)\);/);
  const { monthActivityOf } = loadTsx(LANDING);
  assert.deepEqual(
    monthActivityOf({ apps: [], month: { changes: 1409, contributors: 87, all_time_contributors: 512 } }),
    { changes: 1409, contributors: 87, allTimeContributors: 512 },
  );
  // Everyone who ever built here is the people box's; a server that does not count them says 0.
  assert.deepEqual(monthActivityOf({ apps: [], month: { changes: 1409, contributors: 87 } }), { changes: 1409, contributors: 87, allTimeContributors: 0 });
  assert.equal(monthActivityOf({ apps: [], month: null }), null);
  assert.equal(monthActivityOf({ apps: [] }), null, 'an older server');
  assert.equal(monthActivityOf({ month: { changes: 0, contributors: 0 } }), null, 'a zero says nothing');
  assert.equal(monthActivityOf({ month: { changes: 'many', contributors: 3 } }), null);
  assert.equal(monthActivityOf(null), null);

  // THE BAR'S BUTTON says what pressing it does from the one switch,
  // Admin › Waitlist's (#6633): the public options' `waitlist_enabled`, and
  // the waitlist's words until they arrive.
  assert.match(read(LANDING), /\{accountsWait \? t\('auth:guest\.hero\.joinWaitlist'\) : t\('auth:guest\.header\.signUp'\)\}/);
  assert.equal(message('auth:guest.hero.joinWaitlist'), 'Join the waitlist');
  assert.equal(message('auth:guest.header.signUp'), 'Sign up');
  assert.match(read(LANDING), /const accountsWait = newAccountsWait\(waitlistPayload\);/);
  const { NEW_ACCOUNTS_WAIT, newAccountsWait } = loadTsx(DATA);
  assert.equal(NEW_ACCOUNTS_WAIT, true);
  assert.equal(newAccountsWait(null), true, 'until the options arrive');
  assert.equal(newAccountsWait({}), true, 'an older server');
  assert.equal(newAccountsWait({ waitlist_enabled: true }), true);
  assert.equal(newAccountsWait({ waitlist_enabled: false }), false, 'only an explicit off');
  assert.equal([...read(LANDING).matchAll(/waitlist=\{accountsWait\}/g)].length, 1);
  assert.match(read(LANDING), /<GuestCommunities\s+waitlist=\{accountsWait\}\s+onStart=\{\(\) => setSheet\('start'\)\}/);
  assert.doesNotMatch(message('auth:signInSheet.email.lead'), /waitlist/i);
  assert.doesNotMatch(read(LANDING), /<GuestDiscover[^>]*\bwaitlist=/, 'the card that read it is gone');

  // UNDER OPEN APPS: the tagline, plain (14 Dec 2026: no word highlighted),
  // then How it works as its demo (a drawn window, its caption and four
  // parts; four cards on a phone), which the bar's and the menu's How it
  // works scroll to.
  const how = renderComponent(HOME, 'GuestHow', {});
  assert.match(how, /<div class="gh-wiki" role="note"><span class="gh-wiki-line" aria-hidden="true"><\/span><p class="gh-wiki-words">The app library anyone can edit\.<\/p><span class="gh-wiki-line" aria-hidden="true"><\/span><\/div>/);
  assert.equal(message('auth:guest.h.wiki'), 'The app library anyone can edit.');
  assert.doesNotMatch(read('public/css/app.css'), /gh-wiki-app|--gh-wiki-mark/, 'the highlight it had is gone with it');
  assert.match(how, /<section id="guest-how" class="gh-how" aria-labelledby="gh-how-title"/);
  assert.match(how, /<a href="\/communities" class="gh-how-link">See how this works for private communities →<\/a>/);
  assert.equal(message('auth:guest.h.how.private'), 'See how this works for private communities');
  assert.match(how, /<div class="gh-demo" data-guest-h-demo="">/);
  assert.equal([...how.matchAll(/class="gh-demo-part"/g)].length, 4);
  assert.equal([...how.matchAll(/<figure class="gh-dc gh-dc-\d"/g)].length, 4);
  assert.match(read('frontend/src/features/guest/guest-demo.tsx'), /reducedMotion\(\)/, 'still under reduced motion');
  // THE APP THE DEMO BUILDS (25 Dec 2026): a film club's own site, where a
  // member asks to add films of their own. Its pictures are files of their own.
  assert.equal(message('auth:guest.h.demo.film.app'), 'Basement Film Club');
  assert.equal(message('auth:guest.h.demo.film.changeTitle'), 'Add your own film');
  assert.match(how, /<span class="gh-bc-add"><span class="gh-bc-add-ph"><svg[^>]*>.*?<\/svg>Add your own film<\/span>/, 'the new row is under the list');
  assert.match(how, /<b class="gh-dc-bar-name">Basement Film Club<\/b>/);
  for (const art of ['film-airplane', 'film-forbidden-planet']) {
    assert.ok(how.includes(`src="/illustrations/demo/${art}.svg"`), `${art} is drawn`);
    assert.match(read(`public/illustrations/demo/${art}.svg`), /^<svg xmlns=/);
  }
  assert.match(read(LANDING), /data-guest-h-bar-how=""[^>]*onClick=\{\(\) => \(guestProject \? toHome\(\{ part: GUEST_HOW_ID \}\) : scrollToPart\(groupsPage \? GROUPS_HOW_ID : GUEST_HOW_ID\)\)\}/);
});

test('inside the Homeroom app the full story stays the front door, with Look around first to Discover', () => {
  const src = read(LANDING);
  // Read after mount from the head's class, so the first render is the
  // prerender's (browsers: Discover).
  assert.match(src, /setInApp\(document\.documentElement\.classList\.contains\('in-native-webview'\)\);/);
  // Only somebody signed out gets the story; a waitlisted account starts on Discover.
  assert.match(src, /const storyFront = storyOn && inApp && !linkedSlug && !discoverLink && !gate;/);
  assert.match(src, /const guestPages = guestOn && !storyFront;/);
  assert.match(src, /\{storyFront \? \(\s+<Story [^>]*onStart=\{\(\) => setSheet\('start'\)\} onSignIn=\{\(\) => setSheet\('signin'\)\} lookAround \/>/);
  // Discover opened from it has a back, and the back returns to the story.
  assert.match(src, /const appDiscover = storyOn && inApp && discoverLink;/);
  assert.match(src, /const showBack = !!openApp \|\| appDiscover;/);
  assert.match(src, /const to = appDiscover && !guestProject \? '#landing' : '#apps';/);
  // A project's page keeps the guest bar; its chip runs the same way back.
  assert.match(src, /onAllCommunities=\{onBack\}/);
  // The full story keeps Continue and its email line, then the way to look
  // around: a link to #apps.
  const html = renderComponent(STORY, 'Story', { primaryClass: 'pill', onStart() {}, onSignIn() {}, lookAround: true });
  assert.match(html, /data-landing-story-start/);
  // A link on its own line in the Sign in line's blue, not a second button.
  const look = html.match(/<p class="text-\[15px\] leading-5"><a href="#apps" data-landing-story-look="" class="([^"]+)">([^<]+)<\/a><\/p>/);
  assert.ok(look, 'Look around first links to Discover');
  assert.equal(look[2], message('auth:story.lookAround'));
  const signIn = html.match(/data-landing-story-signin="" class="([^"]+)"/);
  assert.ok(signIn);
  assert.equal(look[1], signIn[1], 'the same look as Sign in');
  assert.ok(html.indexOf('data-landing-story-how') < html.indexOf('data-landing-story-look'), 'under the Sign in line');
  // Without the prop (the browsers' short story, the first session) it is absent.
  assert.doesNotMatch(renderComponent(STORY, 'Story', { primaryClass: 'pill', onStart() {}, onSignIn() {} }), /data-landing-story-look/);
});

test('an account on the waitlist looks around: its card over Discover, every public app, and voting and joining later', () => {
  // Routed to the guest pages, not the waiting room, for Discover and a project's page.
  const app = read('public/js/app.js');
  assert.match(app, /if \(!authRoute && \/\^\(\?:apps\|discover\|app\\\/\[\^\/\]\+\)\(\?:\\\/\|\$\)\/\.test\(hash\)\) \{\s+App\._cleanAppAddress\(\);\s+AuthScreens\.showGuestPagesFor\(App\._deepLinkTarget\(\)\);/);
  assert.ok(app.indexOf('AuthScreens.showGuestPagesFor(') < app.indexOf("if (!authRoute && hash) AuthScreens.rememberDeepLink(App._deepLinkTarget());"),
    'before the waiting room takes the link');
  assert.match(read('public/js/auth-screens.js'), /showGuestPagesFor\(fullHash\) \{\s+AuthScreens\.rememberDeepLink\(fullHash\);\s+AuthScreens\._deepLinkSignIn = fullHash \|\| '';\s+AuthScreens\.show\('landing'\);/);
  const landing = read(LANDING);
  assert.match(landing, /hero=\{waitingGuest \? \(\s+<WaitlistCard email=\{sessionEmail\(\)\} \/>/);
  assert.match(landing, /signedIn=\{waitingGuest\}/);
  // The card: where it stands, and the way back to the waiting room.
  const card = renderComponent('frontend/src/features/guest/waitlist-card.tsx', 'WaitlistCard', { email: 'ada@example.com' });
  assert.deepEqual(text(card), [
    message('auth:waiting.title'),
    message('auth:guest.waitlist.leadEmail', { email: 'ada@example.com' }),
    message('auth:landing.backToWaiting'),
  ]);
  assert.match(card, /<a href="#waiting" data-guest-waitlist-room=""/);
  // A project's page: Try it opens any public app here, signed in; no Join,
  // no Ask, and a vote waits.
  const html = renderComponent(PROJECT, 'GuestProject', { ...projectProps(APPS[1]), signedIn: true });
  assert.match(html, /data-guest-try="todo-list"/, 'even an app that needs an account');
  assert.doesNotMatch(html, /data-guest-use=|data-guest-join-project=|data-guest-chat-join=/);
  assert.ok(text(html).includes(message('auth:guest.project.joinLater')));
  const vote = renderComponent(PROJECT, 'GuestChange', { vote: { id: 1, title: 'A', summary: null, yes: 1, no: 0 }, app: APPS[1], onBack() {}, onIntent() {}, signedIn: true });
  assert.match(vote, /data-guest-vote-later=""/);
  assert.doesNotMatch(vote, /data-guest-change-join|data-guest-vote-btn/);
  // The waiting room leads there.
  assert.match(read('frontend/src/features/auth/waiting.tsx'), /<a\s+href="#apps"\s+data-waiting-look-around=""/);
});

const SHEET = 'frontend/src/features/auth/sign-in-sheet.tsx';

test('the ways in are the sheet\'s: Apple, Google and email, and a phone number on the landing\'s sheets', () => {
  const sheet = read(SHEET);
  // A phone where it is offered but not first: the first screen's Continue
  // with phone (tests/sign-in-sheet-flow.test.js draws it).
  assert.match(sheet, /const phoneOffered = phone \|\| phoneLink;/);
  assert.match(sheet, /\{phoneOffered \? \(\s+<Button type="button" data-sign-in-provider="phone" data-sign-in-sheet-to-phone="" disabled=\{busy\} onClick=\{\(\) => toStep\('phone'\)\}/);
  const landing = read(LANDING);
  // The story's sheet (Sign up, Sign in), a project page's, a shared link's
  // and a sign-in address's (#login, #signup, …): each offers it, and asks
  // for a username after the code.
  assert.equal((landing.match(/phoneLink=\{phoneSignIn\}\s+askName=\{false\}/g) || []).length, 4);
  // And the page no longer draws the four buttons itself.
  assert.doesNotMatch(landing, /SignUpButtons|signUpWith/);
});

test('on iPhone Safari the short story keeps no toolbar room under it', () => {
  const css = read('public/css/app.css');
  assert.match(css, /html\.un-ios\[data-browser-scroller="auth-landing-scroll"\] \[data-landing-story-compact\] \{\s+padding-bottom: 0;\s+\}/);
  assert.ok(css.indexOf('[data-landing-story-compact]') > css.indexOf('html.un-ios[data-browser-scroller="auth-landing-scroll"] [data-landing-story] {'),
    'after the rule it undoes, so it wins');
});

// ─── the landing ──────────────────────────────────────────────────

test('the guest bar: the wordmark at the column\'s left, Sign in and Sign up at its right, never for a signed-in visitor', () => {
  const src = read(LANDING);
  const header = src.slice(src.indexOf('id="landing-header"'), src.indexOf('</header>'));
  // Discover's own bar (guestTop), and a project's page or an open app keep
  // the centred title with the back.
  assert.match(src, /const guestTop = guestPages && !showBack && !gate;/);
  assert.match(header, /data-guest-top=\{guestTop \? '' : undefined\}/);
  // Its edges are the column's (max-w-6xl, px-4 blocks), with a hairline under it.
  assert.match(src, /const GUEST_BAR = 'md:px-\[max\(1rem,calc\(\(100%_-_72rem\)\/2_\+_1rem\)\)\] shadow-\[inset_0_-1px_0_var\(--app-sheet-line\)\] \[&\[data-guest-top\]>div:first-child\]:\[display:none\]';/);
  // The lead and trailing boxes give way on Discover, so the wordmark sits
  // on the start edge; the title reads from there.
  assert.match(header, /<div className="w-7 h-7 shrink-0 flex items-center justify-center">/);
  assert.match(header, /\[\[data-guest-top\]_&\]:px-0 \[\[data-guest-top\]_&\]:text-start/);
  assert.match(header, /<div className="w-7 shrink-0 \[\[data-guest-top\]_&\]:hidden max-md:\[#landing-header:has\(\[data-landing-app-menu\]\)_&\]:hidden" aria-hidden="true" \/>/);
  // Sign in and Sign up, both DRAWN at the row's 28px with no padding of
  // their own: the landing bar is a 28px content row on every screen
  // (tests/header-height-parity.test.js), so a taller control would grow the
  // whole bar. `un-touch-target` grows only the hit box to 44px, which is
  // what the review of #5743's build asked for (both were 28px to the
  // finger).
  const actions = header.slice(header.indexOf('data-landing-actions'));
  assert.match(actions.slice(0, 300), /hiddenLast\(session \|\| !guestPages, guestTop \? 'flex shrink-0 items-center gap-1\.5' : `absolute bottom-4 end-4 /);
  assert.match(actions, /data-landing-sign-in=""\s+className=\{hiddenLast\(session \|\| !guestPages, 'un-touch-target -my-2 min-h-11 rounded-full px-2 /);
  assert.match(actions, /onClick=\{\(\) => \{ noteSignUpFrom\('header_sign_in'\); setSheet\('signin'\); \}\}/);
  assert.match(actions, /<Button\s+type="button"\s+variant="pillAccent"\s+size="none"\s+ink="solid"\s+data-landing-sign-up=""/);
  // Both branches centre the label in the 44px pill. On a project's page the
  // button is `md:inline-flex`, and a flex box without `items-center`
  // stretches its anonymous text item, so the label sat at the top of the
  // pill while the inline-block Discover one looked centred (#6309).
  assert.match(actions, /data-landing-sign-up=""\s+className=\{guestTop \? 'un-touch-target items-center justify-center -my-2 min-h-11 /);
  assert.match(actions, /: 'un-touch-target items-center justify-center hidden md:inline-flex -my-2 min-h-11 /);
  assert.doesNotMatch(header, /<a[\s>]/, 'still no anchor in the bar');
  // A project's page keeps its title centred and clear of the buttons.
  assert.match(header, /id="landing-header-title"\s+className="flex-1 min-w-0 px-10 /);
  // The project page uses the same column, so one alignment fits both.
  assert.doesNotMatch(read(PROJECT), /max-w-\[1040px\]/);
});

test('a project page\'s sheets are titled for what the visitor tried, and come back to the page', () => {
  const { intentTitle } = loadTsx(LANDING);
  const t = (id, params) => message(id, params);
  const app = APPS[0];
  // Once nobody waits, the plain Sign up titles.
  assert.equal(intentTitle({ kind: 'join', app }, t, false), 'Sign up to join Game Corner');
  assert.equal(intentTitle({ kind: 'vote', app, change: 'Practice mode' }, t, false), 'Sign up to vote on this change');
  assert.equal(intentTitle({ kind: 'ask', app }, t, false), 'Sign up to ask for something');
  assert.equal(intentTitle({ kind: 'chat', app }, t, false), 'Sign up to post in Game Corner');
  assert.equal(intentTitle({ kind: 'use', app }, t, false), 'Sign in to use Game Corner');
  // While new accounts wait, taking part asks for an account in the title,
  // not in a line under it (#4037); Try it does not, since a waiting account
  // can use an app (#5848).
  assert.equal(intentTitle({ kind: 'join', app }, t, true), 'Create your account to be part of Game Corner');
  assert.equal(intentTitle({ kind: 'vote', app, change: 'Practice mode' }, t, true), 'Create your account to vote on changes');
  assert.equal(intentTitle({ kind: 'ask', app }, t, true), 'Create your account to ask for something');
  assert.equal(intentTitle({ kind: 'chat', app }, t, true), 'Create your account to post in Game Corner');
  assert.equal(intentTitle({ kind: 'use', app }, t, true), 'Sign in to use Game Corner');
  const src = read(LANDING);
  assert.match(src, /export function intentTitle\(intent: GuestIntent, t: Translate, waitlist: boolean = NEW_ACCOUNTS_WAIT\): string \{/);
  assert.match(src, /title=\{intentTitle\(intent, \(id, params\) => t\(id, params\), accountsWait\)\}/);
  // Remembered for an email sign-in (AuthScreens.finishLogin), unless a page
  // deeper in the same project already is (#7299), and the provider's trip
  // comes back to the same page.
  assert.match(src, /if \(!deeperInProject\(rememberedLink\(\), i\.app\.slug\)\) \{\s*\(legacy\(\)\.AuthScreens\?\.rememberDeepLink as undefined \| \(\(h: string\) => void\)\)\?\.\(projectHash\(i\.app\.slug\)\);/);
  assert.match(src, /returnTo=\{signInReturnTo\(rememberedLink\(\), `\/\$\{projectHash\(intent\.app\.slug\)\}`\)\}/);
});

test('the landing\'s declared checks hold Discover and the bar\'s Sign in, folded into the hero\'s own', () => {
  const manifest = JSON.parse(read('dapp.json'));
  const story = manifest.tests.find((t) => /^Landing tells the story and asks people to get started \(first session/.test(t.name));
  assert.ok(story, 'the check keeps its name, so it keeps gating');
  assert.equal(story.path, '/?shot=anon#landing');
  assert.match(story.expectSelector, /#landing-header \[data-landing-sign-in\]:not\(\.hidden\)/);
  assert.match(story.expectSelector, /\[data-guest-discover\] \[data-landing-story\]\[data-guest-h-hero\] h1$/);
  // The Browse menu's sign-in corner too: Sign in, then Sign up, at its foot.
  assert.match(story.expectSelector, /:has\(\[data-guest-h-menu\] \[data-guest-h-corner-sign-in\] \+ \[data-guest-h-corner-sign-up\]\) \[data-guest-discover\]/);
  assert.equal(story.expectText, message('auth:guest.h.headline'));
  // The bar's Sign in and its one filled button, and in the hero Explore
  // apps and the door to the page about private communities.
  const one = manifest.tests.find((t) => /^Landing has Sign in and one filled button in its bar, and under the story Explore apps and the door to private communities/.test(t.name));
  assert.ok(one);
  assert.match(one.expectSelector, /:has\(#landing-header button\[data-landing-sign-up\]\):has\(\[data-landing-story-explore\]\):has\(a\[data-landing-story-private\]\[href="\/communities"\]\) #landing-header \[data-landing-sign-in\]:not\(\.hidden\)$/);
  assert.ok(one.expectSelector.length <= 256);
  const groups = manifest.tests.find((t) => t.path === '/communities?shot=anon');
  assert.ok(groups, 'the page about private communities has a declared check');
  // In H's frame (10 Dec 2026), Private communities the menu's current row.
  assert.match(groups.expectSelector, /^#auth-landing-screen\[data-guest-h\]:not\(\.hidden\):not\(:has\(\[data-guest-discover\]\)\) \[data-guest-groups\]:has\(\[data-guest-groups-demo\]\):has\(button\[data-guest-groups-start\]\):has\(a\[aria-current="page"\]\[href="\/communities"\]\)/);
  assert.equal(groups.expectText, 'You or the group');
});

// ─── the search, in the bar ───────────────────────────────────────

test('the search is in the bar: a field from 768px, a button on a phone that opens it, and its × puts it away', () => {
  const HOME = 'frontend/src/features/guest/guest-home.tsx';
  const html = renderComponent(HOME, 'GuestBarSearch', { query: '', onQuery() {}, open: false, onOpen() {} });
  assert.match(html, /^<label class="gh-search" data-guest-h-search="">/);
  assert.match(html, /<input type="search" data-guest-search="" placeholder="Search apps and communities" aria-label="Search apps and communities" value=""\/>/);
  assert.match(html, /<button type="button" class="gh-search-close" aria-label="Close search">/);
  assert.match(html, /<button type="button" class="gh-search-find" data-guest-search-open="" aria-label="Search">/);
  // Open, or holding words, the field is marked so (a phone then draws it over the bar).
  assert.match(renderComponent(HOME, 'GuestBarSearch', { query: 'x', onQuery() {}, open: false, onOpen() {} }), /data-guest-h-search="" data-open=""/);
  const src = read(HOME);
  assert.match(src, /const close = \(\) => \{ onQuery\(''\); onOpen\(false\); \};/);
  assert.match(src, /onKeyDown=\{\(e\) => \{ if \(e\.key === 'Escape'\) close\(\); \}\}/);
  // The landing draws it in its bar on a project's page and /communities,
  // and hands its words to Home: Home's own search is Discover more shared
  // apps' field since H12 (17 Dec 2026), so Home's bar has none.
  const landing = read(LANDING);
  assert.match(landing, /const guestBarSearch = guestBarH && !guestHomePage;/);
  assert.match(landing, /\{guestBarSearch \? \(\s+<GuestBarSearch query=\{guestQuery\} onQuery=\{changeGuestQuery\}/);
  assert.match(landing, /query=\{guestHome \? guestQuery : ''\}\s+onQuery=\{changeGuestQuery\}/);
  // The declared check that asks whether this Home can be searched finds the field in Discover more shared apps, not in the bar.
  const manifest = JSON.parse(read('dapp.json'));
  assert.ok(manifest.tests.some((t) => /:not\(:has\(#landing-header \[data-guest-search\]\)\) \[data-guest-discover\][^,]*#guest-shared-apps \[data-guest-search\]/.test(t.expectSelector || '')));
});

test('a visitor\'s search that matches nothing says so, rather than leaving the page blank (visual audit, Nov 2026)', () => {
  const none = renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ query: 'zzzzqqq' }));
  assert.match(none, /<p class="home-h-none" data-home-h-none="">/);
  assert.ok(text(none).includes(message('home:open.none')));
  assert.match(none, /<button type="button" class="home-h-none-link">Show everything<\/button>/, 'with the way back to everything');
  assert.doesNotMatch(none, /data-home-h-row=/);
  // Featured apps stays whole while words are typed (H12): the search is
  // under it, and narrows Discover more shared apps alone.
  assert.match(none, /data-guest-featured=/);
  const some = renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ query: 'fresh' }));
  // A search lists every match, a featured app's too (Game Corner's
  // description says fresh).
  assert.deepEqual([...some.matchAll(/data-home-h-row="([^"]+)"/g)].map((m) => m[1]), ['fresh-one', 'game-corner'], 'a search with matches draws them');
  assert.doesNotMatch(some, /data-home-h-none/);
  assert.match(some, /<span class="home-h-range" data-home-h-range="">2 matches<\/span>/, 'it counts matches');
  const one = renderComponent(DISCOVER, 'GuestDiscover', discoverProps({ query: 'Fresh' , apps: APPS.filter((a) => a.slug !== 'game-corner') }));
  assert.match(one, /<span class="home-h-range" data-home-h-range="">1 match<\/span>/, 'one match is said as one');
});

test('guest directory searches belong to their history entry and preserve other navigation state (#6507)', () => {
  const { guestSearchFrom, withGuestSearch } = loadTsx('frontend/src/features/guest/search-history.ts');
  const state = withGuestSearch({ navigation: { place: 'home' } }, 'garden');
  assert.equal(guestSearchFrom(state), 'garden');
  assert.deepEqual(state.navigation, { place: 'home' });
  assert.equal(guestSearchFrom(withGuestSearch(state, '')), '');
  assert.equal(guestSearchFrom(withGuestSearch(null, 'x'.repeat(1001))), '');
  for (const invalid of [null, 7, 'garden', { homeroomGuestSearch: 7 }]) assert.equal(guestSearchFrom(invalid), '');
  // The bar's search lives on the landing now (version H), with the same rules.
  const src = read(LANDING);
  assert.match(src, /const \[guestQuery, setGuestQuery\] = useState\(''\);/, 'first render remains the empty prerender');
  assert.match(src, /addEventListener\('popstate', restore\)/);
  assert.match(src, /replaceState\(withGuestSearch\(window\.history\.state, value\), ''\)/);
});

// ─── project-card.tsx and visitor-view.tsx ───────────────────────

test('the project card\'s picture: the still first, a loop only after mount and only where previews may play, with a pause and its label', () => {
  const CARD_TSX = 'frontend/src/features/guest/project-card.tsx';
  const still = renderComponent(CARD_TSX, 'ProjectPreview', { app: APPS[0], cover: { illustration_url: '/still', preview_url: '/loop' } });
  assert.match(still, /<img src="\/still"/);
  assert.doesNotMatch(still, /<video|data-project-preview-pause/, 'no video in the first render (no hydration mismatch, nothing fetched)');
  // Without a picture, the icon on the project's colour.
  const bare = renderComponent(CARD_TSX, 'ProjectPreview', { app: APPS[0], cover: null });
  assert.match(bare, /class="app-icon-tile[^"]*w-20 h-20/);
  const src = read(CARD_TSX);
  // Reduced motion, Data Saver and "Play previews" off all leave the still
  // (lib/card-previews.ts previewsAllowed), and a loop that fails is never
  // asked for again.
  assert.match(src, /setCanPlay\(!!src && previewsAllowed\(\) && !previewFailed\(src\)\)/);
  assert.match(src, /onError=\{\(\) => \{ markPreviewFailed\(src\); setCanPlay\(false\); \}\}/);
  assert.match(src, /aria-label=\{paused \? t\('auth:guest\.project\.card\.play'\) : t\('auth:guest\.project\.card\.pause'\)\}/);
  assert.equal(message('auth:guest.project.card.previewLabel'), 'Preview');
  // The banner's buttons (Round 2, 15 Dec 2026) are named here and drawn by
  // one CSS block: 50px on a phone, 52px from 768px.
  assert.match(src, /export const CARD_MAIN_BTN = 'apb-btn apb-btn-sun apb-btn-grow';/);
  assert.match(src, /export const CARD_SECOND_BTN = 'apb-btn apb-btn-white apb-btn-grow';/);
  assert.match(src, /export const CARD_ROUND_BTN = 'apb-btn apb-btn-white apb-btn-round';/);
  const css = read('public/css/app.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /:is\(button, a\)\.apb-btn\.apb-btn\.apb-btn\.apb-btn \{[^}]*height: 50px;/);
  assert.match(css, /@media \(min-width: 768px\) \{\s*[^{}]*:is\(button, a\)\.apb-btn\.apb-btn\.apb-btn\.apb-btn \{ height: 52px;/);
});

test('the banner\'s ⋯: a menu button whose rows are menu items, closed until pressed', () => {
  const CARD_TSX = 'frontend/src/features/guest/project-card.tsx';
  const html = renderComponent(CARD_TSX, 'BannerMore', {
    label: 'More options', items: [{ key: 'share', label: 'Share', onSelect() {} }],
  });
  assert.match(html, /^<div class="apb-more relative shrink-0" data-banner-more=""><button type="button" data-banner-more-button="" aria-haspopup="menu" aria-expanded="false" aria-label="More options" title="More options" class="apb-btn apb-btn-white apb-btn-round"><svg[^>]*>[\s\S]*?<\/svg><\/button><\/div>$/);
  const src = read(CARD_TSX);
  assert.match(src, /role="menu"[\s\S]{0,200}?data-banner-more-menu=""/);
  assert.match(src, /role="menuitem"[\s\S]{0,200}?data-banner-more-item=\{item\.key\}/);
  assert.match(src, /if \(e\.key === 'Escape'\)/, 'Escape closes it');
  assert.match(src, /'ArrowDown'[\s\S]*?'ArrowUp'/, 'the arrow keys move through its rows');
});

test('See what visitors see: the visitor\'s own page under a bar with the way back, read only', () => {
  const VIEW = 'frontend/src/features/guest/visitor-view.tsx';
  const html = renderComponent(VIEW, 'VisitorView', { slug: 'game-corner', onClose() {} });
  assert.match(html, /^<div data-visitor-view="game-corner" role="dialog" aria-modal="true" aria-label="What visitors see"/);
  assert.match(html, /data-visitor-view-back=""[^>]*>Back to hub</);
  // The signed-out site's bar: the wordmark, Sign in and Sign up.
  assert.ok(text(html).includes(message('auth:guest.header.signIn')));
  assert.ok(text(html).includes(message('auth:guest.header.signUp')));
  assert.match(html, /data-visitor-view-state="loading"/);
  const src = read(VIEW);
  // The same public overview a visitor's browser reads, drawn by the same page.
  assert.match(src, /fetchOverview\(slug\)/);
  assert.match(src, /<GuestProject\s+app=\{overview\.app\}\s+initialOverview=\{overview\}\s+preview\s+onIntent=\{inert\}\s+onOpenInside=\{open\}\s+onShare=\{inert\}\s+onAllCommunities=\{inert\}/);
  assert.match(src, /if \(e\.key === 'Escape'\) onClose\(\);/);
  assert.equal(message('project:visitorView.inert'), 'Visitors are asked to sign in here');
});

test('the website\'s look is the private page\'s and the bar\'s: repainted by its own hooks under the landing; the signed-out Home wears version H', () => {
  const css = read('public/css/app.css');
  const a = css.indexOf("/* ── THE WEBSITE'S LOOK ON THE SIGNED-OUT PAGES");
  const b = css.indexOf("/* the website's look on the signed-out pages: end */");
  assert.ok(a > 0 && b > a, 'the block sits between its two marks');
  const block = css.slice(a, b);
  assert.match(block, /#auth-landing-screen \.site-band \{\s+background-color: var\(--band\);\s+border-image: conic-gradient\(var\(--band\) 0 0\) fill 0 \/ 0 \/ 0 var\(--platform-usable-w\);\s+\}/);
  assert.doesNotMatch(block, /100v(?:w|max)/);
  // Every rule of the block is under the landing's root (or names it).
  const selectors = [...block.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(^|\})\s*([^{}@]+)\{/g)].map((m) => m[2].trim()).filter(Boolean);
  assert.ok(selectors.length > 15);
  for (const selector of selectors) {
    let depth = 0;
    let part = '';
    const parts = [];
    for (const ch of selector) {
      if (ch === '(') depth += 1;
      if (ch === ')') depth -= 1;
      if (ch === ',' && depth === 0) { parts.push(part); part = ''; } else part += ch;
    }
    parts.push(part);
    for (const one of parts) assert.match(one, /#auth-landing-screen/, one.trim());
  }
  // The list's old look went: the signed-out Home's list is the signed-in Home's Open apps.
  assert.doesNotMatch(block, /\[data-guest-card-link\] \{\s+font-family: var\(--site-serif\);/);
  assert.doesNotMatch(block, /#auth-landing-screen \[data-guest-discover\] \{\s+--cm-bg:/);
  // The bar's button on the other signed-out pages is the secondary pill.
  assert.match(block, /#auth-landing-screen #landing-header \[data-landing-sign-up\] \{\s+background-color: var\(--site-panel\);\s+color: var\(--site-ink\);\s+font-family: var\(--site-sans\);\s+box-shadow: inset 0 0 0 1px var\(--site-line\), 0 2px 0 var\(--site-line\);/);
  // VERSION H, SIGNED OUT: one block of its own, every rule under the
  // landing's root marked as the Home or under a class only the page draws.
  const h0 = css.indexOf('/* ── THE SIGNED-OUT HOME, VERSION H');
  assert.ok(h0 > 0, 'the block is there');
  const h = css.slice(h0, css.indexOf('/* ──', h0 + 10));
  assert.match(h, /--gh-ground:/);
  assert.doesNotMatch(h.replace(/\/\*[\s\S]*?\*\//g, ''), /\b(?:gray|indigo)-/);
  // The hooks it paints by are the components' own.
  const home = read('frontend/src/features/guest/guest-home.tsx');
  for (const hook of ['data-guest-h-menu', 'data-guest-h-hero', 'data-guest-search=', 'data-guest-h-kind']) assert.ok(home.includes(hook), hook);
  assert.match(read(DISCOVER), /data-guest-h=""/);
});

test('the Browse menu is held in place, folds its kinds behind More and ends on the sign-in corner', () => {
  const HOME = 'frontend/src/features/guest/guest-home.tsx';
  const { menuKinds, MENU_KINDS, MENU_ACTIVE } = loadTsx(HOME);
  assert.equal(MENU_KINDS, 4);
  assert.equal(MENU_ACTIVE, 3);
  const kinds = ['games', 'social', 'tools', 'learning', 'creative', 'money', 'health', 'food', 'other'];
  // Four and More; the kind chosen stays in sight while the rest are folded.
  assert.deepEqual(menuKinds(kinds, null, false), ['games', 'social', 'tools', 'learning']);
  assert.deepEqual(menuKinds(kinds, 'food', false), ['games', 'social', 'tools', 'learning', 'food']);
  assert.deepEqual(menuKinds(kinds, null, true), kinds);
  // More folds at least two rows away, or it is not drawn: five kinds are five rows.
  assert.deepEqual(menuKinds(kinds.slice(0, 5), null, false), kinds.slice(0, 5));
  // Where the menu has room under its last part for every folded kind, More
  // starts open; short of a single row, it stays folded.
  const { roomForMore } = loadTsx(HOME);
  assert.equal(roomForMore(400, 5, 40), true, 'a tall window');
  assert.equal(roomForMore(200, 5, 40), true, 'exactly room enough');
  assert.equal(roomForMore(199, 5, 40), false, 'a row short');
  assert.equal(roomForMore(400, 0, 40), false, 'nothing folded');
  assert.equal(roomForMore(400, 5, 0), false, 'a hidden menu (under 860px) measures no row');
  const src = read(HOME);
  // The first render is folded, as the prerender is; room opens it before
  // paint, and a window that shrinks under it folds it again, until the
  // visitor presses More or Less, which makes the fold theirs.
  assert.match(src, /const \[more, setMore\] = useState\(false\);/);
  assert.match(src, /const choose = \(open: boolean\) => \{ chosen\.current = true; setMore\(open\); \};/);
  assert.match(src, /aria-expanded="true" data-guest-h-more="" onClick=\{\(\) => choose\(false\)\}/);
  assert.match(src, /data-guest-h-more=""\s+onClick=\{\(\) => choose\(true\)\}/);
  assert.match(src, /useLayoutEffect\(\(\) => \{\s+const box = inner\.current;\s+if \(!box \|\| chosen\.current \|\| \(!more && !folded\)\) return undefined;/);
  assert.match(src, /if \(more\) \{\s+if \(box\.scrollHeight > box\.clientHeight\) setMore\(false\);/);
  assert.match(src, /if \(row && roomForMore\(menuRoom\(box\), folded, row\.offsetHeight \+ gap\)\) setMore\(true\);/);
  assert.match(src, /<div ref=\{inner\} className="gh-menu-in">/);

  const apps = kinds.map((category, i) => ({ slug: `kind-${i}`, name: `App ${i}`, category, active_users: 9 - i, member_count: 3 }));
  const month = { contributors: 12, changes: 948, allTimeContributors: 40 };
  const account = { waitlist: true, onSignIn() {}, onSignUp() {} };
  const draw = (props) => renderComponent(HOME, 'GuestMenu', { apps, kind: null, onKind() {}, month, account, ...props });
  const html = draw({});
  const rows = (h) => [...h.matchAll(/data-guest-h-kind="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(rows(html), ['all', 'games', 'social', 'tools', 'learning']);
  assert.match(html, new RegExp(`<button[^>]*aria-expanded="false"[^>]*aria-label="${message('auth:guest.h.moreKinds', { count: 5, n: '5' })}"[^>]*data-guest-h-more=""`));
  assert.ok(html.includes(`>${message('auth:guest.h.more')}</span><span class="gh-row-count" aria-hidden="true">5</span>`));
  assert.equal(message('auth:guest.h.moreKinds', { count: 1, n: '1' }), '1 more kind');
  assert.deepEqual(rows(draw({ kind: 'money' })), ['all', 'games', 'social', 'tools', 'learning', 'money']);
  // Three of Most active this week, then the two ways on, then the corner.
  const active = html.slice(html.indexOf('data-home-h-active'));
  assert.equal((active.slice(0, active.indexOf('</ul>')).match(/class="home-h-active-row"/g) || []).length, 3);
  assert.ok(html.indexOf('data-home-h-active') < html.indexOf('data-guest-h-how'), 'How it works follows Most active this week');
  assert.ok(html.indexOf('data-guest-h-how') < html.indexOf('data-guest-h-corner'), 'the corner is last');
  // The corner: the month's figures, then Sign in and what Sign up says while accounts wait.
  const corner = html.slice(html.indexOf('data-guest-h-corner=""'));
  assert.match(corner, /^data-guest-h-corner=""><div class="home-h-people"/);
  assert.equal((html.match(/data-home-h-people/g) || []).length, 1, 'the figures are in the corner alone');
  assert.ok(corner.includes(message('home:open.people', { count: 40, n: '40' })));
  assert.ok(corner.includes(`data-guest-h-corner-sign-in="">${message('auth:guest.header.signIn')}</button>`));
  assert.ok(corner.includes(`data-guest-h-corner-sign-up="">${message('auth:guest.hero.joinWaitlist')}</button>`));
  assert.ok(draw({ account: { ...account, waitlist: false } }).includes(`data-guest-h-corner-sign-up="">${message('auth:guest.header.signUp')}</button>`));
  assert.ok(corner.includes(`<p class="gh-menu-corner-line">${message('auth:guest.h.corner.line')}</p>`));
  // An account on the waitlist is signed in: the figures, no buttons. With neither, no corner.
  const waiting = draw({ account: null });
  assert.match(waiting, /data-guest-h-corner=""><div class="home-h-people"/);
  assert.doesNotMatch(waiting, /data-guest-h-corner-sign-in/);
  assert.doesNotMatch(draw({ account: null, month: null }), /data-guest-h-corner/);
  assert.match(read(DISCOVER), /<GuestMenu apps=\{all\} kind=\{kind\} onKind=\{setKind\} month=\{month\} account=\{signedIn \? null : account\} \/>/);
  const landing = read(LANDING);
  assert.match(landing, /const menuSignIn = useCallback\(\(\) => \{ noteSignUpFrom\('menu_sign_in'\); setSheet\('signin'\); \}, \[\]\);/);
  assert.match(landing, /const menuSignUp = useCallback\(\(\) => \{ noteSignUpFrom\('menu_sign_up'\); setSheet\('start'\); \}, \[\]\);/);
  assert.match(landing, /const menuAccount = useMemo\(\(\) => \(\{ waitlist: accountsWait, onSignIn: menuSignIn, onSignUp: menuSignUp, onFeaturedSignIn: featuredSignIn \}\), \[accountsWait, menuSignIn, menuSignUp, featuredSignIn\]\);/);
  assert.match(landing, /signedIn=\{waitingGuest\}[\s\S]{0,300}account=\{menuAccount\}/);

  // Held in place, as tall as the page's scroller, and only what is above the corner scrolls.
  const css = read('public/css/app.css');
  const h0 = css.indexOf('/* ── THE SIGNED-OUT HOME, VERSION H');
  const h = css.slice(h0, css.indexOf('/* ──', h0 + 10));
  assert.match(h, /@media \(min-width: 860px\) \{\s+\.gh-menu \{\s+display: flex; flex-direction: column; flex: 0 0 264px; box-sizing: border-box;\s+position: sticky; top: 0; align-self: flex-start; height: var\(--gh-menu-h, calc\(100dvh - 48px\)\);\s+container: gh-menu \/ size;/);
  assert.match(h, /\.gh-menu-in \{\s+flex: 1 1 auto; min-height: 0; overflow-y: auto;/);
  assert.match(h, /\.gh-menu-corner \{\s+flex: none;/);
  assert.match(read(HOME), /el\.style\.setProperty\('--gh-menu-h', `\$\{box\.clientHeight\}px`\)/);
  // A shorter window: the figures leave the corner first (its line stands in), then Most active this week.
  assert.match(h, /@container gh-menu \(max-height: 779\.98px\) \{\s+\.gh-menu-corner \.home-h-people \{ display: none; \}\s+\.gh-menu-corner \.gh-menu-corner-line \{ display: block; \}\s+\}/);
  assert.match(h, /@container gh-menu \(max-height: 683\.98px\) \{\s+\.gh-menu-in > \.gh-menu-active \{ display: none; \}\s+\}/);
  assert.match(h, /\.gh-menu-corner:not\(:has\(\.home-h-people\)\) \.gh-menu-corner-line \{ display: block; \}/);
});

test('a search leads with the community named what was typed, the loose matches still under it (#7021)', () => {
  // The real component: CommunitiesToJoin ranks the list it draws, so a
  // change that filters without ranking fails here by the order it renders.
  const { CommunitiesToJoin } = loadTsx(JOIN);
  const { renderToHtml, createElement } = require('./lib/render-tsx');
  const draw = (query) => renderToHtml(createElement(CommunitiesToJoin, {
    apps: APPS, exclude: new Set(), signedIn: false, query,
  }));
  const cardsOf = (html) => [...html.matchAll(/data-guest-card="([^"]+)"/g)].map((m) => m[1]);
  // "Fresh" is a community's whole name; "Game Corner" only says "fresh every
  // day" in its sentence, and the sort puts it first.
  assert.deepEqual(cardsOf(draw('Fresh')), ['fresh-one', 'game-corner'],
    'the exact name leads the description-only match, which is still shown');
  assert.deepEqual(cardsOf(draw('fres')), ['game-corner', 'fresh-one'], 'a partial query with no exact name keeps the sort');
});

test('the H bar is the signed-out Home\'s alone: never in the prerender, set once revealed, and not on /communities, /changelog or an invite', () => {
  // Hydration keeps an attribute it does not expect, so a prerendered mark
  // stayed on every other landing page and painted H's blue bar there.
  const html = fs.readFileSync(path.join(__dirname, '..', 'public/index.html'), 'utf8');
  const main = html.match(/<main[^>]*id="auth-landing-screen"[^>]*>/);
  assert.ok(main, 'the landing is in the shell');
  assert.doesNotMatch(main[0], /data-guest-h/);
  const src = read(LANDING);
  assert.match(src, /data-guest-h=\{mounted && guestHPage \? '' : undefined\}/);
  assert.match(src, /const guestHomePage = guestPages && !openApp && !gate && !guestProject && !linkPending && !groupsPage && !changelogPage;/);
  assert.match(src, /const guestHome = guestTop && guestHomePage;/);
  // The bar's look keys on it, and on the browser's own bar: every H rule of
  // the bar names both, so the app's bar (its back arrow) keeps its look.
  const css = read('public/css/app.css');
  assert.ok(css.includes('html:root #auth-landing-screen[data-guest-h] #landing-header[data-guest-top]#landing-header {'));
  const barRules = css.match(/#auth-landing-screen\[data-guest-h\] #landing-header[^-\w]/g) || [];
  assert.ok(barRules.length > 20, 'the bar has its H rules');
  for (const rule of barRules) assert.ok(rule.endsWith('['), `a bar rule names [data-guest-top]: ${rule}`);
  assert.doesNotMatch(css, /#auth-landing-screen\[data-guest-h\] #landing-header(?!\[data-guest-top\])[\s:.#]/);
});

// Thread 61274 (9 Dec 2026): in the iPhone app a visitor reaches Discover from
// the story, under a bar with a back arrow. That Discover is H's page too:
// without data-guest-h its sections came out unstyled and wider than the phone.
test('the iPhone app\'s Discover is the version H page, under the app\'s own bar', () => {
  const src = read(LANDING);
  assert.match(src, /const appDiscover = storyOn && inApp && discoverLink;/);
  assert.match(src, /const showBack = !!openApp \|\| appDiscover;/);
  // appDiscover turns the bar's guestTop off but not the page's guestHomePage.
  const page = src.match(/const guestHomePage = ([^;]+);/)[1];
  assert.doesNotMatch(page, /guestTop|showBack|appDiscover/, 'the page does not depend on which bar is drawn');
  assert.match(page, /!openApp/, 'an open app is not the Home');
});

test('every moving piece has a Pause / Play button, holds under keyboard focus, and stops moving on once a part is picked (WCAG 2.2.2)', () => {
  const demo = read('frontend/src/features/guest/guest-demo.tsx');
  const home = read('frontend/src/features/guest/guest-home.tsx');
  assert.equal((demo.match(/<MotionToggle/g) || []).length, 2, 'the demo and its phone cards');
  assert.equal((home.match(/<MotionToggle/g) || []).length, 1, 'the wheel');
  for (const id of ['demo.pause', 'demo.play', 'wheel.pause', 'wheel.play']) assert.ok(message(`auth:guest.h.${id}`));
  assert.match(demo, /const playing = inView && !still && !paused && !focus;/);
  assert.match(demo, /const playing = inView && !still && !paused && !picked && !focus;/);
  assert.match(demo, /document\.addEventListener\('visibilitychange', update\)/, 'a hidden tab stops it');
  assert.match(demo, /const done = picked && step === steps\.length - 1;/, 'a picked part plays and stays');
  assert.match(home, /const goal = hover \|\| hold\.current \? 0 : 1;/);
  // Reduced motion: still, and no button.
  assert.equal((demo.match(/\{still \? null : \(/g) || []).length, 2);
  assert.match(home, /\{still \? null : \(/);
});
