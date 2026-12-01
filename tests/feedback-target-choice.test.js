// Frontend tests for issue #5992: when Send Feedback has more than one
// destination to offer, it opens on the app the person is in — the place the
// improvement came from — and Homeroom stays one tap away.
//
// #2707 had deliberately left the question unanswered, on the theory that a
// preselected destination miscategorises a report. #5992 asks for the
// opposite: the open app is the default, because that is where the person
// was when they suggested the improvement, and pressing Post request with
// the default sends it there with no extra tap. An explicit earlier pick
// (a restored draft, a caller's own `target`) still wins.
//
// #2888's refusal (nothing is sent, the row turns red) stays in the code as
// a safety net, but with a destination always preselected it can no longer
// be reached in normal use.
//
// The asymmetric half matters just as much and is easy to lose in a later
// refactor: when only ONE destination is reachable there is nothing to
// disambiguate, so it stays selected and Submit is live on open. A tap with
// exactly one possible answer teaches people to tap past the question.
//
// Two halves, the arrangement tests/feedback-required-description.test.js
// established:
//
//  - STATIC assertions against the shipped document and the declared
//    dapp.json checks. public/index.html is a generated artifact here, not
//    a committed fixture — tests/README and the shell-build test own that
//    lifecycle.
//
//  - BEHAVIOURAL assertions driven through the REAL controller in a vm
//    context, with `AppView.appData` posed to produce each case.
//
// Run with: node --test tests/feedback-target-choice.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { englishPlatformI18n, message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const CONTROLLER_PATH = path.join(
  ROOT, 'frontend', 'src', 'features', 'dialogs', 'feedback-controller.js'
);
const CONTROLLER_TEXT = fs.readFileSync(CONTROLLER_PATH, 'utf8');

// The exact copy, asserted as a literal on both sides: the declared
// dapp.json check matches on this text, so a reword that touched only one
// of the two would go green here and fail the merge gate.
// UI overhaul: the row's label asked the question ("Where should this go?"),
// so this line is only the refusal after a submit with nothing chosen. It
// was "Choose where this feedback goes." and also the grey prompt (#2707).
// 1 Dec 2026: the destination is one chip in the form's bottom row ("To Run
// Club") and the two choices are the rows of its popover. The question is
// the popover's accessible name, and the chip's words while nothing is
// chosen.
const HINT = 'Choose where this goes.';
const LABEL = 'Where should this go?';

// ── Half one: the shipped document ───────────────────────────────────

test('neither destination is pre-checked in the shipped markup', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  for (const id of ['feedback-target-app', 'feedback-target-platform']) {
    const button = html.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`));
    assert.ok(button, `#${id} is in the document`);
    assert.match(
      button[0],
      /aria-checked="false"/,
      `#${id} ships unchecked — the controller decides on open, and a`
      + ' prerendered choice would be a claim about an app it cannot see'
    );
  }
});

test('the picker draws no caret: the filled option says which is chosen (audit D10)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /id="feedback-caret-(app|platform)"/);
});

test('the hint ships empty, hidden and adjacent to the row it is about', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  const node = html.match(/<p[^>]*id="feedback-target-hint"[^>]*>(.*?)<\/p>/s);
  assert.ok(node, '#feedback-target-hint is in the document');
  assert.match(node[0], /class="[^"]*\bhidden\b/, 'it starts hidden');
  assert.equal(node[1].trim(), '', 'it renders EMPTY — the controller owns the text');
  assert.ok(
    !html.includes(HINT),
    'the copy is not prerendered: the one-destination case never shows it,'
    + ' and a message on the initial render would mismatch on hydration'
  );
  // 1 Dec 2026: it sits over the form's bottom row, whose first control is
  // the destination chip, the thing to fix.
  const hintAt = html.indexOf('id="feedback-target-hint"');
  const rowAt = html.indexOf('class="feedback-actions', hintAt);
  const chipAt = html.indexOf('id="feedback-target-chip"');
  assert.ok(hintAt > 0 && rowAt > hintAt, 'it is over the bottom row');
  assert.ok(chipAt > rowAt && chipAt < html.indexOf('id="feedback-screenshot-btn"'), 'and the chip leads that row');
});

test('the copy lives in exactly one place', () => {
  assert.equal(
    CONTROLLER_TEXT.split("t('dialogs:feedback.target.choose')").length - 1,
    1,
    `"${HINT}" is read once, as chooseTargetHint`
  );
});

