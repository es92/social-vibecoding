// #3027: "I want to send two photos — one before saving and one after saving —
// but I can only send one." The Send feedback dialog now holds up to three
// images. Each one is its own removable thumbnail, uploads on its own, and
// every uploaded id goes with the submit; the add buttons step aside once the
// limit is reached and come back when one is removed.
//
// Behavioural, not a source regex: the controller runs in a vm over a small
// fake DOM (the harness shape tests/feedback-draft-persistence.test.js uses,
// plus the child-node handling thumbnails need), with ScreenshotSelect and
// fetch stubbed at their seams.
//
// Run with: node --test tests/feedback-multi-screenshot-ui.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { englishPlatformI18n } = require('./lib/platform-i18n');
const { loadTsx } = require('./lib/render-tsx');

const ROOT = path.join(__dirname, '..');
const CONTROLLER_TEXT = fs.readFileSync(
  path.join(ROOT, 'frontend', 'src', 'features', 'dialogs', 'feedback-controller.js'),
  'utf8'
);
const DIALOG_TEXT = fs.readFileSync(
  path.join(ROOT, 'frontend', 'src', 'features', 'dialogs', 'feedback.tsx'),
  'utf8'
);
const { arrowStep } = loadTsx('frontend/src/lib/i18n/direction.ts');
const FEEDBACK_SRC = CONTROLLER_TEXT
  .replace(/^import .*$/gm, '')
  .replace(/^export /gm, '')
  + '\n;globalThis.Feedback = Feedback;\n';

function makeEl(tag, id = '') {
  const listeners = {};
  const classes = new Set();
  const attrs = {};
  const el = {
    tagName: String(tag).toUpperCase(),
    id,
    dataset: {},
    style: {},
    value: '',
    textContent: '',
    innerHTML: '',
    placeholder: '',
    disabled: false,
    readOnly: false,
    checked: false,
    files: null,
    src: '',
    alt: '',
    type: '',
    children: [],
    parentNode: null,
    get className() { return [...classes].join(' '); },
    set className(v) { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      contains: (c) => classes.has(c),
      toggle: (c, on) => {
        const next = on === undefined ? !classes.has(c) : !!on;
        if (next) classes.add(c); else classes.delete(c);
        return next;
      },
    },
    addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
    fire(ev, arg) { return Promise.all((listeners[ev] || []).map((fn) => fn(arg))); },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    removeAttribute: (k) => { delete attrs[k]; if (k === 'src') el.src = ''; },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    hasAttribute: (k) => k in attrs,
    appendChild(child) {
      if (child.parentNode) child.remove();
      el.children.push(child);
      child.parentNode = el;
      return child;
    },
    insertBefore(child, ref) {
      if (child.parentNode) child.remove();
      const at = ref ? el.children.indexOf(ref) : -1;
      if (at < 0) el.children.push(child);
      else el.children.splice(at, 0, child);
      child.parentNode = el;
      return child;
    },
    replaceChildren(...nodes) {
      for (const child of [...el.children]) child.remove();
      for (const node of nodes) el.appendChild(node);
    },
    remove() {
      const p = el.parentNode;
      if (!p) return;
      p.children.splice(p.children.indexOf(el), 1);
      el.parentNode = null;
    },
    querySelector: () => makeEl('span'),
    querySelectorAll: () => [],
    focus() {},
    click() { return el.fire('click', { target: el, currentTarget: el }); },
  };
  return el;
}

