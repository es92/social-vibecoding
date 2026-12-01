'use strict';

// The feedback dialog's pinned bottom row (where it goes, the two ways to
// attach, Post; Cancel and Post request until 1 Dec 2026) must not cover the
// field a person is typing in (#4542). The kit modal is the scroller, so
// when the keyboard shrinks it and focus moves into `#feedback-text`, the
// browser scrolls the field into view without knowing the row is sticky at
// the scrollport's edge, and the row paints over the field (the reporter's
// screenshot: only the textarea's focused edges peek out under the buttons).
//
// The fix is the one the proposal vote sheet already uses
// (tests/needs-sheet-above-bars.test.js): scroll padding on the scroller,
// so focus, caret and scrollIntoView scrolling land above the row.
//
// Run with: node --test tests/feedback-actions-clearance.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const CSS = fs.readFileSync(path.join(root, 'public/css/app.css'), 'utf8');

/** The body of the single-line or block rule for `selector`. */
function ruleBody(selectorRe) {
  const m = new RegExp(`(?:^|\\n)${selectorRe} \\{([^}]*)\\}`).exec(CSS);
  assert.ok(m, `a rule for ${selectorRe}`);
  return m[1];
}

test('a focused feedback field scrolls in above the pinned buttons, not under them', () => {
  // 84px is the row (12px top padding, its 44px controls, 20px foot) and an
  // 8px gap, so a focused field never touches the hairline above the row.
  assert.match(
    ruleBody('\\.un-modal:has\\(#feedback-form\\)'),
    /scroll-padding-bottom: 84px;/,
    'the feedback dialog\'s scroller reserves the row\'s height as scroll padding');
});

test('the bottom row stays pinned as #4033 left it, at the card\'s own foot', () => {
  const body = ruleBody('\\.un-modal \\.feedback-actions');
  assert.match(body, /position: sticky;/);
  // 1 Dec 2026: `bottom: -20px`, not 0. A sticky box is held inside the
  // scroller's padding, so at 0 the row stood 20px above its place even with
  // nothing to scroll and covered the last 20px of the form: on a computer
  // the line counting images, and, once the description sat directly over
  // the row, its "Please say what should change." The phone sheet's rule
  // took the same fix in #5802.
  assert.match(body, /bottom: -20px;/);
  assert.match(body, /margin-bottom: -20px;/);
  assert.match(body, /padding: 12px 0 20px;/);
  // Scroll padding changes only where scrolling lands; it adds no layout, so
  // a short form still renders with the row meeting the form bottom.
  assert.doesNotMatch(body, /scroll-padding/, 'the row itself carries no scroll padding');
});