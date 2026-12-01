const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { englishPlatformI18n, message } = require('./lib/platform-i18n');
const source = fs.readFileSync(path.join(__dirname, '../frontend/src/features/dialogs/feedback-controller.js'), 'utf8')
  .replace(/^import .*$/gm, '').replace(/^export /gm, '') + '\nglobalThis.Feedback = Feedback;';
const moment = { userId: 7, appSlug: 'filed-app', issueNumber: 41, canFix: true };
const settle = async () => { await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r)); };

function element(id) {
  const listeners = {}, classes = new Set(), children = new Map();
  return {
    id, dataset: {}, style: {}, value: '', textContent: '', className: '', disabled: false, checked: false,
    focused: false, innerHTML: '', placeholder: '',
    classList: { add: x => classes.add(x), remove: x => classes.delete(x), contains: x => classes.has(x), toggle(x, on) { if (on) classes.add(x); else classes.delete(x); } },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    fire(type) { for (const fn of listeners[type] || []) fn({ target: this, currentTarget: this }); },
    click() { this.fire('click'); }, focus() { this.focused = true; },
    setAttribute() {}, removeAttribute() {}, hasAttribute() { return false; },
    querySelector(sel) { if (!children.has(sel)) children.set(sel, element(sel)); return children.get(sel); },
    querySelectorAll() { return []; },
  };
}
function harness({ response = { firstFeedback: moment }, ok = true, patchResult, botDoor = { typicalMinutes: 8 } } = {}) {
  const els = new Map(), timers = new Map(), intervals = new Map(), calls = [], fixes = [], nav = [], toasts = [], closes = [];
  let id = 0, queueHooks, failedReads = 0, clock = 0;
  const el = id => { if (!els.has(id)) els.set(id, element(id)); return els.get(id); };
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
    console, URLSearchParams, location: { search: '', hash: '', pathname: '/' },
    performance: { now: () => clock },
    document: { getElementById: el, querySelector: () => null, querySelectorAll: () => [], createElement: element, addEventListener() {}, body: { appendChild() {} } },
    localStorage: { getItem() { return null; }, setItem() {} }, sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    setTimeout(fn, ms) { timers.set(++id, { fn, ms }); return id; }, clearTimeout: id => timers.delete(id),
    setInterval(fn, ms) { intervals.set(++id, { fn, ms }); return id; }, clearInterval: id => intervals.delete(id),
    addEventListener() {}, publishVisibility() {},
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (options?.method === 'PATCH') {
        const result = typeof patchResult === 'function' ? await patchResult(JSON.parse(options.body)) : patchResult;
        return { ok: result.status === 200, status: result.status, json: async () => result.body };
      }
      return { ok, json: async () => typeof response === 'function' ? response() : response };
    },
    App: { user: { id: 7 }, currentApp: 'other-app', currentTab: 'app', async navigateToApp(...args) {
      nav.push(args); this.currentApp = args[0]; sandbox.AppView.appData = { slug: args[0] };
    } },
    // Build it asks Homeroom bot where it builds requests for this viewer
    // (AppView._botDoor); `botDoor: null` is a project where it does not.
    AppView: { appData: { slug: 'other-app', name: 'Other App', repo_url: 'https://github.com/owner/other' }, issueStateAvailable: () => false, _botDoor: () => botDoor, async askBotToBuild(n) { fixes.push(n); } },
    PlatformUI: { toast: message => toasts.push(message) },
    FeedbackQueue: {
      init(opts) { queueHooks = opts; }, count: async () => 0,
      takeFailed: async () => { failedReads++; return null; }, enqueue: async () => {},
    },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  sandbox.init();
  el('feedback-modal').classList.add('hidden');
  sandbox.UsernodeReact = { dialogs: { feedback: {
    open(opts) { el('feedback-modal').classList.remove('hidden'); sandbox.Feedback._open(opts); },
  } } };
  el('feedback-cancel').addEventListener('click', () => {
    // Where the page stood when the dialog closed — see #3683 below.
    closes.push({ hash: sandbox.location.hash, navigations: nav.length });
    el('feedback-modal').classList.add('hidden'); sandbox.Feedback._reset();
  });
  sandbox.App.openFeedbackModal();
  return {
    sandbox, el, timers, calls, fixes, nav, toasts, closes,
    failedReads: () => failedReads,
    advance(ms) { clock += ms; },
    // #5992: this harness opens with an app on screen, so the app is the
    // default destination; every test below is about what happens AFTER a
    // submit, so this picks the platform the way a person might.
    async submit() {
      el('feedback-text').value = 'The board jumps.';
      el('feedback-target-platform').click();
      el('feedback-submit').click();
      await settle();
    },
    async fireTimers(ms) { for (const [key, timer] of [...timers]) if (timer.ms === ms) { timers.delete(key); timer.fn(); } await settle(); },
    async fireIntervals(ms) { for (const timer of intervals.values()) if (timer.ms === ms) timer.fn(); await settle(); },
    flush(result = moment) { queueHooks.onFlushed({ sent: 1, filed: [{ target: 'platform', firstFeedback: result }] }); },
    // Whether the confirmation is up and worded for a first request (it was
    // a section of its own, #feedback-first-success, until 1 Dec 2026).
    shown: () => !el('feedback-sent').classList.contains('hidden')
      && el('feedback-sent-title').textContent === 'Your first request is in!',
  };
}

