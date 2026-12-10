'use strict';

// A request's page, like a private thread with Homeroom bot (8 Dec 2026):
// the five steps in its head card, and its next step again where its
// discussion ends. The private thread's own contract is pinned by
// tests/thread-every-step.test.js; this pins the request page's half,
// without a browser and without a database.
//
// What this pins:
//   1. Where a request stands among Ask · Plan · Build · Vote · Live, read off
//      its stored standing and its thread's changes (request-steps.ts).
//   2. The head card draws the private thread's own step line as a row under
//      its title, all green once live; app.css wraps the head onto it and,
//      tightened, keeps the bars and drops their names.
//   3. The foot is drawn again where the discussion ends (`#gc-thread-next`),
//      without the foot's own class or data attributes; a change being built
//      gets that copy alone.
//   4. While the plan waits for Build it, it is Homeroom bot's post there,
//      with Give input on the plan and Build it under it; the card's foot
//      offers See the plan; a reply quoting the plan says so in the box.
//
// Run with: node --test tests/request-thread-steps.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderComponent, renderToHtml, createElement } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const TOPIC = 'frontend/src/features/dev-board/topic';
const STEPS = `${TOPIC}/request-steps.ts`;
const HEAD = `${TOPIC}/request-head.tsx`;
const CARD = `${TOPIC}/thread-card.tsx`;
const PLAN = `${TOPIC}/request-plan.tsx`;
const LINE = 'frontend/src/features/messages/thread-changes.tsx';

test('where a request stands among the five steps, off its standing and its changes', () => {
  const { requestSteps } = loadTsx(STEPS);
  const at = (stage, changes = [], closed = false) => requestSteps({ standing: stage ? { stage } : null, changes, closed });
  const plain = (step, extra = {}) => ({ step, live: false, busy: false, ...extra });
  // Just asked, planning, or waiting on its person: Plan is where it is.
  assert.deepEqual(at('reading'), plain('plan'));
  assert.deepEqual(at('planning'), plain('plan'));
  assert.deepEqual(at('waiting_for_you'), plain('plan'));
  // Being built or checked: Build.
  assert.deepEqual(at('building', [{ state: 'underway' }]), plain('build'));
  assert.deepEqual(at('checking', [{ state: 'underway' }]), plain('build', { busy: true }));
  // Stopped: at Build once a change was made, else at Plan.
  assert.deepEqual(at('stopped', [{ state: 'underway' }]), plain('build'));
  assert.deepEqual(at('stopped'), plain('plan'));
  assert.deepEqual(at('up_for_vote', [{ state: 'review' }]), plain('vote'));
  // Going live is at Live, not yet done; live is every step done.
  assert.deepEqual(at('going_live', [{ state: 'merged', liveAt: null }]), { step: 'live', live: false, busy: true });
  assert.deepEqual(at('live', [{ state: 'merged', liveAt: '2026-12-06T10:09:00Z' }]), { step: 'live', live: true, busy: false });
  // A merged change is newer than the row, once nothing else in the thread is going.
  assert.deepEqual(at('up_for_vote', [{ state: 'merged' }]), { step: 'live', live: true, busy: false });
  assert.deepEqual(at('up_for_vote', [{ state: 'merged', liveAt: null }]), { step: 'live', live: false, busy: true });
  assert.deepEqual(at('up_for_vote', [{ state: 'merged' }, { state: 'review' }]), plain('vote'), 'a second change still going is the row\'s to say');
  // Closed with nothing live: no line. Closed once it went live: every step done.
  assert.equal(at('closed'), null);
  assert.equal(at('reading', [], true), null);
  assert.deepEqual(at('closed', [{ state: 'merged' }], true), { step: 'live', live: true, busy: false });
  // An older server sent no standing: the changes say how far it came.
  assert.deepEqual(at(null), plain('plan'));
  assert.deepEqual(at(null, [{ state: 'underway' }]), plain('build'));
  assert.deepEqual(at(null, [{ state: 'review' }]), plain('vote'));
});

