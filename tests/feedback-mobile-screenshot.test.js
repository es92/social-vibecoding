const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsx } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const controller = read('frontend/src/features/dialogs/feedback-controller.js');
const dialog = read('frontend/src/features/dialogs/feedback.tsx');

test('feedback offers native capture and a Photos fallback', () => {
  assert.match(dialog, /id="feedback-screenshot-picker-btn"/);
  // #4127: the Photos fallback is the popover's "Photo" row under the paperclip.
  assert.match(dialog, /role="menuitem"[\s\S]*?<PhotoIcon aria-hidden="true" \/>\s*\{t\('dialogs:feedback\.attach\.photo'\)\}\s*</);
  assert.equal(message('dialogs:feedback.attach.photo'), 'Photo');
  assert.match(dialog, /id="feedback-screenshot-input"/);
  assert.match(dialog, /accept="image\/png,image\/jpeg"/);
  assert.match(controller, /capabilities\.includes\('captureScreenshot'\)/);
  assert.match(controller, /window\.usernode\.captureScreenshot\(\)/);
  assert.match(controller, /screenshotTools\.prepareFile\(file\)/);
});

test('all image sources converge on the existing attachment path', () => {
  // #4482: comment mode's hand-over passes the page's pin beside its picture.
  assert.match(controller, /const attachScreenshotBlob = async \(blob, pins = null\) =>/);
  assert.equal(
    (controller.match(/await attachScreenshotBlob\(blob\)/g) || []).length,
    2,
    'capture and picker should share preview, upload, and offline handling'
  );
  assert.match(controller, /ScreenshotSelect/);
  assert.match(controller, /shot\.stateEl\.textContent = t\('dialogs:feedback\.screenshot\.savedOffline'\)/);
  assert.match(message('dialogs:feedback.screenshot.savedOffline'), /^Saved with your feedback/);
});

