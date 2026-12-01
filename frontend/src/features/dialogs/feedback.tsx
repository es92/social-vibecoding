/**
 * Send-feedback dialog (#feedback-modal).
 *
 * Extracted verbatim from Shell.tsx by #1078 chunk A. The render output is
 * byte-identical to what the shell shipped before — same ids, same class
 * strings, same `hidden` semantics, same data-* attributes — and
 * tests/baselines/shell-markup.json plus the prerendered public/index.html
 * in this commit are the proof.
 *
 * ── What this island owns, and what it does not ───────────────────────
 *
 * OWNS: the open/close lifecycle. `useDialog` holds the `open` state,
 * `useStaticModal` performs the kit lift that `PlatformUI.adoptStaticModal`
 * used to do from outside React, and the close button and the backdrop click
 * are rendered handlers rather than listeners `App.bindEvents` attached.
 *
 * DOES NOT OWN: anything inside the card, including the confirmation
 * (#3186's sent one, which a first request shares since 1 Dec 2026). The
 * destination chip and its two choices, the title and description fields, the
 * attach controls, the opt-in rows and the status
 * line are written by `./feedback-controller` — the retired ~810-line block
 * from `App.bindEvents`, whose header explains why it is still imperative.
 * React renders this tree once and never reconciles inside it, which is what
 * keeps the two owners from colliding.
 *
 * That controller is also why the fields below stay UNCONTROLLED: a rendered
 * `value` would both fight the controller and put a `value` attribute into
 * the prerendered public/index.html that the hand-written shell never had.
 */