function makeHarness({ offline = false, uploadPlan = null, prepareFile = null, feedbackQueue = null, unNative = null } = {}) {
  const els = new Map();
  const fetchCalls = [];
  const revoked = [];
  let uploads = 0;
  // #6734: window keydown listeners, so a test can press Escape. native.js
  // registers its modal listener on window (capture) before the shell
  // bundle loads, so a stand-in for it is registered first below.
  const windowListeners = {};
  let kitDismissals = 0;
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
    // The controller only attaches a handed-over picture it can tell is a
    // Blob (`handed.blob instanceof Blob`), so the sandbox needs the real one.
    Blob,
    URL: {
      createObjectURL: (blob) => `blob:${blob.name}`,
      revokeObjectURL: (u) => { revoked.push(u); },
    },
    location: { search: '', hash: '', pathname: '/' },
    document: {
      getElementById: (id) => {
        if (!els.has(id)) els.set(id, makeEl('div', id));
        return els.get(id);
      },
      querySelector: (sel) => {
        // native.js asks the document for an open [data-owns-escape] overlay.
        if (sel === '[data-owns-escape]') {
          for (const node of els.values()) if (node.hasAttribute('data-owns-escape')) return node;
        }
        return null;
      },
      querySelectorAll: () => [],
      addEventListener: () => {},
      createElement: (tag) => makeEl(tag),
      body: { appendChild: () => {} },
      activeElement: null,
    },
    fetch: async (url, opts = {}) => {
      fetchCalls.push({ url, opts });
      if (url === '/api/feedback/screenshot') {
        uploads += 1;
        const plan = uploadPlan ? uploadPlan(uploads, opts.body) : null;
        if (plan && plan.throws) throw new TypeError('Failed to fetch');
        if (plan && plan.status) return { ok: false, status: plan.status, json: async () => (plan.body || {}) };
        return { ok: true, status: 200, json: async () => ({ id: String(uploads).repeat(32) }) };
      }
      if (url === '/api/feedback/title') return { ok: true, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ url: 'https://example.invalid/1' }) };
    },
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    requestAnimationFrame: () => 0,
    addEventListener: (ev, fn) => { (windowListeners[ev] = windowListeners[ev] || []).push(fn); },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    AppView: {
      appData: null,
      issueStateAvailable: () => false,
      collectIssueState: async () => null,
      close: () => {},
    },
    ScreenshotSelect: {
      isSupported: () => false,
      prepareFile: prepareFile || (async (file) => file),
    },
    Offline: { isOffline: () => offline },
    PlatformUI: { pullToRefresh: () => {}, toast: () => {} },
    FeedbackQueue: feedbackQueue || undefined,
    App: {},
    alert: () => {},
    arrowStep,
  };
  if (unNative) sandbox.unNative = unNative;
  // usernode-native/v1/native.js registers this on window before the shell
  // bundle loads: Escape dismisses the top modal unless an element marked
  // [data-owns-escape] is open. It is registered first (as the real one
  // runs first) so a test can see whether the sheet would have been closed.
  windowListeners.keydown = [(e) => {
    if (!e || e.key !== 'Escape') return;
    if (sandbox.document.querySelector('[data-owns-escape]')) return;
    kitDismissals += 1;
    e.preventDefault();
  }];
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(FEEDBACK_SRC, sandbox);
  sandbox.init();
  sandbox.App.currentApp = null;
  sandbox.App.currentTab = 'home';
  sandbox.App.user = { id: 7 };

  const el = (id) => sandbox.document.getElementById(id);
  const flush = async () => {
    for (let i = 0; i < 6; i += 1) await new Promise((r) => setImmediate(r));
  };
  // The row also holds the #6127 reorder hint, which is not a thumbnail.
  const list = () => Array.prototype.filter.call(
    el('feedback-screenshot-preview').children,
    (child) => child.getAttribute('data-feedback-screenshot') !== null,
  );
  const orderHint = () => el('feedback-screenshot-preview').children.find(
    (child) => child.id === 'feedback-screenshot-order-hint',
  );
  // #5687: the picture now sits inside the thumbnail's preview button (or in
  // the pin frame inside it), so the image is found at any depth.
  const thumbImg = (item) => {
    const stack = [...item.children];
    while (stack.length) {
      const child = stack.shift();
      if (child.tagName === 'IMG') return child;
      stack.push(...child.children);
    }
    return undefined;
  };
  const thumbOpen = (item) => item.children.find(
    (c) => c.tagName === 'BUTTON' && c.getAttribute('data-feedback-screenshot-open') === ''
  );
  const thumbRemove = (item) => item.children.find(
    (c) => c.tagName === 'BUTTON' && c.getAttribute('data-feedback-screenshot-open') === null
  );

  return {
    sandbox,
    el,
    fetchCalls,
    revoked,
    flush,
    list,
    orderHint,
    thumbImg,
    thumbOpen,
    thumbRemove,
    open() { sandbox.Feedback._open({}); },
    close() { sandbox.Feedback._reset(); },
    // What the OS picker hands back: one or several files at once.
    async pick(...names) {
      const input = el('feedback-screenshot-input');
      input.files = names.map((name) => ({ name, size: 10, type: 'image/png' }));
      await input.fire('change');
      await flush();
    },
    // #4065: a drag from the desktop onto the form.
    async drop(...files) {
      let prevented = 0;
      const dataTransfer = { types: ['Files'], files, dropEffect: 'none' };
      const event = { dataTransfer, preventDefault: () => { prevented += 1; } };
      await el('feedback-form').fire('dragover', event);
      await el('feedback-form').fire('drop', event);
      await flush();
      return { prevented, dropEffect: dataTransfer.dropEffect };
    },
    type(text) {
      el('feedback-text').value = text;
      el('feedback-text').fire('input');
    },
    // #6734: a key pressed with the page focused (native.js and the
    // controller both listen on window, in the capture phase).
    fireWindow(ev, arg) {
      return Promise.all((windowListeners[ev] || []).map((fn) => fn(arg)));
    },
    kitDismissals: () => kitDismissals,
    async submit() {
      el('feedback-submit').fire('click');
      await flush();
    },
    filed: () => fetchCalls.filter((c) => c.url === '/api/feedback').map((c) => JSON.parse(c.opts.body)),
    uploads: () => fetchCalls.filter((c) => c.url === '/api/feedback/screenshot'),
    pickerHidden: () => el('feedback-screenshot-picker-btn').classList.contains('hidden'),
  };
}

