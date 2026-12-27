/**
 * THE THREAD HOST (11 Dec 2026; stage 3 of one thread host).
 *
 * Where a request's, a change's or a decision's page is drawn beside a list:
 * the host AppView mounts the page into, the detail column's slot beside it,
 * and the ways to close it. Moved here whole from the project Workshop's side
 * panel (../dev-board/workshop/side-panel.tsx), which now draws its own
 * chrome (the divider, the bar, the list's way back) around this. A view
 * mounts it; it is one instance at a time (./host-actions.ts), so either view
 * can, and stage 4 has All workshop threads mount it instead of framing a
 * second copy of the site.
 *
 * ── The SAME page, not a copy ─────────────────────────────────────────
 *
 * The page in here is the request's or the change's page itself: the host
 * renders `#dev-topic-thread`, the host the full page's frame rendered until
 * stage 6 retired that page, and `AppView.openTopicInPanel` mounts into it
 * the request's Messages thread (GroupChat.mountThread and RequestShell) or
 * the change page (mountChangePage), and writes the item's own address back
 * in place. One host is up at a time, so the id stays unique.
 *
 * The host is an empty leaf React never looks inside.
 * It is KEYED by the item, so another item gets a fresh host rather than a
 * second page mounted over the first one's portal (the NotFoundError
 * `_renderTopicHead`'s header describes).
 *
 * ── The detail column has a slot here too (#4875, #6230) ──────────────
 *
 * A request's page shows its plan card, and its Read opens the one detail
 * column beside the page (../detail/detail-slot.tsx). In the host's width
 * the page and the plan share it in halves, instead of the plan covering the
 * page. Escape closes the detail before the host, and the host closes the
 * detail on its way out, so a plan read here is not left open for the next
 * screen to restore.
 *
 * The view names its own classes (`className` for the body that holds the
 * page and the slot, `pageClassName` for the page's host), so the Workshop's
 * markup is what it was: `.dev-ws-side-body` > `#dev-topic-thread.dev-ws-side-page`
 * and the slot.
 *
 * ── A thread that could not be opened (14 Dec 2026) ───────────────────
 *
 * When the item's own read comes back with nothing, AppView says so
 * (./read-failure.ts) and the host draws "Couldn't open this thread" in the
 * page's place (./thread-failed.tsx), the page's host kept but hidden. Not
 * there: it may have been removed. No answer at all: Try again, and it asks
 * again by itself through the same open, until the thread opens and the
 * block gives way to it.
 */

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { useMessages } from '../../lib/i18n/react';
import { callAppView } from '../dev-board/card/fold';
import { DetailSlot } from '../detail/detail-slot';
import type { DetailSurface } from '../ai/detail';
import { ThreadLoading } from '../page-placeholder/page-placeholder';
import { claimThreadHost } from './host-actions';
import { useThreadReadFailure } from './read-failure';
import { ThreadFailed, type ThreadFailedBack } from './thread-failed';

/** The item a host holds: a request, a change, or a decision. */
export interface ThreadRef {
  kind: 'issue' | 'proposal' | 'gov';
  id: number;
}

/**
 * The project the item belongs to, when the view knows it and AppView may
 * hold another (stage 4: All workshop threads' column): its slug, its record
 * as `GET /api/apps/<slug>?manifest=summary` answers it, and whether the
 * viewer may only read there. AppView records it for the thread
 * (`_recordTopicProject`), which stage 2 keyed the thread's reads and live
 * updates by. Absent, the thread is AppView's own project's, as the Workshop's
 * panel always opens it.
 */
export interface ThreadProject {
  slug: string;
  data: Record<string, unknown> | null;
  readOnly: boolean;
}

export interface ThreadHostProps {
  item: ThreadRef;
  /** Which view's layout rule the detail column follows. */
  surface: DetailSurface;
  /** The body that holds the page and the detail slot, in the view's classes. */
  className: string;
  /** The page's host, in the view's classes. */
  pageClassName: string;
  /** The view lets the thread go: ×, Escape, or another view taking the host. */
  onClose: () => void;
  /** The item's own project, when AppView may hold another (`ThreadProject`). */
  project?: ThreadProject | null;
  /** The view's way back to its list, under a thread that could not be opened. */
  back?: ThreadFailedBack | null;
  /** What the row that was pressed called it, for the placeholder; else AppView's lists are asked. */
  title?: string | null;
}

/**
 * The placeholder's limit: a page's reads are given up after 15 s
 * (../../lib/read-timeout.ts) and the host then says so. Past this it goes
 * whatever happened.
 */
export const PLACEHOLDER_LIMIT_MS = 20_000;

