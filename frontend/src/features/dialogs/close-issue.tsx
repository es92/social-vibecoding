/**
 * Close-issue dialog (#close-issue-modal).
 *
 * "Propose closing issue #N" — opens a group vote; if it passes, the issue is
 * closed here and on GitHub.
 *
 * Markup extracted verbatim from Shell.tsx by #1078 chunk A; #1078 chunk I
 * moved the behaviour in and made it stateful. The render output is still
 * byte-identical to what the shell shipped — same ids, same class strings,
 * same `hidden` semantics, same data-* attributes — and
 * tests/baselines/shell-markup.json plus the prerendered public/index.html in
 * this commit are the proof.
 *
 * ── What moved, and from where ────────────────────────────────────────
 *
 * `AppView.promptCloseIssue` / `.closeCloseIssueModal` / `.submitCloseIssue`
 * and the `_closeIssueTarget` field were public/js/app-view.js:9136-9203; the
 * cancel/backdrop/form/⌘↵ listeners were public/js/app.js's `bindEvents`.
 * They are all here now. `AppView.promptCloseIssue(n)` still exists as the
 * public entry point — the issue rows call it — but it is a one-line forward
 * to this island's controller.
 *
 * The fields stay UNCONTROLLED (a ref, not `value`). That is deliberate: a
 * controlled `<textarea>` renders a `value` attribute during the prerender
 * pass, and this document is compared against the hand-written shell's markup
 * attribute for attribute. React owns what the shell left empty — the error
 * line's text, the submit button's `disabled` — and nothing else.
 */

import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';

import { Button } from '@/components/ui/button';
import { DialogCard, DialogRoot } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';

import { InlineError } from '../apps/load-error';
import { plainErrorText } from '../../lib/error-text';
import { RichMessage, useMessages } from '../../lib/i18n/react';
import { useHiddenClass } from '../../lib/legacy-dom';
import { useDialog } from './use-dialog';

/** #6988: a bare number (the issue rows' old call) or the full open payload. */
export type CloseIssuePayload = number | string | {
  issueNumber?: number | string;
  /** Prefills the reason box — the bot's own reason for a gone close offer. */
  reason?: string;
  /** The project to file the vote on, when AppView.appData does not have it. */
  slug?: string;
  /**
   * 14 Dec 2026: the project's requests are GitHub issues, so the vote is
   * carried out there too and the reason posted on the issue; the dialog
   * says so only then.
   */
  github?: boolean;
};

function readPayload(payload?: CloseIssuePayload | null): {
  issueNumber: number | string;
  reason: string;
  slug: string;
  github: boolean;
} {
  if (payload && typeof payload === 'object') {
    return {
      issueNumber: payload.issueNumber ?? '',
      reason: typeof payload.reason === 'string' ? payload.reason : '',
      slug: typeof payload.slug === 'string' ? payload.slug : '',
      github: payload.github === true,
    };
  }
  return { issueNumber: payload ?? '', reason: '', slug: '', github: false };
}