test('the picker accepts several files at once', () => {
  const input = DIALOG_TEXT.slice(DIALOG_TEXT.indexOf('id="feedback-screenshot-input"'));
  assert.match(input.slice(0, input.indexOf('/>')), /\bmultiple\b/);
});

test('three images each get a thumbnail and an upload, then the add buttons step aside', async () => {
  const h = makeHarness();
  h.open();
  assert.equal(h.list().length, 0);
  assert.equal(h.pickerHidden(), false);
  // 1 Dec 2026: nothing about a limit until there is a first image.
  assert.equal(h.el('feedback-screenshot-count').textContent, '');
  assert.ok(h.el('feedback-screenshot-count').classList.contains('hidden'));

  await h.pick('before.png');
  assert.equal(h.list().length, 1);
  assert.equal(h.pickerHidden(), false, 'room for more after one');
  assert.match(h.el('feedback-screenshot-count').textContent, /1 of 3/);

  await h.pick('after.png');
  await h.pick('third.png');
  assert.equal(h.list().length, 3);
  assert.deepEqual(h.list().map((item) => h.thumbImg(item).src), ['blob:before.png', 'blob:after.png', 'blob:third.png']);
  assert.equal(h.uploads().length, 3, 'each image is its own upload');
  assert.equal(h.pickerHidden(), true, 'no fourth slot');
  assert.equal(h.el('feedback-screenshot-btn').classList.contains('hidden'), true);
  assert.match(h.el('feedback-screenshot-count').textContent, /3 of 3/);
  assert.equal(h.el('feedback-screenshot-preview').classList.contains('hidden'), false);

  h.type('Tier list changed after saving');
  await h.submit();
  assert.equal(h.filed().length, 1);
  assert.deepEqual(h.filed()[0].screenshotIds, ['1'.repeat(32), '2'.repeat(32), '3'.repeat(32)]);
  assert.equal(h.filed()[0].screenshotId, undefined);
});

