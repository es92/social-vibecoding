// Frontend tests for issue #732: an early submit must not file the
// feedback issue with a title that was auto-generated from a PARTIAL
// description. submitFeedback() now sends body.title only when the user
// typed it themselves (titleDirty) or the auto-fill is fresh (it was
// generated from exactly the description being submitted); otherwise
// the title is omitted so the server names the issue from the full
// text. It also cancels the pending preview debounce at submit so an
// in-flight preview can't rewrite the field mid-submit.
//
// We load the real feedback controller into a vm context (so the tests
// can't drift from shipped code), run its init() against stub DOM
// elements with recorded listeners, fake timers, and a recording fetch,
// then drive the type → auto-fill → submit flows and assert on the body
// sent to POST /api/feedback.
//
// That block used to live inside App.bindEvents in public/js/app.js, and
// this harness used to run app.js. #1078 chunk I moved it, unchanged, to
// frontend/src/features/dialogs/feedback-controller.js when the dialog
// became a stateful island — same code, now reached through an init()
// the island calls from its layout effect instead of a 900-line method.
// The module is ESM (frontend/ is "type": "module"), so the two module
// keywords are stripped before evaluation: there is no bundler here, and
// its single import is a side-effect one whose global this file's flows
// never reach.
//
// Run with: node --test tests/feedback-title-stale.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { englishPlatformI18n } = require('./lib/platform-i18n');

const FEEDBACK_SRC = fs.readFileSync(
  path.join(__dirname, '..', 'frontend', 'src', 'features', 'dialogs', 'feedback-controller.js'),
  'utf8'
)
  .replace(/^import .*$/gm, '')   // side-effect import of ./screenshot-select
  .replace(/^export /gm, '');     // `export function init` → a context global

// Stub DOM element: records addEventListener handlers so tests can fire
// 'input' / 'click' / 'blur' events the way the browser would.
function makeEl(id) {
  const listeners = {};
  return {
    id,
    dataset: {},
    style: {},
    value: '',
    textContent: '',
    className: '',
    innerHTML: '',
    placeholder: '',
    disabled: false,
    checked: false,
    listeners,
    classList: {
      add: () => {},
      remove: () => {},
      contains: () => false,
      toggle: () => false,
    },
    addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
    fire(ev, arg) { for (const fn of (listeners[ev] || [])) fn(arg); },
    setAttribute: () => {},
    // A real element has this; #1603's clearDescriptionError is the first
    // thing on these flows to call it. Recording is not needed here —
    // tests/feedback-required-description.test.js is where the attribute
    // pair is asserted.
    removeAttribute: () => {},
    hasAttribute: () => false,
    querySelector: () => null,
    querySelectorAll: () => [],
    focus: () => {},
    click() { this.fire('click', { target: this, currentTarget: this }); },
  };
}

