'use strict';

// The detail column belongs to its thread (20 Nov 2026,
// frontend/src/features/ai/detail.ts): a design or a draft is its own
// thread's, and an opener may name the column it opened from. Everything a
// thread opened is remembered for the head card's picker (frontend/src/
// features/detail/detail-card.tsx), one row per thing whatever its version.
// (10 Dec 2026: the bot page's own column, which named the thread on screen
// and held its detail while it was left, went with that page's own shell.)

const test = require('node:test');
const assert = require('node:assert/strict');

const { loadTsx, ROOT, fs } = require('./lib/render-tsx');
const path = require('node:path');

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function fresh() {
  // The store lives on the global object; a fresh one per test.
  delete globalThis.__usernodeDetail;
  return loadTsx('frontend/src/features/ai/detail.ts');
}

test('a design or a draft is always its own thread\'s; an opener that names its column wins', () => {
  const d = fresh();
  assert.equal(d.setDetailOwner, undefined, 'no column names the thread on screen any more');
  d.openDetail({ kind: 'design', ref: { conversationId: 3, rootId: 9 } });
  assert.equal(d.detailEntry().owner, 'private:9', 'a design belongs to the thread it is the design of');
  d.openDetail({ kind: 'shots', ref: { changeId: 41 }, from: 'page:app/plant/dev/issues/4' });
  assert.equal(d.detailEntry().owner, 'page:app/plant/dev/issues/4', 'an opener that names its column wins');
  d.openDetail({ kind: 'shots', ref: { changeId: 42 } });
  assert.equal(d.detailEntry().owner, null, 'otherwise nobody\'s');
});

test('a thread remembers each thing it opened once, at its newest version, for the picker', () => {
  const d = fresh();
  d.openDetail({ kind: 'design', ref: { conversationId: 3, rootId: 9 }, version: 1 });
  d.openDetail({ kind: 'shots', ref: { changeId: 41 }, from: 'private:9' });
  d.openDetail({ kind: 'design', ref: { conversationId: 3, rootId: 9 }, version: 2 });
  const seen = d.seenDetails('private:9');
  assert.deepEqual(seen.map((e) => d.detailIdentity(e)), ['design:9', 'shots:41']);
  assert.equal(seen[0].version, 2);
  assert.deepEqual(d.seenDetails('private:10'), []);
  d.noteDetailLabel(seen[1], { title: 'Before and after', line: 'Plant Pal' });
  assert.deepEqual(d.detailLabel('private:9', 'shots:41'), { title: 'Before and after', line: 'Plant Pal' });
});

