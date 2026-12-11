// PRIVATE REQUESTS (#5048), on the Workshop for platform admins only.
//
// A private request is kept in Homeroom and never becomes a GitHub issue
// (src/routes/private-requests.js), so it is not on the board, in a chat
// thread or in any feed: this section is where admins find, read, discuss
// and close one. Filing one is the "Private request" box in the Suggest an
// improvement dialog (features/dialogs/feedback-controller.js); the
// platform's signal service files the dependency audit's findings here too.
//
// 11 Dec 2026: where the Workshop draws its List, they are a section of the
// list after Waiting on someone (../list/private-card.tsx), read through
// usePrivateRequestList and opened in place with RequestDetail, both here.
// Where it draws the Board, its quiet row (PrivateRequestsDoor) still opens
// them as a page of their own (PrivateRequestsPage).
//
// Nothing renders for anyone else, and nothing renders on the first pass:
// whether the viewer is an admin is read in an effect, so the server render
// and the first client render agree. The routes answer 404 to a non-admin
// either way; hiding the section is the courtesy, not the wall.

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { GroupedList, ListRow, SectionHeader } from '@/components/ui/grouped-list';
import { ChevronRightIcon, LockIcon } from '@/components/ui/icons';
import { Textarea } from '@/components/ui/textarea';
import { RichMessage, useMessages } from '../../../lib/i18n/react';
import { agoStamp } from '../../../lib/timestamp';
import { PageBack } from './page-back';
import { PRIVATE_REQUEST_OPEN, peekPendingPrivateRequest, takePendingPrivateRequest } from './private-request-door';

export interface PrivateRequest {
  id: number;
  title: string;
  description: string;
  status: 'open' | 'closed';
  createdBy: string | null;
  createdAt: string;
  commentCount: number;
}

interface PrivateComment {
  id: number;
  author: string | null;
  body: string;
  createdAt: string;
}

// The event the dialog sends when it files one, so the list catches up.
export const PRIVATE_REQUESTS_CHANGED = 'usernode:private-requests-changed';

function viewerIsAdmin(): boolean {
  const user = (window as unknown as { App?: { user?: { isAdmin?: boolean } | null } }).App?.user;
  return !!user?.isAdmin;
}

export interface PrivateRequestList {
  /** The viewer is a platform admin: false on the first render, read in an effect. */
  admin: boolean;
  /** This project's open private requests, newest first; none for anyone else. */
  requests: PrivateRequest[];
  /** A full admin: may comment and close. */
  canWrite: boolean;
  /** Read them again. */
  reload: () => void;
  /** Take one out at once (it was closed here). */
  drop: (id: number) => void;
}

/**
 * ONE PROJECT'S OPEN PRIVATE REQUESTS, FOR AN ADMIN (11 Dec 2026). The
 * Workshop's quiet row, its Private requests page and the List's section
 * (../list/private-card.tsx) all read them here. Whether the viewer is an
 * admin is read in an effect, so the first render is everyone's; for anyone
 * else nothing is asked for at all, and the route answers 404 either way.
 * Read again when the dialog files one (PRIVATE_REQUESTS_CHANGED).
 */
export function usePrivateRequestList(slug: string): PrivateRequestList {
  const [admin, setAdmin] = useState(false);
  const [held, setHeld] = useState<{ slug: string; requests: PrivateRequest[]; canWrite: boolean }>({ slug: '', requests: [], canWrite: false });
  const [bump, setBump] = useState(0);

  useEffect(() => { setAdmin(viewerIsAdmin()); }, []);

  useEffect(() => {
    if (!admin || !slug) return undefined;
    let live = true;
    fetch(`/api/apps/${encodeURIComponent(slug)}/private-requests`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!live || !data) return;
        setHeld({ slug, requests: Array.isArray(data.requests) ? data.requests : [], canWrite: !!data.canWrite });
      })
      .catch(() => { /* what was read stays */ });
    return () => { live = false; };
  }, [admin, slug, bump]);

  useEffect(() => {
    if (!admin) return undefined;
    const onChanged = (event: Event) => {
      const changed = (event as CustomEvent<{ slug?: string | null }>).detail?.slug;
      if (changed && changed !== slug) return;
      setBump((n) => n + 1);
    };
    window.addEventListener(PRIVATE_REQUESTS_CHANGED, onChanged);
    return () => window.removeEventListener(PRIVATE_REQUESTS_CHANGED, onChanged);
  }, [admin, slug]);

  const reload = useCallback(() => setBump((n) => n + 1), []);
  const drop = useCallback((id: number) => {
    setHeld((had) => ({ ...had, requests: had.requests.filter((r) => r.id !== id) }));
  }, []);
  const mine = held.slug === slug;
  return { admin, requests: mine ? held.requests : [], canWrite: mine && held.canWrite, reload, drop };
}

