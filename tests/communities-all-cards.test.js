'use strict';

// ALL COMMUNITIES (1 Dec 2026): the Communities page's first section, two
// cards, each a link (features/communities/all-cards.tsx): Needs you, which
// opens #needs and counts what that page lists, and All workshop threads,
// which opens #homeroom-bot and counts what its cards hold, by the page's own
// reads and rules (features/ai/tally.ts).
//
// 10 Dec 2026 (option B, "twins with a breakdown bar on both"): the two are
// one card drawn twice (features/communities/summary-card.tsx): the number,
// the name over one grey line of its parts, a bar of them, the chevron.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderComponent } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const TALLY = 'frontend/src/features/ai/tally.ts';
const CARDS = 'frontend/src/features/communities/all-cards.tsx';
const CARD = 'frontend/src/features/communities/summary-card.tsx';

const app = { slug: 'garden', name: 'Garden', icon_url: null, icon_emoji: null };
const thread = (threadId, stage, extra = {}) => ({
  threadId, number: threadId, kind: 'request', title: `Thread ${threadId}`, app, change: null,
  href: `#app/garden/dev/issues/${threadId}`, group: 'next', work: { stage }, at: new Date().toISOString(), ...extra,
});

test('the Needs you card counts #needs\'s feed by the kinds it tells apart, and a vote is a vote as the task lists count it', () => {
  const { needsTally } = loadTsx(TALLY);
  const { factsOf } = loadTsx('frontend/src/features/dev-board/list/task-model.ts');
  const { needsYou } = loadTsx('frontend/src/features/ai/model.ts');
  const { needTask } = loadTsx('frontend/src/features/ai/lines.ts');
  const feed = [
    { kind: 'proposal', id: 1, number: 11, title: 'A change', app },
    { kind: 'proposal', id: 5, number: 12, title: 'A change to approve', app, approve: true },
    { kind: 'ballot', id: 6, number: 13, title: 'Two versions', app, ballot: { title: 'Pick one' } },
    { kind: 'governance', id: 2, title: 'A decision', app },
    { kind: 'question', id: 3, title: 'A question', app, request: { number: 4, title: 'Its request' } },
  ];
  const tally = needsTally(feed);
  assert.deepEqual({ ...tally }, { count: 5, votes: 4, answers: 1, other: 0 }, 'the parts add up to the number');
  const votes = factsOf('needs', needsYou(feed, null).map((row) => needTask(row))).find((f) => f.id === 'project:boardList.card.needs.votes');
  assert.equal(votes.n, tally.votes, 'the Workshop\'s Needs you counts the same votes');
  assert.deepEqual({ ...needsTally(null) }, { count: 0, votes: 0, answers: 0, other: 0 });
});

test('the All workshop threads card counts what the page\'s cards hold, by its own rules, and its parts add up', () => {
  const { threadsTally } = loadTsx(TALLY);
  const work = {
    private: [],
    next: [thread(1, 'being_made', { by: 'bot' })],
    waiting: [thread(2, 'up_for_vote', { votes: { yes: 1, need: 3 } }), thread(3, 'reading', { work: { stage: 'reading', line: { code: 'waiting' } } })],
    live: [thread(4, 'live', { group: 'live' })],
  };
  const tally = threadsTally(work, []);
  assert.equal(tally.done, 1, 'Done\'s this week');
  assert.equal(tally.needs + tally.running + tally.waiting + tally.done, tally.total, 'the bar is the whole of it');
  assert.equal(tally.total, 4);
  assert.equal(tally.waiting, 2, 'up for a vote and not started both wait, with nothing running on them');
  const empty = threadsTally({ private: [], next: [], waiting: [], live: [] }, []);
  assert.equal(empty.total, 0);
  // One spelling of the page's two reads (its index.tsx uses it too).
  assert.match(read('frontend/src/features/ai/index.tsx'), /const paths = threadListPaths\(!!qs\);/);
  assert.match(read(CARDS), /const paths = threadListPaths\(demoOn\(\)\);/);
});