// ── One confirmation (1 Dec 2026) ────────────────────────────────────────
//
// A posted request used to be answered by one of three screens: the plain
// confirmation (#3186), a version of it for a request Homeroom bot builds
// (B8: "Your idea is underway!", Open chat, Work on it with Homeroom bot,
// Build it now), and the first request's own section (#1583), six actions
// long. Each asked for a choice at the moment the person had just finished
// one. It is ONE screen now: a heading that says where it went ("Your first
// request is in!" the first time), one line saying what happens next, Done,
// View this request and a small Edit request.
const FIRST_TITLE = 'Your first request is in!';
const BOARD_LINE = 'Your idea is on the board now.';
const botLine = (n) => `Homeroom bot is building it now, usually about ${n} minutes. You'll get a message when it's ready to try.`;
const BOT = { botWillBuild: true, typicalMinutes: 6, canFix: true, appSlug: 'filed-app', issueNumber: 41 };
const GONE = ['feedback-first-success', 'feedback-first-fix', 'feedback-first-board', 'feedback-first-mine', 'feedback-first-work',
  'feedback-first-done', 'feedback-first-edit', 'feedback-sent-work', 'feedback-sent-chat', 'feedback-sent-mine', 'feedback-sent-fix',
  'feedback-sent-first', 'feedback-sent-first-line', 'feedback-form-mine'];
const TSX = fs.readFileSync(path.join(__dirname, '../frontend/src/features/dialogs/feedback.tsx'), 'utf8');

