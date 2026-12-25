/**
 * #4453 — a request's page, drawn as the thread Messages opens beside a
 * message: the request is the root post, and its replies follow it in
 * `#gc-thread-messages` (../../group-chat/transcript.tsx, `RequestRows`).
 *
 * This is the head: everything the ISSUE ROW says. It renders into
 * `#gc-thread-head`, which the thread shell's request layout puts at the top
 * of its scroller, and portals one more piece into that layout's other
 * empty hosts (../../group-chat/thread-shell.tsx `RequestShell`; its
 * `#gc-thread-back` held the full page's "‹ Workshop" chip until stage 6):
 *
 *   - `#gc-thread-bar`: the sheet's header, "Request #N", the category in
 *     plain words, and the ⋯ disc. Its rows are the card menu's
 *     (`AppView._registerCardMenu`), so the disc carries `data-card-menu` and
 *     the document-level handler opens it, as a card's ⋯ does.
 *
 * Then, in the root post: who asked and when, the title, the request in its
 * own words as a quote folded at four lines, the card that says where it
 * stands, and one card per spec (`requestThreadStore`, which the stream
 * publishes, since the specs are posted in it).
 *
 * 31 Oct 2026: a plan a change was built from (the same session) is drawn
 * with that change, not in the list of plans (./thread-changes.tsx). And
 * the ⋯ lists the thread's own rows (./thread-menu.ts): Build it with your
 * own Claude Code, which opens its panel here, then Notify me / Mute and
 * the moves (./thread-items.tsx).
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { reducedMotion } from '../../../lib/reduced-motion';
import type { FormEvent, MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { useInnerHtml } from '../../../lib/html';
import { InlineError } from '../../apps/load-error';
import { plainErrorText } from '../../../lib/error-text';
import { RichMessage, useMessages } from '../../../lib/i18n/react';
import { t as translate } from '../../../lib/i18n/runtime';
import { useStoreState } from '../../../lib/use-store-state';
import { ISSUE_BODY_MAX } from '../../../lib/issue-body-limit';
import { Button } from '@/components/ui/button';
import { ChevronDownIcon } from '@/components/ui/icons';
import { Textarea } from '@/components/ui/textarea';
import { useInlineImageViewer } from '../../image-viewer/image-viewer';
import { ChangeTag, TitleContent } from '../card/dev-card';
import type { StatusPillState } from '../card/model';
import { normalizeBotTrack } from '../../messages/api';
import { normalizeWorkState, type Standing, type WorkState } from '../../../lib/work-state';
import { TrackCard, trackEyebrow, trackLinks } from '../../messages/bot-track';
import { PlanPost, PlanRefused, RequestPlan, planBuildLabel, planWaitsForBuild, showPlanPost, useRequestPlan } from './request-plan';
import type { RequestStatusView, RequestView } from './model';
import { TranslateNote, useTranslate } from '../../messages/translate';
import { ThreadHeadCard } from './thread-head';
import { requestSteps, type RequestSteps } from './request-steps';
import { StepLine } from '../../messages/thread-changes';
import {
  openRequestSpec,
  publishRequestChanges,
  requestThreadStore,
  type RequestAsk,
  type RequestSpecCard,
} from './request-model';
import { FootAsk } from './request-ask';
import { requestShots, togglePinShot } from './request-shots';
import { leadRow, newestPlan, requestRail, type RailOpen } from './rail-model';
import { projectChangesOnGithub } from '../../../lib/change-ref';
import { closeStep, openStep, useLead, useOpenStep, useParts } from './step-store';
import { StatusCard, StatusHead, StatusVoteRow, bringIntoThread, goToStatus, joinButton, useStatusViewer, type StatusButtons } from './status-card';
import { useActionPlaces } from './action-places';
import { statusView } from './status-card-model';
import { failedChecks, failedTitle } from './card-model';
import { changeButtons, changeCan, mayStop, stopButton, voteButtons } from './status-parts';
import { closePassedStatus, decisionStatus, useClosePassed, useDecisionVote } from './decision-vote';
import { shortDate } from '../../../lib/timestamp';
import { StepLayer, ThreadBarTile, ThreadCardContext, ThreadFoot, ThreadKicker, WordsBy, threadProjectName } from './thread-card';
import { ThreadExits, ThreadShowList } from './thread-exits';
import { ThreadItems, pageSlug, useThreadPayload } from './thread-items';
import { ThreadChanges, ChangeSectionSkeleton, letterOf } from './thread-changes';
import { ballotOf, loneCloseVote, requestPill, threadLayout, type ThreadHere } from './thread-model';
import { ThreadRail } from './thread-rail';
import { rereadOnChangeNews } from './change-detail-refresh';
import { CardMenuButton } from './thread-menu-host';
import { ThreadRootPost } from './thread-root';
import { saveIssueBody } from './topic-head';
import { OwnAgentLink } from './own-agent-link';
import { canReport, requestMenuKey, useReportRow, useThreadMenu } from './thread-menu';
import { holdTopInView, isVotesInViewAsked } from './votes-in-view';
import { dotLine } from './topic-page';
import { threadApp } from './thread-app';

function appView(): any {
  return typeof window !== 'undefined' ? (window as any).AppView : null;
}

function call(fn: string, args: unknown[] = []): void {
  const av = appView();
  if (av && typeof av[fn] === 'function') av[fn](...args);
}

/**
 * A change's own section on its request's page, brought into view; a change
 * folded under the ballot is opened first.
 */