test('the section\'s first render is the shipped markup: hidden, both cards links with their numbers to come', () => {
  const html = renderComponent(CARDS, 'AllCommunitiesCards', { shown: false, ready: false });
  assert.match(html, /<section id="communities-overview-section" class="px-3" hidden=""/);
  assert.match(html, />All communities</);
  assert.match(html, /<div id="communities-all-cards"><div class="all-card" data-ai-sheet="needs" data-all-card-tone="accent"><h3 class="m-0"><a href="#needs" class="all-card-head" data-board-card-door="">/);
  assert.match(html, /<div class="all-card" data-ai-sheet="threads" data-all-card-tone="ink"><h3 class="m-0"><a href="#homeroom-bot" class="all-card-head" data-board-card-door="">/);
  assert.match(html, /<span class="all-card-n" aria-hidden="true" data-board-card-n=""><\/span>/, 'no number until it is read');
  assert.doesNotMatch(html, /aria-expanded|aria-label|data-all-card-bar/, 'a link, never a disclosure; named by its words and drawn with no bar until it is read');
  // Read in effects, each showing, and again when the shell says who is signed in.
  const src = read(CARDS);
  assert.match(src, /if \(!shown \|\| !ready \|\| typeof window === 'undefined' \|\| !\(window as any\)\.App\?\.user\) return undefined;/);
  assert.match(src, /document\.addEventListener\('sv:session', again\);/);
  assert.match(src, /void readNeedsFeed\(\)\.then/);
  // One card, drawn twice.
  assert.equal((src.match(/<SummaryCard\b/g) || []).length, 2);
  assert.doesNotMatch(src, /ListCard|Icon\b|peeks/, 'no glyph, no dots, no deck');
});

test('a card is its number, its name over one line of its parts, a bar of them and a chevron, all one link named in words', () => {
  const needs = renderComponent(CARD, 'SummaryCard', {
    sheet: 'needs', href: '#needs', name: 'Needs you', count: 19, tone: 'accent',
    line: '12 votes · 7 answers', parts: [{ key: 'votes', n: 12 }, { key: 'answers', n: 7 }],
    label: message('communities:page.all.label', { name: 'Needs you', total: 19, line: '12 votes · 7 answers' }),
  });
  assert.match(needs, /<div class="all-card" data-ai-sheet="needs" data-all-card-tone="accent" data-owe="">/, 'it asks for you: the accent');
  assert.match(needs, /<a href="#needs" class="all-card-head" aria-label="Needs you: 19\. 12 votes · 7 answers" data-board-card-door="">/);
  assert.match(needs, /<span class="all-card-n" aria-hidden="true" data-board-card-n="">19<\/span><span class="all-card-text"><span class="all-card-name">Needs you<\/span><span class="all-card-line" data-all-card-line=""><span data-all-card-line-long="">12 votes · 7 answers<\/span><\/span>/);
  assert.match(needs, /<span class="all-card-bar" aria-hidden="true" data-all-card-bar=""><i data-part="votes" data-shade="0" style="flex-grow:12"><\/i><i data-part="answers" data-shade="1" style="flex-grow:7"><\/i><\/span>/, 'the accent\'s shades, darkest first, as long as each share');
  assert.match(needs, /<\/span><svg[^>]*class="[^"]*all-card-chev[^"]*"/, 'the chevron at its end');

  // Ink: each part keeps its own grey when another is left out, and a short form waits for a narrow card.
  const threads = renderComponent(CARD, 'SummaryCard', {
    sheet: 'threads', href: '#homeroom-bot', name: 'All workshop threads', count: 138, tone: 'ink',
    line: '8 running · 130 done this week', shortLine: '8 running · 130 done',
    parts: [{ key: 'running', n: 8, shade: 1 }, { key: 'done', n: 130, shade: 3 }],
    label: 'All workshop threads: 138. 8 running · 130 done this week',
  });
  assert.doesNotMatch(threads, /data-owe/);
  assert.match(threads, /<i data-part="running" data-shade="1" style="flex-grow:8"><\/i><i data-part="done" data-shade="3" style="flex-grow:130"><\/i>/);
  assert.match(threads, /<span data-all-card-line-long="">8 running · 130 done this week<\/span><span data-all-card-line-short="" data-hidden="">8 running · 130 done<\/span>/, 'the long line first; the short one laid out in its place, hidden');

  // A settled 0: grey, its line says why, no bar and no accent.
  const none = renderComponent(CARD, 'SummaryCard', {
    sheet: 'needs', href: '#needs', name: 'Needs you', count: 0, tone: 'accent', line: 'Nothing needs you', parts: [],
    label: 'Needs you: 0. Nothing needs you',
  });
  assert.match(none, /<div class="all-card" data-ai-sheet="needs" data-all-card-tone="accent" data-empty="">/);
  assert.doesNotMatch(none, /data-owe|data-all-card-bar/);

  const src = read(CARD);
  assert.match(src, /const check = \(\) => setFits\(el\.scrollWidth <= el\.clientWidth \+ 1\);/, 'which line fits is measured');
  assert.match(src, /new ResizeObserver\(check\)/);
});