test('each thumbnail has its own labelled remove button, and removing one frees a slot', async () => {
  const h = makeHarness();
  h.open();
  await h.pick('a.png', 'b.png', 'c.png');
  assert.equal(h.list().length, 3);
  const labels = h.list().map((item) => h.thumbRemove(item).getAttribute('aria-label'));
  assert.deepEqual(labels, ['Remove image 1', 'Remove image 2', 'Remove image 3']);

  await h.thumbRemove(h.list()[1]).click();
  assert.equal(h.list().length, 2);
  assert.deepEqual(h.list().map((item) => h.thumbImg(item).src), ['blob:a.png', 'blob:c.png']);
  assert.ok(h.revoked.includes('blob:b.png'), 'the removed preview frees its object URL');
  assert.equal(h.pickerHidden(), false, 'a slot opened up');
  assert.equal(h.thumbRemove(h.list()[1]).getAttribute('aria-label'), 'Remove image 2', 'labels renumber');

  h.type('Two pictures left');
  await h.submit();
  assert.deepEqual(h.filed()[0].screenshotIds, ['1'.repeat(32), '3'.repeat(32)], 'the removed one is not sent');
});

test('picking more files than there is room for keeps the first ones and says so', async () => {
  const h = makeHarness();
  h.open();
  await h.pick('one.png');
  await h.pick('two.png', 'three.png', 'four.png', 'five.png');
  assert.equal(h.list().length, 3);
  assert.equal(h.uploads().length, 3, 'nothing past the limit is uploaded');
  assert.match(h.el('feedback-status').textContent, /up to 3 images/i);
});

test('one bad file in a multi-pick does not cost the others', async () => {
  const h = makeHarness({
    prepareFile: async (file) => {
      if (file.name === 'bad.gif') { const err = new Error('type'); err.code = 'invalid-type'; throw err; }
      return file;
    },
  });
  h.open();
  await h.pick('good.png', 'bad.gif', 'fine.png');
  assert.equal(h.list().length, 2);
  assert.match(h.el('feedback-status').textContent, /PNG or JPEG/);
});

test('an upload the server refuses drops only that thumbnail', async () => {
  const h = makeHarness({ uploadPlan: (n) => (n === 2 ? { status: 400, body: { error: 'Screenshot must be a PNG or JPEG image' } } : null) });
  h.open();
  await h.pick('a.png');
  await h.pick('b.png');
  assert.equal(h.list().length, 1, 'the refused image is gone, the first stays');
  assert.equal(h.thumbImg(h.list()[0]).src, 'blob:a.png');
  assert.match(h.el('feedback-status').textContent, /PNG or JPEG/);
});

test('#6121: a picture still refused when the request is filed is named on the confirmation', async () => {
  const h = makeHarness({ uploadPlan: (n) => (n === 2 ? { throws: true } : n === 3 ? { status: 429, body: { error: 'Too many' } } : null) });
  h.open();
  await h.pick('sent.png');
  await h.pick('stuck.png');
  assert.equal(h.list().length, 2, 'the network failure keeps the thumbnail');
  h.type('Filed with one of two pictures');
  await h.submit();
  assert.deepEqual([...h.filed()[0].screenshotIds], ['1'.repeat(32)]);
  assert.equal(h.el('feedback-sent-notice').textContent, "1 picture couldn't attach, so it was filed without it.");
});

test('#6121: a retry that lands says nothing about pictures', async () => {
  const h = makeHarness({ uploadPlan: (n) => (n === 1 ? { throws: true } : null) });
  h.open();
  await h.pick('stuck.png');
  h.type('Filed with its picture after all');
  await h.submit();
  assert.equal(h.filed()[0].screenshotIds.length, 1);
  assert.doesNotMatch(h.el('feedback-sent-notice').textContent, /picture/);
});