function showChangeSection(id: number): void {
  if (typeof document === 'undefined') return;
  const section = document.querySelector<HTMLElement>(`#gc-thread-head [data-thread-change="${id}"]`);
  if (!section) return;
  if (section.getAttribute('data-thread-fold') === 'shut') {
    section.querySelector<HTMLElement>(`[data-thread-fold-toggle="${id}"]`)?.click();
  }
  section.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

/** One of the layout's empty hosts, or null when the shell is not the request layout. */
function host(id: string): Element | null {
  return typeof document === 'undefined' ? null : document.getElementById(id);
}

/** The thread's reply box, brought into view and focused (the status card's Add a detail). */
function focusReplyBox(): void {
  const input = typeof document === 'undefined' ? null : document.getElementById('gc-thread-input') as HTMLTextAreaElement | null;
  input?.scrollIntoView?.({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
  input?.focus?.({ preventScroll: true });
}

/**
 * #6081: translated words as the markup RequestWords draws. The same
 * markdown renderer the request's own words go through, and the same wrapper
 * `_issueBodyHtml` gives them, so a translated request looks like the one it
 * replaces.
 */
function translatedWords(markdown: string): string {
  const renderer = typeof window !== 'undefined' ? window.PlatformMarkdown : null;
  if (!renderer?.render) {
    const escaped = markdown.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
    return `<div class="dev-issue-body">${escaped}</div>`;
  }
  const rendered = renderer.render(markdown, { images: true });
  const mentions = typeof window !== 'undefined' ? (window as any).renderRequestMentions : null;
  return `<div class="dev-issue-body">${mentions ? mentions(rendered) : rendered}</div>`;
}

/**
 * #6962: whether text carries any markdown worth rendering — a heading, a
 * list item, a quote, bold or italic, code, or a link. A single `*` used as
 * multiplication ("5 * 3") is not emphasis; emphasis needs a non-space after
 * its opening mark and a closing mark.
 */
export function hasMarkdown(text: string): boolean {
  if (!text) return false;
  return /^\s*(?:#{1,6} |[-*+] |> |\d+[.)] )/m.test(text)
    || /\*\*(?=\S)[\s\S]*?\S\*\*/.test(text)
    || /(?<![\w*])__(?=\S)[\s\S]*?\S__(?![\w_])/.test(text)
    || /(?:^|[^*\w])\*(?=\S)[^*\n]*?\S\*(?!\*)/.test(text)
    || /(?:^|[^_\w])_(?=\S)[^_\n]*?\S_(?![\w_])/.test(text)
    || /`[^`\n]+`/.test(text)
    || /\[[^\]\n]+\]\([^)\s]+\)/.test(text);
}

/**
 * Homeroom bot's summary, as the markup RequestWords draws. Text with
 * formatting goes through the same renderer the asker's words do (#6962), so
 * bold, lists and links read as such; plain text keeps its escaped,
 * paragraph-per-line markup unchanged.
 */
export function summaryWords(text: string): string {
  if (hasMarkdown(text)) return translatedWords(text);
  const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const paragraphs = text.split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line) => `<p>${escape(line)}</p>`).join('');
  return `<div class="dev-issue-body">${paragraphs}</div>`;
}

/**
 * The sheet's header: what this is, the category, and everything else
 * behind ⋯. #6019: where the request's work stands rides beside its number,
 * as a change's status pill rides beside "Change #N" (./change-head.tsx
 * ChangeBar), once its thread is read (`pill`).
 */
export function RequestBar({ r, pill = null, threadMenu: threadRows = false, title = null, steps = null, shortcut = null }: {
  r: RequestView;
  pill?: StatusPillState | null;
  /** Before ⋯: the head's copy of the main action, or how the viewer voted (./status-card.tsx StatusHead; 10 Dec 2026, the shortcut to it). */
  shortcut?: ReactNode;
  /** 8 Dec 2026: how far it has come, the five steps under the title (./request-steps.ts). */
  steps?: RequestSteps | null;
  /** The thread has ⋯ rows of its own (./thread-menu.ts): the ⋯ shows even when the request has none. */
  threadMenu?: boolean;
  /** #6081: the title as the page shows it, translated when the reader asked; the request's own otherwise. */
  title?: string | null;
}): ReactNode {
  const t = useMessages('project');
  // #6049: Report is a row for anyone signed in but the asker, so they have a ⋯ too.
  const threadMenu = threadRows || canReport(r.asker);
  // F18 (#5683): the bar names the request itself, under a small-caps line
  // that says its number and, once it is settled, how it ended.
  // 10 Dec 2026: a closed request's pill says Closed, so its line does not.
  const kicker = r.status.stage === 'voted'
    ? t('project:topic.request.bar.kickerDone', { number: r.number })
    : t('project:topic.request.bar.title', { number: r.number });
  const menuKey = r.menuKey || threadMenu ? requestMenuKey(r.menuKey, r.number) : null;
  // #7120: while a vote to close the request is open, the bar says so before
  // the title, so the page's head reads what the vote is about.
  const base = title || r.title;
  const closing = pill?.key === 'close';
  const shown = closing ? t('project:topic.request.bar.closeTitle', { title: base }) : base;
  // 18 Nov 2026: the bar is the thread's head (app.css), as a change's is
  // (./change-head.tsx ChangeBar). 19 Nov 2026: a card that leads with the
  // request's title; the project, the topic, the number and the status are
  // the small line over it, which app.css lays out from these same nodes.
  // 20 Nov 2026: the card every thread page leads with (./thread-head.tsx),
  // measured and tightened as the thread scrolls.
  const where = dotLine([threadProjectName(), r.category]);
  return (
    <ThreadHeadCard
      lead={<ThreadShowList />}
      tile={<ThreadBarTile />}
      line={pill ? (
        <div className="flex min-w-0 items-center gap-2">
          <div className="messages-thread-kicker min-w-0" data-request-kicker="">{kicker}</div>
          <span className="shrink-0" data-request-status={pill.key}><ChangeTag s={pill} /></span>
        </div>
      ) : <div className="messages-thread-kicker" data-request-kicker="">{kicker}</div>}
      title={<div className="messages-thread-name line-clamp-2 dev-request-bar-title">{shown}</div>}
      sub={r.category
        ? <div className="messages-thread-sub" data-request-category="">{where}</div>
        : where ? <div className="messages-thread-sub">{where}</div> : null}
      menu={(
        <>
          {shortcut}
          {menuKey ? (
            <CardMenuButton menuKey={menuKey} label={t('project:topic.request.bar.more')} />
          ) : null}
        </>
      )}
      exits={<ThreadExits />}
      below={steps ? (
        <div className="dev-thread-head-steps" data-request-steps={steps.step} data-live={steps.live ? '' : undefined}>
          <StepLine change={{ step: steps.step, turn: steps.live ? 'live' : 'waiting', busy: steps.busy }} />
        </div>
      ) : null}
    />
  );
}

/** Whole sentences, one after another, as one short paragraph. */
export function sentences(parts: readonly (string | null | undefined | false)[]): string {
  const said = parts.filter((part): part is string => typeof part === 'string' && part !== '');
  if (!said.length) return '';
  return said.reduce((first, second) => translate('project:sentences.pair', { first, second }));
}

/** The curve the sheets move on, and how long the fold takes to open. */
const FOLD_MS = 240;
const FOLD_EASE = 'cubic-bezier(.32, .72, 0, 1)';

/**
 * The fewest lines a fold may hide. Folded, the words show four lines and a
 * "Show more" row under them; a fold that hid one or two lines would stand
 * as tall as the words whole and save nothing, so up to six lines show in
 * full and seven or more fold.
 */
export const FOLD_HIDES_AT_LEAST = 3;

/**
 * One line of the words, in pixels: their computed line height (24px in
 * the card look, 1.5 of the text's own size elsewhere). `normal` is read as
 * the 1.5 the words are set in.
 */
export function wordsLineHeight(style: { lineHeight: string; fontSize: string }): number {
  const lh = parseFloat(style.lineHeight);
  const fs = parseFloat(style.fontSize);
  // A unitless number is a multiple of the font size; a length ends in px.
  if (Number.isFinite(lh) && lh > 0) return /px$/.test(style.lineHeight.trim()) || !(fs > 0) ? lh : lh * fs;
  return Number.isFinite(fs) && fs > 0 ? fs * 1.5 : 0;
}

/**
 * Pure: does folding at four lines hide enough to be worth a "Show more"?
 * `hiddenPx` is what the fold leaves out (the words' whole height less
 * their folded height), `linePx` one line of them. A box with no layout yet
 * (a section that is shut) measures nothing and does not fold. A pixel of
 * slack absorbs the rounding of fractional line heights.
 */
export function foldHidesEnough(hiddenPx: number, linePx: number): boolean {
  if (!(linePx > 0) || !(hiddenPx > 0)) return false;
  return hiddenPx + 1 >= linePx * FOLD_HIDES_AT_LEAST;
}

/**
 * Measure the words both ways and say whether they fold, or null while
 * they have no box. Whole, the paragraphs' last margin falls outside the
 * box; folded, the clamp's box is its own block, so the gap between them is
 * the lines and paragraph breaks the fold would hide. The clamp class is put
 * back as React last rendered it before anything paints.
 */
function measureFold(el: HTMLElement): boolean | null {
  if (typeof window === 'undefined' || !el.getClientRects().length) return null;
  const had = el.classList.contains('line-clamp-4');
  if (had) el.classList.remove('line-clamp-4');
  const whole = el.getBoundingClientRect().height;
  el.classList.add('line-clamp-4');
  const folded = el.getBoundingClientRect().height;
  if (!had) el.classList.remove('line-clamp-4');
  return foldHidesEnough(whole - folded, wordsLineHeight(window.getComputedStyle(el)));
}

/**
 * The request's words, set apart as a quote and folded at four lines when
 * that hides three lines or more (FOLD_HIDES_AT_LEAST). "Show more" (the
 * hub's own reveal, `.dev-ws-reveal-start`) opens it by animating the text's
 * height between the fold and its full length; reduced motion snaps.
 * Whether there is enough to fold is measured before the first paint, and
 * again when the words or the column's width change, so words that fit in
 * six lines show whole, with no clamp and no control under them.
 *
 * Its screenshots (./request-shots.ts): a picture that carries a C
 * comment's pin shows the comment over it, with a button to hide it (#4482);
 * and the screenshots leave the fold and are always shown under it, so
 * "Show more" opens only the words (#4481).
 */
export function RequestWords({ html, translate, note }: {
  html: string;
  /** #6081: the Translate control that sits beside Show more, when the reader may ask. */
  translate?: ReactNode;
  /** The line under the words saying what happened, or how to go back. */
  note?: ReactNode;
}): ReactNode {
  const t = useMessages('project');
  const text = useRef<HTMLDivElement>(null);
  // `t` is the language on screen's: a switch lifts the pictures again, so
  // their "Hide comment" buttons are in its words.
  const { words, shots } = useMemo(() => requestShots(html), [html, t]);
  // Memoised on the strings, so a re-render keeps the nodes, and with them
  // a comment someone hid.
  const inner = useInnerHtml(words);
  const shotsInner = useInnerHtml(shots);
  // #6387: a picture or video keeps a fixed box (app.css) until it has its
  // own shape, so the cards under it do not jump as it loads. The nodes come
  // from `dangerouslySetInnerHTML`, which React does not reconcile, so the
  // attribute it writes is safe.
  const shotBox = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = shotBox.current;
    if (!box) return undefined;
    const cleanups: Array<() => void> = [];
    const settle = (el: Element, ready: () => boolean, events: string[]) => {
      if (ready()) { el.setAttribute('data-shot-ready', ''); return; }
      const done = () => {
        el.setAttribute('data-shot-ready', '');
        off();
      };
      const off = () => { for (const name of events) el.removeEventListener(name, done); };
      for (const name of events) el.addEventListener(name, done);
      cleanups.push(off);
    };
    for (const img of Array.from(box.querySelectorAll<HTMLImageElement>('img.dc-inline-img'))) {
      settle(img, () => img.complete && img.naturalWidth > 0, ['load', 'error']);
    }
    for (const video of Array.from(box.querySelectorAll<HTMLVideoElement>('video.dc-inline-video'))) {
      settle(video, () => video.readyState >= 1, ['loadedmetadata', 'error']);
    }
    return () => { for (const off of cleanups) off(); };
  }, [shots]);
  // `open` is what the clamp says; `shown` is what the button says, which
  // turns with the press rather than when the text has finished moving.
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  // null until measured: the first render keeps the clamp and draws no
  // control (the server's markup), and the layout effect settles it before
  // the first paint. false shows the words whole, with no clamp at all, so
  // no line is ever cut with an ellipsis that nothing opens.
  const [folds, setFolds] = useState<boolean | null>(null);
  const moving = useRef(false);
  useLayoutEffect(() => {
    const el = text.current;
    if (!el || open) return undefined;
    const measure = () => {
      if (moving.current) return;
      const next = measureFold(el);
      if (next !== null) setFolds(next);
    };
    measure();
    // The column's width decides how many lines the words take (a pane
    // resized, a phone turned, a shut section opened); a translation swaps
    // the words, which reruns this. The measure puts the clamp back as it
    // found it, so the observer sees no change of its own making.
    let width = el.getBoundingClientRect().width;
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
      const now = el.getBoundingClientRect().width;
      if (now === width) return;
      width = now;
      measure();
    }) : null;
    watch?.observe(el);
    return () => watch?.disconnect();
  }, [words, open]);
  const toggle = () => {
    const el = text.current;
    if (!el || moving.current) return;
    const opening = !open;
    setShown(opening);
    if (reducedMotion()) { setOpen(opening); return; }
    moving.current = true;
    const from = el.getBoundingClientRect().height;
    // Measure the far end with the clamp off, then run from where it is.
    el.classList.remove('line-clamp-4');
    const to = opening ? el.scrollHeight : Number(el.dataset.folded || from);
    if (opening) el.dataset.folded = String(from);
    el.style.overflow = 'hidden';
    el.style.height = `${from}px`;
    el.getBoundingClientRect();
    el.style.transition = `height ${FOLD_MS}ms ${FOLD_EASE}`;
    el.style.height = `${to}px`;
    let timer = 0;
    const done = (event?: TransitionEvent) => {
      if (event && event.propertyName !== 'height') return;
      el.removeEventListener('transitionend', done);
      window.clearTimeout(timer);
      el.style.transition = '';
      el.style.height = '';
      el.style.overflow = '';
      moving.current = false;
      if (!opening) el.classList.add('line-clamp-4');
      setOpen(opening);
    };
    el.addEventListener('transitionend', done);
    // Settles even where the transition never runs (a hidden tab).
    timer = window.setTimeout(() => done(), FOLD_MS + 80);
  };
  // A picture's "Hide comment" is markup in the words, so its press is
  // taken here; claiming it keeps the image viewer's scope from acting on it.
  const togglePin = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (togglePinShot(event.target, event.currentTarget)) event.preventDefault();
  };
  if (!words && !shots && !translate && !note) return null;
  const showMore = words && (folds === true || open);
  const more = showMore ? (
    <button
      type="button"
      className="dev-ws-reveal dev-ws-reveal-start touch-target-32 dev-request-more"
      aria-expanded={shown}
      onClick={toggle}
    >
      <ChevronDownIcon className="dev-ws-reveal-chev" aria-hidden="true" />
      {shown ? t('project:topic.request.words.showLess') : t('project:topic.request.words.showMore')}
    </button>
  ) : null;
  return (
    <div className="dev-request-ask" onClick={togglePin}>
      {/* PlatformMarkdown.render's output, sanitised where it is built. The
          clamp class is React's; the fold writes the node's height only for
          the length of the animation, and puts the clamp back as it ends so
          React's next render agrees with the DOM. Words that do not fold
          carry no clamp at all. */}
      {words ? <div ref={text} className={`dev-request-ask-text${open || folds === false ? '' : ' line-clamp-4'}`} data-request-words="" dangerouslySetInnerHTML={inner} /> : null}
      {translate ? <div className="mt-1 flex flex-wrap items-center gap-4">{more}{translate}</div> : more}
      {note}
      {shots ? <div ref={shotBox} className="dev-request-shots" data-request-shots="" dangerouslySetInnerHTML={shotsInner} /> : null}
    </div>
  );
}

/** The author's editor for the request's words, opened from ⋯ "Edit request". */
function RequestEditor({ r, onClose }: { r: RequestView; onClose: () => void }): ReactNode {
  const t = useMessages('project');
  const [draft, setDraft] = useState(r.editor.markdown);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const slug = threadApp().loadedSlug;
    if (!slug) { setError(t('project:topic.request.body.unavailable')); return; }
    setSaving(true);
    setError('');
    try {
      await saveIssueBody(slug, r.editor.issue, r.editor.source ? `${r.editor.source}\n\n${draft}` : draft);
      onClose();
      call('_renderTopicHead');
    } catch (err) {
      setError(plainErrorText(err, t('project:topic.request.body.saveFailed')));
    } finally {
      setSaving(false);
    }
  };
  return (
    <form className="mt-2 space-y-3" data-issue-body-editor={r.editor.issue} onSubmit={save}>
      <Textarea
        id="dev-issue-body-input"
        aria-label={t('project:topic.request.editor.label')}
        rows={10}
        maxLength={ISSUE_BODY_MAX}
        width="full"
        box="default"
        className="resize-y"
        value={draft}
        autoFocus
        disabled={saving}
        onChange={(event) => setDraft(event.currentTarget.value)}
      />
      {error ? <InlineError className="text-xs" message={error} /> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="pillNeutral" size="xsText" ink="neutral" onClick={onClose} disabled={saving}>{t('core:common.cancel')}</Button>
        <Button type="submit" variant="pillAccent" size="xsText" disabledStyle="dim" disabled={saving}>{saving ? t('project:topic.request.editor.saving') : t('core:common.save')}</Button>
      </div>
    </form>
  );
}

/**
 * One spec, at its newest version, as a shared item hangs off a message.
 * #4479: a change's page hangs the plan it was built from the same way
 * (./change-head.tsx).
 */
export function SpecCard({ card }: { card: RequestSpecCard }): ReactNode {
  const t = useMessages('project');
  const [loading, setLoading] = useState(false);
  return (
    <div className="messages-object-card dev-request-spec" data-request-spec={card.key}>
      <span className="messages-object-icon" aria-hidden="true">📋</span>
      <div className="min-w-0 flex-1">
        <div className="text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400 font-semibold">{card.version
          ? t(card.ended === 'replaced' ? 'project:topic.request.spec.kickerReplaced'
            : card.ended === 'stopped' ? 'project:topic.request.spec.kickerStopped'
            : 'project:topic.request.spec.kickerVersion', { version: card.version })
          : t('project:topic.request.spec.kicker')}</div>
        <div className="text-base font-semibold text-zinc-900 dark:text-zinc-100 break-words">{card.title}</div>
        <div className="text-sm text-zinc-500 dark:text-zinc-400 break-words">
          {card.time ? (
            <RichMessage
              id={card.bySystem ? 'project:topic.request.spec.bySystemAt' : card.byUnknown ? 'project:topic.request.spec.bySomeoneAt' : 'project:topic.request.spec.byAt'}
              values={card.byUnknown || card.bySystem ? { time: card.time } : { author: card.by, time: card.time }}
              components={[<time dateTime={card.at || undefined} title={card.timeTitle} />]}
            />
          ) : card.bySystem ? t('project:topic.request.spec.bySystem') : card.byUnknown ? t('project:topic.request.spec.bySomeone') : t('project:topic.request.spec.by', { author: card.by })}
        </div>
      </div>
      <button
        type="button"
        className="dev-request-read"
        disabled={loading}
        aria-label={t('project:topic.request.spec.readNamed', { title: card.title })}
        onClick={async () => {
          setLoading(true);
          try { await openRequestSpec(card); } finally { setLoading(false); }
        }}
      >
        {loading ? t('project:topic.request.spec.opening') : t('project:topic.request.spec.read')}
      </button>
    </div>
  );
}

/**
 * Pure: which plans a change in the thread was built from, by that change's
 * session (a plan is posted on a session, and the session that carries it
 * out is the change), and the plans no change was built from yet, in
 * order. Every version of a built plan goes with its change; the newest is
 * the one shown. 1 Nov 2026 (C2.3): a change built from a plan posted on
 * another session (a person's plan, or the bot's own plan its requester
 * approved) names it (`builtFrom`), and goes with it too. The map is by
 * the change's id.
 */
export function plansByChange(
  specs: readonly RequestSpecCard[],
  changes: readonly { id: number; builtFrom?: { sessionId: number } | null }[],
): {
  plans: Map<number, RequestSpecCard>;
  unbuilt: RequestSpecCard[];
} {
  const changeOf = new Map<number, number>();
  for (const c of changes) {
    const from = c.builtFrom?.sessionId;
    if (from != null && !changeOf.has(from)) changeOf.set(from, c.id);
  }
  // A change's own session wins over a change built from it.
  for (const c of changes) changeOf.set(c.id, c.id);
  const plans = new Map<number, RequestSpecCard>();
  const unbuilt: RequestSpecCard[] = [];
  for (const card of specs) {
    const session = card.read.kind === 'shared' ? card.read.sessionId : null;
    const change = session != null ? changeOf.get(session) : undefined;
    if (change != null) {
      if (!plans.has(change)) plans.set(change, card);
    } else unbuilt.push(card);
  }
  return { plans, unbuilt };
}

/**
 * The foot of a request's card with no change built for it yet: its own
 * rows, when it has any. Homeroom bot's overlap question for the reader is
 * asked here (./request-ask.tsx), and when a claim on it lapses is said here.
 *
 * 10 Dec 2026 (one status card): where the request stands, its one action,
 * Read plan and See the plan are the status card's, over the reply box
 * (./status-card.tsx). The foot used to say where it stands in a bold line
 * that often had nothing under it (the sentence was the timeline's), and
 * said it again where the discussion ends; with no rows it draws nothing.
 */
function RequestFoot({ s, standing, ask = null }: {
  s: RequestStatusView;
  standing: WorkState | null;
  /** Homeroom bot's overlap question for the reader, asked in a row of the foot (./request-ask.tsx). */
  ask?: RequestAsk | null;
}): ReactNode {
  const rows = [
    ask && !s.closed ? <FootAsk key="ask" ask={ask} /> : null,
    s.fine ? <p key="fine" className="dev-thread-foot-also" data-thread-foot-fine="">{s.fine}</p> : null,
  ].filter(Boolean);
  if (!rows.length) return null;
  return <ThreadFoot what={s.closed ? 'closed' : standing?.stage || s.stage} headline="" sub={null} extra={<>{rows}</>} />;
}

export function RequestHead({ r }: { r: RequestView }): ReactNode {
  const thread = useStoreState(requestThreadStore);
  const specs = thread.number === r.number ? thread.specs : [];
  // 1 Dec 2026: Homeroom bot's overlap question, asked at the foot.
  const ask = thread.number === r.number ? thread.ask || null : null;
  const [editing, setEditing] = useState(false);
  const images = useInlineImageViewer();
  // #6081: the reader's language, asked for on a tap. The title and the words
  // are translated together so the pair reads as one; a request with no words
  // sends only its title.
  const t = useMessages('project');
  const myUsername = typeof window !== 'undefined' ? String((window as any).App?.user?.username || '') : '';
  const sources: string[] = [];
  const titleAt = r.title?.trim() && r.title.length <= 8000 ? sources.push(r.title) - 1 : -1;
  // The route takes at most 8000 characters per text; a longer body leaves
  // its title to be translated on its own rather than failing the pair.
  const bodyAt = r.bodyMarkdown?.trim() && r.bodyMarkdown.length <= 8000 ? sources.push(r.bodyMarkdown) - 1 : -1;
  const canTranslate = !!myUsername && !!r.asker && r.asker !== myUsername && sources.length > 0;
  const translation = useTranslate(sources, { enabled: canTranslate });
  const shownTitle = translation.state === 'shown' && titleAt >= 0 ? translation.texts[titleAt] : r.title;
  const shownBody = translation.state === 'shown' && bodyAt >= 0 ? translation.texts[bodyAt] : null;
  // Rendering markdown on every render would rebuild the body's nodes under a
  // reader who is just scrolling; the strings are the key, not the arrays.
  const bodyHtml = useMemo(() => (shownBody == null ? r.bodyHtml : translatedWords(shownBody)), [shownBody, r.bodyHtml]);
  // The card look shows Homeroom bot's summary of the thread once there is
  // one, in place of the asker's words, which the timeline's first step
  // still opens whole. Text with no formatting, drawn as paragraphs; text
  // with formatting, through the same renderer as the asker's words (#6962).
  const summary = r.summary?.text ? r.summary : null;
  const summaryHtml = useMemo(() => (summary ? summaryWords(summary.text) : ''), [summary]);
  // ⋯ "Edit request" asks for the editor by event, as a change page's
  // "Edit description" does: the menu's row is a closure in AppView.
  useEffect(() => {
    const open = (event: Event) => {
      if (Number((event as CustomEvent).detail) === r.number && r.editor.canEdit) setEditing(true);
    };
    window.addEventListener('request-body-edit', open);
    return () => window.removeEventListener('request-body-edit', open);
  }, [r.number, r.editor.canEdit]);
  const bar = host('gc-thread-bar');
  const track = useMemo(() => (r.track ? normalizeBotTrack(r.track) : null), [r.track]);
  // #6019: the request's thread, read once for the page: its changes and a
  // vote to close follow the request under a rule (./thread-changes.tsx),
  // and the list under them names the rest.
  const slug = pageSlug();
  const here = useMemo<ThreadHere>(() => ({ type: 'request', id: r.number }), [r.number]);
  const threadRead = useThreadPayload(slug, r.number);
  const layout = useMemo(() => threadLayout(threadRead.data, here), [threadRead.data, here]);
  // #6387: the row says a change addresses this request, so while its thread
  // is still being read the page holds the change section's place instead of
  // drawing a status card that may contradict it ("needs 1 more yes" while a
  // check has failed) and swapping it out a moment later. #6604: the same
  // hold covers a request with no change yet — the plan card waits for the
  // thread, so the panel does not draw the plan and then replace it with a
  // change's line.
  const holding = !r.status.closed && threadRead.loading;
  // #6604: a thread opens at its top and stays there while its change's
  // pieces fill in below, unless a door asked for the Votes card — the
  // change's own, or the request's vote to close.
  const topHeld = useRef<number | null>(null);
  useEffect(() => {
    if (topHeld.current === r.number) return undefined;
    topHeld.current = r.number;
    if (isVotesInViewAsked(r.number)) return undefined;
    const closeId = layout.close ? layout.close.id : null;
    if (closeId != null && isVotesInViewAsked(`close:${closeId}`)) return undefined;
    if (typeof document === 'undefined') return undefined;
    // 24 Nov 2026 (mobile 04): nor when a door asked for one of its thread's
    // messages (the Homeroom bot tab's Reply on an @), which the thread
    // brings into view and holds there itself (group-chat.js revealInThread).
    if ((window as unknown as { GroupChat?: { threadRevealAsked?: () => boolean } }).GroupChat?.threadRevealAsked?.()) return undefined;
    return holdTopInView(document.getElementById('gc-thread-scroll'));
  }, [r.number, layout.close?.id]);
  // Once a change is built for it (or a vote to close it is open), the
  // change's own cards say where it stands, so the steps and the bot's track
  // give way to them; a closed request still says how it ended. A change
  // section held open while the thread loads counts the same way: its own
  // outline already says where things stand.
  const working = layout.changes.length > 0 || (!!layout.close && layout.close.status === 'open') || holding;
  // 10 Dec 2026: while the thread's only changes are still being built (its
  // owner sees Homeroom bot's draft there), the bot's progress card stays the
  // timeline's layer, which its last step and the status card's Watch it
  // work open: the change has no cards of its own to say how it goes yet.
  const trackShown = !!track && !r.status.closed && !holding && !(layout.close && layout.close.status === 'open')
    && layout.changes.every((c) => c.state === 'underway');
  // #6207/#6210: Homeroom bot's plan, read once for the page: its card draws
  // it to be read and the foot draws its Build it (1 Dec 2026).
  const planShown = !working && !r.status.closed && !!slug;
  const planCtl = useRequestPlan(slug || '', r.number, planShown);
  // 8 Dec 2026: while the plan waits for Build it, it is Homeroom bot's post
  // where the discussion ends (./request-plan.tsx PlanPost), and the card's
  // foot offers See the plan.
  const next = host('gc-thread-next');
  const planPosted = planShown && !!slug && !!next && planWaitsForBuild(planCtl);
  // 11 Nov 2026 (one model): the pill draws the request's standing, as the
  // server stored and worded it (issue.standing; from an older server, the
  // track's own work state). A standing gone live never draws a vote, and a
  // build waiting its turn is Ready to build (thread-model.ts requestPill).
  // Its word and tone are the standing's, as its requester or anyone else
  // reads them; the thread's changes only add detail.
  const standing = useMemo(() => normalizeWorkState(r.standing) || track?.work || null, [r.standing, track]);
  // The request's one change, as its section published it (./step-store.ts):
  // its row and its gates for the timeline, and its parts for the status card.
  const lead = useLead(`request:${r.number}`);
  const parts = useParts(`request:${r.number}`);
  const lone = layout.changes.length === 1 && !(layout.close && layout.close.status === 'open');
  const leadParts = lone && parts && parts.id === layout.changes[0].id ? parts : null;
  // 25 Dec 2026: an open vote to close it, voted on by itself, is what the
  // page is about until it ends: the head, the description card and the
  // status card offer that vote as they offer a change's (./decision-vote.ts).
  const closing = r.status.closed ? null : loneCloseVote(threadRead.data, layout.close, r.number);
  const closeVote = useDecisionVote(slug, closing ? closing.id : null, { onChanged: threadRead.reread });
  // Passed here a moment ago, and the request is still being closed.
  const closePassed = useClosePassed(layout.close, !!r.status.closed);
  const closedNow = !!r.status.closed || !!closePassed;
  // 11 Dec 2026 (the head said "Up for a vote" over a timeline that said
  // Approved): the head's pill, its five steps and the status card read the
  // row the timeline's last step reads (./rail-model.ts leadRow: the
  // request's own, unless it only says its change is up for a vote and the
  // change's row says more), and, where that row still says "Up for a vote"
  // once the change's yes votes are in, the change's own phase
  // (./card-model.ts pastTheVote), as the timeline does. The two rows and
  // the change's gates reach the page by different reads: the request's
  // row is not read again when a yes lands on its change.
  const headRow = useMemo(
    () => (lead && !r.status.closed ? leadRow(standing, lead.work || null, lead.id) : standing),
    [lead, standing, r.status.closed],
  );
  const asked = (r.standing as { mine?: boolean } | null | undefined)?.mine !== false;
  const headYours = headRow === standing ? asked : true;
  const leadPhase = leadParts ? leadParts.phase : null;
  // 11 Dec 2026: its one change's checks did not pass, and its Testing card
  // says how: the head says what happened, as the status card and the
  // timeline do (./card-model.ts failedChecks).
  const leadFailure = leadParts ? failedChecks({ phase: leadPhase, failure: leadParts.failure, fix: leadParts.fix, row: headRow }) : null;
  // 10 Dec 2026: and always one, once the thread is read: with no row and
  // nothing in its thread, nobody has started on it (the status card says
  // the same).
  const pill = requestPill(
    layout, closedNow ? 'closed' : headRow, (id, values) => translate(id, values), headYours, leadPhase,
    leadFailure ? failedTitle(leadFailure) : null,
  ) || (holding ? null : {
    tier: 1, yes: 0, no: 0, majority: 1, advisory: 0, lock: false, key: 'not_started', label: translate('core:work.stage.notStarted'), tone: 'neutral',
  });
  // 8 Dec 2026: the five steps under the head's title, read off the same
  // standing and the thread's changes (./request-steps.ts). Not while the
  // thread is still being read: its changes may move the line.
  const steps = useMemo(
    () => (holding ? null : requestSteps({ standing: headRow, changes: layout.changes, closed: closedNow })),
    [holding, headRow, layout.changes, closedNow],
  );
  // A plan a change in the thread was built from goes with that change.
  const { plans } = useMemo(() => plansByChange(specs, layout.changes), [specs, layout.changes]);
  // 1 Nov 2026 (one page per thread): its changes' replies are in its one
  // discussion. The stream tags each with its change, and the chat hears
  // their live rows for this page too (GroupChat.setThreadMembers), and the
  // votes cast on closing it.
  const closeKey = (threadRead.data?.items || []).filter((i) => i.type === 'close').map((i) => i.id).join(',');
  const changeKey = layout.changes.map((c) => `${c.id}:${c.number ?? ''}:${c.state ?? ''}`).join(',');
  useEffect(() => {
    if (!threadRead.data) return;
    publishRequestChanges(r.number, layout.changes);
    (window as any).GroupChat?.setThreadMembers?.('issue', r.number, layout.changes.map((c) => c.id), closeKey ? closeKey.split(',').map(Number) : []);
  }, [r.number, changeKey, closeKey, !!threadRead.data]);
  // #6139: the pill and the line say whether a change underway has finished.
  const underwayKey = layout.changes.filter((c) => c.state === 'underway').map((c) => c.id).join(',');
  useEffect(() => rereadOnChangeNews(window, layout.changes, threadRead.reread, (window as any).SessionState), [underwayKey]);
  // #5987, 31 Oct 2026: Build it with your own Claude Code is a ⋯ row; it
  // opens its panel under the request.
  const agentSlug = r.slug || '';
  const ownAgent = !!(r.status.ownAgent && !r.status.closed && agentSlug && r.number);
  const [agentOpen, setAgentOpen] = useState(false);
  const menuKey = requestMenuKey(r.menuKey, r.number);
  useThreadMenu(menuKey, 'agent', [
    ...(ownAgent ? [{
      label: translate('project:topic.request.ownAgent.summary'),
      icon: 'generate',
      act: () => setAgentOpen(true),
    }] : []),
  ]);
  // 10 Dec 2026: with one change, its private suggestion is a ⋯ row
  // (./work-with-bot.tsx useWorkWithBotRow).
  const signedIn = typeof window !== 'undefined' && !!(window as any).App?.user;
  // #6049: and Report, for anyone signed in but the asker.
  const reportSlug = agentSlug || slug;
  useReportRow(menuKey, 'request', reportSlug && r.number ? `${reportSlug}/${r.number}` : null, r.number, r.asker);
  const threadMenu = ownAgent || !!threadRead.data?.follow || (signedIn && layout.changes.length === 1);
  // "How it got here": the thread's big events, beside the card on a wide
  // page and under it on a narrow one (./thread-rail.tsx).
  const rail = host('gc-thread-rail');
  // The changes that compete are named by their letter on the ballot, in the
  // timeline as on the card ("Change A built").
  const letters = useMemo(() => {
    const ballot = threadRead.data ? ballotOf(threadRead.data, [r.number]) : null;
    return ballot && ballot.options.length ? new Map(ballot.options.map((o, i) => [o.id, letterOf(i)] as const)) : null;
  }, [threadRead.data, r.number]);
  // The request's one change (`lead`, above): the timeline then ends on the
  // phase that change's foot shows.
  // An open ballot names itself in the timeline as it does in the foot, and
  // its rule is the last step's note.
  const ballotNow = useMemo(() => {
    const ballot = threadRead.data ? ballotOf(threadRead.data, [r.number]) : null;
    if (!ballot || !ballot.options.length) return null;
    const project = threadApp().name || '';
    return {
      count: ballot.options.length,
      about: ballot.close ? t('project:topic.thread.ballot.aboutClose', { project }) : t('project:topic.thread.ballot.about', { project }),
    };
  }, [threadRead.data, r.number, t]);
  const railSteps = useMemo(() => requestRail({
    asker: r.asker || null,
    askedAt: r.askedAt || null,
    specs,
    changes: layout.changes,
    standing,
    yours: (r.standing as { mine?: boolean } | null | undefined)?.mine !== false,
    words: !!r.bodyMarkdown?.trim(),
    track: !!track,
    letters,
    ballot: ballotNow,
    closing: closing ? { by: closing.by || null, at: closing.at || null } : null,
    lead: closedNow ? null : lead,
    // 1 Dec 2026: a closed request's timeline ends at Closed, as its pill
    // does, then names each change that went on in its own thread.
    closed: r.status.closed ? { how: r.status.closedHow || 'plain', at: r.status.closedAt || null } : closePassed ? { how: 'vote', at: null } : null,
    spunOut: threadRead.data?.spunOut || null,
    github: projectChangesOnGithub(),
  }), [r.asker, r.askedAt, r.bodyMarkdown, r.standing, r.status.closed, r.status.closedHow, r.status.closedAt, specs, layout.changes, standing, track, letters, ballotNow, closing, closedNow, lead, threadRead.data?.spunOut]);
  // The page draws the card the thread design agreed (./thread-card.tsx),
  // and a step of the timeline opens over it.
  const page = `request:${r.number}`;
  const openNow = useOpenStep(page);
  useEffect(() => closeStep, [page]);
  // One summary for the request and its one change, as the card credits it:
  // the change's own words are not said again under it.
  const covers = !editing && summary?.basis === 'change';
  const yours = (r.standing as { mine?: boolean } | null | undefined)?.mine !== false;
  // The request's own stored row, for the foot of its one change
  // (./thread-changes.tsx): the page is the request's, so that foot says
  // where the request stands, as the timeline's last step does (requestRail).
  // A closed request's page says how it ended; its change keeps its own foot.
  const row = useMemo<Standing | null>(
    () => (standing && !r.status.closed ? { ...standing, mine: yours } : null),
    [standing, r.status.closed, yours],
  );
  // 10 Dec 2026: and the ⋯'s key, where its one change puts its private
  // suggestion now that the status card is the one place to vote.
  // And which change its status card speaks for: the one change, while no
  // vote to close it is open (`lone` above), whose section then draws no
  // vote panel.
  const cardedId = layout.changes.length === 1 && !(layout.close && layout.close.status === 'open') ? layout.changes[0].id : null;
  const cardContext = useMemo(() => ({ card: true, page, covers, row, menu: menuKey, carded: cardedId }), [page, covers, row, menuKey, cardedId]);
  /** One of the ballot's changes, which the card look opens over the card (./thread-changes.tsx LookedChange). */
  const competes = (id: number) => typeof document !== 'undefined' && !!document.querySelector(`#gc-thread-head [data-thread-look="${id}"]`);
  const openRail = (open: RailOpen) => {
    // A plan opens in the reader beside the thread, as every other way to
    // read it does (the plan's card, the replies' line, the foot).
    if (open.kind === 'plan') {
      const card = specs.find((spec) => spec.key === open.key);
      if (card) void openRequestSpec(card);
      return;
    }
    if (open.kind === 'request' || open.kind === 'track') {
      openStep(page, open);
      return;
    }
    if (open.kind === 'checks' || open.kind === 'votes') {
      // A change on its own holds its votes and tests in a layer; one that
      // competes is voted on in the ballot, so the change itself is opened
      // over the card, where its tests are.
      const layer = typeof document === 'undefined' ? null : document.querySelector(`[data-thread-change="${open.changeId}"] [data-step-layer="gates"]`);
      if (layer) openStep(page, open);
      else if (competes(open.changeId)) openStep(page, { kind: 'change', changeId: open.changeId });
      else showChangeSection(open.changeId);
      return;
    }
    if (open.kind === 'spunOut') {
      // Its own page now: the change went on in a thread of its own.
      (window as any).AppView?.openTopic?.('proposal', open.changeId);
      return;
    }
    if (open.kind === 'change' && competes(open.changeId)) {
      openStep(page, open);
      return;
    }
    showChangeSection(open.changeId);
  };
  // 10 Dec 2026 (one status card): where the request stands, said once, in
  // the card over the reply box (./status-card.tsx), with what there is to
  // press: its own next step, the plan's Build it, and, with one change,
  // that change's vote, preview and tests (./status-parts.tsx, published by
  // its section). The head's shortcut takes a reader who scrolled away back
  // to its main button.
  const statusHost = host('gc-thread-status');
  const viewer = useStatusViewer(slug || '');
  const action = r.status.action && !r.status.action.disabled ? r.status.action : null;
  const writtenPlan = r.status.closed || planCtl.plan ? null : newestPlan(specs);
  const question = standing?.asks?.question?.messageId || null;
  const planWaits = planShown && planWaitsForBuild(planCtl);
  const appSlug = slug || '';
  const record = threadApp().data;
  const appRuns = !!appSlug && !record?.self_hosted;
  const box = typeof document !== 'undefined' && !!document.getElementById('gc-thread-input');
  const stopSession = track && track.busy && track.sessionId ? track.sessionId : null;
  const watchable = trackShown;
  const closeStatus = closing ? decisionStatus(closeVote, 'close', closing.myVote || null) : closePassed ? closePassedStatus(closePassed) : null;
  const status = statusView({
    kind: 'request',
    // The row the head and the timeline read (`headRow`, above).
    row: headRow,
    yours: headYours,
    closed: !!r.status.closed,
    phase: leadPhase,
    fix: leadParts ? leadParts.fix : null,
    // 11 Dec 2026: what its one change's checks came to, when they did not pass.
    failure: leadParts ? leadParts.failure : null,
    changes: layout.changes,
    tally: leadParts ? leadParts.tally : null,
    waiting: leadParts ? leadParts.waiting : null,
    myVote: leadParts?.mine || (r.standing as { myVote?: 'yes' | 'no' | null } | null | undefined)?.myVote || null,
    // Homeroom bot's try, the fact of a working state from the second on.
    attempt: track ? track.try : null,
    // The page's own sentence for who is on it, where no row speaks for it.
    own: r.status.words ? null : r.status.lead || null,
    // What its one change's vote panel said that the card's words do not.
    // 18 Dec 2026: or that a visitor sent it and a member's word starts it.
    detail: leadParts?.detail || r.status.visitorNote || null,
    // The vote to close it, while that is what is voted on here.
    ...(closeStatus || {}),
    viewer: { signedIn: viewer.signedIn, member: viewer.member },
    can: {
      join: viewer.canJoin,
      next: !!action,
      ownAgent,
      addDetail: box,
      readQuestion: !!question && !!appSlug,
      build: planWaits,
      readPlan: planPosted || !!writtenPlan,
      changePlan: planWaits,
      ...(leadParts ? changeCan(leadParts, { onRequestPage: true }) : {}),
      openApp: leadParts?.openApp ? true : appRuns,
      // Stop, while Homeroom bot is at work on it this minute, in the
      // session it reads, plans, builds and fixes it in: the person who
      // asked, the project's managers or a write admin (./status-parts.tsx).
      stop: !!stopSession && mayStop((r.standing as { mine?: boolean } | null | undefined)?.mine === true),
      // Watch it work: Homeroom bot's progress card, while it is the
      // timeline's layer (no change in the thread yet).
      watch: watchable,
      ...(closeStatus ? closeStatus.can : {}),
    },
  }, leadParts?.liveAt ? shortDate(leadParts.liveAt) : null);
  const buttons: StatusButtons = {
    ...(leadParts ? changeButtons(leadParts, { slug: appSlug, open: openRail }) : {}),
    ...(closeVote ? voteButtons(closeVote) : {}),
    join: joinButton(appSlug, translate('core:join.prompt.join')),
    addDetail: { label: t('project:topic.status.action.addDetail'), run: () => focusReplyBox() },
    readQuestion: question ? {
      label: t('project:topic.status.action.readQuestion'),
      run: () => (window as any).GroupChat?.revealInThread?.(appSlug, question),
    } : undefined,
    build: (() => {
      // #7617: Build with this (or these) when the plan waits only for its choices.
      const label = planBuildLabel(planCtl.plan);
      // 11 Dec 2026: a plan with choices builds with the ones picked in its
      // card, so the head's and the description card's copies take the
      // viewer to the plan rather than build blind (./action-places.ts).
      const choose = planCtl.plan?.choices?.length ? (from: HTMLElement) => {
        const page = from.closest('.dev-request');
        const plan = page?.querySelector<HTMLElement>('[data-request-plan-post]') || page?.querySelector<HTMLElement>('[data-request-plan]') || null;
        if (!plan || !bringIntoThread(plan, 'start')) { goToStatus(from, 'build'); return; }
        plan.focus?.({ preventScroll: true });
      } : undefined;
      return { label: t(label.id, label.values), run: () => planCtl.build(), choose };
    })(),
    readPlan: {
      label: t('project:topic.card.foot.readPlan'),
      run: (from) => {
        if (planPosted && showPlanPost(from, !reducedMotion())) return;
        if (writtenPlan) void openRequestSpec(writtenPlan);
      },
    },
    changePlan: { label: t('project:topic.card.foot.changePlan'), run: () => planCtl.change() },
    watch: { label: t('project:topic.status.action.watch'), run: () => openRail({ kind: 'track' }) },
    ...(stopSession ? { stop: stopButton(stopSession) } : {}),
    ownAgent: {
      label: t('project:topic.status.action.ownAgent'),
      run: (from) => {
        setAgentOpen(true);
        requestAnimationFrame(() => from.closest('.dev-request')?.querySelector<HTMLElement>('[data-request-own-agent]')
          ?.scrollIntoView?.({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' }));
      },
    },
  };
  if (action) {
    const act = action.act;
    buttons.next = {
      label: action.label,
      title: action.title,
      href: action.href,
      act: act?.fn,
      run: act ? () => call(act.fn, act.args || []) : undefined,
      short: act?.fn === 'answerBotOnRequest' ? t('project:topic.status.short.answer') : undefined,
      // 11 Dec 2026: Homeroom bot's question is answered in the replies, so
      // the head's and the description card's copies take the viewer to it
      // rather than open an answer to a question they have not read.
      choose: act?.fn === 'answerBotOnRequest' ? (from: HTMLElement) => {
        if (question && (window as any).GroupChat?.revealInThread) (window as any).GroupChat.revealInThread(appSlug, question);
        else goToStatus(from, 'next');
      } : undefined,
    };
  }
  if (!leadParts?.openApp && appRuns) {
    const name = record?.name || '';
    buttons.openApp = {
      label: name ? t('project:topic.status.action.openAppNamed', { name }) : t('project:topic.status.action.openApp'),
      act: 'openLiveApp',
      run: () => call('openLiveApp', [appSlug]),
    };
  }
  // 11 Dec 2026: what the state expects of the viewer (Vote, Build it, Fix
  // it, …) is in the head, the description card and the status card, and
  // one of the three is yellow by where the reader is (./action-places.ts,
  // the one place that decides). The head's replaces its shortcut.
  const places = useActionPlaces(status);
  const shortcut = <StatusHead buttons={buttons} places={places} />;
  return (
    <>
      {bar ? createPortal(<RequestBar r={r} pill={pill} threadMenu={threadMenu} title={shownTitle} steps={steps} shortcut={shortcut} />, bar) : null}
      {rail ? createPortal(<ThreadRail steps={railSteps} onOpen={openRail} current={openNow} />, rail) : null}
      {planPosted && slug && next ? createPortal(<PlanPost slug={slug} number={r.number} ctl={planCtl} specs={specs} />, next) : null}
      {statusHost ? createPortal(<StatusCard view={status} buttons={buttons} places={places} note={<PlanRefused ctl={planCtl} />} />, statusHost) : null}
      {images.viewer}
      <ThreadRootPost className="dev-thread-card" attrs={{ 'data-ref-issue': r.number, 'data-request-root': r.number, 'data-thread-card': 'request' }} author={r.asker} bodyProps={images.scope}>
        <ThreadKicker kind="request" number={r.number} category={r.category} />
        <div className="messages-message-head">
          <span className="messages-message-author">{r.asker}</span>
          {r.askedTime ? <time dateTime={r.askedAt || undefined} title={r.askedTitle}>{r.askedTime}</time> : null}
        </div>
        <h1 className="dev-request-title" data-issue-title={r.number}>
          <TitleContent t={{ text: shownTitle, title: r.title, editing: r.titleEditing || undefined }} />
        </h1>
        {/* #6421: a request in a merged thread says which thread it is one of
            and opens its lead's page. */}
        {(() => {
          const held = threadRead.data?.thread;
          if (!slug || !held || Number(held.requests) <= 1 || held.number == null || held.number === r.number) return null;
          return (
            <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400" data-thread-part-of={held.number}>
              <RichMessage
                id="project:topic.thread.page.partOf"
                values={{ count: Number(held.requests), name: held.name || `#${held.number}` }}
                components={[(
                  <a
                    key="lead"
                    href={`#app/${encodeURIComponent(slug)}/dev/issues/${held.number}`}
                    className="font-semibold text-violet-700 hover:underline dark:text-violet-300"
                    data-thread-part-of-link={held.number}
                  />
                )]}
              />
            </p>
          );
        })()}
        {r.similar && slug ? (
          <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400" data-request-twin={r.similar.number}>
            <RichMessage id="project:topic.request.twin" values={{ number: r.similar.number, title: r.similar.title }} components={[
              <a key="twin" className="font-semibold text-violet-700 hover:underline dark:text-violet-300" href={`#app/${encodeURIComponent(slug)}/dev/issues/${r.similar.number}`} />,
            ]} />
          </p>
        ) : null}
        {editing ? <RequestEditor r={r} onClose={() => setEditing(false)} /> : (
          // Homeroom bot's summary stands in for the asker's words, which
          // the timeline's first step opens whole.
          summary ? <RequestWords html={summaryHtml} /> : (
          <RequestWords
            html={bodyHtml}
            translate={!canTranslate || editing || (translation.state !== 'idle' && translation.state !== 'pending') ? null : (
              <button
                type="button"
                className="dev-ws-reveal dev-ws-reveal-start touch-target-32 dev-request-more"
                onClick={translation.ask}
                disabled={translation.state === 'pending'}
              >
                {translation.state === 'pending' ? translate('messages:translate.pending') : t('project:topic.request.words.translate')}
              </button>
            )}
            note={!canTranslate || translation.state === 'idle' ? undefined : <TranslateNote view={translation} className="mt-1" />}
          />
          )
        )}
        {!editing && summary ? <WordsBy who="bot" basis={summary.basis} />
          : !editing && (r.bodyMarkdown?.trim() || r.bodyHtml) ? <WordsBy who="asker" name={r.asker || null} /> : null}
        {/* #6680: the viewer's own design thread, linked under the request's
            words (right after "Filed from a design thread…"), which opens it
            in the Homeroom bot column. Nobody else's read carries it, so no
            one else sees a hint that the thread exists. */}
        {!editing && r.fromThread ? (
          <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400" data-request-from-thread={r.fromThread.rootId}>
            <a
              className="font-semibold text-violet-700 hover:underline dark:text-violet-300"
              href={`#workshop/thread/${r.fromThread.rootId}`}
            >
              {t('project:topic.request.fromThread')}
            </a>
            {/* Artifacts, stage 4: the design the plan was made from, running,
                at the version the plan shows: for its author alone, as the
                link above is. Everyone else sees the plan's own screens. */}
            {r.fromThread.designVersion ? (
              <>
                <span aria-hidden="true"> · </span>
                <a
                  className="font-semibold text-violet-700 hover:underline dark:text-violet-300"
                  href={`#workshop/thread/${r.fromThread.rootId}/design/${r.fromThread.designVersion}${r.fromThread.artifactId && r.fromThread.artifactId > 1 ? `?artifact=${r.fromThread.artifactId}` : ''}`}
                  data-request-design-door={r.fromThread.designVersion}
                >
                  {t('project:topic.request.openDesign', { version: r.fromThread.designVersion })}
                </a>
              </>
            ) : null}
          </p>
        ) : null}
        {/* #6207/#6210: Homeroom bot's plan, public, with Build it for any member. */}
        {planShown && slug && !planPosted ? <RequestPlan slug={slug} number={r.number} ctl={planCtl} specs={specs} /> : null}
        {ownAgent && agentOpen ? <OwnAgentLink slug={agentSlug} number={r.number} startOpen onClose={() => setAgentOpen(false)} /> : null}
        {track && trackShown ? (
          // Homeroom bot's progress card (16 Oct 2026, C4, V3) is the
          // content of the timeline's last step: kept in the page, opened
          // over the card. The foot below says the stage and its try.
          <StepLayer keep open={openNow?.kind === 'track'} name="track" title={trackEyebrow(track)} sub={t('project:topic.card.layer.trackSub')} onClose={closeStep}>
            <div className="dev-request-track" data-request-track={track.work.stage}>
              <TrackCard track={track} title={r.title} links={trackLinks(track, { request: false })} pictures />
            </div>
          </StepLayer>
        ) : null}
        {/* #6019: the changes and the vote to close in this request's
            thread, under a rule; then the rest of it as a list. */}
        <ThreadCardContext.Provider value={cardContext}>
          {threadRead.data ? (
            <ThreadChanges slug={slug} data={threadRead.data} number={r.number} changes={layout.changes} close={layout.close} plans={plans} onChanged={threadRead.reread} />
          ) : holding ? (
            <ChangeSectionSkeleton />
          ) : null}
        </ThreadCardContext.Provider>
        {/* 11 Dec 2026: its one change's vote again, under that change,
            where its vote panel stood, while the status card is out of
            view at the thread's top; always while the state expects
            something of the viewer, or their vote is cast: then it is the
            description card's action row (./action-places.ts). */}
        <StatusVoteRow view={status} buttons={buttons} places={places} />
        {/* The foot: a request with no change yet keeps its own rows here
            (the bot's overlap question, a claim's lapse); where it stands
            is the status card's, over the reply box. */}
        {!working || r.status.closed ? (
          <RequestFoot s={r.status} standing={r.status.closed ? null : standing} ask={ask} />
        ) : null}
        {openNow?.kind === 'request' ? (
          <StepLayer open name="request" title={t('project:topic.rail.asked')} sub={r.asker ? t('project:topic.card.layer.requestSub', { name: r.asker }) : null} when={r.askedTime || null} onClose={closeStep}>
            <div className="dev-step-doc" data-step-request="" dangerouslySetInnerHTML={{ __html: r.bodyHtml || '' }} />
          </StepLayer>
        ) : null}
        <ThreadItems slug={slug} number={r.number} here={here} payload={threadRead.data} items={layout.listed} onChanged={threadRead.reread} menuKey={menuKey} />
      </ThreadRootPost>
    </>
  );
}