/**
 * The thread's loading placeholder, over the page's host until the page has
 * drawn its title. Until then the host was a blank sheet.
 *
 * AppView mounts the page into the host once its reads are in, and the head's
 * words come last, through a portal of their own. So the host's own content
 * is watched rather than AppView: the observer is called before the browser
 * paints, and the placeholder goes in the frame the page is drawn.
 */
function ThreadOpening({ title, steps }: { title: string | null; steps: boolean }): ReactNode {
  const root = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState(false);
  useLayoutEffect(() => {
    const host = root.current?.parentElement;
    if (!host) return undefined;
    const done = () => {
      watch.disconnect();
      window.clearTimeout(limit);
      setDrawn(true);
    };
    const look = () => {
      if (host.querySelector('#dev-topic-thread .dev-request-bar .messages-thread-name')?.textContent?.trim()) done();
    };
    const watch = new MutationObserver(look);
    const limit = window.setTimeout(done, PLACEHOLDER_LIMIT_MS);
    watch.observe(host, { childList: true, characterData: true, subtree: true });
    look();
    return () => { watch.disconnect(); window.clearTimeout(limit); };
  }, []);
  return drawn ? null : <ThreadLoading rootRef={root} title={title} steps={steps} />;
}

export function ThreadHost({ item, surface, className, pageClassName, onClose, project, back = null, title = null }: ThreadHostProps): ReactNode {
  const t = useMessages('project');
  const failure = useThreadReadFailure(item.kind, item.id);
  // The placeholder a thread's link was opened with (window.PagePlaceholder,
  // ../../head.html) is this host's own from here.
  useLayoutEffect(() => { (window as any).PagePlaceholder?.drop?.('thread panel'); }, []);
  // Mount the page once the host is in the document, and take it down with
  // the host (or before the next item's).
  //
  // IN A MICROTASK, the defer actions-row.tsx already gives the kanban
  // filter bar: the mount publishes through a `flushSync`
  // (lib/legacy-portals.tsx), which React drops while it is still
  // committing — and an effect body is inside the commit. mountThread then
  // read its container before the shell was in the DOM, and the panel's
  // Reply box was never wired (#4629). From the microtask the flushSync
  // runs and the page, its box included, is drawn at once.
  //
  // The project goes with the open, every time (null: AppView's own), so a
  // thread never keeps the project the previous host's thread was opened in.
  // A view whose project can change for the same item (another project's #7)
  // keys the host by it, so this effect runs again.
  //
  // Asking again after a failed open (`askAgain`, ./read-failure.ts) is the
  // same open, with the same project.
  const projectRef = useRef(project);
  projectRef.current = project;
  useEffect(() => {
    let live = true;
    queueMicrotask(() => { if (live) void callAppView('openTopicInPanel', item.kind, item.id, project || null); });
    return () => { live = false; callAppView('closeTopicPanel', item.kind, item.id); };
  }, [item.kind, item.id]);
  const askAgain = () => { void callAppView('openTopicInPanel', item.kind, item.id, projectRef.current || null); };
  // A plan open in this host's reader closes with the host (or before the
  // next item's page). A LAYOUT cleanup, so it runs while the slot is still
  // in the document: `_closeSpecPanel` finds the host by id, and a passive
  // cleanup runs after the host has already left.
  useLayoutEffect(() => () => {
    (window as any).UsernodeReact?.detail?.close?.();
  }, [item.kind, item.id]);
  // Escape closes it, as it closes a sheet: but a detail open beside the
  // page goes first. The detail column's own capture listener (#6230,
  // ../ai/detail.ts) closes it and calls preventDefault, so this one sees
  // that and stays.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest('input, textarea, [contenteditable="true"]')) return;
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  // The page's own header pill ends with × (../dev-board/topic/
  // thread-exits.tsx), which asks the host that holds it. One host at a
  // time: claiming it closes another view's.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => claimThreadHost({ close: () => closeRef.current() }), []);
  return (
    <div className={className}>
      {failure ? <ThreadFailed className="thread-host-failed" failure={failure} onRetry={askAgain} back={back} /> : null}
      <div key={`${item.kind}:${item.id}`} id="dev-topic-thread" className={pageClassName} hidden={!!failure} />
      {failure ? null : (
        <ThreadOpening
          key={`opening:${item.kind}:${item.id}`}
          title={title || (callAppView('_knownTitle', item.kind, item.id) as string | null)}
          steps={item.kind !== 'gov'}
        />
      )}
      {/* #4875, #6230: the detail column's slot. In halves the page and
          the plan share the host; where the view's room holds them side by
          side, they stand side by side. React owns it
          (../detail/detail-slot.tsx). */}
      <DetailSlot key={`spec:${item.kind}:${item.id}`} surface={surface} resizerLabel={t('project:topic.frame.resizeSpecPanel')} />
    </div>
  );
}