test('a first request stays open on the confirmation, says so, and preserves bounty outcomes', async () => {
  const h = harness({ response: { firstFeedback: moment, bounty: { placed: true, remaining: 4 } } });
  await h.submit();
  assert.ok(h.shown());
  assert.ok(h.el('feedback-sent').focused, 'focus leaves the composer, so the keyboard comes down once');
  assert.ok(h.el('feedback-form').classList.contains('hidden'));
  for (const id of ['feedback-text', 'feedback-title']) {
    assert.equal(h.el(id).readOnly, true);
    assert.equal(h.el(id).disabled, false);
  }
  assert.equal(h.el('feedback-sent-title').textContent, FIRST_TITLE);
  // #5757: this submits to Homeroom, so the line names Homeroom rather than
  // the app that happened to be open; then what happens next.
  assert.equal(h.el('feedback-sent-line').textContent, `You just helped shape Homeroom. ${BOARD_LINE}`);
  assert.match(h.el('feedback-sent-notice').textContent, /Pledged 1 kudos.*4 left/);
  assert.equal([...h.timers.values()].filter(t => t.ms === 1500).length, 0);
  h.el('feedback-submit').click(); await settle();
  assert.equal(h.calls.filter(c => c.url === '/api/feedback').length, 1);
});
test('the three old confirmations\' extra ways on are gone, from the markup, the controller and the catalog', () => {
  for (const id of GONE) {
    assert.ok(!TSX.includes(`id="${id}"`), `#${id} is not rendered`);
    assert.ok(!source.includes(`'${id}'`), `and the controller does not look #${id} up`);
  }
  assert.doesNotMatch(source, /openThreadAbout|askBotToBuild|openBotRequest|#app\/\$\{[^}]+\}\/board/,
    'no thread with the bot, no build and no board is started from here');
  const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '../frontend/locales/en/dialogs.json'), 'utf8'));
  for (const key of ['feedback.first.title', 'feedback.first.fix', 'feedback.first.board', 'feedback.first.mine', 'feedback.sent.botTitle',
    'feedback.sent.chat', 'feedback.sent.workWithBot', 'feedback.sent.mine', 'feedback.sent.fix', 'feedback.sent.firstBot', 'feedback.form.mine']) {
    assert.ok(!(key in catalog), `${key} left the catalog with what it named`);
  }
});
// #3186: the ordinary confirmation used to close itself after 1.5 s, which
// read as the report vanishing.
test('an ordinary posted request stays on the confirmation until Done', async () => {
  const h = harness({ response: { bounty: { placed: true, remaining: 4 } } }); await h.submit();
  assert.equal(h.shown(), false, 'not a first request');
  const sent = h.el('feedback-sent');
  assert.equal(sent.classList.contains('hidden'), false);
  assert.ok(sent.focused, 'focus leaves the composer, so the keyboard comes down once');
  assert.ok(h.el('feedback-form').classList.contains('hidden'));
  // The heading names where it went; the notice carries only what else
  // happened, here the bounty. #3971: "Thanks!" leads it again, as it did
  // before the UI overhaul (#3400) took it out.
  assert.equal(h.el('feedback-sent-title').textContent, 'Thanks! Posted to Homeroom');
  assert.equal(h.el('feedback-sent-line').textContent, BOARD_LINE);
  assert.match(h.el('feedback-sent-notice').textContent, /^Pledged 1 kudos.*4 left/);
  assert.equal(h.el('feedback-sent-notice').classList.contains('hidden'), false);
  for (const id of ['feedback-text', 'feedback-title']) assert.equal(h.el(id).readOnly, true);
  await h.fireTimers(1500);
  assert.equal(h.el('feedback-modal').classList.contains('hidden'), false, 'no auto-close');
  h.el('feedback-sent-done').click();
  assert.ok(h.el('feedback-modal').classList.contains('hidden'));
  // The next open is the form again, not the last confirmation.
  h.sandbox.App.openFeedbackModal();
  assert.ok(sent.classList.contains('hidden'));
  assert.equal(h.el('feedback-form').classList.contains('hidden'), false);
});
test('?shot=feedback-sent poses the sent confirmation without filing anything', async () => {
  const h = harness({ response: {} });
  h.sandbox.App._simulateFeedbackSent();
  assert.equal(h.el('feedback-sent').classList.contains('hidden'), false);
  assert.equal(h.el('feedback-sent-title').textContent, 'Thanks! Posted to Homeroom');
  assert.equal(h.el('feedback-sent-notice').textContent, '');
  assert.ok(h.el('feedback-sent-notice').classList.contains('hidden'), 'nothing else happened, so the notice says nothing');
  assert.equal(h.el('feedback-text').readOnly, true);
  assert.equal(h.el('feedback-submit').disabled, true);
  assert.equal(h.calls.filter((c) => c.url === '/api/feedback').length, 0);
  const app = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8');
  assert.match(app, /shot !== 'feedback-sent' && shot !== 'feedback-bot'\) return;/, 'the shot names are accepted');
  assert.match(app, /App\._simulateFeedbackSent\?\.\(\);/);
  // The other two poses are the same section, so each waits on it.
  for (const hook of ['_simulateFirstFeedback', '_simulateFeedbackBot']) {
    assert.match(app, new RegExp(`getElementById\\('feedback-sent'\\);\\s*if \\([a-z]+ && ![a-z]+\\.classList\\.contains\\('hidden'\\)\\) return;\\s*App\\.${hook}\\?\\.\\(\\);`));
  }
});
// #5687: the sheet's one job is to confirm the request was posted, so Done
// is the filled primary button and comes first. #6897: the request's own page
// is the one neutral button under it. Edit request is the quiet link under
// them, hidden until the controller offers it.
test('#5687: Done leads the confirmation as its filled primary button; the request, then Edit request, follow', () => {
  const start = TSX.indexOf('<section id="feedback-sent"');
  const sheet = TSX.slice(start, TSX.indexOf('</section>', start));
  const at = (id) => sheet.indexOf(`id="${id}"`);
  const order = ['feedback-sent-done', 'feedback-sent-request', 'feedback-sent-edit'].map(at);
  assert.ok(order.every((pos) => pos > 0), 'every action is there');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'Done, then View this request, then Edit request');
  assert.equal((sheet.match(/<Button\b|<button\b/g) || []).length, 3, 'and those three are all of them');
  assert.match(sheet, /<Button id="feedback-sent-done" className="min-h-\[44px\]">/, 'the filled, default variant');
  assert.match(sheet, /<Button id="feedback-sent-request" variant="neutral" ink="neutral" className="hidden min-h-\[44px\]">\{t\('dialogs:feedback\.sent\.request'\)\}<\/Button>/,
    'the request is a secondary button, hidden until the post says where it went');
  assert.match(sheet, /<Button id="feedback-sent-edit" type="button" variant="unstyled" size="inline" ink="none" className="hidden min-h-\[44px\] self-center px-2 text-zinc-500 underline underline-offset-2 dark:text-zinc-400">\{t\('dialogs:feedback\.edit\.button'\)\}<\/Button>/,
    'Edit request is a quiet link with a 44px target, hidden until the controller offers it');
  assert.equal(message('dialogs:feedback.sent.request'), 'View this request');
  assert.equal(message('dialogs:feedback.edit.button'), 'Edit request');
});
// #6897: the confirmation names where the request went, so one button opens
// the request's own page, where its status, votes and replies are.
// #3683: closing spends the dialog's back-button record with a history.back()
// that the browser queues, so it lands after an address written later in the
// same click and undoes it. The way on writes its address FIRST, and the
// close then finds the page already moved and leaves the record alone
// (lib/back-stack.ts).
test('#6897: View this request opens the posted request\'s page, and moves the address before the dialog closes', async () => {
  const filed = { appSlug: 'usernode-2d5619', issueNumber: 6071 };
  const h = harness({ response: { filed } }); await h.submit();
  const open = h.el('feedback-sent-request');
  assert.equal(open.classList.contains('hidden'), false, 'the post said where it went');
  open.click(); await settle();
  assert.deepEqual(h.nav, [['usernode-2d5619', 'dev', 6071, 'issues']]);
  assert.deepEqual(h.closes, [{ hash: '', navigations: 1 }], 'the dialog closes once the navigation started');
  assert.ok(h.el('feedback-modal').classList.contains('hidden'));
  assert.deepEqual(h.fixes, [], 'it does not ask the bot to build anything');
  // Where Homeroom bot builds it, the same button.
  const bot = harness({ response: { filed, homeroomBot: { botWillBuild: true, typicalMinutes: 6 } } });
  await bot.submit();
  assert.equal(bot.el('feedback-sent-request').classList.contains('hidden'), false);
  // A post that does not say where it went, a shot, and the private request
  // kept only for you (no page on the board) have no such button.
  const bare = harness({ response: {} }); await bare.submit();
  assert.ok(bare.el('feedback-sent-request').classList.contains('hidden'));
  bare.sandbox.App._simulateFeedbackSent();
  assert.ok(bare.el('feedback-sent-request').classList.contains('hidden'));
  const priv = harness({ response: {} });
  priv.el('feedback-private-checkbox').checked = true;
  await priv.submit();
  assert.equal(priv.el('feedback-sent').classList.contains('hidden'), false, 'the private confirmation is up');
  assert.ok(priv.el('feedback-sent-request').classList.contains('hidden'));
});
test('Done closes the confirmation and goes nowhere', async () => {
  const h = harness({ response: {} }); await h.submit();
  h.el('feedback-sent-done').click();
  assert.ok(h.el('feedback-modal').classList.contains('hidden'));
  assert.equal(h.sandbox.location.hash, '');
  assert.ok(h.el('feedback-sent').classList.contains('hidden'));
});
test('a first request sent from the outbox takes over a confirmation that is already up', async () => {
  const q = harness({ response: {} }); await q.submit();
  assert.equal(q.shown(), false);
  q.flush();
  assert.ok(q.shown(), 'the same section, now worded for the first request');
  assert.equal(q.el('feedback-sent-notice').textContent, 'Your saved feedback has been sent.');
  // The moment carries the app's address, not its name, and that app is not
  // the one open here, so the line does not name it.
  assert.equal(q.el('feedback-sent-line').textContent, `You just helped shape this app. ${BOARD_LINE}`);
  // And its request is one press away, as any posted request's is.
  assert.equal(q.el('feedback-sent-request').classList.contains('hidden'), false);
  q.el('feedback-sent-request').click(); await settle();
  assert.deepEqual(q.nav, [['filed-app', 'dev', 41, 'issues']]);
});
test('a queued first request for the app that is open names it; one with no board has no request to view', async () => {
  const h = harness({ response: {} }); await h.submit();
  h.flush({ ...moment, appSlug: 'other-app' });
  assert.equal(h.el('feedback-sent-line').textContent, `You just helped shape Other App. ${BOARD_LINE}`);
  const boardless = harness({ response: {} }); await boardless.submit();
  boardless.flush({ ...moment, appSlug: null });
  assert.ok(boardless.shown());
  assert.ok(boardless.el('feedback-sent-request').classList.contains('hidden'));
});
// #4680 put a "See your requests" link on the form, under the intro line.
// 1 Dec 2026: the form is the heading, one line, the switch, the title, the
// words and one row of controls; the link went with what was only said.
test('the form carries no link to Your requests any more', () => {
  const start = TSX.indexOf('<div id="feedback-form"');
  const form = TSX.slice(start, TSX.indexOf('<section id="feedback-edit"', start));
  assert.doesNotMatch(form, /feedback-form-mine|feedback\.form\.mine/);
  assert.doesNotMatch(source, /SEE_MINE_ROUTE|openMine/);
});
test('a rejected submission never congratulates the user', async () => {
  const h = harness({ ok: false, response: { error: 'Try again' } }); await h.submit();
  assert.equal(h.shown(), false);
  assert.ok(h.el('feedback-sent').classList.contains('hidden'));
  assert.equal(h.el('feedback-status').textContent, 'Try again');
});
test('Done dismisses a first request\'s confirmation and reopening restores the form', async () => {
  const h = harness(); await h.submit(); h.el('feedback-sent-done').click();
  for (const id of ['feedback-text', 'feedback-title']) {
    assert.equal(h.el(id).readOnly, false);
    assert.equal(h.el(id).disabled, false);
  }
  h.sandbox.App.openFeedbackModal();
  assert.equal(h.shown(), false);
  // #2707: a reopen asks for the destination again. #2888: Submit stays
  // pressable while it does. What this assertion is about is that the
  // confirmation did not leave the button locked, and that still holds.
  assert.equal(h.el('feedback-submit').disabled, false);
  h.el('feedback-target-platform').click();
  assert.equal(h.el('feedback-submit').disabled, false);
  assert.equal(h.el('feedback-form').classList.contains('hidden'), false);
  for (const id of ['feedback-text', 'feedback-title']) {
    assert.equal(h.el(id).readOnly, false);
    assert.equal(h.el(id).disabled, false);
  }
});
test('queued success waits for an active draft to close before showing the confirmation', async () => {
  const h = harness(); h.el('feedback-text').value = 'Still writing'; h.flush();
  assert.equal(h.shown(), false);
  assert.equal(h.el('feedback-text').value, 'Still writing');
  h.el('feedback-cancel').click(); await h.fireTimers(0);
  assert.ok(h.shown());
  assert.equal(h.el('feedback-sent-notice').textContent, 'Your saved request has been posted.');
});
test('queued success cancels an existing auto-close timer', async () => {
  const h = harness({ response: {} }); await h.submit(); h.flush();
  assert.equal([...h.timers.values()].filter(t => t.ms === 1500).length, 0);
  for (const id of ['feedback-text', 'feedback-title']) {
    assert.equal(h.el(id).readOnly, true);
    assert.equal(h.el(id).disabled, false);
  }
  await h.fireTimers(1500);
  assert.ok(h.shown());
  assert.equal(h.el('feedback-modal').classList.contains('hidden'), false);
});
test('opening queued success does not consume failed outbox drafts', async () => {
  const h = harness(); await settle(); h.el('feedback-cancel').click();
  const before = h.failedReads(); h.flush(); await settle();
  assert.ok(h.shown());
  assert.equal(h.failedReads(), before);
});
test('an account change during submit cannot show another user’s first feedback', async () => {
  let finish;
  const h = harness({ response: () => new Promise(resolve => { finish = resolve; }) });
  h.el('feedback-text').value = 'Report';
  h.el('feedback-target-platform').click();
  h.el('feedback-submit').click(); await settle();
  h.sandbox.App.user = { id: 8 }; finish({ firstFeedback: moment }); await settle();
  assert.equal(h.shown(), false);
  h.flush(); assert.equal(h.shown(), false);
});
test('a stale submission does not overwrite a reopened draft', async () => {
  let finish;
  const h = harness({ response: () => new Promise(resolve => { finish = resolve; }) });
  h.el('feedback-text').value = 'Old report';
  h.el('feedback-target-platform').click();
  h.el('feedback-submit').click(); await settle();
  h.el('feedback-cancel').click(); h.sandbox.App.openFeedbackModal(); h.el('feedback-text').value = 'New draft';
  finish({ firstFeedback: moment }); await settle();
  assert.equal(h.shown(), false); assert.equal(h.el('feedback-text').value, 'New draft');
});