import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { DialogCard, DialogRoot } from '@/components/ui/dialog';
import { CameraIcon, ChatIcon, ChevronDownIcon, DescriptionIcon, PaperclipIcon, PhotoIcon, VideoCameraIcon, XIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

import { HostDropOverlay } from '../attachments/file-drag';
import { FEEDBACK_DESCRIPTION_MAX } from '../../lib/issue-body-limit';
import { RichMessage, useMessages } from '../../lib/i18n/react';
import { useIsomorphicLayoutEffect } from '../../lib/legacy-dom';
import { KB_OPEN_CLASS } from '../../lib/keyboard-open';
import { useKeyboardSurface } from '../../lib/keyboard-surface';
import { returnKeyHandler } from '../../lib/return-to-next';
import { formOffersComment, openCommentMode, prepareComment } from '../improve/suggest-shortcut';
import { ControllerText } from './controller-text';
import { Feedback, init as initFeedback } from './feedback-controller';
import { FeedbackPreview, type FeedbackPreviewItem } from './feedback-preview';
import { useDialog } from './use-dialog';
import { SuggestionAsk } from '../notify-ask/suggestion-ask';

/** Reserved for callers that still pass `{ fromDev: true }` — see #226/#312. */
interface OpenOptions {
  fromDev?: boolean;
  /**
   * QA 2026-09-24: what the person asked for. The Workshop "+" menu's "File
   * an issue" row passes 'issue'; everything else is feedback.
   */
  intent?: 'issue' | 'feedback';
  /**
   * 'app': open with "This app" chosen, when it can be. For a caller whose
   * own button named the open app.
   */
  target?: 'app' | 'platform';
  /**
   * The experimental C comment handing itself over (features/comment-pin/):
   * its words, added after anything already typed, and its screenshot,
   * attached as Photos would. 'platform' above comes only from it: the
   * person chose that destination on the comment.
   */
  description?: string;
  screenshotBlob?: Blob;
  /**
   * Comment mode handing a box over (features/comment-pin/post.ts
   * `handOverOptions`): its pictures, the pages' with their pins beside them as
   * data (#4482), the title the box showed, and its Kudos.
   */
  screenshots?: Array<{ blob: Blob; pins?: Array<{ x: number; y: number; n?: number | null; note: string }> }>;
  title?: string;
  bounty?: boolean;
  /** 'form': this form, even where "Suggest an improvement" would open comment mode. */
  mode?: 'form';
  firstFeedback?: { userId: number; appSlug: string | null; issueNumber: number; canFix: boolean };
  edit?: { reportId: number; version: number; title: string; description: string; secondsLeft: number };
  onEditSaved?: () => void;
}

/** The Form | Comment switch's two options, in the order they are drawn. */
const FEEDBACK_MODES = ['form', 'comment'] as const;

/** The form the drop zone listens on; the controller's node, found by id. */
function feedbackForm(): HTMLElement | null {
  return typeof document !== 'undefined' ? document.getElementById('feedback-form') : null;
}

/** The controller locks the description while a post or an upload runs. */
function feedbackLocked(): boolean {
  const text = typeof document !== 'undefined' ? document.getElementById('feedback-text') as HTMLTextAreaElement | null : null;
  return !!text?.readOnly;
}

export function FeedbackDialog() {
  // Text only React writes follows the language here. A node the controller
  // writes too starts from <ControllerText>, which React never updates.
  const t = useMessages('dialogs');
  // #4289: the form's switch to comment mode, offered where the device
  // has not turned it off (not in the side panel). Read on every open,
  // since the setting lives on the device and can change between opens.
  const [offersComment, setOffersComment] = useState(false);
  // #5687: the attached picture or clip a thumbnail asked to see full size.
  // Null until a tap, so the prerendered document never carries it.
  const [preview, setPreview] = useState<FeedbackPreviewItem | null>(null);
  // The card, as a bottom sheet on a phone (#4554): `useKeyboardSurface`
  // rides the keyboard with it the way the sign-in sheet's does, and the
  // sheet's slide-up is `useStaticModal`'s `phoneSheet` presentation.
  const cardRef = useRef<HTMLDivElement>(null);
  // How much of the sheet's top its heading covers while it is pinned with
  // the keys up (app.css, phone review #17): the card's 24px top padding,
  // the grabber's 6px, the heading row's own height and 8px under it. Measured
  // with the keys down only (the heading in the flow), so it holds still
  // while they are up and the surface never re-attaches mid-reveal.
  const [headPx, setHeadPx] = useState(0);
  const dialog = useDialog<OpenOptions>('feedback', {
    phoneSheet: true,
    onOpen: (opts) => {
      if (opts?.edit) setOffersComment(false);
      else setOffersComment(formOffersComment());
      Feedback._open(opts || {});
      // The page under the form is drawn now for its Comment switch, as the
      // menu does for "Suggest an improvement" (a no-op where the switch is off).
      if (!opts?.edit) prepareComment();
    },
    // A closed dialog never leaves a preview behind: `_reset` revokes the
    // object URLs the preview would be reading.
    onClose: () => {
      setPreview(null);
      Feedback._reset();
    },
  });
  // After the dialog's own effects, which mark the card as a phone sheet.
  useEffect(() => {
    if (typeof document === 'undefined' || document.documentElement.classList.contains(KB_OPEN_CLASS)) return;
    const card = cardRef.current;
    const heading = card?.querySelector('#feedback-form > .feedback-head') as HTMLElement | null;
    const next = card?.closest('[data-dialog-sheet]') && heading?.offsetHeight ? 24 + 6 + heading.offsetHeight + 8 : 0;
    if (next !== headPx) setHeadPx(next);
  });
  // With the keys up the heading stays at the sheet's top (app.css, phone
  // review #17), so a field is revealed under it as well as above the row.
  useKeyboardSurface(cardRef, { ride: true, foot: '.feedback-actions', head: headPx });
  // The keys going down put the sheet back where it was before they came up
  // (phone review #94): it returned to full height still scrolled by the
  // field's reveal, its heading cut off. Read off <html>'s class, which
  // lib/keyboard-open.ts sets and clears in the viewport's own events.
  useEffect(() => {
    if (typeof MutationObserver !== 'function' || typeof document === 'undefined') return undefined;
    const root = document.documentElement;
    let up = root.classList.contains(KB_OPEN_CLASS);
    let before: number | null = null;
    const watch = new MutationObserver(() => {
      const now = root.classList.contains(KB_OPEN_CLASS);
      if (now === up) return;
      up = now;
      const card = cardRef.current;
      if (!card || !card.closest('[data-dialog-sheet]')) { before = null; return; }
      if (now) { before = card.scrollTop; return; }
      const top = before ?? 0;
      before = null;
      // After the band has dropped and the sheet has grown back.
      requestAnimationFrame(() => { card.scrollTop = top; });
    });
    watch.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => watch.disconnect();
  }, []);
  // Comment mode instead, taking the form's draft: the words wait for the
  // first click on the page, and the pictures, title, Kudos and destination
  // go into that comment's box.
  const toComment = () => {
    const carry = Feedback._takeDraft();
    const any = carry.text.trim() || carry.title || carry.images.length || carry.bounty;
    // Comment mode opens once the form's close has committed and its back
    // record is spent: opened in the same task, the kit's dismiss would run
    // after the mode mounted and take the mode's Escape with it.
    dialog.closeThen(() => openCommentMode({ via: 'switch', carry: any ? carry : null }));
  };

  // Was the middle of `App.bindEvents`. Layout effect, so the header's
  // speech-bubble button and the ?shot=feedback deep link are both live
  // before the first paint that could act on them.
  useIsomorphicLayoutEffect(() => {
    // The controller builds the thumbnails, so it asks the island to show
    // one (#5687); the placeholder in the module is where a tap before
    // wiring lands.
    Feedback._preview = (item) => setPreview(item);
    initFeedback();
  }, []);

  return (
    <>
    <DialogRoot
      id="feedback-modal"
      ref={dialog.rootRef}
      {...dialog.backdropProps}
    >
      <DialogCard size="sm" ref={cardRef}>
        {/* The sheet's handle (#4554), shown only in the phone sheet's
            presentation (app.css's `[data-dialog-sheet]` rules). No id: the
            prerendered shell gains nothing it has to name. */}
        <div aria-hidden="true" className="feedback-sheet-grabber" />
        {/* #3907: Return in the title goes on to the description, where it is
            a new line (the iOS keyboard's chevrons are gone). A handler, not
            markup: nothing here is written, so the controller still owns
            every node inside. ⌘/Ctrl+Enter still posts, from the controller. */}
        <div id="feedback-form" onKeyDown={returnKeyHandler()}>
        {/* #4065: the drop zone while a file is held over the form. The
            controller's own `drop` listener attaches the files (images to the
            screenshot row, a clip to the video slot); this draws the outline
            only, and nothing in the controller writes this node. Off while
            the form is locked for a submit or an upload, as its drop is. */}
        <HostDropOverlay host={feedbackForm} label={t('dialogs:feedback.dropLabel')} isDisabled={feedbackLocked} />
        {/* SUGGEST AN IMPROVEMENT, from every way in. It was "Send
            feedback", then "Ask for a change" from the hub's ⋯ (QA
            2026-09-24) and from every way in (UI overhaul); people read
            feedback as a note to nobody in particular, when what it posts is
            a request the members of the place it goes can see and Homeroom
            bot tries to build. The line under the heading says exactly that.
            "Suggest an improvement" since the first-session run-through
            (5 Oct 2026), in a newcomer's words.

            THE FORM, SIMPLIFIED (1 Dec 2026). It was eleven rows: the
            heading, who sees it, a link to your requests, the switch and a
            hint beside it, a question over two destination tiles, a labelled
            title field, a labelled description, the attach buttons and a
            line counting images that were not attached yet, and Cancel
            beside Post request. It is the heading with a close button, one
            line, the switch, the draft title, the words, and one row: where
            it goes, the two ways to attach, Post. Nothing it could do is
            gone; what left is what was only said. */}
        {/* The heading and the way out on one row. The close button is what
            Cancel was, and keeps its id: the controller's save-for-later path
            and the confirmation's Done still close the dialog by clicking it
            (`document.getElementById('feedback-cancel').click()`), which
            keeps working through a rendered handler: a programmatic click
            dispatches a real event, and React 19 delegates its listeners at
            document.body. A 44px target round a 32px disc, as comment mode's
            sheet has. With the keys up on a phone this row stays at the
            sheet's top (app.css, `.feedback-head`). */}
        <div className="feedback-head flex items-start gap-2">
          <h2 className="min-w-0 flex-1 text-lg font-bold">
            {t('dialogs:feedback.heading')}
          </h2>
          <button
            id="feedback-cancel"
            type="button"
            aria-label={t('core:common.close')}
            title={t('core:common.close')}
            className="-my-2 -me-2 grid h-11 w-11 shrink-0 place-items-center rounded-full"
            onClick={() => dialog.close()}
          >
            <span className="grid h-8 w-8 place-items-center rounded-full bg-zinc-200 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-100">
              <XIcon className="h-4 w-4" aria-hidden="true" />
            </span>
          </button>
        </div>
        <p className="mt-0.5 mb-3 text-sm text-zinc-600 dark:text-zinc-400">
          {t('dialogs:feedback.intro')}
        </p>
        {/* #4289: this form, or comment mode, where a click on the page is
            the comment. "Suggest an improvement" opens comment mode, and this
            form is reached from its Form switch; this is the way back.
            React's own node, which the controller never writes; hidden in the
            prerendered shell (the class, as the rest of this card is), since
            `offersComment` starts false until the dialog opens. The switch's
            two names say what each does; the hint that sat beside it
            ("Click on the page to comment") said it a second time. */}
        <div className={offersComment ? 'mb-3 flex items-center gap-2' : 'hidden'}>
          <Tabs kind="radio" look="segment" values={FEEDBACK_MODES} value="form" onValueChange={(next) => { if (next === 'comment') toComment(); }}>
            <TabsList aria-label={t('dialogs:feedback.mode.label')}>
              <TabsTrigger value="form" title={t('dialogs:feedback.mode.formTitle')}>
                <DescriptionIcon />
                {t('dialogs:feedback.mode.form')}
              </TabsTrigger>
              <TabsTrigger value="comment" title={t('dialogs:feedback.mode.commentTitle')}>
                <ChatIcon />
                {t('dialogs:feedback.mode.comment')}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        {/*
            #556: the draft title, auto-filled live from the description (the
            controller debounces POST /api/feedback/title as you type). Left
            blank at submit, the server names the issue as before.

            ABOVE THE WORDS, AS ONE LINE (1 Dec 2026): a grey "Title" and the
            field with no box of its own, where it was a labelled, boxed field
            marked optional. Before there is a title the field's own
            placeholder says one is coming ("Suggested as you type"), so
            nothing moves when it arrives. The same line comment mode's box
            carries.
        */}
        <div className="mb-1 flex items-center gap-2">
          <Label id="feedback-title-label" htmlFor="feedback-title" className="shrink-0 text-sm font-semibold text-zinc-500 dark:text-zinc-400">
            {t('dialogs:feedback.title.label')}
          </Label>
          <Input
            id="feedback-title"
            type="text"
            maxLength={200}
            enterKeyHint="next"
            placeholder={t('dialogs:feedback.title.placeholder')}
            width="flex"
            box="groupRow"
            hint="muted"
            ring="bare"
            // A suggested title longer than the field ends in an ellipsis
            // while the field is not being typed in, not cut through a
            // letter (phone review #94).
            className="py-1 font-semibold text-ellipsis placeholder:font-normal"
          />
        </div>
        {/*
            #1603: the description was always mandatory — the controller's
            submit returned early on an empty one and said nothing, so the
            button looked dead. The refusal is on screen
            (#feedback-text-error, filled and revealed by
            ./feedback-controller on an empty submit).

            `aria-required`, not the HTML `required` attribute: these fields
            are not inside a <form>, so `required` buys no native behaviour
            here while switching :invalid on for a field nobody has touched.

            The error node renders EMPTY and hidden, exactly like
            #feedback-status below it — the controller owns its text, and an
            initial render that already carried the message would both lie on
            open and mismatch on hydration.
        */}
        <div>
          {/* "What should change?" is the field's own greyed words now; the
              label stays for a screen reader, which a placeholder alone does
              not name the field for. */}
          <Label id="feedback-text-label" htmlFor="feedback-text" className="sr-only">
            {t('dialogs:feedback.description.label')}
          </Label>
          <Textarea
            id="feedback-text"
            rows={4}
            maxLength={FEEDBACK_DESCRIPTION_MAX}
            aria-required="true"
            placeholder={t('dialogs:feedback.description.placeholder')}
            className="resize-none"
          >
          </Textarea>
          <p id="feedback-text-error" role="alert" className="hidden mt-1 text-xs text-red-700 dark:text-red-400">
          </p>
        </div>
        {/*
            #683/#824: desktop drag-to-select, native mobile capture, and a
            Photos fallback all converge on one preview/upload list.

            #3027: up to three images. #feedback-screenshot-preview is the
            thumbnail LIST, rendered empty: the controller appends one item
            per image (preview, status, its own 48px remove button) and takes
            them away again, so it is that module's host like the rest of the
            card. #feedback-screenshot-count says how many are attached of how
            many fit; it renders empty and hidden for the same hydration
            reason as #feedback-status, and the controller fills and shows it
            once something is attached (1 Dec 2026: it said "You can attach up
            to 3 images" on an empty form, a limit nobody had asked about
            yet). The picker takes several files at once (`multiple`); the
            controller keeps only as many as there is room for. The buttons
            that attach are in the bottom row.
        */}
        <div>
          <input
            id="feedback-screenshot-input"
            type="file"
            accept="image/png,image/jpeg"
            multiple
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
          />
          <input
            id="feedback-video-input"
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
          />
          <p id="feedback-screenshot-count" className="hidden mt-2 text-xs text-zinc-500 dark:text-zinc-400">
          </p>
          <div id="feedback-screenshot-preview" className="hidden mt-2 flex-wrap items-center gap-2">
          </div>
          {/*
            #3940: video clips. One clip per issue, chosen alongside the
            images above: the popover's Video row (#feedback-video-btn) picks
            an MP4/WebM/MOV file (never `multiple`), #feedback-video-preview
            renders its thumbnail row (first-frame preview, upload state, its
            own 48px remove button), filled by the controller, hidden for the
            same hydration reason as the screenshot controls.
          */}
          <div id="feedback-video-preview" className="hidden mt-2 flex-wrap items-center gap-2">
          </div>
        </div>
        {/*
            #685: opt-in app state snapshot. Hidden unless the open app has
            registered a state provider via usernode.issueState.register()
            AND the feedback target is "This app" (wired in the controller).
        */}
        <div id="feedback-state-row" className="hidden mt-2">
          <label className="flex items-start gap-2 cursor-pointer select-none">
            <input
              id="feedback-state-checkbox"
              type="checkbox"
              defaultChecked={true}
              className="accent-violet-500 w-4 h-4 mt-0.5"
            />
            <span className="text-xs text-zinc-600 dark:text-zinc-400">
              <RichMessage
                id="dialogs:feedback.state.label"
                components={[<span className="font-medium text-zinc-700 dark:text-zinc-300" />]}
              />
            </span>
          </label>
        </div>
        {/*
            #5048: file it as a private request, which only platform admins
            can see. Shown to full admins only (the controller unhides it);
            ticked, the request is kept in Homeroom and never becomes a
            GitHub issue, so the bounty and app-state rows hide and nothing
            attached goes with it. Same utility classes as the rows around it.
        */}
        <div id="feedback-private-row" className="hidden mt-2">
          <label className="flex items-start gap-2 cursor-pointer select-none">
            <input id="feedback-private-checkbox" type="checkbox" className="accent-violet-500 w-4 h-4 mt-0.5" />
            <span className="text-xs text-zinc-600 dark:text-zinc-400">
              <RichMessage
                id="dialogs:feedback.private.label"
                components={[<span className="font-medium text-zinc-700 dark:text-zinc-300" />]}
              />
              <br />
              <span className="text-zinc-500 dark:text-zinc-500">{t('dialogs:feedback.private.note')}</span>
            </span>
          </label>
        </div>
        {/*
            #964: opt-in kudos bounty on the issue this dialog is about to
            file. Starts UNCHECKED on every open (the controller's _open) —
            filing feedback must never quietly spend someone's weekly
            allowance. The note under it carries the viewer's live remaining
            figure, and the checkbox is disabled at zero; the server is the
            real gate either way, and a bounty that can't be placed never
            costs the user their filed issue. Same utility classes as
            #feedback-state-row above, so no new Tailwind names appear.

            #1582 shortened this line to what a bounty DOES. What it used to
            also carry — that ticking the box spends 1 of the viewer's weekly
            kudos — moved into the note below rather than going away: this
            control spends a real allowance, so the cost has to stay on
            screen. The note already had the live remaining figure and is the
            right place for it.

            #2586 made that line one sentence about the person it thanks:
            "Put a kudos on this to thank whoever solves it". The emphasised
            run no longer ends in a colon, so the separating space rides
            inside the plain run's string — a bare whitespace expression
            between the two would be two adjacent text children, which
            cannot survive hydration (React #418) and the shell build
            refuses it.
        */}
        <div id="feedback-bounty-row" className="hidden mt-2">
          <label className="flex items-start gap-2 cursor-pointer select-none">
            <input id="feedback-bounty-checkbox" type="checkbox" className="accent-violet-500 w-4 h-4 mt-0.5" />
            <span className="text-xs text-zinc-600 dark:text-zinc-400">
              <RichMessage
                id="dialogs:feedback.bounty.label"
                components={[<span className="font-medium text-zinc-700 dark:text-zinc-300" />]}
              />
              <br />
              <span id="feedback-bounty-note" className="text-zinc-500 dark:text-zinc-500">
              </span>
            </span>
          </label>
        </div>
        {/*
            #2888: the red "Choose where this goes." the controller shows when
            Post is pressed with no destination (the button stays live; it
            refuses and says why rather than sitting disabled). Renders EMPTY
            and hidden for the same two reasons #feedback-text-error does: the
            controller owns the text, and a line on the initial render would
            both lie and mismatch on hydration. The controller also points the
            destination's `aria-describedby` at it while it is up. It sits
            over the bottom row, whose first control is the one to fix.

            #1603 is the precedent this follows: a control that refuses and
            says nothing reads as a broken control, so the reason is on
            screen beside the thing to fix.
        */}
        <p id="feedback-target-hint" className="hidden mt-2 text-xs text-zinc-600 dark:text-zinc-400">
        </p>
        <div id="feedback-status" className="text-sm mt-2 hidden">
        </div>
        {/* #3994: a message saved on this device that has not sent yet is
            sent again on a press, instead of only when the outbox's own
            triggers fire. The controller shows it while anything is waiting
            and words it while a try is running. */}
        <button
          id="feedback-queue-retry"
          type="button"
          className="hidden mt-1 min-h-[44px] text-sm font-semibold text-violet-700 hover:underline disabled:cursor-not-allowed disabled:opacity-40 dark:text-violet-300"
        >
          <ControllerText id="dialogs:feedback.queue.retry" />
        </button>
        {/* ONE ROW OF CONTROLS (1 Dec 2026): where it goes, the two ways to
            attach, and Post at the end. #4033: the row stays on screen while
            the form above it scrolls (a long description, the kudos row).
            `.feedback-actions` in app.css pins it to the bottom of the kit
            modal, which is the scroller. Its two popovers open UPWARD
            (`.feedback-pop-up`), over the form: under the row there is only
            the card's edge, which cut the paperclip's menu off. */}
        <div className="feedback-actions flex items-center gap-2 mt-4">
          {/*
              WHERE IT GOES: one chip, "To Audit Garden", where the question
              "Where should this go?" sat over two tiles. The open app is the
              default (#5992) and Homeroom is one menu away, so most requests
              never touch it.

              The two choices are the radio buttons they always were, in the
              chip's popover: same ids, same `aria-checked` contract, and the
              controller's own click handlers. #2707, #5992: BOTH render
              `aria-checked="false"`, because the controller decides on open
              and this prerendered markup cannot know whether an app is open.
              The controller writes the chip's words ("To <name>") and opens
              and closes the popover. With only one destination reachable it
              shows the same words as plain text (#feedback-target-plain) in
              the chip's place: a tap that cannot change anything is just a
              tax. Both render EMPTY: the words name a place this prerendered
              markup cannot know.

              `py-1` is what the look reads to give a button its small text
              (app.css, the level 2 flat button): the chip is a secondary
              control beside the row's one action.
          */}
          <div className="relative min-w-0">
            <button
              id="feedback-target-chip"
              type="button"
              aria-haspopup="true"
              aria-expanded="false"
              aria-controls="feedback-target"
              className="inline-flex h-11 max-w-full min-w-0 items-center gap-1 rounded-full bg-zinc-200 py-1 ps-3.5 pe-2.5 text-sm font-medium text-zinc-900 transition-colors dark:bg-zinc-700 dark:text-white"
            >
              <span id="feedback-target-chip-label" className="min-w-0 truncate"></span>
              <ChevronDownIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
            <span id="feedback-target-plain" className="hidden block min-w-0 truncate text-sm font-medium text-zinc-900 dark:text-zinc-100"></span>
            <div id="feedback-target" role="radiogroup" aria-label={t('dialogs:feedback.target.label')} className="feedback-attach-pop feedback-pop-up hidden">
              <button
                type="button"
                role="radio"
                aria-checked="false"
                data-feedback-target="app"
                id="feedback-target-app"
                className="feedback-attach-option"
              >
                {/* The controller writes the app's name here, and "No app
                    open" when there is none. */}
                <span id="feedback-target-app-name" className="min-w-0 truncate"><ControllerText id="dialogs:feedback.target.thisApp" /></span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked="false"
                data-feedback-target="platform"
                id="feedback-target-platform"
                className="feedback-attach-option"
              >
                <span className="min-w-0 truncate">Homeroom</span>
              </button>
            </div>
          </div>
          {/*
              #4127: Photos and the video picker are the two rows of a small
              popover on one paperclip button (#feedback-attach-btn), drawn in
              the vote popover's frame. The rows keep their ids, so the
              controller's handlers, limits and disabled states are what they
              were; it also opens and closes the popover (outside click,
              Escape, a choice). Popover, rows, paperclip and the screenshot
              button all render hidden for the same hydration reason as the
              rest of the card: the controller shows them on open.

              The screenshot button is its camera alone (1 Dec 2026). Its
              words stay for a screen reader: the controller still writes
              them ("Attach screenshot", "Attach another", "Take screenshot"
              in the app). Every control in the row is a 44px target.
          */}
          <button
            id="feedback-screenshot-btn"
            type="button"
            className="hidden inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-900 dark:text-zinc-100 transition-colors"
          >
            <CameraIcon className="w-5 h-5" aria-hidden="true" />
            <span data-screenshot-label="" className="sr-only"><ControllerText id="dialogs:feedback.screenshot.attach" /></span>
          </button>
          <div className="relative shrink-0">
            <button
              id="feedback-attach-btn"
              type="button"
              aria-haspopup="menu"
              aria-expanded="false"
              aria-controls="feedback-attach-menu"
              aria-label={t('dialogs:feedback.attach.button')}
              title={t('dialogs:feedback.attach.button')}
              className="hidden inline-flex h-11 w-11 items-center justify-center rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-900 dark:text-zinc-100 transition-colors"
            >
              <PaperclipIcon className="w-5 h-5" aria-hidden="true" />
            </button>
            <div id="feedback-attach-menu" role="menu" aria-label={t('dialogs:feedback.attach.menu')} className="feedback-attach-pop feedback-pop-up hidden">
              <button
                id="feedback-screenshot-picker-btn"
                type="button"
                role="menuitem"
                className="feedback-attach-option hidden"
              >
                <PhotoIcon aria-hidden="true" />
                {t('dialogs:feedback.attach.photo')}
              </button>
              <button
                id="feedback-video-btn"
                type="button"
                role="menuitem"
                className="feedback-attach-option hidden"
              >
                <VideoCameraIcon aria-hidden="true" />
                <span data-video-label=""><ControllerText id="dialogs:feedback.video.add" /></span>
              </button>
            </div>
          </div>
          {/* `ms-auto` puts Post at the row's end. A spacer between would cost
              the row a gap, and on a phone the chip needs every pixel to
              show a name whole. */}
          <Button id="feedback-submit" className="ms-auto min-h-[44px] shrink-0">
            <ControllerText id="dialogs:feedback.submit.post" />
          </Button>
        </div>
        </div>
        <section id="feedback-edit" className="hidden" aria-labelledby="feedback-edit-heading" tabIndex={-1} onKeyDown={returnKeyHandler()}>
          <h2 id="feedback-edit-heading" className="text-xl font-bold mb-1">{t('dialogs:feedback.edit.heading')}</h2>
          <p id="feedback-edit-window" className="text-xs text-zinc-500 dark:text-zinc-400 mb-4"></p>
          <Label htmlFor="feedback-edit-title" className="mb-1">{t('dialogs:feedback.edit.titleLabel')}</Label>
          <Input id="feedback-edit-title" maxLength={200} enterKeyHint="next" className="mb-3" />
          <Label htmlFor="feedback-edit-text" className="mb-1">{t('dialogs:feedback.description.label')}</Label>
          <Textarea id="feedback-edit-text" rows={5} maxLength={FEEDBACK_DESCRIPTION_MAX} />
          <p id="feedback-edit-status" role="status" className="hidden text-sm text-red-700 dark:text-red-400 mt-2"></p>
          <div className="feedback-actions flex gap-3 mt-4">
            <Button id="feedback-edit-cancel" variant="neutral" ink="neutral" layout="flex" className="min-h-[44px]">{t('core:common.cancel')}</Button>
            <Button id="feedback-edit-save" layout="flex" disabledStyle="block" className="min-h-[44px]"><ControllerText id="dialogs:feedback.edit.save" /></Button>
          </div>
        </section>
        {/*
            ONE CONFIRMATION (1 Dec 2026), where there were three: the plain
            one, the one for a request Homeroom bot builds ("Your idea is
            underway!", with Open chat and Build it now), and the first
            request's own section, six actions long. Each asked the person to
            choose a next step at the moment they had just finished one. Now:
            a heading, one line, Done, the request, and a small way to correct
            it. The controller words the heading ("Thanks! Posted to Run
            Club"; "Your first request is in!" the first time) and the line
            (Homeroom bot's estimate where it builds the request, "Your idea
            is on the board now." where it does not, led by "You just helped
            shape Run Club." the first time), and fills the notice with any
            bounty outcome, so the notice renders empty and hidden for the
            reason #feedback-status does. #3186: it stays until Done.
        */}
        <section id="feedback-sent" className="hidden" aria-labelledby="feedback-sent-title" tabIndex={-1}>
          <h2 id="feedback-sent-title" className="text-lg font-bold mb-3">
            <ControllerText id="dialogs:feedback.sent.title" />
          </h2>
          <p id="feedback-sent-notice" className="hidden text-sm text-emerald-700 dark:text-emerald-400 mb-2" role="status"></p>
          <p id="feedback-sent-line" className="text-sm text-zinc-600 dark:text-zinc-400 mb-4">
            <ControllerText id="dialogs:feedback.sent.line" />
          </p>
          {/* Where Homeroom bot builds it: get a ping when it is ready? (the
              notification ask). Its own React child, which the controller
              never writes into; it only says when it is wanted
              (../notify-ask/suggestion-ask.tsx). Nothing in the prerender. */}
          <SuggestionAsk />
          {/* #5687: Done is what the sheet is for, so it is the filled
              primary button and comes first. #6897: the posted request's own
              page, where its status, votes and replies are, is the one
              neutral button under it, shown wherever the post says where it
              went. Edit request is the quiet link under them: it stays
              because it is the only place a request can be corrected after
              posting, for the five minutes the server allows. The controller
              toggles `hidden` on both. */}
          <div className="flex flex-col gap-3">
            <Button id="feedback-sent-done" className="min-h-[44px]">{t('core:common.done')}</Button>
            <Button id="feedback-sent-request" variant="neutral" ink="neutral" className="hidden min-h-[44px]">{t('dialogs:feedback.sent.request')}</Button>
            <Button id="feedback-sent-edit" type="button" variant="unstyled" size="inline" ink="none" className="hidden min-h-[44px] self-center px-2 text-zinc-500 underline underline-offset-2 dark:text-zinc-400">{t('dialogs:feedback.edit.button')}</Button>
          </div>
        </section>
      </DialogCard>
    </DialogRoot>
    {/* #5687: beside the dialog root rather than inside it, so a tap on the
        dark around the picture is the preview's alone. */}
    {preview ? <FeedbackPreview item={preview} onClose={() => setPreview(null)} /> : null}
    </>
  );
}