test('?shot=feedback-choose is a recognised deep link', () => {
  const app = fs.readFileSync(path.join(ROOT, 'public', 'js', 'app.js'), 'utf8');
  const start = app.indexOf('_applyFeedbackShot() {');
  assert.ok(start > 0, 'the shot handler is still named that');
  const shot = app.slice(start, app.indexOf('renderAdminButton()', start));
  assert.match(shot, /'feedback-choose'/, 'the shot name is accepted');
  assert.match(shot, /feedback-target-app-name/, 'and it waits for the app option, live and named');
  assert.match(
    shot,
    /getAttribute\('aria-checked'\) === 'true'/,
    'and for the app option to be the preselected one (#5992)'
  );
  assert.match(
    shot,
    /App\._simulateFeedbackTargetChoice/,
    'through the controller hook, like the two shots beside it'
  );
  assert.match(
    CONTROLLER_TEXT,
    /App\._simulateFeedbackTargetChoice = \(name\) => applyTargetAvailability\(true, \{ name \}\)/,
    'and that hook runs the SHIPPED branch rather than posing the row by hand'
  );
});

test('?shot=feedback-choose-missed is gone with the state it posed', () => {
  const app = fs.readFileSync(path.join(ROOT, 'public', 'js', 'app.js'), 'utf8');
  const start = app.indexOf('_applyFeedbackShot() {');
  const shot = app.slice(start, app.indexOf('renderAdminButton()', start));
  assert.doesNotMatch(shot, /'feedback-choose-missed'/, 'the shot name is no longer accepted');
  assert.doesNotMatch(shot, /App\._simulateFeedbackTargetMissed/, 'nor is the hook called');
  assert.doesNotMatch(CONTROLLER_TEXT, /App\._simulateFeedbackTargetMissed/, 'and the hook is gone');
  assert.doesNotMatch(
    fs.readFileSync(path.join(ROOT, 'dapp.json'), 'utf8'),
    /feedback\.destination-missed|feedback-choose-missed/,
    'nothing declares the unreachable state'
  );
});

