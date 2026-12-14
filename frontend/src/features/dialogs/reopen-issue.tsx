/**
 * Reopen-issue dialog (#reopen-issue-modal).
 *
 * "Propose reopening issue #N" — opens a group vote; if it passes, the issue
 * is reopened here and on GitHub. The mirror of `close-issue.tsx`, and the
 * same shape: an optional reason box and a submit that POSTs a governance
 * proposal (#6000).
 *
 * The fields stay UNCONTROLLED (a ref, not `value`). React owns what the
 * shell left empty — the error line's text, the submit button's `disabled` —
 * and nothing else.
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

/**
 * A bare number, or the request's number with the project to file the vote
 * on (14 Dec 2026: All workshop threads' column, where AppView holds no
 * project; the close dialog's payload, close-issue.tsx).
 */
export type ReopenIssuePayload = number | string | {
  issueNumber?: number | string;
  slug?: string;
  /** The project's requests are GitHub issues (close-issue.tsx says why). */
  github?: boolean;
};

function readPayload(payload?: ReopenIssuePayload | null): { issueNumber: number | string; slug: string; github: boolean } {
  if (payload && typeof payload === 'object') {
    return {
      issueNumber: payload.issueNumber ?? '',
      slug: typeof payload.slug === 'string' ? payload.slug : '',
      github: payload.github === true,
    };
  }
  return { issueNumber: payload ?? '', slug: '', github: false };
}

export function ReopenIssueDialog() {
  const t = useMessages('dialogs');
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<number | string | null>(null);
  const slugRef = useRef('');
  const [issueNumber, setIssueNumber] = useState<number | string>('');
  const [github, setGithub] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const dialog = useDialog<ReopenIssuePayload>('reopenIssue', {
    onOpen: (payload) => {
      const next = readPayload(payload);
      targetRef.current = next.issueNumber === '' ? null : next.issueNumber;
      slugRef.current = next.slug;
      setIssueNumber(next.issueNumber);
      setGithub(next.github);
      setError('');
      if (reasonRef.current) reasonRef.current.value = '';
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

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const target = targetRef.current;
    const appView = window.AppView;
    // The payload's project, else AppView's.
    const slug = slugRef.current || appView?.appData?.slug || '';
    if (!target || !slug) return;
    const reason = (reasonRef.current?.value || '').trim();

    setBusy(true);
    try {
      const resp = await fetch(`/api/apps/${slug}/issues`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'reopen_issue',
          payload: { issueNumber: target, ...(reason ? { reason } : {}) },
        }),
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        setError(data.error || t('dialogs:reopenIssue.error.failed'));
        return;
      }
    } catch (fetchErr) {
      setError(plainErrorText(fetchErr, t('dialogs:reopenIssue.error.failed')));
      return;
    } finally {
      setBusy(false);
    }

    dialog.close();
    // #6595: as the close dialog does — the view this was proposed from
    // re-reads at once, wherever it is shown.
    (window.App?._liveRefresh as
      ((kind: string, ids: null, opts: Record<string, unknown>) => unknown) | undefined)
      ?.('issue', null, { appSlug: slug, issueNumber: target });
    await (appView?._loadDevFeed as (() => Promise<void>) | undefined)?.();
  }

  // ⌘/Ctrl+Enter submits from the textarea, as the close dialog does.
  function onReasonKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    if (!busy) void submit();
  }

  return (
    <DialogRoot
      id="reopen-issue-modal"
      ref={dialog.rootRef}
      {...dialog.backdropProps}
    >
      <DialogCard size="sm">
        <h2 className="text-lg font-bold mb-1">
          <RichMessage
            id="dialogs:reopenIssue.title"
            values={{ number: issueNumber }}
            components={[<span id="reopen-issue-number" className="font-mono" />]}
          />
        </h2>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-4">
          {github ? t('dialogs:reopenIssue.explanationGithub') : t('dialogs:reopenIssue.explanation')}
        </p>
        <form id="reopen-issue-form" className="space-y-4" onSubmit={submit}>
          <div>
            <label
              htmlFor="reopen-issue-reason"
              className="block text-sm font-medium text-zinc-500 dark:text-zinc-400 mb-1"
            >
              <RichMessage id="dialogs:reopenIssue.reason.label" components={[<span className="font-normal" />]} />
            </label>
            <Textarea
              id="reopen-issue-reason"
              ref={reasonRef}
              rows={3}
              maxLength={2000}
              box="dialog"
              hint="muted"
              ring="seamless"
              placeholder={t('dialogs:reopenIssue.reason.placeholder')}
              onKeyDown={onReasonKeyDown}
            >
            </Textarea>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              {github ? t('dialogs:reopenIssue.reason.hintGithub') : t('dialogs:reopenIssue.reason.hint')}
            </p>
          </div>
          <div id="reopen-issue-error" ref={errorRef} className="hidden">
            {error ? <InlineError message={error} /> : null}
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              id="reopen-issue-cancel"
              className="flex-1 rounded-lg bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 px-4 py-2 text-sm font-medium text-zinc-900 dark:text-zinc-100 transition-colors"
              onClick={() => dialog.close()}
            >
              {t('core:common.cancel')}
            </button>
            <Button
              type="submit"
              id="reopen-issue-submit"
              layout="flex"
              disabled={busy}
            >
              {t('dialogs:reopenIssue.submit')}
            </Button>
          </div>
        </form>
      </DialogCard>
    </DialogRoot>
  );
}