test('a running preview keeps what it was opened with, so its thread can ask for it again', () => {
  const placement = read('frontend/src/features/staging/placement.ts');
  assert.match(placement, /payload: \{ staging: \{ slug: input\.slug \|\| null, readOnly: input\.readOnly !== false \} \},/);
  // The layout the address remembered rides with it too (a refresh comes back
  // in the same place: tests/staging-preview-redesign.test.js).
  assert.match(read('public/js/app-view.js'), /staging\.place\(\{\s*sessionId,\s*wide: false,\s*settle: !!\(opts && opts\.settle\),\s*slug: slug \|\| null,\s*readOnly,\s*layout: \(opts && opts\.layout\) \|\| null,\s*\}\);/);
  const detail = read('frontend/src/features/ai/detail.ts');
  assert.match(detail, /if \(entry\.kind === 'preview'\) \{[\s\S]*?void view\.ensureStaging\(sessionId, null, null, \{/, 'reopened through the staging overlay, which owns its frame');
});

test('beside a thread on the bot tab the column is cards: a head card with the picker, the thing in a card under it', () => {
  const card = read('frontend/src/features/detail/detail-card.tsx');
  assert.match(card, /aria-haspopup="menu"/);
  assert.match(card, /data-detail-picker=""/);
  assert.match(card, /role="menu"\n\s+aria-label=\{t\('messages:detail\.picker\.section'\)\}/);
  assert.match(card, /data-detail-menu=""/);
  assert.match(card, /<div className="detail-card-body" data-detail-body=\{entry\.kind\}>/);
  // A running preview is one card with one head: its own bar, which keeps
  // its × (tests/staging-preview-has-an-exit.test.js) and draws the picker.
  assert.match(card, /if \(entry\.kind === 'preview'\) return <div className="detail-card" data-detail-card=\{entry\.kind\}>\{body\}<\/div>;/);
  const overlay = read('frontend/src/features/staging/staging-overlay.tsx');
  assert.match(overlay, /const pickHere = placement === 'column' && detail\?\.kind === 'preview' && !!detail\.owner;/);
  assert.match(overlay, /<DetailPicker entry=\{pickHere && detail \? detail : null\} label=\{\{ title: title \|\| fallback, line: state\.appName \|\| null \}\} className="staging-titles staging-pick" anchor=\{headRef\} end=\{draftActs\.discardItem\}>/);
  // The list is drawn at the top of the page, over the preview's frame.
  assert.match(card, /createPortal\(\n\s+<div\n\s+ref=\{list\}\n\s+className="detail-card-menu"/);
  assert.match(read('public/css/app.css'), /\.detail-card-menu \{ position: fixed; z-index: 60;/);
  // 10 Dec 2026 (one Workshop shell): beside a thread it is the Workshop's
  // column, on either page; beside a page on All workshop threads, the page's.
  assert.match(read('frontend/src/features/dev-board/list/beside-chat.tsx'), /<DetailPane layout=\{layout\} card \/>/);
  assert.match(read('frontend/src/features/ai/index.tsx'), /<DetailPane layout=\{pageDetailLayout \|\| 'halves'\} card \/>/);
  // The column's Escape gives way to the open menu's.
  assert.match(read('frontend/src/features/ai/detail.ts'), /if \(document\.querySelector\('\[data-detail-menu\]'\)\) return;/);
  const css = read('public/css/app.css');
  assert.match(css, /html:root #ai-screen \.ai-preview-pane:has\(> \.detail-card\) \{\n  background: none;\n  border: 0;/);
  assert.match(css, /html:root #ai-screen \.ai-preview-pane :is\(\.detail-card-head, \.detail-card-body\) \{\n  border-radius: 20px;/);
});

test('a running preview beside a thread is two cards, as the thread is: a head card and the app\'s frame', () => {
  const css = read('public/css/app.css');
  const overlay = read('frontend/src/features/staging/staging-overlay.tsx');
  // The header, its one line and How to test's steps are one box, which has
  // no box of its own anywhere but beside a thread.
  assert.match(overlay, /<div className="staging-top">\s*\{\/\*[\s\S]*?\*\/\}\s*<div ref=\{headRef\} className="staging-chrome-bar staging-head shrink-0">/);
  assert.match(overlay, /<\/div>\n      <\/div>\n      <div className="staging-body relative flex-1">/, 'the steps are the last thing in it, the frame is not');
  assert.match(css, /\n\.staging-top \{ display: contents; \}\n/);
  const col = 'html:root body:has(#ai-preview-pane [data-detail-body="preview"]) #staging-overlay[data-placement="column"]';
  const rule = (sel) => {
    const at = css.indexOf(`${sel} {\n`);
    assert.ok(at >= 0, `no rule for ${sel}`);
    return css.slice(at, css.indexOf('}', at));
  };
  // The pane paints nothing; the cards are 12px apart on the page's ground.
  assert.match(rule(col), /gap: 12px;[\s\S]*background: none;\n  box-shadow: none;\n  overflow: visible;/);
  assert.match(rule('html:root #ai-screen .ai-preview-pane .detail-card-body[data-detail-body="preview"]'), /background: none;\n  box-shadow: none;/);
  // The thread's own tokens, named on the overlay, which is not in the thread.
  assert.match(rule(col), /--thread-card: var\(--thread-card-look, var\(--dc-sheet-fill\)\);/);
  assert.match(rule(col), /--thread-card-r: 20px;/);
  // The head card is the thread's title card; the frame is its messages card.
  assert.match(rule(`${col} .staging-top`), /border-radius: var\(--thread-card-r\);\n  background: var\(--thread-card\);\n  box-shadow: var\(--thread-card-edge\), 0 10px 24px -14px rgba\(17, 24, 39, 0\.22\);/);
  assert.match(rule(`${col} .staging-body`), /overflow: hidden;\n  border-radius: var\(--thread-card-r\);\n  box-shadow: var\(--thread-card-edge\);/);
  // Its edge is drawn over the frame too, and takes no press: a pin lands in the app.
  assert.match(rule(`${col}:not([data-mat]) .staging-body::after`), /box-shadow: var\(--thread-card-edge\);\n  pointer-events: none;/);
});