test('closing the dialog clears every thumbnail, and the next open starts empty', async () => {
  const h = makeHarness();
  h.open();
  await h.pick('a.png', 'b.png');
  h.close();
  assert.equal(h.list().length, 0);
  assert.equal(h.el('feedback-screenshot-preview').classList.contains('hidden'), true);
  h.open();
  assert.equal(h.list().length, 0);
  assert.equal(h.pickerHidden(), false);
});

test('offline, every image not yet uploaded goes to the outbox as bytes; uploaded ones as ids', async () => {
  const queued = [];
  const feedbackQueue = {
    MAX_ENTRIES: 10,
    init: () => {},
    count: async () => queued.length,
    takeFailed: async () => null,
    enqueue: async (entry) => { queued.push(entry); return entry; },
  };
  let online = true;
  const h = makeHarness({
    feedbackQueue,
    uploadPlan: (n) => (n === 1 ? null : { throws: true }),
  });
  h.sandbox.Offline.isOffline = () => !online;
  h.open();
  await h.pick('uploaded.png');
  await h.pick('stuck.png');
  assert.equal(h.list().length, 2, 'a network failure keeps the bytes and the thumbnail');
  online = false;
  h.type('Saved for later with two pictures');
  await h.submit();
  assert.equal(queued.length, 1);
  // Arrays built inside the vm are another realm's; compare their contents.
  assert.deepEqual([...queued[0].payload.screenshotIds], ['1'.repeat(32)]);
  assert.deepEqual([...queued[0].screenshots.map((b) => b.name)], ['stuck.png']);
});

test('submit waits while any image is still uploading', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const h = makeHarness();
  const realFetch = h.sandbox.fetch;
  h.sandbox.fetch = async (url, opts) => {
    if (url === '/api/feedback/screenshot') await gate;
    return realFetch(url, opts);
  };
  h.open();
  const picking = h.pick('slow.png');
  await h.flush();
  h.type('Waiting on a picture');
  await h.submit();
  assert.equal(h.filed().length, 0, 'nothing filed mid-upload');
  assert.match(h.el('feedback-status').textContent, /still uploading/i);
  release();
  await picking;
});

test('closing mid multi-pick stops attaching (and uploading) the rest', async () => {
  let h;
  let prepared = 0;
  h = makeHarness({
    prepareFile: async (file) => {
      prepared += 1;
      // The person closes the dialog while the first file is being prepared.
      if (prepared === 1) h.close();
      return file;
    },
  });
  h.open();
  await h.pick('a.png', 'b.png', 'c.png');
  assert.equal(h.uploads().length, 0, 'nothing is uploaded for a dialog that is gone');
  assert.equal(h.list().length, 0);
  h.open();
  assert.equal(h.list().length, 0, 'the next open starts empty');
});

test('#4065: images dropped on the form attach like picked ones, and the browser does not open them', async () => {
  const h = makeHarness();
  h.open();
  const dropped = await h.drop(
    { name: 'shot.png', size: 10, type: 'image/png' },
    { name: 'notes.txt', size: 10, type: 'text/plain' },
  );
  assert.equal(dropped.prevented, 2, 'dragover and drop both claimed, so the page never navigates to the file');
  assert.equal(dropped.dropEffect, 'copy');
  assert.deepEqual(h.list().map((item) => h.thumbImg(item).src), ['blob:shot.png'], 'only the image is attached');
  assert.equal(h.uploads().length, 1);

  await h.drop(
    { name: 'a.png', size: 10, type: 'image/png' },
    { name: 'b.png', size: 10, type: 'image/png' },
    { name: 'c.png', size: 10, type: 'image/png' },
  );
  assert.equal(h.list().length, 3, 'the same room limit as the picker');
  assert.match(h.el('feedback-status').textContent, /up to 3 images/i);

  await h.drop({ name: 'd.png', size: 10, type: 'image/png' });
  assert.equal(h.list().length, 3, 'a full row takes no more');
  assert.equal(h.uploads().length, 3);
});