test('the head card draws the private thread\'s step line under its title, green once live', () => {
  const line = (step, live = false) => renderComponent(LINE, 'StepLine', { change: { step, turn: live ? 'live' : 'waiting', busy: false } });
  // The private thread's own line: five bars with their names, the current one marked.
  const plan = line('plan');
  assert.match(plan, /<ol class="thread-change-steps" aria-label="[^"]+" data-thread-change-steps="">/);
  assert.equal((plan.match(/class="thread-change-step"/g) || []).length, 5);
  assert.match(plan, /data-step-key="ask" data-state="done"/);
  assert.match(plan, /data-step-key="plan" data-state="now" aria-current="step"/);
  assert.match(plan, /data-step-key="live" data-state="next"/);
  assert.doesNotMatch(line('live', true), /data-state="(now|next)"/, 'live: every step done');

  // The head card takes it as a row after everything else.
  const { ThreadHeadCard } = loadTsx(`${TOPIC}/thread-head.tsx`);
  const head = renderToHtml(createElement(ThreadHeadCard, {
    tile: createElement('span', { className: 'dev-thread-bar-tile' }),
    title: createElement('div', { className: 'messages-thread-name' }, 'Night theme'),
    menu: createElement('button', { className: 'messages-thread-action' }),
    below: createElement('div', { className: 'dev-thread-head-steps' }, 'steps'),
  }));
  assert.match(head, /Night theme<\/div><\/div><button class="messages-thread-action"><\/button><div class="dev-thread-head-steps">steps<\/div><\/header>/);
  assert.match(renderToHtml(createElement(ThreadHeadCard, { tile: null, title: 'x' })), /<\/div><\/header>$/, 'no row without one');

  const src = read(HEAD);
  assert.match(src, /below=\{steps \? \(\s*<div className="dev-thread-head-steps" data-request-steps=\{steps\.step\} data-live=\{steps\.live \? '' : undefined\}>\s*<StepLine change=\{\{ step: steps\.step, turn: steps\.live \? 'live' : 'waiting', busy: steps\.busy \}\} \/>/);
  assert.match(src, /holding \? null : requestSteps\(\{ standing, changes: layout\.changes, closed: !!r\.status\.closed \}\)/, 'not while the thread is still being read');
  assert.match(src, /<RequestBar r=\{r\} pill=\{pill\} threadMenu=\{threadMenu\} title=\{shownTitle\} steps=\{steps\} \/>/);
  // 10 Dec 2026: `inline` draws the same line with spans, for a held bar (a button).
  assert.match(read(LINE), /export function StepLine\(\{ change, inline = false \}: \{ change: Pick<ThreadChange, 'step' \| 'turn' \| 'busy'>; inline\?: boolean \}\)/);

  const css = read('public/css/app.css');
  assert.match(css, /\.messages-thread-header:has\(> \.dev-thread-head-steps\) \{ flex-wrap: wrap; row-gap: 8px; \}/, '8px under the title');
  assert.match(css, /\.dev-thread-head-steps \{ flex: 0 0 100%; order: 99; min-width: 0; \}/);
  assert.match(css, /\.dev-thread-head-steps\[data-live\] \.thread-change-step \.thread-change-seg \{ background: var\(--state-ok\); \}/);
  // Tightened: the bars stay, thinner, and their names go.
  assert.match(css, /\.dev-request\[data-thread-head-tight\] \.dev-thread-head-steps \.thread-change-step-name \{ display: none; \}/);
  assert.match(css, /\.dev-request\[data-thread-head-tight\] \.dev-thread-head-steps \.thread-change-seg \{ height: 4px; \}/);
});

test('a change\'s own page draws the same line, off the phase its foot reads', () => {
  const { changeSteps } = loadTsx(STEPS);
  // A change is built already, so it is never before Build.
  assert.deepEqual(changeSteps('testing'), { step: 'build', live: false, busy: true });
  assert.deepEqual(changeSteps('failed'), { step: 'build', live: false, busy: false });
  // Waiting on votes, or with the votes it needs: Vote.
  assert.deepEqual(changeSteps('vote'), { step: 'vote', live: false, busy: false });
  assert.deepEqual(changeSteps('approved'), { step: 'vote', live: false, busy: false });
  // Merging is at Live, not yet done; stalled on its way out is there too.
  assert.deepEqual(changeSteps('going'), { step: 'live', live: false, busy: true });
  assert.deepEqual(changeSteps('stuck'), { step: 'live', live: false, busy: false });
  assert.deepEqual(changeSteps('live'), { step: 'live', live: true, busy: false });
  // Closed: it went no further, and its pill says how it ended.
  assert.equal(changeSteps('closed'), null);

  // The head card takes it as the request's does: the same row, the same line.
  const src = read(`${TOPIC}/change-head.tsx`);
  assert.match(src, /const steps = changeSteps\(phaseOf\(v\)\);/);
  assert.match(src, /below=\{steps \? \(\s*<div className="dev-thread-head-steps" data-change-steps=\{steps\.step\} data-live=\{steps\.live \? '' : undefined\}>\s*<StepLine change=\{\{ step: steps\.step, turn: steps\.live \? 'live' : 'waiting', busy: steps\.busy \}\} \/>\s*<\/div>\s*\) : null\}/);
});

test('the foot is drawn again where the discussion ends, without the foot\'s own class or data attributes', () => {
  const { FootCopyView, ThreadFoot } = loadTsx(CARD);
  const button = createElement('button', { type: 'button', className: 'dev-request-primary', 'data-thread-foot-build': '' }, 'Build it');
  const copy = renderToHtml(createElement(FootCopyView, {
    what: 'vote', tone: null, headline: 'Up for a vote', sub: '1 of 2 yes', pct: 50, busy: false, status: false,
  }, button));
  assert.match(copy, /^<div class="dev-thread-next" data-thread-next="vote" role="group" aria-label="Up for a vote"><div class="dev-thread-foot-st"><b class="dev-thread-foot-head">Up for a vote<\/b><span class="dev-thread-foot-sub">1 of 2 yes<\/span><span class="dev-thread-foot-bar" aria-hidden="true"><i style="width:50%"><\/i><\/span><\/div><div class="dev-thread-foot-acts"><button/);
  assert.doesNotMatch(copy, /class="dev-thread-foot"|data-thread-foot=/, 'whatever looks for the foot finds the foot');
  assert.doesNotMatch(copy, /role="status"/, 'the foot already announces it');
  // Alone (a change still being built), it is the status.
  assert.match(renderToHtml(createElement(FootCopyView, { what: 'building', tone: null, headline: 'Building', sub: null, pct: null, busy: false, status: true })),
    /<div class="dev-thread-foot-st" role="status"><b class="dev-thread-foot-head">Building<\/b><\/div><\/div>$/);
  // With no host the foot is as it was.
  const foot = renderToHtml(createElement(ThreadFoot, { what: 'vote', headline: 'Up for a vote' }, button));
  assert.match(foot, /^<div class="dev-thread-foot" data-thread-foot="vote" role="group">/);
  assert.doesNotMatch(foot, /dev-thread-next/);

  const card = read(CARD);
  assert.match(card, /if \(mirrorOnly\) return copy;/);
  assert.match(card, /return createPortal\(<FootCopyView \{\.\.\.view\} \/>, host\);/);
  // The host: a request's page only, after its replies.
  const shell = read('frontend/src/features/group-chat/thread-shell.tsx');
  assert.match(shell, /<div id="gc-thread-messages" \/>[\s\S]{0,400}\{change \|\| decision \? null : <div id="gc-thread-next" className="dev-request-next" \/>\}\s*<\/ThreadPage>/);
  // The request's own foot, the foot of its one change, or the request's foot alone while that change is built.
  const head = read(HEAD);
  assert.match(head, /const next = host\('gc-thread-next'\);/);
  assert.match(head, /mirror=\{planPosted \|\| layout\.changes\.length \? null : next\} seePlan=\{planPosted\}/);
  assert.match(head, /\) : building \? \(\s*<RequestFoot s=\{r\.status\} specs=\{specs\} standing=\{standing\} yours=\{yours\} track=\{track\} echo=\{echo\} mirror=\{next\} mirrorOnly \/>/);
  assert.match(head, /layout\.changes\[0\]\.state === 'underway'/);
  assert.match(read(`${TOPIC}/thread-changes.tsx`), /mirror=\{thread\.card && sole \? thread\.next \|\| null : null\}/, 'one change on its own, never a ballot');
  assert.match(read(`${TOPIC}/change-head.tsx`), /float=\{floating\}\s+mirror=\{mirror\}/);

  const css = read('public/css/app.css');
  assert.match(css, /\.dev-request-next:empty \{ display: none; \}/);
  assert.match(css, /#gc-thread-next:not\(:empty\) \{\s+min-width: 0;\s+max-width: 900px;\s+margin-inline: auto;\s+padding: 0 16px calc\(12px \+ var\(--composer-tuck, 0px\) \+ var\(--composer-reach, 0px\)\);/, 'the discussion card runs on under it to the reply box, as wide as the replies card');
  assert.match(css, /\.dev-thread-next \{ display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; padding-top: 12px; border-top: 1px solid var\(--one-line\); \}/);
  assert.match(css, /#gc-thread-next \{ grid-column: 1; grid-row: 3; \}/, 'on a wide page, in the cards\' column under the replies');
});

test('the waiting plan is Homeroom bot\'s post where the discussion ends, and the card\'s foot offers See the plan', () => {
  const card = loadTsx(PLAN);
  const waiting = card.planFromRead({ plan: {
    runId: 4436, state: 'waiting', title: 'Night theme', summary: 'A dark green look on all six screens.',
    lines: [{ n: 1, text: 'Settings gets a switch.' }], choices: [], spec: null, postId: 31, requester: 'maya', mine: true, changing: false,
  } });
  const ctl = { plan: waiting, busy: false, refused: null, picked: [], pressed: false, pick() {}, build() {}, change() {} };
  const post = renderComponent(PLAN, 'PlanPost', { slug: 'plant-pal', number: 12, ctl });
  assert.match(post, new RegExp(`<article class="messages-message dev-request-plan-post" data-request-plan-post="" tabindex="-1" aria-label="${message('project:topic.request.botPlan.postLabel').replace(/'/g, '&#x27;')}"><img src="/brand/homeroom-mark.png"`));
  assert.match(post, new RegExp(`<span class="messages-message-author">${message('project:topic.request.botPlan.by')}</span>`));
  assert.match(post, /data-request-plan="open"/);
  assert.match(post, /data-request-plan-acts=""><button type="button" class="gc-vote-btn" data-thread-foot-revise="">Give input on the plan<\/button><button type="button" class="dev-request-primary" data-thread-foot-build="">Build it<\/button>/);
  assert.equal(message('project:topic.card.foot.changePlan'), 'Give input on the plan');
  assert.equal(message('project:topic.card.foot.seePlan'), 'See the plan');
  assert.equal(message('project:topic.request.botPlan.by'), 'Homeroom bot');

  const head = read(HEAD);
  assert.match(head, /const planPosted = planShown && !!slug && !!next && planWaitsForBuild\(planCtl\);/);
  assert.match(head, /\{planShown && slug && !planPosted \? <RequestPlan slug=\{slug\} number=\{r\.number\} ctl=\{planCtl\} specs=\{specs\} \/> : null\}/, 'drawn once');
  assert.match(head, /\{planPosted && slug && next \? createPortal\(<PlanPost slug=\{slug\} number=\{r\.number\} ctl=\{planCtl\} specs=\{specs\} \/>, next\) : null\}/);
  assert.match(head, /className=\{yours && !a \? 'dev-request-primary' : 'gc-vote-btn'\}\s+data-thread-foot-see-plan=""\s+onClick=\{\(event\) => \{ showPlanPost\(event\.currentTarget, !reducedMotion\(\)\); \}\}/);
  const plan = read(PLAN);
  assert.match(plan, /const page = from\?\.closest\('\.dev-request'\) \|\| null;/, 'found from the press, never by a document-wide id');
  assert.match(plan, /waitingPlanPost\.set\(\{ postId \}\);/);

  // A reply quoting the waiting plan is input on it, and the box says so; a plain reply is not heard by the bot.
  const composer = read('frontend/src/features/group-chat/composer.tsx');
  assert.match(composer, /const onPlan = !!staged && staged\.source === 'message' && Number\(staged\.refMsgId\) === plan;/);
  assert.match(composer, /placeholder: onPlan \? t\('chat:group\.composer\.planInput'\) : placeholder,/);
  assert.equal(message('chat:group.composer.planInput'), 'Give input on the plan…');
});