// Build a vm sandbox running the real feedback controller with:
//  - memoized stub elements for every getElementById,
//  - fake timers (recorded, manually runnable/flushable),
//  - a recording fetch that answers the title-preview and feedback
//    endpoints.
function makeHarness({ previewTitle = 'Partial Title' } = {}) {
  const els = new Map();
  const timers = new Map();
  let timerId = 0;
  const fetchCalls = [];

  const sandbox = {
    // The binding the controller's i18n import gives it (the import line is stripped above).
    t: englishPlatformI18n().t,
    // And `htmlRich`, from the same import: the destination chip's words ("To <name>") are one rich message.
    htmlRich: englishPlatformI18n().htmlRich,
    // And its repo-link import: the shared repository-address rule (#6016).
    isRepoAddress: require('./lib/repo-link').repoLink.isRepoAddress,
    console: { ...console, warn: () => {}, debug: () => {} },
    URLSearchParams,
    location: { search: '', hash: '', pathname: '/' },
    document: {
      getElementById: (id) => {
        if (!els.has(id)) els.set(id, makeEl(id));
        return els.get(id);
      },
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      createElement: (tag) => makeEl(tag),
      body: { appendChild: () => {} },
    },
    fetch: async (url, opts = {}) => {
      fetchCalls.push({ url, opts });
      if (url === '/api/feedback/title') {
        return { ok: true, json: async () => ({ title: previewTitle }) };
      }
      return { ok: true, json: async () => ({}) };
    },
    setTimeout: (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    setInterval: () => 0,
    clearInterval: () => {},
    addEventListener: () => {},
    localStorage: { getItem: () => null, setItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {} },
    // init() dereferences AppView.issueStateAvailable etc. at wire time —
    // a permissive stub keeps the wiring alive; appData stays undefined so
    // the feedback target resolves to 'platform'.
    AppView: new Proxy({}, { get: (t, p) => (p === 'appData' ? undefined : () => {}) }),
    PlatformUI: { pullToRefresh: () => {}, toast: () => {} },
    // The controller reads these off `window` at wire time; only their
    // presence matters here (`App` must be truthy or init() early-returns).
    // Assignments have to STICK: since #1284 init() publishes
    // App.noticeRescuedFeedbackDraft and immediately calls it, so a proxy
    // that swallowed sets (set: () => true) made init() throw and all five
    // tests below fail. Unset properties still read as undefined.
    App: new Proxy({}, {
      get: (t, p) => t[p],
      set: (t, p, v) => { t[p] = v; return true; },
    }),
    alert: () => {},
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(FEEDBACK_SRC, sandbox);
  sandbox.init();

  const el = (id) => sandbox.document.getElementById(id);
  return {
    sandbox,
    fetchCalls,
    el,
    // Run every currently-pending fake timer (the debounce), then let
    // the async preview fetch settle.
    async flushTimers() {
      const pending = [...timers.values()];
      timers.clear();
      for (const t of pending) t.fn();
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    },
    pendingTimerCount: () => timers.size,
    async settle() {
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    },
    typeDescription(text) {
      el('feedback-text').value = text;
      el('feedback-text').fire('input');
    },
    typeTitle(text) {
      el('feedback-title').value = text;
      el('feedback-title').fire('input');
    },
    async submit() {
      el('feedback-submit').fire('click');
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    },
    feedbackBody() {
      const call = fetchCalls.find((c) => c.url === '/api/feedback');
      assert.ok(call, 'POST /api/feedback was sent');
      return JSON.parse(call.opts.body);
    },
    titlePreviewCalls: () => fetchCalls.filter((c) => c.url === '/api/feedback/title').length,
  };
}

const FULL_DESC = 'add a button that exports the leaderboard as CSV';

test('fresh auto-fill (description unchanged) → title is sent', async () => {
  const h = makeHarness({ previewTitle: 'Export leaderboard as CSV' });
  h.typeDescription(FULL_DESC);
  await h.flushTimers(); // debounce fires, preview fills the field
  assert.equal(h.el('feedback-title').value, 'Export leaderboard as CSV', 'preview filled the Title field');
  await h.submit();
  assert.equal(h.feedbackBody().title, 'Export leaderboard as CSV', 'fresh auto-fill is sent (saves the server call)');
});

test('stale auto-fill (description extended, early submit) → title is omitted', async () => {
  const h = makeHarness({ previewTitle: 'Add a button' });
  h.typeDescription('add a button that');
  await h.flushTimers(); // preview generated from the partial description
  assert.equal(h.el('feedback-title').value, 'Add a button', 'partial preview landed');
  // Keep typing, then submit before the new debounce fires.
  h.typeDescription(FULL_DESC);
  await h.submit();
  const body = h.feedbackBody();
  assert.ok(!('title' in body), 'stale auto-filled title is dropped so the server names from the full text');
  assert.equal(body.description, FULL_DESC, 'full description is submitted');
});

test('user-typed title survives a later description change', async () => {
  const h = makeHarness();
  h.typeTitle('My Exact Title'); // input event → titleDirty
  h.typeDescription('add a button that');
  h.typeDescription(FULL_DESC);
  await h.submit();
  assert.equal(h.feedbackBody().title, 'My Exact Title', 'user-owned title is sent verbatim');
});

test('empty title field → no title key (regression guard)', async () => {
  const h = makeHarness();
  h.typeDescription(FULL_DESC); // debounce never flushed, field stays empty
  await h.submit();
  assert.ok(!('title' in h.feedbackBody()), 'empty field omits title as before');
});

test('pending debounce is cancelled at submit — no preview call fires after', async () => {
  const h = makeHarness();
  h.typeDescription(FULL_DESC); // schedules the debounce
  assert.equal(h.pendingTimerCount(), 1, 'debounce timer pending before submit');
  h.el('feedback-submit').fire('click'); // synchronous top of submitFeedback
  assert.equal(h.pendingTimerCount(), 0, 'submit cancelled the pending debounce');
  await h.settle();
  await h.flushTimers(); // only the post-success grace timer, if any
  assert.equal(h.titlePreviewCalls(), 0, 'no /api/feedback/title call fired after submit');
});