test('#4065: a drop with nothing usable says what the form takes', async () => {
  const h = makeHarness();
  h.open();
  const dropped = await h.drop({ name: 'notes.txt', size: 10, type: 'text/plain' });
  assert.equal(dropped.prevented, 2);
  assert.equal(h.list().length, 0);
  assert.match(h.el('feedback-status').textContent, /image or a video/i);
});

test('#4127: Photo and Video sit behind one paperclip whose popover a choice closes', async () => {
  const h = makeHarness();
  h.open();
  const attach = h.el('feedback-attach-btn');
  const menu = h.el('feedback-attach-menu');
  const photo = h.el('feedback-screenshot-picker-btn');
  const video = h.el('feedback-video-btn');
  assert.equal(attach.classList.contains('hidden'), false, 'the paperclip is on the row');
  assert.equal(attach.disabled, false);
  assert.equal(menu.classList.contains('hidden'), true, 'its popover starts closed');
  assert.equal(photo.classList.contains('hidden'), false);
  assert.equal(video.classList.contains('hidden'), false);
  assert.equal(video.querySelector('[data-video-label]') !== null, true);

  await attach.click();
  assert.equal(menu.classList.contains('hidden'), false, 'pressing the paperclip opens it');
  assert.equal(attach.getAttribute('aria-expanded'), 'true');
  await attach.click();
  assert.equal(menu.classList.contains('hidden'), true, 'pressing it again closes it');

  await attach.click();
  await photo.click();
  assert.equal(menu.classList.contains('hidden'), true, 'choosing Photo closes it');
  assert.equal(attach.getAttribute('aria-expanded'), 'false');

  await attach.click();
  await video.click();
  assert.equal(menu.classList.contains('hidden'), true, 'choosing Video closes it');

  // Full of images: the Photo row steps aside, the paperclip stays for Video.
  await h.pick('a.png', 'b.png', 'c.png');
  assert.equal(photo.classList.contains('hidden'), true);
  assert.equal(attach.classList.contains('hidden'), false);

  await attach.click();
  h.close();
  assert.equal(menu.classList.contains('hidden'), true, 'closing the dialog closes the popover');
});