// ── Where Homeroom bot builds it ─────────────────────────────────────────
//
// B8 gave the bot's answer its own heading and buttons; #3971 reworded it
// ("Your idea is underway!") and put a first request's line in a box inside
// it. Since 1 Dec 2026 it is the one confirmation, and the bot is what its
// ONE line is about: how long a build usually takes and that a message comes
// when it is ready.
test('a request Homeroom bot builds is the same confirmation, its line saying how long the build takes', async () => {
  const h = harness({ response: { homeroomBot: BOT, filed: { appSlug: 'filed-app', issueNumber: 41 } } });
  let asked = 0;
  h.sandbox.UsernodeReact.notifyAsk = { showSuggestion() { asked += 1; }, hideSuggestion() {} };
  await h.submit();
  assert.equal(h.shown(), false, 'not a first request');
  assert.equal(h.el('feedback-sent').classList.contains('hidden'), false);
  assert.equal(h.el('feedback-sent-title').textContent, 'Thanks! Posted to Homeroom', 'the heading still says where it went');
  assert.equal(h.el('feedback-sent-line').textContent, botLine(6));
  assert.equal(h.el('feedback-sent-request').classList.contains('hidden'), false);
  assert.equal(asked, 1, 'and there is a "ready to try" to be told about, so the notification ask shows');
  // Nothing is started from here: no chat opened, no build asked for.
  assert.deepEqual(h.fixes, []);
  assert.deepEqual(h.nav, []);
});
test('#3971: a first request the bot builds says so in the heading, names the app, then says how long', async () => {
  const h = harness({ response: { firstFeedback: moment, homeroomBot: BOT } });
  await h.submit();
  assert.ok(h.shown());
  // #5757: this submits to Homeroom, so the line names Homeroom rather than
  // the app that happened to be open.
  assert.equal(h.el('feedback-sent-line').textContent, `You just helped shape Homeroom. ${botLine(6)}`);
  // Another account's moment is not this person's first request.
  const other = harness({ response: { firstFeedback: { ...moment, userId: 8 }, homeroomBot: BOT } });
  await other.submit();
  assert.equal(other.shown(), false);
  assert.equal(other.el('feedback-sent-line').textContent, botLine(6));
  // The next confirmation, a second request, does not carry it over.
  h.el('feedback-sent-done').click();
  h.sandbox.App.openFeedbackModal();
  h.sandbox.fetch = async () => ({ ok: true, json: async () => ({ homeroomBot: BOT }) });
  await h.submit();
  assert.equal(h.shown(), false);
  assert.equal(h.el('feedback-sent-title').textContent, 'Thanks! Posted to Homeroom');
  assert.equal(h.el('feedback-sent-line').textContent, botLine(6));
});
// #5757: the line names the place the request went to.
test('#5757: a first request to an app names the app', async () => {
  const h = harness({ response: { firstFeedback: moment, homeroomBot: BOT } });
  h.el('feedback-text').value = 'The board jumps.';
  h.el('feedback-target-app').click();
  h.el('feedback-submit').click();
  await settle();
  assert.equal(h.el('feedback-sent-title').textContent, FIRST_TITLE);
  assert.equal(h.el('feedback-sent-line').textContent, `You just helped shape Other App. ${botLine(6)}`);
});
test('#3971: the minutes fall back to 8 when the post does not say', async () => {
  const h = harness({ response: { homeroomBot: { ...BOT, typicalMinutes: null } } });
  await h.submit();
  assert.equal(h.el('feedback-sent-line').textContent, botLine(8));
});
test('#3971: the group path is thanked and still says where it went', async () => {
  const h = harness({ response: { homeroomBot: { botWillBuild: false } } });
  h.el('feedback-text').value = 'The board jumps.';
  h.el('feedback-target-app').click();
  h.el('feedback-submit').click();
  await settle();
  assert.equal(h.el('feedback-sent-title').textContent, "Thanks! Sent to Other App's group");
  assert.equal(h.el('feedback-sent-line').textContent, BOARD_LINE);
});
test('a request to an app is thanked by the app\'s name, whoever builds it', async () => {
  for (const response of [{}, { homeroomBot: BOT }]) {
    const h = harness({ response });
    h.el('feedback-text').value = 'The board jumps.';
    h.el('feedback-target-app').click();
    h.el('feedback-submit').click();
    await settle();
    assert.equal(h.el('feedback-sent-title').textContent, 'Thanks! Posted to Other App');
  }
});
test('?shot=feedback-bot and ?shot=feedback-first pose the confirmation without filing anything', () => {
  const bot = harness({ response: {} });
  bot.sandbox.App._simulateFeedbackBot();
  assert.equal(bot.el('feedback-sent-title').textContent, 'Thanks! Posted to Homeroom');
  assert.equal(bot.el('feedback-sent-line').textContent, botLine(8));
  assert.equal(bot.el('feedback-sent-request').classList.contains('hidden'), false);
  const first = harness({ response: {} });
  first.sandbox.App._simulateFirstFeedback();
  assert.ok(first.shown());
  assert.equal(first.el('feedback-sent-notice').textContent, '');
  assert.equal(first.el('feedback-sent-request').classList.contains('hidden'), false, 'the declared check selects the request button there');
  for (const h of [bot, first]) assert.equal(h.calls.filter((c) => c.url === '/api/feedback').length, 0);
});