export function CloseIssueDialog() {
  const t = useMessages('dialogs');
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<number | string | null>(null);
  const slugRef = useRef('');
  const [issueNumber, setIssueNumber] = useState<number | string>('');
  const [github, setGithub] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const dialog = useDialog<CloseIssuePayload>('closeIssue', {
    onOpen: (payload) => {
      const next = readPayload(payload);
      targetRef.current = next.issueNumber;
      slugRef.current = next.slug;
      setIssueNumber(next.issueNumber);
      setGithub(next.github);
      setError('');
      if (reasonRef.current) reasonRef.current.value = next.reason;
      // Was `setTimeout(() => reason.focus(), 0)`: the card is inside the
      // kit shell by now, and focusing before the shell's own opening
      // animation settles scrolls the page on iOS.
      setTimeout(() => reasonRef.current?.focus(), 0);
    },
    onClose: () => {
      targetRef.current = null;
      slugRef.current = '';
      setError('');
      if (reasonRef.current) reasonRef.current.value = '';
    },
  });

  useHiddenClass(errorRef, !error);

  // Verbatim from AppView.submitCloseIssue. The two globals it reaches for —
  // AppView (appData, _loadDevFeed, _renderTopicHead) and App (currentSubTab)
  // — are the same ones the method read as file-scope names; app-view.js is a
  // classic script and cannot be imported from.
  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const target = targetRef.current;
    const appView = window.AppView;
    const appData = appView?.appData;
    // #6988: the side panel's column may not have appData yet; the open
    // payload's slug, then the open app's, are what the vote is filed on.
    const app = (window as unknown as { App?: { currentApp?: string | null } }).App;
    const slug = slugRef.current || appData?.slug || app?.currentApp || '';
    if (!target || !slug) {
      setError(t('dialogs:closeIssue.error.noApp'));
      return;
    }
    const reason = (reasonRef.current?.value || '').trim();

    setBusy(true);
    try {
      const resp = await fetch(`/api/apps/${slug}/issues`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'close_issue',
          payload: { issueNumber: target, ...(reason ? { reason } : {}) },
        }),
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        setError(data.error || t('dialogs:closeIssue.error.failed'));
        return;
      }
    } catch (fetchErr) {
      setError(plainErrorText(fetchErr, t('dialogs:closeIssue.error.failed')));
      return;
    } finally {
      setBusy(false);
    }

    dialog.close();
    // #6595: the view this was proposed from re-reads at once. The board's
    // own load below does nothing on the Homeroom bot tab's column or in the
    // side panel, and even on the board it does not read the thread that
    // draws the vote card.
    (window.App?._liveRefresh as
      ((kind: string, ids: null, opts: Record<string, unknown>) => unknown) | undefined)
      ?.('issue', null, { appSlug: slug, issueNumber: target });
    await (appView?._loadDevFeed as (() => Promise<void>) | undefined)?.();
  }

  // ⌘/Ctrl+Enter submits from the textarea — was a keydown listener app.js
  // attached to #close-issue-reason.
  function onReasonKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    if (!busy) void submit();
  }

  return (
    <DialogRoot
      id="close-issue-modal"
      ref={dialog.rootRef}
      {...dialog.backdropProps}
    >
      <DialogCard size="sm">
        <h2 className="text-lg font-bold mb-1">
          <RichMessage
            id="dialogs:closeIssue.title"
            values={{ number: issueNumber }}
            components={[<span id="close-issue-number" className="font-mono" />]}
          />
        </h2>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-4">
          {github ? t('dialogs:closeIssue.explanationGithub') : t('dialogs:closeIssue.explanation')}
        </p>
        <form id="close-issue-form" className="space-y-4" onSubmit={submit}>
          <div>
            <label
              htmlFor="close-issue-reason"
              className="block text-sm font-medium text-zinc-500 dark:text-zinc-400 mb-1"
            >
              <RichMessage id="dialogs:closeIssue.reason.label" components={[<span className="font-normal" />]} />
            </label>
            <Textarea
              id="close-issue-reason"
              ref={reasonRef}
              rows={3}
              maxLength={2000}
              box="dialog"
              hint="muted"
              ring="seamless"
              placeholder={t('dialogs:closeIssue.reason.placeholder')}
              onKeyDown={onReasonKeyDown}
            >
            </Textarea>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              {github ? t('dialogs:closeIssue.reason.hintGithub') : t('dialogs:closeIssue.reason.hint')}
            </p>
          </div>
          <div id="close-issue-error" ref={errorRef} className="hidden">
            {error ? <InlineError message={error} /> : null}
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              id="close-issue-cancel"
              className="flex-1 rounded-lg bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 px-4 py-2 text-sm font-medium text-zinc-900 dark:text-zinc-100 transition-colors"
              onClick={() => dialog.close()}
            >
              {t('core:common.cancel')}
            </button>
            <Button
              type="submit"
              id="close-issue-submit"
              layout="flex"
              disabled={busy}
            >
              {t('dialogs:closeIssue.submit')}
            </Button>
          </div>
        </form>
      </DialogCard>
    </DialogRoot>
  );
}