async function postJson(url: string, body?: unknown): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
}

/** One private request opened: what it says, its comments, the comment box and Close request (the page's rows and the List's section). */
export function RequestDetail({ slug, request, canWrite, onClosed }: {
  slug: string;
  request: PrivateRequest;
  canWrite: boolean;
  onClosed: () => void;
}): ReactNode {
  const t = useMessages('project');
  const [comments, setComments] = useState<PrivateComment[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionFailed, setActionFailed] = useState(false);
  const base = `/api/apps/${encodeURIComponent(slug)}/private-requests/${request.id}`;

  useEffect(() => {
    let live = true;
    fetch(base)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data) => { if (live) setComments(Array.isArray(data.comments) ? data.comments : []); })
      .catch(() => { if (live) setLoadFailed(true); });
    return () => { live = false; };
  }, [base]);

  const send = async () => {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setActionFailed(false);
    try {
      const res = await postJson(`${base}/comments`, { body });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      setComments((list) => [...(list || []), data.comment]);
      setDraft('');
    } catch {
      setActionFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const close = async () => {
    if (busy) return;
    setBusy(true);
    setActionFailed(false);
    try {
      const res = await postJson(`${base}/close`);
      if (!res.ok) throw new Error(String(res.status));
      onClosed();
    } catch {
      setActionFailed(true);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 px-4 pb-4" data-private-request-detail={request.id}>
      <p className="whitespace-pre-wrap break-words text-[0.9375rem] leading-6 text-zinc-800 dark:text-zinc-200">
        {request.description}
      </p>
      {loadFailed ? (
        <p className="text-[0.8125rem] text-red-600 dark:text-red-400">{t('project:workshop.private.loadFailed')}</p>
      ) : comments === null ? null : comments.length ? (
        <ul className="space-y-2">
          {comments.map((c) => {
            const when = agoStamp(c.createdAt);
            return (
              <li key={c.id} className="rounded-xl bg-zinc-100 px-3 py-2 dark:bg-zinc-800" data-private-comment="">
                <div className="text-[0.8125rem] text-zinc-500 dark:text-zinc-400">
                  <span className="font-semibold text-zinc-700 dark:text-zinc-200">
                    {c.author || t('project:workshop.private.someone')}
                  </span>
                  {' · '}
                  <time dateTime={c.createdAt} title={when.title}>{when.text}</time>
                </div>
                <p className="whitespace-pre-wrap break-words text-[0.9375rem] leading-6 text-zinc-800 dark:text-zinc-200">{c.body}</p>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-[0.8125rem] text-zinc-500 dark:text-zinc-400">{t('project:workshop.private.noComments')}</p>
      )}
      {canWrite ? (
        <div className="space-y-2">
          <Textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value.slice(0, 8000))}
            rows={2}
            maxLength={8000}
            placeholder={t('project:workshop.private.commentPlaceholder')}
            aria-label={t('project:workshop.private.commentPlaceholder')}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="default" size="sm" disabled={busy || !draft.trim()} onClick={send}>
              {t('project:workshop.private.comment')}
            </Button>
            <Button type="button" variant="neutral" ink="neutral" size="sm" disabled={busy} onClick={close} data-private-close="">
              {t('project:workshop.private.close')}
            </Button>
          </div>
        </div>
      ) : null}
      {actionFailed ? (
        <p className="text-[0.8125rem] text-red-600 dark:text-red-400" role="alert">{t('project:workshop.private.actionFailed')}</p>
      ) : null}
    </div>
  );
}

/**
 * THE WORKSHOP KEEPS ONE QUIET ROW FOR THEM (24 Nov 2026): a lock,
 * "Private requests", "only admins see these" and a chevron, under its list
 * (./workshop.tsx; the old front page's foot until 9 Dec 2026), opening the list as a page of its own
 * under the Workshop (PrivateRequestsPage). Only for an admin, and only
 * while there are some, as the section was. A door that names one (the
 * bell's row) opens that page, whose list then expands it.
 *
 * 11 Dec 2026: the Board's alone. The List draws them as a section of its
 * own (../list/private-card.tsx), so the Workshop draws this row only
 * while the Board is up (./workshop.tsx).
 */
export function PrivateRequestsDoor({ slug, onOpen }: { slug: string; onOpen: () => void }): ReactNode {
  const t = useMessages('project');
  const { requests } = usePrivateRequestList(slug);
  useEffect(() => {
    if (!slug || !viewerIsAdmin()) return undefined;
    const asked = () => { if (peekPendingPrivateRequest(slug)) onOpen(); };
    asked();
    window.addEventListener(PRIVATE_REQUEST_OPEN, asked);
    return () => window.removeEventListener(PRIVATE_REQUEST_OPEN, asked);
  }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!requests.length) return null;
  return (
    <button type="button" className="dev-ws-front-private" data-ws-front-private="" onClick={onOpen}>
      <LockIcon className="dev-ws-front-private-lock" aria-hidden="true" />
      <span className="dev-ws-front-private-text">
        <RichMessage id="project:workshop.front.private.row" components={[<b />]} />
      </span>
      <ChevronRightIcon className="dev-ws-front-chev" aria-hidden="true" />
    </button>
  );
}

/** The private requests as a page under the Workshop, with the way back (the Workshop's row opens it). */
export function PrivateRequestsPage({ slug, onBack }: { slug: string; onBack: () => void }): ReactNode {
  const t = useMessages('project');
  return (
    <div className="dev-ws-weekpage" data-ws-private-page="">
      <PageBack label={t('project:weekPage.back')} title={t('project:workshop.private.title')} onBack={onBack} />
      <PrivateRequests slug={slug} page />
    </div>
  );
}

export function PrivateRequests({ slug, page = false }: { slug: string; page?: boolean }): ReactNode {
  const t = useMessages('project');
  const { admin, requests, canWrite, reload, drop } = usePrivateRequestList(slug);
  const [openId, setOpenId] = useState<number | null>(null);
  // The request a door asked for (private-request-door.ts), until the list
  // holds it.
  const [wanted, setWanted] = useState<number | null>(null);

  useEffect(() => {
    if (!admin) return undefined;
    const onOpen = () => {
      const id = takePendingPrivateRequest(slug);
      if (id == null) return;
      setWanted(id);
      // It may be newer than the list.
      reload();
    };
    onOpen();
    window.addEventListener(PRIVATE_REQUEST_OPEN, onOpen);
    return () => window.removeEventListener(PRIVATE_REQUEST_OPEN, onOpen);
  }, [admin, reload, slug]);

  useEffect(() => {
    if (wanted == null || !requests.some((r) => r.id === wanted)) return;
    setOpenId(wanted);
    setWanted(null);
    requestAnimationFrame(() => {
      document.querySelector(`[data-private-request="${wanted}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  }, [wanted, requests]);

  if (!admin || !requests.length) return null;

  return (
    <>
      {/* On its own page (PrivateRequestsPage) the page's head names it, so the label goes and the note carries its hook. */}
      {page ? null : <SectionHeader className="px-1.5 pb-0 pt-3.5" data-ws-part="private">{t('project:workshop.private.title')}</SectionHeader>}
      <p className="px-1.5 text-[0.8125rem] text-zinc-500 dark:text-zinc-400" data-ws-part={page ? 'private' : undefined}>{t('project:workshop.private.note')}</p>
      <GroupedList className="mx-0" data-ws-private="">
        {requests.map((r) => {
          const open = openId === r.id;
          const when = agoStamp(r.createdAt);
          const by = r.createdBy || t('project:workshop.private.someone');
          return (
            <div key={r.id} data-private-request={r.id}>
              <ListRow
                as="button"
                aria-expanded={open}
                onClick={() => setOpenId(open ? null : r.id)}
                chevron={false}
                leading={(
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                    <LockIcon className="h-5 w-5" aria-hidden="true" />
                  </span>
                )}
                title={r.title}
                // Two lines for the title, and no "Private" pill (phone review
                // S11): under the heading Private requests, beside a lock, the
                // pill said it a third time and took the room the title needed.
                titleClassName="whitespace-normal line-clamp-2"
                subtitle={(
                  <>
                    {by}
                    {' · '}
                    <time dateTime={r.createdAt} title={when.title}>{when.text}</time>
                    {r.commentCount ? <>{' · '}{t('project:workshop.private.comments', { count: r.commentCount })}</> : null}
                  </>
                )}
              />
              {open ? (
                <RequestDetail
                  slug={slug}
                  request={r}
                  canWrite={canWrite}
                  onClosed={() => {
                    setOpenId(null);
                    drop(r.id);
                  }}
                />
              ) : null}
            </div>
          );
        })}
      </GroupedList>
    </>
  );
}