test('the twins\' look: one skeleton, centred, 16 by 20, the type and the bar as agreed, the accent for Needs you and greys for the rest', () => {
  const css = read('public/css/app.css');
  const rule = (sel) => {
    const at = css.indexOf(`html:root #communities-all-cards ${sel} {`);
    assert.ok(at >= 0, `a rule for ${sel}`);
    return css.slice(at, css.indexOf('}', at));
  };
  assert.match(rule('.all-card-head'), /display: flex; align-items: center; gap: 14px;[^}]*padding: 16px 20px;/);
  assert.match(rule('.all-card-n'), /min-width: 3ch; font-size: 1\.875rem; font-weight: 700;/, '30px bold, three digits wide, so the names line up');
  assert.match(rule('.all-card-name'), /font-size: 0\.9375rem; font-weight: 650;/);
  assert.match(rule('.all-card-line'), /font-size: 0\.8125rem;[^}]*color: var\(--one-ink-2\);/);
  assert.match(rule('.all-card-line > span'), /white-space: nowrap; text-overflow: ellipsis;/, 'one line only');
  assert.match(rule('.all-card-bar'), /display: flex; gap: 4px; height: 6px;/);
  assert.match(rule('.all-card-bar > i'), /border-radius: 3px; background: var\(--all-card-shade\);/);
  assert.match(css, /html:root #communities-all-cards > \.all-card\[data-all-card-tone="accent"\] \{ --all-card-tone: var\(--one-sky-ink\); \}/);
  assert.match(css, /html:root #communities-all-cards \.all-card\[data-owe\] :is\(\.all-card-n, \.all-card-name\) \{ color: var\(--all-card-tone\); \}/);
  assert.match(css, /html:root #communities-all-cards \.all-card\[data-empty\] \.all-card-n \{ color: var\(--one-ink-3\); \}/, 'a settled 0 gets no colour');
  assert.ok(!/#communities-all-cards[^{]*::before \{[^}]*border-radius: 50%/.test(css), 'no dot before a name');
  assert.ok(!/#communities-all-cards[^{]*\.board-card/.test(css), 'the task lists\' card rules stay with the task lists');
  // The card recipe of the task lists' cards: the plane, 20px, one hairline.
  assert.match(css, /html:root #communities-all-cards > \[data-ai-sheet\],\nhtml:root :is\(#ai-screen, #dev-board-list\) \.ai-lists > \[data-ai-sheet\],[^{]*\{\s*background: var\(--one-surface\);\s*border-radius: 20px;\s*box-shadow: var\(--one-card-edge\);/);
});

test('the cards say their parts in words, a zero plainly, and are placed above Pinned, stacked on a phone and two across from 768px', () => {
  assert.equal(message('communities:page.all.title'), 'All communities');
  assert.equal(message('communities:page.all.needs.none'), 'Nothing needs you');
  assert.equal(message('communities:page.all.needs.votes', { count: 19 }), '19 votes');
  assert.equal(message('communities:page.all.needs.answers', { count: 4 }), '4 answers');
  assert.equal(message('communities:page.all.threads.name'), 'All workshop threads');
  assert.equal(message('communities:page.all.threads.needs', { count: 19 }), '19 need you');
  assert.equal(message('communities:page.all.threads.running', { count: 8 }), '8 running');
  assert.equal(message('communities:page.all.threads.done', { count: 12 }), '12 done this week');
  assert.equal(message('communities:page.all.threads.doneShort', { count: 12 }), '12 done');
  assert.equal(message('communities:page.all.label', { name: 'Needs you', total: 19, line: '19 votes' }), 'Needs you: 19. 19 votes');
  assert.equal(message('communities:page.all.labelUnread', { name: 'Needs you' }), 'Needs you: couldn’t load. Open it to try again.');
  const page = read('frontend/src/features/communities/index.tsx');
  assert.ok(page.indexOf('<AllCommunitiesCards') < page.indexOf('id="communities-pinned-section"'));
  const css = read('public/css/app.css');
  assert.match(css, /html:root #communities-all-cards \{ display: grid; grid-template-columns: minmax\(0, 1fr\); gap: 12px; \}/);
  assert.match(css, /@media \(min-width: 768px\) \{\s*html:root #communities-all-cards \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/);
  // A declared check holds the section, its two links and their numbers.
  const check = JSON.parse(read('dapp.json')).tests.find((t) => t.path === '/?demo=1#communities' && /communities-overview-section/.test(t.expectSelector || ''));
  assert.ok(check, 'folded into the Communities page\'s own check');
});