// #4803: the actual controller, with network responses and a monotonic clock.
const EDIT = { reportId: 12, version: 0, title: 'Original title', description: 'Original words', secondsLeft: 300 };
test('a just-filed request offers the editor, a first request too; Cancel keeps the request', async () => {
  for (const firstFeedback of [moment, undefined]) {
    const h = harness({ response: { firstFeedback, edit: EDIT } });
    await h.submit();
    const button = 'feedback-sent-edit';
    assert.equal(h.shown(), !!firstFeedback);
    assert.equal(h.el(button).classList.contains('hidden'), false);
    h.el(button).click();
    assert.equal(h.el('feedback-edit').classList.contains('hidden'), false);
    assert.equal(h.el('feedback-edit-title').value, EDIT.title);
    assert.equal(h.el('feedback-edit-text').value, EDIT.description);
    h.el('feedback-edit-text').value = 'Unsent correction';
    h.el('feedback-edit-cancel').click();
    assert.equal(h.el('feedback-edit').classList.contains('hidden'), true);
    assert.equal(h.shown(), !!firstFeedback, 'back on the confirmation it came from');
    assert.equal(h.calls.filter(c => c.options?.method === 'PATCH').length, 0);
    h.el(button).click();
    assert.equal(h.el('feedback-edit-text').value, EDIT.description);
  }
});
test('Save corrects the same request and returns to its confirmation with the saved notice', async () => {
  const saved = { ...EDIT, title: 'Correct title', description: 'Correct words', version: 1, secondsLeft: 280 };
  const h = harness({ response: { edit: EDIT }, patchResult: { status: 200, body: { ok: true, edit: saved } } });
  await h.submit(); h.el('feedback-sent-edit').click();
  h.el('feedback-edit-title').value = '  Correct title  ';
  h.el('feedback-edit-text').value = '  Correct words  ';
  h.el('feedback-edit-save').click(); await settle();
  const call = h.calls.find(c => c.options?.method === 'PATCH');
  assert.equal(call.url, '/api/feedback/12');
  assert.deepEqual(JSON.parse(call.options.body), { title: 'Correct title', description: 'Correct words', version: 0 });
  assert.match(h.el('feedback-sent-notice').textContent, /Changes saved/);
  assert.equal(h.el('feedback-sent').classList.contains('hidden'), false);
  h.el('feedback-sent-edit').click();
  assert.equal(h.el('feedback-edit-title').value, saved.title);
  assert.equal(h.el('feedback-edit-text').value, saved.description);
});
test('blank corrections are refused without a request', async () => {
  const h = harness({ response: { edit: EDIT } }); await h.submit();
  h.el('feedback-sent-edit').click(); h.el('feedback-edit-text').value = ' ';
  h.el('feedback-edit-save').click(); await settle();
  assert.match(h.el('feedback-edit-status').textContent, /Fill in both/);
  assert.equal(h.calls.filter(c => c.options?.method === 'PATCH').length, 0);
});
test('expiration hides Edit and preserves words when it happens inside the editor', async () => {
  const h = harness({ response: { edit: EDIT } }); await h.submit();
  h.el('feedback-sent-edit').click(); h.el('feedback-edit-text').value = 'Keep these words';
  h.advance(300000); await h.fireTimers(300000);
  assert.equal(h.el('feedback-sent-edit').classList.contains('hidden'), true);
  assert.equal(h.el('feedback-edit-save').disabled, true);
  assert.equal(h.el('feedback-edit-text').value, 'Keep these words');
  assert.match(h.el('feedback-edit-status').textContent, /5 minutes.*passed/);
});
test('server expiry and competing edits preserve corrections and stop another stale save', async () => {
  for (const code of ['edit_window_closed', 'edit_conflict']) {
    const h = harness({ response: { edit: EDIT }, patchResult: { status: 409, body: { code } } });
    await h.submit(); h.el('feedback-sent-edit').click(); h.el('feedback-edit-text').value = 'Keep this';
    h.el('feedback-edit-save').click(); await settle();
    assert.equal(h.el('feedback-edit-text').value, 'Keep this');
    assert.equal(h.el('feedback-edit-save').disabled, true);
    assert.equal(h.el('feedback-edit-cancel').disabled, false);
    assert.ok(h.el('feedback-edit-status').textContent);
    h.advance(1000); await h.fireIntervals(1000);
    assert.equal(h.el('feedback-edit-window').textContent, '');
    h.el('feedback-edit-cancel').click();
    assert.equal(h.el('feedback-sent-edit').classList.contains('hidden'), true);
  }
});
test('a failed save keeps the corrections and enables a retry', async () => {
  for (const patchResult of [{ status: 502, body: {} }, async () => { throw new Error('offline'); }]) {
    const h = harness({ response: { edit: EDIT }, patchResult }); await h.submit();
    h.el('feedback-sent-edit').click(); h.el('feedback-edit-text').value = 'Keep this';
    h.el('feedback-edit-save').click(); await settle();
    assert.equal(h.el('feedback-edit-text').value, 'Keep this');
    assert.equal(h.el('feedback-edit-save').disabled, false);
    assert.equal(h.el('feedback-edit-text').readOnly, false);
    assert.match(h.el('feedback-edit-status').textContent, /could not be saved/);
  }
});
test('profile editing skips drafts, the outbox and the comment shortcut, then refreshes after saving', async () => {
  let refreshed = 0, shortcut = 0;
  const h = harness({ patchResult: { status: 200, body: { edit: { ...EDIT, version: 1 } } } });
  h.el('feedback-cancel').click();
  const reads = h.failedReads();
  h.sandbox.UsernodeReact.suggestShortcut = { opensComment: () => true, openComment() { shortcut++; } };
  h.sandbox.App.openFeedbackModal({ edit: EDIT, onEditSaved() { refreshed++; } });
  await settle();
  assert.equal(h.failedReads(), reads);
  assert.equal(shortcut, 0);
  assert.equal(h.el('feedback-edit').classList.contains('hidden'), false);
  h.el('feedback-edit-text').value = 'Corrected'; h.el('feedback-edit-save').click(); await settle();
  assert.equal(refreshed, 1);
  assert.deepEqual(h.toasts, ['Changes saved']);
  assert.equal(h.el('feedback-modal').classList.contains('hidden'), true);
});
test('an edit response cannot change a reopened dialog or a different account', async () => {
  for (const differentUser of [false, true]) {
    let finish;
    const h = harness({ response: { edit: EDIT }, patchResult: () => new Promise(resolve => { finish = resolve; }) });
    await h.submit(); h.el('feedback-sent-edit').click(); h.el('feedback-edit-save').click(); await settle();
    h.el('feedback-cancel').click();
    if (differentUser) h.sandbox.App.user = { id: 8 };
    h.sandbox.App.openFeedbackModal();
    h.el('feedback-text').value = 'New draft';
    finish({ status: 200, body: { edit: { ...EDIT, version: 1 } } }); await settle();
    assert.equal(h.el('feedback-text').value, 'New draft');
    assert.equal(h.el('feedback-sent').classList.contains('hidden'), true);
    assert.equal(h.toasts.length, 0);
  }
});

test('the editor countdown follows elapsed time and does not reset after Cancel', async () => {
  const h = harness({ response: { edit: EDIT } }); await h.submit();
  h.el('feedback-sent-edit').click();
  h.advance(61000); await h.fireIntervals(1000);
  assert.match(h.el('feedback-edit-window').textContent, /4 more minutes/);
  h.el('feedback-edit-cancel').click();
  h.advance(240000); await h.fireTimers(239000);
  assert.equal(h.el('feedback-sent-edit').classList.contains('hidden'), true);
});