// #6734: "had a small dropdown open inside a sheet, pressed esc to close the
// dropdown and it closed the entire sheet and threw away my text. esc should
// only close the topmost thing." The paperclip menu owns Escape while it is
// open, so the sheet under it keeps the draft.
test('#6734: Escape closes the paperclip menu, not the whole sheet', async () => {
  const h = makeHarness();
  h.open();
  const attach = h.el('feedback-attach-btn');
  const menu = h.el('feedback-attach-menu');
  const focusCalls = [];
  attach.focus = (opts) => { focusCalls.push(opts); };
  h.el('feedback-title').value = 'Bigger vote buttons';
  h.type('The vote buttons are hard to hit on my phone.');

  await attach.click();
  assert.equal(menu.classList.contains('hidden'), false);
  assert.equal(menu.hasAttribute('data-owns-escape'), true, 'the open menu owns Escape');

  let prevented = 0;
  await h.fireWindow('keydown', {
    key: 'Escape',
    preventDefault: () => { prevented += 1; },
    stopPropagation: () => {},
  });

  assert.equal(menu.classList.contains('hidden'), true, 'only the menu closes');
  assert.equal(attach.getAttribute('aria-expanded'), 'false');
  assert.equal(menu.hasAttribute('data-owns-escape'), false, 'and it stops owning Escape');
  assert.equal(prevented, 1, 'the controller took the press');
  assert.equal(JSON.stringify(focusCalls), JSON.stringify([{ preventScroll: true }]), 'focus goes back to the paperclip');
  assert.equal(h.kitDismissals(), 0, 'the sheet was not dismissed');
  assert.equal(h.el('feedback-title').value, 'Bigger vote buttons', 'the title is kept');
  assert.equal(h.el('feedback-text').value, 'The vote buttons are hard to hit on my phone.', 'the text is kept');

  // With no menu open Escape is the sheet's again.
  await h.fireWindow('keydown', { key: 'Escape', preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(h.kitDismissals(), 1, 'the kit modal handles Escape when nothing is above it');
  assert.equal(menu.classList.contains('hidden'), true);
});

// #5687: a 56px thumbnail is enough to see that something was attached, not
// what it shows. A tap on it opens the picture full size, before posting,
// with the pins a comment-mode screenshot carries.
test('#5687: tapping an attached picture opens it full size, pins and all', async () => {
  const h = makeHarness();
  h.open();
  await h.pick('a.png', 'b.png');
  const seen = [];
  h.sandbox.Feedback._preview = (item) => seen.push(item);
  const open = h.thumbOpen(h.list()[0]);
  assert.ok(open, 'the picture is a button');
  assert.equal(open.getAttribute('aria-label'), 'View image 1', 'its spoken name counts it');
  assert.equal(h.thumbOpen(h.list()[1]).getAttribute('aria-label'), 'View image 2');
  await open.click();
  // The item crosses the vm's realm boundary, so compare what it carries
  // rather than its prototype.
  assert.equal(JSON.stringify(seen), JSON.stringify([{ kind: 'image', src: 'blob:a.png', alt: 'Image 1 preview', pins: null }]));
  h.close();
  assert.equal(h.list().length, 0);
});

test('#5687: a handed-over screenshot keeps its pins in the preview', async () => {
  const h = makeHarness();
  const pins = [{ x: 0.4, y: 0.3, note: 'here' }];
  const blob = new Blob(['png'], { type: 'image/png' });
  blob.name = 'pin.png';
  h.sandbox.Feedback._open({ screenshots: [{ blob, pins }] });
  await h.flush();
  const seen = [];
  h.sandbox.Feedback._preview = (item) => seen.push(item);
  await h.thumbOpen(h.list()[0]).click();
  assert.equal(seen.length, 1);
  assert.equal(JSON.stringify(seen[0].pins), JSON.stringify(pins));
  assert.equal(seen[0].src, 'blob:pin.png');
});

// #5687: the clip's first frame is a button too, opening it full size with
// the device's own controls.
test('#5687: an attached clip opens full size from its first frame', async () => {
  const h = makeHarness();
  h.open();
  const input = h.el('feedback-video-input');
  input.files = [{ name: 'clip.mp4', size: 10, type: 'video/mp4' }];
  await input.fire('change');
  await h.flush();
  const item = h.el('feedback-video-preview').children[0];
  assert.ok(item, 'the clip has a thumbnail');
  const open = item.children.find((c) => c.tagName === 'BUTTON' && c.getAttribute('data-feedback-video-open') === '');
  assert.ok(open, 'the first frame is a button');
  assert.equal(open.getAttribute('aria-label'), 'View video');
  const seen = [];
  h.sandbox.Feedback._preview = (entry) => seen.push(entry);
  await open.click();
  assert.equal(JSON.stringify(seen), JSON.stringify([{ kind: 'video', src: 'blob:clip.mp4' }]));
});

// #6127: "uploaded a few images and the first one picked is the cover with no
// way to change it. let me drag which one shows first". The row reorders, and
// the request is filed with the pictures in the order on screen.
test('#6127: a dragged picture is filed in its new position', async () => {
  const calls = [];
  const h = makeHarness({
    unNative: {
      attachReorder: (listEl, opts) => {
        calls.push({ listEl, opts });
        return { detach() {} };
      },
    },
  });
  h.open();
  await h.pick('a.png', 'b.png', 'c.png');

  assert.equal(calls.length, 1, 'wired once, on the row the controller owns');
  assert.equal(calls[0].listEl, h.el('feedback-screenshot-preview'));
  assert.equal(calls[0].opts.grid, true);
  assert.equal(calls[0].opts.itemSelector, '[data-feedback-screenshot]');
  assert.equal(typeof calls[0].opts.onReorder, 'function');

  // What the kit does before it calls back: the node is already moved.
  const [first, , third] = h.list();
  h.el('feedback-screenshot-preview').insertBefore(third, first);
  calls[0].opts.onReorder(2, 0);

  assert.deepEqual(h.list().map((item) => h.thumbImg(item).src), ['blob:c.png', 'blob:a.png', 'blob:b.png']);
  assert.equal(h.thumbRemove(h.list()[0]).getAttribute('aria-label'), 'Remove image 1', 'labels follow the new order');

  h.type('Three pictures, the third one first');
  await h.submit();
  assert.deepEqual(h.filed()[0].screenshotIds, ['3'.repeat(32), '1'.repeat(32), '2'.repeat(32)]);
});

test('#6127: the arrow keys move a focused picture earlier and later', async () => {
  const h = makeHarness();
  h.open();
  await h.pick('a.png', 'b.png');

  let prevented = 0;
  const preventDefault = () => { prevented += 1; };
  await h.thumbOpen(h.list()[0]).fire('keydown', { key: 'ArrowLeft', preventDefault });
  assert.equal(prevented, 0, 'the first picture has nowhere earlier to go');
  assert.deepEqual(h.list().map((item) => h.thumbImg(item).src), ['blob:a.png', 'blob:b.png']);

  await h.thumbOpen(h.list()[0]).fire('keydown', { key: 'ArrowRight', preventDefault });
  assert.equal(prevented, 1);
  assert.deepEqual(h.list().map((item) => h.thumbImg(item).src), ['blob:b.png', 'blob:a.png']);

  h.type('Second picture first');
  await h.submit();
  assert.deepEqual(h.filed()[0].screenshotIds, ['2'.repeat(32), '1'.repeat(32)]);
});

test('#6127: in Arabic, where the row starts on the right, Left moves a picture later', async () => {
  const h = makeHarness();
  h.open();
  await h.pick('a.png', 'b.png');
  const before = globalThis.document;
  try {
    globalThis.document = { documentElement: { dir: 'rtl' } };
    const preventDefault = () => {};
    await h.thumbOpen(h.list()[0]).fire('keydown', { key: 'ArrowRight', preventDefault });
    assert.deepEqual(h.list().map((item) => h.thumbImg(item).src), ['blob:a.png', 'blob:b.png'], 'the first picture is already at the right end');
    await h.thumbOpen(h.list()[0]).fire('keydown', { key: 'ArrowLeft', preventDefault });
    assert.deepEqual(h.list().map((item) => h.thumbImg(item).src), ['blob:b.png', 'blob:a.png']);
  } finally {
    globalThis.document = before;
  }
});

test('#6127: the reorder hint shows only with two or more pictures', async () => {
  const h = makeHarness();
  h.open();
  assert.equal(h.orderHint(), undefined, 'nothing to reorder yet');
  assert.equal(h.el('feedback-screenshot-preview').classList.contains('hidden'), true);

  await h.pick('a.png');
  assert.equal(h.orderHint(), undefined, 'one picture has nothing to reorder');
  assert.equal(h.thumbOpen(h.list()[0]).getAttribute('aria-describedby'), null);

  await h.pick('b.png');
  assert.equal(h.orderHint().classList.contains('hidden'), false);
  assert.equal(h.orderHint().textContent, h.sandbox.t('dialogs:feedback.screenshot.reorderHint'));
  assert.equal(h.thumbOpen(h.list()[1]).getAttribute('aria-describedby'), 'feedback-screenshot-order-hint');
  const children = h.el('feedback-screenshot-preview').children;
  assert.equal(children[children.length - 1], h.orderHint(), 'it wraps under the pictures');

  await h.thumbRemove(h.list()[1]).click();
  assert.equal(h.orderHint().classList.contains('hidden'), true, 'back to one picture');
  assert.equal(h.thumbOpen(h.list()[0]).getAttribute('aria-describedby'), null);
});