test('mobile screenshot controls keep their tap targets', () => {
  // 1 Dec 2026: the capture button and the paperclip are icons in the form's
  // bottom row, each a 44px target (the shell's size, the Post button's
  // beside them); they were 48px-high buttons in a row of their own.
  for (const id of ['feedback-screenshot-btn', 'feedback-attach-btn']) {
    const at = dialog.indexOf(`id="${id}"`);
    const tag = dialog.slice(at, dialog.indexOf('>', dialog.indexOf('className="', at)));
    assert.match(tag, /\bh-11 w-11\b/, `#${id} is 44px square`);
  }
  // The capture button's words are still there, for a screen reader.
  assert.match(dialog, /<span data-screenshot-label="" className="sr-only"><ControllerText id="dialogs:feedback\.screenshot\.attach" \/><\/span>/);
  // #3027: the remove buttons are per thumbnail now, built by the controller.
  const thumb = controller.slice(
    controller.indexOf('const renderScreenshotThumb = (shot) =>'),
    controller.indexOf('const uploadScreenshot = (blob) =>'),
  );
  assert.match(thumb, /removeBtn\.className = 'rounded-full w-12 h-12 /);
});

test('a degraded native probe is retried and never hides Photos', () => {
  assert.match(controller, /info\?\.degraded === true/);
  assert.match(controller, /probeNativeCaptureSupport\(sequence, false\)/);
  // Photos hides only when the image limit is reached (#3027), never on a probe.
  assert.match(controller, /screenshotPickerBtn\.classList\.toggle\('hidden', full\)/);
});

// ── #1284: a failed capture must never cost the user their words ─────────

test('one capture round trip serves the button and the reviewable state', () => {
  // Extracted so ?shot=feedback-capture-failed photographs the shipping path
  // — notice copy, dialog restore, draft retention — not a mock of it.
  assert.match(controller, /const runCapture = async \(capture, \{ nativeAttempt \}\) =>/);
  // A native attempt suspends BEFORE the shot (the phone photographs what is
  // on screen); a display-capture attempt suspends only once the grant lands,
  // which is why `hide` is passed in rather than called here. The signal
  // beside it gives the attempt up while the browser has not answered.
  assert.match(controller, /blob = await capture\(hideDialog, attempt\.signal\)/);
  assert.match(controller, /onCaptureStart: hide, signal/);
  assert.match(controller, /App\._simulateFeedbackCaptureFailure = \(\) => runCapture\(/);
});

test('a dismissal that lands mid-capture does not clear the draft', () => {
  // suspendDialog() closes the kit presentation and the kit calls back when
  // its exit animation ends (~300 ms). A capture that fails faster has
  // already resumed, so that callback is stale — and it used to reach
  // _reset(), wiping the description the screenshot was being attached to.
  assert.match(controller, /let captureInFlight = false/);
  assert.match(controller, /captureInFlight = true;/);
  const reset = controller.slice(controller.indexOf('Feedback._reset = () => {'));
  assert.match(reset, /if \(!captureInFlight\) \{/,
    '_reset must keep the draft while a capture round trip is open');
  const guarded = reset.slice(reset.indexOf('if (!captureInFlight) {'), reset.indexOf('setComposerLocked(false)'));
  for (const kept of ["feedbackText.value = ''", "feedbackTitle.value = ''", "feedbackStatus.classList.add('hidden')"]) {
    assert.ok(guarded.includes(kept), `${kept} belongs inside the captureInFlight guard`);
  }
  // The flag is released whatever the attempt did, or the dialog would never
  // clear again.
  assert.match(controller, /captureInFlight = false;\n\s*clearCaptureDraft\(\);/);
});

// ── A share the browser never answers ─────────────────────────────────────
//
// Firefox on a Mac hands the choice to the system picker, and a Firefox that
// has been running a while can take "Share This Window" and never settle
// getDisplayMedia. The dialog waited on it with both attach buttons disabled,
// and captureInFlight (set at the start of the attempt) stayed true for the
// life of the page, so no later close cleared the dialog again.

test('a display capture waits with Photos still usable, and only a suspension sets captureInFlight', () => {
  const round = controller.slice(
    controller.indexOf('const runCapture = async'),
    controller.indexOf("screenshotBtn.addEventListener('click'"),
  );
  const beforeHide = round.slice(0, round.indexOf('const hideDialog = () => {'));
  assert.match(beforeHide, /screenshotBtn\.disabled = true;/);
  assert.doesNotMatch(beforeHide, /setScreenshotActionsDisabled\(true\)/,
    'the Photos button stays usable until the dialog actually goes');
  assert.doesNotMatch(beforeHide, /captureInFlight = true/,
    'a close before the grant is the viewer\'s own and must close for real');
  const hide = round.slice(round.indexOf('const hideDialog = () => {'), round.indexOf('const restoreDialog = () => {'));
  assert.match(hide, /setScreenshotActionsDisabled\(true\);\n\s*captureInFlight = true;\n\s*suspended = true;/);
  // Released, and the stash cleared, only by the attempt that set them: an
  // attempt given up for Photos must not clear the stash Photos just armed.
  assert.match(round, /if \(suspended\) \{\n\s*captureInFlight = false;\n\s*clearCaptureDraft\(\);\n\s*\}/);
});

test('choosing an image or resetting the row gives up the unanswered share', () => {
  assert.match(controller, /let pendingCapture = null;/);
  assert.match(controller, /const resetScreenshotState = \(\) => \{\n\s*abandonPendingCapture\(\);/,
    'every close, open and send resets the row, and with it the wait');
  const picker = controller.slice(
    controller.indexOf("screenshotPickerBtn.addEventListener('click'"),
    controller.indexOf("screenshotInput.addEventListener('change'"),
  );
  assert.ok(picker.indexOf('abandonPendingCapture()') > 0
    && picker.indexOf('abandonPendingCapture()') < picker.indexOf('stashCaptureDraft()'),
    'the share is given up before Photos opens');
  // Given up is not a failure: nothing is said.
  assert.match(controller, /if \(err && err\.code === 'abandoned'\) \{\n\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*\} else if \(err && err\.code === 'denied'\)/);
});

test('a long wait says what to do, and the line goes once the browser answers', () => {
  assert.match(controller, /const CAPTURE_WAIT_HINT_MS = 10 \* 1000;/);
  assert.match(controller, /t\('dialogs:feedback\.capture\.waiting'\)/);
  assert.equal(message('dialogs:feedback.capture.waiting'),
    'Still waiting for your browser to share the screen. If you already chose what to share and nothing happened, restart the browser, or choose an image instead. Your feedback is safe.');
  const round = controller.slice(
    controller.indexOf('const runCapture = async'),
    controller.indexOf("screenshotBtn.addEventListener('click'"),
  );
  // Same ownership rule as paintQueueState: only its own line is cleared.
  assert.match(round, /if \(waitHintText && feedbackStatus\.textContent === waitHintText\) feedbackStatus\.classList\.add\('hidden'\);/);
  assert.match(round, /const hideDialog = \(\) => \{\n\s*if \(modalHidden\) return undefined;\n\s*settleWait\(\);/);
  assert.match(round, /\} finally \{\n\s*settleWait\(\);/);
});

test('a share far smaller than the page is named, not reported as a locate failure', () => {
  assert.match(controller, /err\.code === 'wrong_surface'/);
  assert.match(controller, /t\('dialogs:feedback\.capture\.smallWindow'\)/);
  assert.match(message('dialogs:feedback.capture.smallWindow'), /^That was a small window, not this page\./);
});

test('every capture failure says the feedback itself is safe', () => {
  // The screenshot is retakeable; the paragraph the user just typed is not.
  const round = controller.slice(
    controller.indexOf('const runCapture = async'),
    controller.indexOf("screenshotBtn.addEventListener('click'"),
  );
  const notices = round.match(/showFeedbackNotice\([^;]*\);/g) || [];
  assert.ok(notices.length >= 5, `every capture failure branch should be found: ${notices.length}`);
  // Each notice names its message; the catalog holds the words.
  const said = notices.map((notice) => {
    const id = /showFeedbackNotice\(t\('(dialogs:feedback\.[\w.]+)'\)/.exec(notice);
    assert.ok(id, `capture notice reads a catalog message: ${notice}`);
    return message(id[1]);
  });
  for (const text of said) {
    assert.match(text, /your feedback is safe/i, `capture notice should reassure: ${text}`);
  }
  // And one of them says it in the exact words dapp.json's check looks for.
  assert.ok(said.some((text) => text.includes('your feedback is safe')),
    'the native-failure branch carries the lowercase phrase /?shot=feedback-capture-failed asserts');
});

test('the caret comes back where the user left it', () => {
  assert.match(controller, /document\.activeElement === feedbackText/);
  assert.match(controller, /feedbackText\.setSelectionRange\(caretStart, caretEnd\)/);
  // …inside restoreDialog, so it runs on the failure path too, not only when
  // a blob actually arrived.
  const restore = controller.slice(
    controller.indexOf('const restoreDialog = () => {'),
    controller.indexOf('let blob;'),
  );
  assert.match(restore, /resumeDialog\(\)/);
  assert.match(restore, /if \(caretWasHere\) requestAnimationFrame\(\(\) => restoreCaret\(2\)\)/,
    'the caret is re-claimed across frames — the kit focuses the card one frame after it presents');
});

test('a capture that kills the page leaves the words in sessionStorage', () => {
  assert.match(controller, /const CAPTURE_DRAFT_KEY = 'usernode\.feedbackCaptureDraft'/);
  // Text only — never the screenshot bytes, never the collected app state.
  const stash = controller.slice(controller.indexOf('const stashCaptureDraft'), controller.indexOf('const clearCaptureDraft'));
  assert.match(stash, /description,\n\s*title,\n\s*titleDirty,\n\s*target: feedbackTarget,/);
  assert.ok(!/screenshotBlob|screenshotId/.test(stash), 'the stash must stay text-only');
  // Armed before the page can die: the native suspend, and the camera roll.
  assert.match(controller, /stashCaptureDraft\(\);\n\s*const exited = suspendDialog\(\);/);
  assert.match(controller, /stashCaptureDraft\(\);\n\s*screenshotInput\.click\(\);/);
  // Ignored once stale, and never written from a ?shot= route (a synthetic
  // draft must not follow the reviewer into a real session).
  assert.match(controller, /CAPTURE_DRAFT_MAX_AGE_MS = 10 \* 60 \* 1000/);
  assert.match(controller, /Date\.now\(\) - draft\.savedAt > CAPTURE_DRAFT_MAX_AGE_MS/);
  assert.match(controller, /const onShotRoute = \(\)/);
  assert.match(stash, /if \(onShotRoute\(\)\) return;/);
});

test('the stash is handed back on the next open, and announced at boot', () => {
  const open = controller.slice(controller.indexOf('Feedback._open = (opts = {}) => {'));
  const rescue = open.indexOf('const rescued = readCaptureDraft()');
  assert.ok(rescue > 0, '_open should read the capture stash');
  // After the outbox's own hand-back, and only into an untouched field —
  // the same "live text always wins" rule.
  assert.ok(rescue > open.indexOf('FeedbackQueue.takeFailed()'),
    'the outbox hand-back keeps its place; the capture rescue follows it');
  assert.match(open, /if \(!feedbackText\.readOnly && !feedbackText\.value\.trim\(\)\) \{/);
  assert.match(open, /feedbackText\.value = rescued\.description;/);
  // Read once, so a rescue the user ignored does not keep reappearing.
  assert.match(open, /const rescued = readCaptureDraft\(\);\n\s*if \(rescued\) \{\n\s*clearCaptureDraft\(\);/);
  // Boot notice, published like App.openFeedbackModal. Fired from BOTH ends
  // because hydration and /api/auth/me race: enterAuthed usually runs before
  // this island wires up, a slow bundle reverses it, and the once-per-boot
  // flag makes whichever lands second a no-op.
  assert.match(controller, /App\.noticeRescuedFeedbackDraft = \(\) => \{/);
  assert.match(controller, /if \(bootDraftAnnounced \|\| !App\.user\) return;/);
  assert.match(controller, /bootDraftAnnounced = true;/);
  assert.match(controller, /PlatformUI\?\.toast\?\.\(/);
  assert.match(controller, /\n  App\.noticeRescuedFeedbackDraft\(\);/,
    'init() announces too, for the boot where it publishes after enterAuthed');
  const app = read('public/js/app.js');
  assert.match(app, /App\.noticeRescuedFeedbackDraft\?\.\(\)/);
  // And dropped the moment the draft is genuinely consumed.
  assert.equal((controller.match(/clearCaptureDraft\(\)/g) || []).length >= 5, true);
});

// ── #2346: the screenshot was a picture of the feedback dialog ────────────
//
// Since #1474 the suspended dialog's card rides the kit's exit animation
// rather than vanishing on the close tick, but the native capture still
// waited only two animation frames — so the phone photographed the dialog
// mid-fade. The capture now waits for the exit (bounded), then for the paint.
// tests/dialog-suspend-exit.test.js runs the other half: that suspend()'s
// promise really does resolve at the end of the exit.

// The controller's own exports, bundled as they ship. screenshot-select.js is
// stubbed out: it is imported for its `window.ScreenshotSelect` side effect,
// and its CommonJS branch would otherwise replace this bundle's exports.
const loadCapture = () => loadTsx('frontend/src/features/dialogs/feedback-controller.js', {
  stubs: { './screenshot-select': {} },
});

test('a native capture waits for the dialog to finish leaving before it shoots', async () => {
  const { captureBehindHiddenDialog } = loadCapture();
  const events = [];
  let finishExit;
  const hide = () => {
    events.push('suspend');
    return new Promise((resolve) => { finishExit = resolve; });
  };
  const waitForPaint = async () => { events.push('paint'); };
  const capture = async () => { events.push('capture'); return 'blob'; };

  const shot = captureBehindHiddenDialog(hide, capture, waitForPaint, 5000);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(events, ['suspend'], 'nothing is photographed while the dialog is still leaving');

  events.push('exited');
  finishExit();
  assert.equal(await shot, 'blob');
  assert.deepEqual(events, ['suspend', 'exited', 'paint', 'capture']);
});

test('the wait for the exit is bounded', async () => {
  const { captureBehindHiddenDialog, DIALOG_EXIT_WAIT_MS } = loadCapture();
  const events = [];
  const neverExits = () => { events.push('suspend'); return new Promise(() => {}); };
  const started = Date.now();
  const blob = await captureBehindHiddenDialog(
    neverExits,
    async () => { events.push('capture'); return 'blob'; },
    async () => { events.push('paint'); },
    30,
  );
  assert.equal(blob, 'blob', 'an exit that never lands still gets a screenshot');
  assert.deepEqual(events, ['suspend', 'paint', 'capture']);
  assert.ok(Date.now() - started < 1000, 'after the bound, not never');
  // Long enough to cover the kit's 300ms exit fallback; short enough that
  // ?shot=feedback-capture-failed has the dialog restored well before its
  // dapp.json checks give up looking.
  assert.equal(DIALOG_EXIT_WAIT_MS, 600);
});

test('a dialog with no controller to wait on is captured straight away', async () => {
  const { captureBehindHiddenDialog } = loadCapture();
  const started = Date.now();
  // suspendDialog() before hydration: `dialogController()?.suspend()` is undefined.
  const blob = await captureBehindHiddenDialog(() => undefined, async () => 'blob', async () => {});
  assert.equal(blob, 'blob');
  assert.ok(Date.now() - started < 300, 'no bound is spent when there is nothing to wait for');
});

test('the capture round trip goes through that sequence, and suspend hands back its promise', () => {
  assert.match(controller, /function suspendDialog\(\) \{ return dialogController\(\)\?\.suspend\(\); \}/);
  const round = controller.slice(
    controller.indexOf('const runCapture = async'),
    controller.indexOf("screenshotBtn.addEventListener('click'"),
  );
  assert.match(round, /return exited;/, 'hideDialog returns the suspension\'s exit');
  assert.match(round,
    /if \(nativeAttempt\) \{\n\s*blob = await captureBehindHiddenDialog\(hideDialog, capture, waitForHiddenDialogPaint\);/,
    'the native attempt waits for the exit before the bridge call');
  assert.doesNotMatch(round, /hideDialog\(\);\n\s*await waitForHiddenDialogPaint\(\);/,
    'two frames alone photograph the dialog mid-fade (#2346)');
});