test('the three declared checks exist and match the shipped ids and copy', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'dapp.json'), 'utf8'));
  const declared = manifest.tests || [];

  const choice = declared.find((t) => t.id === 'feedback.destination-choice');
  assert.ok(choice, 'the two-destination state is covered');
  assert.equal(choice.path, '/?shot=feedback-choose');
  assert.equal(choice.visual, true, 'and it is the representative visual flow');
  // The chip is up, with its popover shut and the plain words (the
  // one-destination case) hidden. Its own words name an app, which is not a
  // message in the catalog, so the check is its selector alone.
  assert.equal(choice.expectText, undefined);
  assert.match(choice.expectSelector, /#feedback-target-chip:not\(\.hidden\) \+ #feedback-target-plain\.hidden \+ #feedback-target\.hidden/);
  assert.match(
    choice.expectSelector,
    /#feedback-target-app\[aria-checked="true"\]/,
    'the open app is preselected (#5992)'
  );
  assert.match(
    choice.expectSelector,
    /#feedback-target-platform\[aria-checked="false"\]/,
    'while Homeroom stays tappable and unchosen'
  );
  assert.match(choice.expectSelector, /#feedback-target-hint\.hidden/, 'and says nothing under the row');
  assert.match(
    choice.expectSelector,
    /#feedback-submit:not\(:disabled\)/,
    'Post is live with the default destination'
  );
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  // The question is the popover's accessible name; nothing draws it as a
  // heading over the row any more.
  assert.doesNotMatch(html, /id="feedback-target-label"/);
  assert.match(html, new RegExp(`<div[^>]*id="feedback-target"[^>]*role="radiogroup"[^>]*aria-label="${LABEL.replace('?', '\\?')}"`));
  assert.match(html, /<button[^>]*id="feedback-target-chip"[^>]*aria-expanded="false"[^>]*aria-controls="feedback-target"/);
  assert.match(html, /<span[^>]*id="feedback-target-chip-label"[^>]*><\/span>/, 'the chip\'s words ship empty: the markup cannot know which app is open');

  // The unchosen row's Submit check folded into the choice above, and the
  // missed-destination state is gone with the default that made it
  // unreachable (#5992).
  assert.ok(
    !declared.some((t) => t.path === '/?shot=feedback-choose-missed'
      || t.id === 'feedback.destination-missed'),
    'the unreachable missed-destination state is retired'
  );
  assert.ok(
    !declared.some((t) => t.path === '/?shot=feedback-choose'
      && /#feedback-submit:disabled/.test(t.expectSelector)),
    'no check still asserts the retired disabled Submit'
  );

  const single = declared.find((t) => t.path === '/?shot=feedback'
    && /#feedback-target-hint\.hidden/.test(t.expectSelector || ''));
  assert.ok(single, 'the ONE-destination case is covered too');
  assert.equal(single.path, '/?shot=feedback', 'on the route where no app is open');
  assert.match(
    single.expectSelector,
    /#feedback-submit:not\(:disabled\)/,
    'and it asserts Submit is live there — no pointless extra tap'
  );
  assert.match(
    single.expectSelector,
    /#feedback-target-chip\.hidden \+ #feedback-target-plain:not\(\.hidden\)/,
    'named in plain words, with no chip and so no menu to open'
  );

  // Every selector reaches the card through `body:has(...)`, never as a
  // DESCENDANT of #feedback-modal: useStaticModal lifts the card out of that
  // root into the kit's own shell when the dialog opens, so a descendant
  // selector matches nothing precisely when the dialog IS open.
  for (const t of [choice, single]) {
    assert.match(
      t.expectSelector,
      /^body:has\(#feedback-modal:not\(\.hidden\)\)/,
      `${t.name}: the card is selected via body:has(), not through the lifted root`
    );
  }
});

// ── Half two: the controller, run for real ───────────────────────────

const FEEDBACK_SRC = CONTROLLER_TEXT
  .replace(/^import .*$/gm, '')
  .replace(/^export /gm, '')
  + '\n;globalThis.Feedback = Feedback;\n';

function makeEl(id) {
  const listeners = {};
  const classes = new Set();
  const attrs = {};
  const children = new Map();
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
    focused: 0,
    listeners,
    classes,
    attrs,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
      toggle: (c, on) => {
        const next = on === undefined ? !classes.has(c) : !!on;
        if (next) classes.add(c); else classes.delete(c);
        return next;
      },
    },
    addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
    fire(ev, arg) { for (const fn of (listeners[ev] || [])) fn(arg); },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    removeAttribute: (k) => { delete attrs[k]; },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    hasAttribute: (k) => k in attrs,
    querySelector(sel) {
      if (!children.has(sel)) children.set(sel, makeEl(`${id}${sel}`));
      return children.get(sel);
    },
    querySelectorAll: () => [],
    focus() { this.focused += 1; },
    click() { this.fire('click', { target: this, currentTarget: this }); },
  };
}

// `appData` poses the context the dialog opens in. null is home/leaderboard
// (no app open); a repo_url with no self_hosted flag is an ordinary app on
// its App or Dev tab, which is the two-destination case.
function makeHarness({ appData = null, sessionDraft = null } = {}) {
  const els = new Map();
  const fetchCalls = [];
  let timerId = 0;
  const timers = new Map();

  const AppView = {
    appData,
    issueStateAvailable: () => false,
    collectIssueState: async () => null,
    createPrForIssue: async () => {},
    close: () => {},
  };

  const sandbox = {
    // The binding the controller's i18n import gives it (the import line is stripped above).
    t: englishPlatformI18n().t,
    // And `htmlRich`, from the same import: the destination chip's words ("To <name>") are one rich message.
    htmlRich: englishPlatformI18n().htmlRich,
    // And its repo-link import: the shared repository-address rule (#6016).
    isRepoAddress: require('./lib/repo-link').repoLink.isRepoAddress,
    // The controller's KUDOS_PARKED import, stripped above too: these suites
    // drive the bounty row with the switch off (#5249). The parked state is
    // pinned in tests/feedback-bounty-ui.test.js.
    KUDOS_PARKED: false,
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
        return { ok: true, json: async () => ({ title: 'Generated Title' }) };
      }
      return { ok: true, json: async () => ({ issueUrl: 'https://example.invalid/1' }) };
    },
    setTimeout: (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    setInterval: () => 0,
    clearInterval: () => {},
    requestAnimationFrame: () => 0,
    addEventListener: () => {},
    localStorage: { getItem: () => null, setItem: () => {} },
    sessionStorage: {
      getItem: () => (sessionDraft ? JSON.stringify(sessionDraft) : null),
      setItem: () => {},
      removeItem: () => {},
    },
    AppView,
    PlatformUI: { pullToRefresh: () => {}, toast: () => {} },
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

  // What the shell's own open path establishes before Feedback._open runs.
  sandbox.App.currentApp = appData ? 'example-app' : null;
  sandbox.App.currentTab = appData ? 'app' : 'home';
  sandbox.App.user = { id: 7 };

  const el = (id) => sandbox.document.getElementById(id);
  el('feedback-text-error').classList.add('hidden');
  el('feedback-modal').classList.add('hidden');

  return {
    sandbox,
    el,
    fetchCalls,
    open(opts = {}) { sandbox.Feedback._open(opts); },
    filed: () => fetchCalls.filter((c) => c.url === '/api/feedback'),
    hintShown: () => !el('feedback-target-hint').classList.contains('hidden'),
    checked: (which) => el(`feedback-target-${which}`).getAttribute('aria-checked'),
    async submit() {
      el('feedback-submit').fire('click');
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    },
    type(text) {
      el('feedback-text').value = text;
      el('feedback-text').fire('input');
    },
  };
}

const OPEN_APP = { name: 'Example App', repo_url: 'https://github.com/acme/example-app' };

test('with two destinations, the dialog opens on the open app', () => {
  const h = makeHarness({ appData: OPEN_APP });
  h.open();

  assert.equal(h.checked('app'), 'true', 'the open app is preselected (#5992)');
  assert.equal(h.checked('platform'), 'false', 'Homeroom is not');
  assert.equal(h.el('feedback-target-app').disabled, false, 'both options are tappable');
  assert.equal(h.el('feedback-target-platform').disabled, false);
  assert.equal(h.el('feedback-submit').disabled, false, 'Post request is live at once');
  assert.equal(h.el('feedback-target').getAttribute('aria-invalid'), null, 'nothing is red');
  assert.equal(h.el('feedback-target-hint').getAttribute('role'), null, 'nor announced');
  assert.equal(h.hintShown(), false, 'no line under the row');
  assert.equal(h.el('feedback-target-hint').textContent, '');
  assert.equal(h.el('feedback-target').getAttribute('aria-describedby'), null);
});

test('tapping Homeroom moves the destination to the platform', () => {
  const h = makeHarness({ appData: OPEN_APP });
  h.open();
  h.el('feedback-target-platform').fire('click');

  assert.equal(h.checked('platform'), 'true');
  assert.equal(h.checked('app'), 'false');
  assert.equal(h.el('feedback-target').getAttribute('aria-invalid'), null);
  assert.equal(h.hintShown(), false);
  assert.equal(h.el('feedback-submit').disabled, false, 'Submit is live');
});

test('a submit with the default destination files to the open app', async () => {
  const h = makeHarness({ appData: OPEN_APP });
  h.open();
  h.type('Dragging a card scrolls the board back to the top.');

  await h.submit();

  const [call] = h.filed();
  assert.ok(call, 'it was sent');
  const body = JSON.parse(call.opts.body);
  assert.equal(body.target, 'app', 'no extra tap was needed (#5992)');
  assert.equal(body.appSlug, 'example-app');
});

test('tapping Homeroom then submitting files to the platform', async () => {
  const h = makeHarness({ appData: OPEN_APP });
  h.open();
  h.type('Dragging a card scrolls the board back to the top.');
  h.el('feedback-target-platform').fire('click');

  await h.submit();

  const [call] = h.filed();
  assert.ok(call, 'it was sent');
  const body = JSON.parse(call.opts.body);
  assert.equal(body.target, 'platform');
  assert.equal(body.appSlug, undefined);
});

test('an empty description is refused alone, and the destination row stays calm', async () => {
  const h = makeHarness({ appData: OPEN_APP });
  h.open();

  await h.submit();

  assert.equal(h.filed().length, 0, 'nothing was sent');
  assert.equal(h.el('feedback-text-error').classes.has('hidden'), false, 'the description error shows');
  assert.equal(h.el('feedback-target').getAttribute('aria-invalid'), null, 'the row has a destination');
  assert.equal(h.hintShown(), false, 'and nothing is asked of it');
});

// #21: asking for a change from inside an app (Improve.giveFeedback, the
// Workshop "+" menu's row) passes `target: 'app'`. That press was the
// choice, and #5992 makes the open app the default anyway, so `fromDev`
// alone now opens on the app too.
test('#21: opened from inside an app, "This app" is chosen and Submit is live', () => {
  const h = makeHarness({ appData: OPEN_APP });
  h.open({ fromDev: true, target: 'app' });

  assert.equal(h.checked('app'), 'true', 'the app the change is for');
  assert.equal(h.checked('platform'), 'false');
  assert.equal(h.hintShown(), false, 'nothing left to ask');
  assert.equal(h.el('feedback-submit').disabled, false);

  const asked = makeHarness({ appData: OPEN_APP });
  asked.open({ fromDev: true });
  assert.equal(asked.checked('app'), 'true', 'fromDev alone opens on the app now (#5992)');
  assert.equal(asked.checked('platform'), 'false');
  assert.equal(asked.el('feedback-submit').disabled, false);
});

test('#21: target app is ignored where "This app" cannot be chosen', () => {
  const selfHosted = makeHarness({ appData: { ...OPEN_APP, self_hosted: true } });
  selfHosted.open({ fromDev: true, target: 'app' });
  assert.equal(selfHosted.checked('platform'), 'true', 'the self-hosted app files to the platform');
  assert.equal(selfHosted.checked('app'), 'false');

  const noRepo = makeHarness({ appData: { name: 'Example App', repo_url: '' } });
  noRepo.open({ fromDev: true, target: 'app' });
  assert.equal(noRepo.checked('platform'), 'true', 'and so does an app with no repository yet');
});

test('with ONE destination it stays selected and Submit is live on open', () => {
  // No app open: "This app" is grayed out, so there is nothing to
  // disambiguate and an extra tap would buy nobody anything.
  const h = makeHarness({ appData: null });
  h.open();

  assert.equal(h.el('feedback-target-app').disabled, true, '"This app" is not selectable');
  assert.equal(h.checked('platform'), 'true', 'the only destination is chosen');
  assert.equal(h.hintShown(), false, 'and nothing asks for a choice that does not exist');
  assert.equal(h.el('feedback-submit').disabled, false, 'Submit is live immediately');
});

test('a self-hosted app is the one-destination case too', () => {
  const h = makeHarness({
    appData: { ...OPEN_APP, self_hosted: true },
  });
  h.open();

  assert.equal(h.el('feedback-target-app').disabled, true);
  assert.equal(h.checked('platform'), 'true');
  assert.equal(h.hintShown(), false);
  assert.equal(h.el('feedback-submit').disabled, false);
});

test('an app with no repo yet keeps its name on the grayed option', () => {
  const h = makeHarness({ appData: { name: 'Example App', repo_url: '' } });
  h.open();

  // The option leads with the app's name, "This app" under it (UI overhaul).
  assert.equal(h.el('feedback-target-app-name').textContent, 'Example App');
  assert.equal(h.el('feedback-target-app-sub').classList.contains('hidden'), false);
  assert.equal(h.el('feedback-target-app').disabled, true);
  assert.equal(h.checked('platform'), 'true');
});

test('a rescued draft hands back the destination its author chose', () => {
  // The stored target is the person's own earlier pick, not a default —
  // re-asking would quietly lose a decision they already made.
  const h = makeHarness({
    appData: OPEN_APP,
    sessionDraft: {
      description: 'The board scrolls back to the top when I drag a card.',
      title: '', titleDirty: false, target: 'platform', savedAt: Date.now(),
    },
  });
  h.open();

  assert.equal(h.checked('platform'), 'true', 'their choice came back with their words');
  assert.equal(h.hintShown(), false);
  assert.equal(h.el('feedback-submit').disabled, false);
});

test('reopening after choosing Homeroom opens on the app again', () => {
  const h = makeHarness({ appData: OPEN_APP });
  h.open();
  h.el('feedback-target-platform').fire('click');
  assert.equal(h.checked('platform'), 'true');

  h.sandbox.Feedback._reset();
  h.open();

  assert.equal(h.checked('app'), 'true', 'the open app is the default again (#5992)');
  assert.equal(h.checked('platform'), 'false', 'an earlier tap is not a remembered choice');
  assert.equal(h.hintShown(), false);
  assert.equal(h.el('feedback-submit').disabled, false);
});

test('a two-destination open does not leak into the next, no-app open', () => {
  // Both destinations picked their own option; the one-destination case
  // that follows still falls back to Homeroom, selected and live.
  const h = makeHarness({ appData: OPEN_APP });
  h.open();
  assert.equal(h.checked('app'), 'true');

  h.sandbox.Feedback._reset();
  h.sandbox.AppView.appData = null;
  h.sandbox.App.currentApp = null;
  h.sandbox.App.currentTab = 'home';
  h.open();

  assert.equal(h.el('feedback-target-app').disabled, true, '"This app" is not selectable');
  assert.equal(h.checked('platform'), 'true', 'the single destination is chosen');
  assert.equal(h.el('feedback-submit').disabled, false, 'Submit is live for the single option');
  assert.equal(h.hintShown(), false);
});

// ── #6485: the destination is the app the person picked ───────────────
//
// A note about one app was filed under the platform: a comment pinned on a
// change preview (or any app whose tab is not mounted) was handed to the
// form, which only kept 'app' when an app tab was open, and filed on
// whatever app was mounted at submit. The pick is captured when it is made
// and travels with the words, drafts and refusals alike.

test('a handed-over app is the destination with no app tab open', async () => {
  const h = makeHarness({ appData: null });
  h.sandbox.App.currentApp = null;
  h.sandbox.App.currentTab = 'home';
  h.open({ target: 'app', appSlug: 'inbox', appName: 'Inbox' });

  assert.equal(h.checked('app'), 'true', 'the app the comment was pinned on');
  assert.equal(h.checked('platform'), 'false');
  assert.equal(h.el('feedback-target-app').disabled, false, 'and it is a real choice');
  assert.equal(h.el('feedback-target-app-name').textContent, 'Inbox',
    'named by the app, over "This app"');
  assert.equal(h.el('feedback-target-app-sub').classList.contains('hidden'), false);
  assert.equal(h.hintShown(), false);

  h.type('The unread count does not clear after I open a message.');
  await h.submit();

  const [call] = h.filed();
  assert.ok(call, 'it was sent');
  const body = JSON.parse(call.opts.body);
  assert.equal(body.target, 'app');
  assert.equal(body.appSlug, 'inbox', 'filed on the app the person picked');
  assert.equal(h.el('feedback-status').textContent, 'Posted to Inbox.',
    'the confirmation names the app it was filed on');
  assert.equal(h.el('feedback-sent-title').textContent, 'Thanks! Posted to Inbox');
});

test('the picked app is kept when another app mounts before submit', async () => {
  const h = makeHarness({ appData: OPEN_APP });
  h.open();
  assert.equal(h.checked('app'), 'true');
  h.type('Dragging a card scrolls the board back to the top.');

  // The person moves on while the form is still open: a different app is
  // now the mounted one. The request still goes where they picked.
  h.sandbox.App.currentApp = 'another-app';
  h.sandbox.AppView.appData = { name: 'Another App', repo_url: 'https://github.com/acme/another' };

  await h.submit();

  const body = JSON.parse(h.filed()[0].opts.body);
  assert.equal(body.appSlug, 'example-app', 'the app that was open when the form opened');
  assert.equal(h.el('feedback-status').textContent, 'Posted to Example App.');
});

test('a rescued draft comes back on the app it was written for', async () => {
  const h = makeHarness({
    appData: null,
    sessionDraft: {
      description: 'The unread count does not clear after I open a message.',
      title: '', titleDirty: false, target: 'app', appSlug: 'inbox', appName: 'Inbox',
      savedAt: Date.now(),
    },
  });
  h.sandbox.App.currentTab = 'home';
  h.open();

  assert.equal(h.checked('app'), 'true', 'the app came back with the words');
  assert.equal(h.el('feedback-target-app-name').textContent, 'Inbox');

  await h.submit();
  assert.equal(JSON.parse(h.filed()[0].opts.body).appSlug, 'inbox');
});

test('a refused request comes back on the app it was filed on', async () => {
  const h = makeHarness({ appData: null });
  h.sandbox.App.currentTab = 'home';
  h.el('feedback-modal').classList.remove('hidden');
  h.sandbox.FeedbackQueue = {
    count: async () => 1,
    takeFailed: async () => ({
      payload: { description: 'The unread count does not clear.', target: 'app', appSlug: 'inbox' },
      lastError: 'This app has no repository yet.',
    }),
    putBack: async () => {},
  };
  h.open();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.equal(h.checked('app'), 'true', 'the refused request keeps its app');
  assert.equal(h.el('feedback-target-app-name').textContent, 'inbox',
    'its address names it where the screen does not know its name');

  await h.submit();
  assert.equal(JSON.parse(h.filed()[0].opts.body).appSlug, 'inbox');
});

test('the form hands its picked app to comment mode', () => {
  const h = makeHarness({ appData: OPEN_APP });
  h.open();

  const draft = h.sandbox.Feedback._takeDraft();
  assert.equal(draft.target, 'app');
  assert.equal(draft.appSlug, 'example-app');
  assert.equal(draft.appName, 'Example App');
});

test('a handed-over app that is not mounted hides "Include app state"', () => {
  const mounted = makeHarness({ appData: OPEN_APP });
  mounted.sandbox.AppView.issueStateAvailable = () => true;
  mounted.open();
  assert.equal(mounted.el('feedback-state-row').classList.contains('hidden'), false,
    'the mounted app can offer its own state');

  const other = makeHarness({ appData: OPEN_APP });
  other.sandbox.AppView.issueStateAvailable = () => true;
  other.open({ target: 'app', appSlug: 'inbox', appName: 'Inbox' });
  assert.equal(other.checked('app'), 'true', 'the handed-over app is the destination');
  assert.equal(other.el('feedback-state-row').classList.contains('hidden'), true,
    'but its state is not the mounted app\'s to collect');
});

// ── QA 2026-09-24: what the dialog calls itself, and what a failure says ──

test('the dialog is headed Suggest an improvement from every way in', () => {
  // QA 2026-09-24 renamed it per way in ("Suggest an improvement" from the hub's
  // ⋯, "Send feedback" otherwise). Since the UI overhaul it is "Ask for a
  // change" everywhere, so the heading is the markup's own and the
  // controller no longer writes it.
  const tsx = fs.readFileSync(path.join(__dirname, '..', 'frontend/src/features/dialogs/feedback.tsx'), 'utf8');
  // 1 Dec 2026: the heading shares its row with the close button (what
  // Cancel was), and the line under it says who sees a request and what
  // happens to it.
  assert.match(tsx, /<div className="feedback-head flex items-start gap-2">\s*<h2 className="min-w-0 flex-1 text-lg font-bold">\s*\{t\('dialogs:feedback\.heading'\)\}\s*<\/h2>\s*<button\s+id="feedback-cancel"[\s\S]{0,700}?<\/button>\s*<\/div>\s*<p[^>]*>\s*\{t\('dialogs:feedback\.intro'\)\}\s*<\/p>/);
  assert.match(tsx, /id="feedback-cancel"\s+type="button"\s+aria-label=\{t\('core:common\.close'\)\}/, 'the close button says what it does');
  assert.equal(message('dialogs:feedback.heading'), 'Suggest an improvement');
  assert.equal(message('dialogs:feedback.intro'), 'Members can see it, and Homeroom bot will try to build it.');
  assert.doesNotMatch(CONTROLLER_TEXT, /heading\.textContent|'Send feedback'/);
  const h = makeHarness({ appData: OPEN_APP });
  assert.doesNotThrow(() => h.sandbox.Feedback._open({ fromDev: true, intent: 'issue' }),
    'the hub ⋯ still passes intent, which changes nothing');
});

function failingSubmit(status, error) {
  const h = makeHarness({ appData: OPEN_APP });
  const warns = [];
  h.sandbox.console.warn = (...args) => warns.push(args.join(' '));
  const inner = h.sandbox.fetch;
  h.sandbox.fetch = async (url, opts = {}) => {
    if (url !== '/api/feedback') return inner(url, opts);
    h.fetchCalls.push({ url, opts });
    return { ok: false, status, json: async () => ({ error }) };
  };
  h.open();
  h.el('feedback-target-platform').fire('click');
  h.type('The Workshop list does not remember my scroll position.');
  return { h, warns };
}

test('a server-side refusal reads as plain words; the reason goes to the console', async () => {
  const { h, warns } = failingSubmit(503, 'GitHub token not configured');
  await h.submit();
  assert.equal(h.filed().length, 1, 'the submit did go out');
  const status = h.el('feedback-status');
  assert.equal(status.textContent, "Couldn't file this right now. Please try again later.");
  assert.doesNotMatch(status.textContent, /GitHub token/, 'no server configuration on screen');
  assert.ok(warns.some((w) => /GitHub token not configured/.test(w)), 'the technical reason is kept for whoever debugs it');
});

test('a refusal about what was sent keeps the server\'s own words', async () => {
  const { h } = failingSubmit(409, 'This app has no repository yet. Try platform feedback instead');
  await h.submit();
  assert.equal(h.el('feedback-status').textContent, 'This app has no repository yet. Try platform feedback instead');
});

test('the title hint fits a phone-width field, and the resting heading is sentence case', () => {
  // "Title, generated as you type; edit as you like" was 312px of text in a
  // 300px field at 390px wide, so it read "... edit as you lik". The hint
  // only has to say the title is written for you; that it can be changed is
  // what a text field already says.
  const tsx = fs.readFileSync(path.join(__dirname, '..', 'frontend/src/features/dialogs/feedback.tsx'), 'utf8');
  const hintId = /id="feedback-title"[\s\S]{0,120}?placeholder=\{t\('([^']*)'\)\}/.exec(tsx);
  assert.ok(hintId, 'the title field carries a hint');
  const hint = [hintId[0], message(hintId[1])];
  assert.equal(hint[1], 'Suggested as you type');
  assert.ok(hint[1].length <= 24, 'short enough for the narrowest supported phone');
  assert.match(tsx, /<h2 className="min-w-0 flex-1 text-lg font-bold">\s*\{t\('dialogs:feedback\.heading'\)\}\s*<\/h2>/);
  assert.equal(message('dialogs:feedback.heading'), 'Suggest an improvement', 'the heading is sentence case');
});

// ── 1 Dec 2026: one chip, and the two choices in its popover ─────────
//
// The destination was a question ("Where should this go?") over two tiles,
// the first thing in the form. It is one chip in the bottom row, "To Example
// App", and the two radio buttons are the rows of its popover. Everything
// above about WHICH destination is chosen is unchanged; these are about the
// chip that shows it.

const TO = (name) => `<span class="font-normal text-zinc-500 dark:text-zinc-400">To</span> ${name}`;
const press = (node) => node.fire('click', { stopPropagation() {}, target: node });

test('the chip names where the request goes, and its popover is shut until it is pressed', () => {
  const h = makeHarness({ appData: OPEN_APP });
  h.open();
  const chip = h.el('feedback-target-chip');
  const menu = h.el('feedback-target');
  assert.equal(h.el('feedback-target-chip-label').innerHTML, TO('Example App'), 'one message, "To" in grey');
  assert.equal(message('dialogs:feedback.target.to'), '<0>To</0> {{name}}');
  assert.equal(chip.classList.contains('hidden'), false);
  assert.ok(h.el('feedback-target-plain').classList.contains('hidden'), 'the plain words are for the one-destination case');
  assert.ok(menu.classList.contains('hidden'), 'shut on open');
  assert.equal(chip.getAttribute('aria-expanded'), 'false');

  press(chip);
  assert.equal(menu.classList.contains('hidden'), false);
  assert.equal(chip.getAttribute('aria-expanded'), 'true');
  assert.equal(menu.getAttribute('data-owns-escape'), '', 'Escape closes the popover, not the sheet (#6734\'s rule)');
  assert.equal(h.el('feedback-target-app').focused, 1, 'focus lands on the chosen row');

  press(chip);
  assert.ok(menu.classList.contains('hidden'), 'a second press shuts it');
  assert.equal(menu.getAttribute('data-owns-escape'), null);
});

test('choosing in the popover renames the chip, shuts the popover and hands focus back', () => {
  const h = makeHarness({ appData: OPEN_APP });
  h.open();
  const chip = h.el('feedback-target-chip');
  press(chip);
  h.el('feedback-target-platform').fire('click');
  assert.equal(h.checked('platform'), 'true');
  assert.equal(h.el('feedback-target-chip-label').innerHTML, TO('Homeroom'));
  assert.ok(h.el('feedback-target').classList.contains('hidden'));
  assert.equal(chip.getAttribute('aria-expanded'), 'false');
  assert.equal(chip.focused, 1);
  // And back again.
  press(chip);
  assert.equal(h.el('feedback-target-platform').focused, 1, 'now Homeroom is the chosen row');
  h.el('feedback-target-app').fire('click');
  assert.equal(h.el('feedback-target-chip-label').innerHTML, TO('Example App'));
});

test('an app with no name is "To this app" on the chip', () => {
  const h = makeHarness({ appData: { repo_url: 'https://github.com/acme/example-app' } });
  h.open();
  assert.equal(h.checked('app'), 'true');
  assert.equal(h.el('feedback-target-chip-label').innerHTML, '<span class="font-normal text-zinc-500 dark:text-zinc-400">To</span> this app');
});

test('with ONE destination there is no chip to press: the same words, as plain text', () => {
  for (const appData of [null, { name: 'Homeroom', repo_url: 'https://github.com/acme/homeroom', self_hosted: true }]) {
    const h = makeHarness({ appData });
    h.open();
    assert.ok(h.el('feedback-target-chip').classList.contains('hidden'), 'a tap that cannot change anything is just a tax (#2707)');
    assert.equal(h.el('feedback-target-plain').classList.contains('hidden'), false);
    assert.equal(h.el('feedback-target-plain').innerHTML, TO('Homeroom'));
    assert.ok(h.el('feedback-target').classList.contains('hidden'));
  }
  // The next open, with an app, has its chip back.
  const h = makeHarness({ appData: null });
  h.open();
  h.sandbox.AppView.appData = OPEN_APP;
  h.sandbox.App.currentApp = 'example-app';
  h.sandbox.App.currentTab = 'app';
  h.open();
  assert.equal(h.el('feedback-target-chip').classList.contains('hidden'), false);
  assert.ok(h.el('feedback-target-plain').classList.contains('hidden'));
  assert.equal(h.el('feedback-target-plain').innerHTML, '');
});

test('the popover does not outlive the dialog, and the paperclip\'s shuts it', () => {
  const h = makeHarness({ appData: OPEN_APP });
  h.open();
  press(h.el('feedback-target-chip'));
  h.sandbox.Feedback._reset();
  assert.ok(h.el('feedback-target').classList.contains('hidden'), 'closed with the dialog');
  h.open();
  press(h.el('feedback-target-chip'));
  press(h.el('feedback-attach-btn'));
  assert.ok(h.el('feedback-target').classList.contains('hidden'), 'one popover at a time');
});

test('the chip and its popover are in the bottom row, and both popovers open upward', () => {
  const tsx = fs.readFileSync(path.join(__dirname, '..', 'frontend/src/features/dialogs/feedback.tsx'), 'utf8');
  const row = tsx.slice(tsx.indexOf('<div className="feedback-actions flex items-center gap-2 mt-4">'));
  const order = ['id="feedback-target-chip"', 'id="feedback-target-plain"', 'id="feedback-target"', 'id="feedback-target-app"',
    'id="feedback-target-platform"', 'id="feedback-screenshot-btn"', 'id="feedback-attach-btn"', 'id="feedback-attach-menu"',
    'id="feedback-submit"'].map((id) => row.indexOf(id));
  assert.ok(order.every((at) => at > 0), 'all in the one row');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'where it goes, the two ways to attach, then Post');
  assert.match(row, /<div id="feedback-target" role="radiogroup" aria-label=\{t\('dialogs:feedback\.target\.label'\)\} className="feedback-attach-pop feedback-pop-up hidden">/);
  assert.match(row, /<div id="feedback-attach-menu" role="menu" aria-label=\{t\('dialogs:feedback\.attach\.menu'\)\} className="feedback-attach-pop feedback-pop-up hidden">/);
  // Under the row there is only the card's edge, which cut the paperclip's
  // menu off on a computer.
  const css = fs.readFileSync(path.join(ROOT, 'public', 'css', 'app.css'), 'utf8');
  assert.match(css, /\.feedback-attach-pop\.feedback-pop-up \{ top: auto; bottom: calc\(100% \+ 6px\); \}/);
  assert.match(css, /#feedback-attach-menu\.feedback-pop-up \{ inset-inline-start: auto; inset-inline-end: 0; \}/,
    'and the paperclip\'s hangs from its end edge, so a long destination name cannot push it off a phone');
  assert.equal(message('dialogs:feedback.submit.post'), 'Post');
});

