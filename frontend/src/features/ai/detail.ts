/**
 * THE DETAIL COLUMN — one place for everything a thread opens to read beside
 * it (3 Nov 2026, #6230). It began as a design's preview alone
 * (./preview.ts, 1 Nov 2026, threads one loop C1) and is now the same column
 * for three kinds of thing:
 *
 *   design   a design's preview (../messages/design-pane.tsx)
 *   plan     a plan or spec, any version (the shared-spec reader)
 *   shots    a change's before and after viewer
 *
 * and the same three layouts on every surface:
 *
 *   three    list | thread | detail, side by side, where they fit
 *   halves   thread | detail, in halves; the list steps aside (the tab, or
 *            the detail's ×, brings it back)
 *   full     the detail takes the whole screen, with a back arrow
 *
 * Which of the three is open, of what, at which version, and the words it
 * shows are this one store's, so the card that opens it and the surface that
 * draws it need nothing of each other's. The address the column writes
 * (./column.ts) names the detail too, so a reload or a copied link reopens it.
 *
 * Pure but for that state; no React beyond two hooks.
 */

import { useEffect, useState, useSyncExternalStore } from 'react';

import { BOT_FLOORS, WORKSHOP_FLOORS, previewFit, threeNeeds, useRoom, workshopRoom, type DetailLayout } from '../detail/arrangement';
import { LARGE_QUERY, PHONE_QUERY } from '../../lib/layout';

export type { DetailLayout };

/**
 * `preview` (Nov 2026) is a change's running preview standing in the column.
 * The column only makes room for it: the preview itself is drawn by the
 * staging overlay over the column's placeholder, because its frame must never
 * move (../staging/placement.ts).
 */
export type DetailKind = 'design' | 'plan' | 'shots' | 'draft' | 'preview';

/** What the detail is about: a design's thread, a plan's session, a change. */
export interface DetailRef {
  conversationId?: number;
  rootId?: number;
  sessionId?: number;
  changeId?: number;
  /** A request draft's offer (`homeroom_bot_dm_actions.id`, #6248). */
  actionId?: number;
  /**
   * 20 Nov 2026 (live-draft review, K): which of the thread's artifacts a
   * design shows; none means the thread's first, as a card from before says.
   */
  artifactId?: number;
}

/** What the message says about a draft, shown until the saved row is read. */
export interface DetailDraftCopy {
  title: string;
  project: string;
  details: string;
  appSlug: string | null;
}

/** A plan that exists only as text (a request card's Read): no fetch, no address. */
export interface DetailPayload {
  title?: string;
  markdown?: string;
  html?: string | null;
  /** The text is an error or a 404, so it renders as text, never as a document. */
  error?: boolean;
  /**
   * A change's before & after (kind `shots`): its shots view model and the
   * change they are of, and the names its page gives each side, for the one
   * viewer (../review-flow/shots-viewer.tsx).
   */
  shots?: { source: { shots: unknown; sessionId: number }; captions?: { before: string; after: string } | null };
  /** A request draft's own copy, until the pane reads the saved row (#6248). */
  draft?: DetailDraftCopy;
  /**
   * A running preview's project and whether it opened read only, so the
   * column can ask for it again when its thread is come back to (20 Nov
   * 2026): its frame is the staging overlay's, opened by
   * AppView.ensureStaging, not by this store.
   */
  staging?: { slug: string | null; readOnly: boolean };
}

export interface DetailEntry {
  kind: DetailKind;
  ref: DetailRef;
  version: number | null;
  payload?: DetailPayload;
  /** The column key of the thread it was opened from, when the opener knew it. */
  from: string | null;
  /**
   * The thread or page it belongs to (20 Nov 2026): `from`, else a design's
   * or a draft's own thread. Null where none does (a request's own page, the
   * Workshop).
   */
  owner: string | null;
  /** Counts each open, so a second press on the same thing shows it again. */
  seq: number;
}

export type SpecPanelBody =
  /** A 404 or a load failure. Deliberately NOT markdown: formatting an error
   *  message turns it into something that looks like a spec. */
  | { kind: 'error'; text: string }
  /** Sanitized markdown. */
  | { kind: 'markdown'; html: string }
  /** An HTML spec (#3699): two halves when `split`. */
  | { kind: 'spec'; split: boolean; preambleHtml: string; userHtml: string; techHtml: string; html: string };

export interface DetailState {
  entry: DetailEntry | null;
  title: string;
  /** "v3 · Mar 4, 09:12 · PR #128", or null when none of the three is known. */
  subtitle: string | null;
  canCopy: boolean;
  body: SpecPanelBody | null;
  /** The raw markdown Copy takes; never the rendered body. */
  raw: string | null;
}

export type DetailSurface = 'bot' | 'workshop' | 'topic';

/** Where the bot page's three columns fit: its floors (../detail/arrangement.ts BOT_FLOORS). */
export const THREE_COLUMNS = `(min-width: ${threeNeeds(BOT_FLOORS)}px)`;
/**
 * The Workshop's three columns are MEASURED (1 Dec 2026): from where its List
 * starts to the window's edge, against WORKSHOP_FLOORS (useDetailLayout).
 * This query is only what a window with no sidebar needs, kept for callers
 * that cannot measure.
 */
export const WORKSHOP_THREE = `(min-width: ${threeNeeds(WORKSHOP_FLOORS)}px)`;
/** Where a request's own page docks its detail beside the page. */
export const TOPIC_DOCK = LARGE_QUERY;
/** A phone: the detail takes the whole screen. */
export const DETAIL_PHONE = PHONE_QUERY;

/** The width a surface makes its three columns from. */
export function detailThreeQuery(surface: DetailSurface): string {
  if (surface === 'workshop') return WORKSHOP_THREE;
  if (surface === 'topic') return TOPIC_DOCK;
  return THREE_COLUMNS;
}

/**
 * The detail's layout on this surface. The Workshop measures its own room
 * (../detail/arrangement.ts workshopRoom) and asks the one rule both pages
 * ask, previewFit; a request's own page reads its dock query.
 */
export function useDetailLayout(surface: DetailSurface): DetailLayout {
  const [flags, setFlags] = useState({ phone: false, wide: false });
  const room = useRoom(surface === 'workshop' ? workshopRoom : undefined);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const phone = window.matchMedia(DETAIL_PHONE);
    const wide = window.matchMedia(detailThreeQuery(surface));
    const sync = () => setFlags({ phone: phone.matches, wide: wide.matches });
    sync();
    phone.addEventListener?.('change', sync);
    wide.addEventListener?.('change', sync);
    return () => {
      phone.removeEventListener?.('change', sync);
      wide.removeEventListener?.('change', sync);
    };
  }, [surface]);
  if (surface === 'workshop') return previewFit({ phone: flags.phone, room, floors: WORKSHOP_FLOORS });
  return detailLayout(surface, flags);
}

/**
 * Pure: how the detail stands beside the thread, by the surface and its
 * media flags: `wide` is the surface's room already found to hold its three
 * columns. The same rule as ../detail/arrangement.ts previewFit, which the
 * pages that measure their room call directly. `three` on a topic page means
 * docked beside the page, with its own remembered width (there is no list
 * there to make three columns of).
 */
export function detailLayout(
  surface: DetailSurface,
  { phone, wide }: { phone: boolean; wide: boolean },
): DetailLayout {
  const floors = surface === 'workshop' ? WORKSHOP_FLOORS : BOT_FLOORS;
  return previewFit({ phone, room: wide ? threeNeeds(floors) : 0, floors });
}

const CLOSED: DetailState = { entry: null, title: '', subtitle: null, canCopy: false, body: null, raw: null };

/**
 * The state lives on the global object, not in this module's closure.
 *
 * The shell is built into several bundles and a page can be drawn by more
 * than one of them: the topic frame's React root and the AI page's are not
 * always the same copy of this module. A store kept in module state then has
 * two owners — opening a plan in one never reaches the pane drawn by the
 * other — which is exactly what the browser showed on #6230's first build.
 * One holder, keyed on the global, is one store however many copies load.
 */
interface Shared {
  state: DetailState;
  seq: number;
  listeners: Set<() => void>;
  /** A change's before and after whose page had no column to draw it (#6315). */
  shotsArrival?: { id: number; at: number };
  /** Everything opened beside each thread, for its picker, newest version kept. */
  seen?: Map<string, DetailEntry[]>;
  /** The words each opened thing was shown with, for its row in the picker. */
  labels?: Map<string, { title: string; line: string | null }>;
  /** 20 Nov 2026 (I): what each thread showed last, for its Artifacts button. */
  last?: Map<string, DetailEntry>;
}
const holder: Shared = ((globalThis as any).__usernodeDetail ||= {
  state: CLOSED,
  seq: 0,
  listeners: new Set(),
});
const notify = () => holder.listeners.forEach((fn) => fn());

function valid(id: unknown): id is number {
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
}

function demoQS(): string {
  try {
    return new URLSearchParams(window.location.search).get('demo') === '1' ? '?demo=1' : '';
  } catch {
    return '';
  }
}

function stamp(builtAt: unknown): string {
  const gc = typeof window !== 'undefined' ? (window as any).GroupChat : null;
  const text = gc?._stamp?.(builtAt)?.text;
  return typeof text === 'string' ? text : '';
}

function markdownBody(markdown: string): SpecPanelBody {
  const markdown_ = typeof window !== 'undefined' ? window.PlatformMarkdown : null;
  const render = markdown_?.render;
  return render ? { kind: 'markdown', html: render(markdown) } : { kind: 'error', text: markdown };
}

function specBody(markdown: string, html: string | null): SpecPanelBody {
  const host = typeof window !== 'undefined' ? (window as any).UsernodeReact?.specHtml : null;
  const doc = !html || typeof host?.render !== 'function'
    ? null
    : host.render(String(html), { key: `gc-detail-${holder.seq}` });
  return doc ? { kind: 'spec', ...doc } : markdownBody(markdown);
}

/** Publish a document as the detail, once it is the one still wanted. */
function show(entry: DetailEntry, shown: { title: string; subtitle: string | null; canCopy: boolean; body: SpecPanelBody; raw: string | null }): void {
  if (holder.state.entry !== entry) return;
  holder.state = { entry, ...shown };
  notify();
}

function subtitleFor(version: number | null, builtAt: unknown, prNumber: unknown): string | null {
  const parts: string[] = [];
  if (version != null) parts.push(`v${version}`);
  const built = stamp(builtAt);
  if (built) parts.push(built);
  if (prNumber) {
    const t = (window as any).PlatformI18n?.t;
    const label = t ? t('chat:group.quote.pr', { number: prNumber }) : `PR #${prNumber}`;
    parts.push(label);
  }
  return parts.length ? parts.join(' · ') : null;
}

/** Fallback wording, only when the shell has not loaded its catalogs. */
function say(id: string, values?: Record<string, unknown>, fallback = ''): string {
  const t = (window as any).PlatformI18n?.t;
  return t ? t(id, values) : fallback;
}

async function fetchPlan(entry: DetailEntry): Promise<void> {
  const sessionId = entry.ref.sessionId;
  if (!valid(sessionId)) return;
  const previewTitle = entry.payload?.title || say('chat:group.spec.title', { version: entry.version ?? 1 }, 'Plan');
  show(entry, { title: previewTitle, subtitle: subtitleFor(entry.version, null, null), canCopy: false, body: { kind: 'error', text: say('chat:group.spec.loading', undefined, 'Loading…') }, raw: null });
  try {
    const path = entry.version != null
      ? `/api/sessions/${sessionId}/specs/${entry.version}${demoQS()}`
      : `/api/sessions/${sessionId}/spec${demoQS()}`;
    const resp = await fetch(path);
    if (!resp.ok) {
      show(entry, {
        title: previewTitle,
        subtitle: entry.version != null ? subtitleFor(entry.version, null, null) : null,
        canCopy: false,
        body: {
          kind: 'error',
          text: resp.status === 404
            ? say('chat:group.spec.gone', undefined, 'This plan has gone.')
            : say('chat:group.spec.loadFailed', { status: resp.status }, `Could not load the plan (${resp.status}).`),
        },
        raw: null,
      });
      return;
    }
    const data = await resp.json();
    const spec = data.spec || data;
    const markdown = spec.content || say('chat:group.spec.empty', undefined, 'This plan is empty.');
    const version = valid(spec.version) ? spec.version : entry.version;
    show(entry, {
      title: previewTitle,
      subtitle: subtitleFor(version, spec.built_at, spec.pr_number),
      canCopy: !!spec.content,
      body: specBody(markdown, spec.content_html || null),
      raw: spec.content == null ? null : String(spec.content),
    });
  } catch (err) {
    if (holder.state.entry !== entry) return;
    show(entry, {
      title: previewTitle,
      subtitle: entry.version != null ? subtitleFor(entry.version, null, null) : null,
      canCopy: false,
      body: { kind: 'error', text: say('chat:group.spec.error', { message: (err as Error)?.message || '' }, 'The plan could not be loaded.') },
      raw: null,
    });
  }
}

/** The bot page's column when the detail was opened inside the side panel's frame. */
function topStore(): any {
  if (typeof window === 'undefined' || window.top === window.self) return null;
  try {
    // #6315: ONLY the bot page draws every kind of detail in its own column
    // (./index.tsx). Every other page's column is a DetailSlot, which lives in
    // the frame's own document — so an open there stays in the frame's store
    // instead of being sent to a top document that draws nothing.
    if (!/^#workshop(?:\/|$)/.test(String((window.top as any).location?.hash || ''))) return null;
    const detail = (window.top as any).UsernodeReact?.detail;
    return detail && typeof detail.open === 'function' ? detail : null;
  } catch {
    return null;
  }
}

/** Whether `doc` draws the column right now: the slot open, or the bot pane shown. */
function drawnIn(doc: Document | undefined): boolean {
  if (!doc) return false;
  try {
    const slot = doc.getElementById('gc-spec-side-panel');
    if (slot && slot.classList.contains('gc-spec-side-panel-open')) return true;
    // The bot tab's preview pane, or the Workshop's beside its chat (1 Dec
    // 2026, ../dev-board/list/beside-chat.tsx): whichever is on screen.
    return Array.from(doc.querySelectorAll('[data-ai-preview-pane], [data-ws-chat-preview]')).some((pane) => (
      typeof pane.getClientRects === 'function' && pane.getClientRects().length > 0
    ));
  } catch {
    return false;
  }
}

/**
 * Whether the detail is actually on screen: the slot is open, or the bot
 * page's preview pane is shown. #6315: an open that lands nowhere looks like
 * a dead button, so the caller asks before it gives up.
 *
 * With no `doc`, it answers for wherever the open went — this document, or
 * the top document when the side panel's frame forwarded it to the bot page's
 * column (topStore). A named `doc` is answered alone.
 */
export function detailDrawn(doc?: Document): boolean {
  const own = doc ?? (typeof document === 'undefined' ? undefined : document);
  if (drawnIn(own)) return true;
  if (doc) return false;
  try {
    if (typeof window === 'undefined' || window.top === window.self) return false;
    if (!/^#workshop(?:\/|$)/.test(String((window.top as any).location?.hash || ''))) return false;
    return drawnIn((window.top as any).document);
  } catch {
    return false;
  }
}

// ── A before and after whose page had no column (#6315) ────────────────

/** How long an arrival waits for its page: a door that opened nothing is forgotten. */
export const SHOTS_ARRIVAL_TTL_MS = 30_000;

/**
 * The press had no column to open in, so the person was sent to the change's
 * page: its before and after open there as soon as the change is drawn.
 */
export function markShotsArrival(changeId: unknown, now: number = Date.now()): void {
  const id = Number(changeId);
  holder.shotsArrival = Number.isInteger(id) && id > 0 ? { id, at: now } : undefined;
}

/** The page the arrival names: whether it was asked for, recently. Answers once. */
export function takeShotsArrival(changeId: unknown, now: number = Date.now()): boolean {
  const id = Number(changeId);
  const arrival = holder.shotsArrival;
  if (!arrival || arrival.id !== id) return false;
  holder.shotsArrival = undefined;
  return now - arrival.at <= SHOTS_ARRIVAL_TTL_MS;
}

/**
 * Open the detail — replacing whatever was open (the chosen answer to "Read
 * while a design preview is open": the new detail replaces the old one).
 */
export function openDetail(input: {
  kind: DetailKind;
  ref: DetailRef;
  version?: number | null;
  payload?: DetailPayload;
  from?: string | null;
}): void {
  const kind = input?.kind;
  if (kind !== 'design' && kind !== 'plan' && kind !== 'shots' && kind !== 'draft' && kind !== 'preview') return;
  const ref = input.ref || {};
  if (kind === 'design' && (!valid(ref.conversationId) || !valid(ref.rootId))) return;
  if (kind === 'draft' && (!valid(ref.conversationId) || !valid(ref.actionId)
    || (ref.rootId != null && !valid(ref.rootId)))) return;
  if (!valid(input.version)) input = { ...input, version: null };
  // Inside the side panel's frame the bot page's column is the top document's.
  const top = topStore();
  if (top && top !== api) {
    top.open({ kind, ref, version: input.version ?? null, payload: input.payload, from: input.from ?? null });
    return;
  }
  // #6441: opening a change's before-and-after is seeing it, so its "Ready
  // to try" leaves the bell. The top document's store only (the branch above
  // has already handed the side panel's frame over to it), so it runs once.
  if (kind === 'shots' && valid(ref.changeId)) {
    if (typeof window !== 'undefined') window.Notifications?.markProposalSeen?.(Number(ref.changeId));
  }
  holder.seq += 1;
  const entry: DetailEntry = {
    kind,
    ref,
    version: input.version ?? null,
    payload: input.payload,
    from: input.from ?? null,
    // A design or a draft is its thread's wherever it was opened from.
    owner: input.from ?? ((kind === 'design' || kind === 'draft') && valid(ref.rootId) ? `private:${ref.rootId}` : null) ?? null,
    seq: holder.seq,
  };
  holder.state = { entry, title: '', subtitle: null, canCopy: false, body: null, raw: null };
  remember(entry);
  notify();
  if (kind === 'plan') {
    if (valid(ref.sessionId)) {
      void fetchPlan(entry);
    } else {
      const markdown = String(input.payload?.markdown ?? '');
      show(entry, {
        title: String(input.payload?.title ?? ''),
        subtitle: null,
        canCopy: !!markdown && !input.payload?.error,
        body: input.payload?.error
          ? { kind: 'error', text: markdown }
          : input.payload?.html ? specBody(markdown, input.payload.html) : markdownBody(markdown),
        raw: input.payload?.error ? null : (markdown || null),
      });
    }
  }
  // #6315: a design drawn in this page's own column needs no jump. Wait two
  // frames for that column to open; only where nothing draws it does the
  // person go to the bot page's thread, as before.
  if (kind === 'design' && typeof window !== 'undefined') {
    const doc = typeof document === 'undefined' ? undefined : document;
    const rootId = ref.rootId;
    const go = () => {
      if (!rootId || detailDrawn(doc)) return;
      if (/^#workshop(?:\/|$)/.test(window.location.hash)) return;
      window.location.hash = `workshop/thread/${rootId}`;
    };
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => window.requestAnimationFrame(go));
    } else {
      window.setTimeout(go, 32);
    }
  }
  // #6248: a draft goes to the thread it was said in (the page itself for
  // one with no thread, which none has since Main Chat went).
  if (kind === 'draft' && typeof window !== 'undefined' && !/^#workshop(?:\/|$)/.test(window.location.hash)) {
    window.location.hash = valid(ref.rootId) ? `workshop/thread/${ref.rootId}` : 'workshop';
  }
}

/**
 * Close the detail: the person's own close (its ×, Escape, the list's tab
 * pressed), so its thread does not show it again when it is come back to.
 */
export function closeDetail(): void {
  const entry = holder.state.entry;
  if (!entry) return;
  holder.state = CLOSED;
  notify();
}

// ── A detail belongs to its thread (20 Nov 2026) ───────────────────────
//
// The column beside a thread is the thread's: what it shows goes when
// another thread is opened (../dev-board/list/beside-chat.tsx), and its
// Artifacts button opens what it showed last again (lastDetail). Everything
// a thread has opened is remembered for its picker (seenDetails), as are the
// words it was shown with. (10 Dec 2026: the bot page's own column, which
// named the thread on screen and held its detail while it was left, went
// with that page's own shell; All workshop threads draws the Workshop's.)

const MAX_SEEN = 12;

function seenMap(): Map<string, DetailEntry[]> {
  return (holder.seen ||= new Map());
}

function labelMap(): Map<string, { title: string; line: string | null }> {
  return (holder.labels ||= new Map());
}

/** Pure: which thing an entry shows, whatever its version: one row of a picker. */
export function detailIdentity(entry: Pick<DetailEntry, 'kind' | 'ref' | 'payload'>): string {
  const ref = entry.ref || {};
  // K: one row per artifact; none is the thread's first (the address from before).
  if (entry.kind === 'design') return `design:${ref.rootId ?? ''}${ref.artifactId ? `:${ref.artifactId}` : ''}`;
  if (entry.kind === 'draft') return `draft:${ref.actionId ?? ''}`;
  if (entry.kind === 'preview') return `preview:${ref.sessionId ?? ''}`;
  if (entry.kind === 'shots') return `shots:${ref.changeId ?? ''}`;
  return ref.sessionId ? `plan:${ref.sessionId}` : `plan:${entry.payload?.title || ''}`;
}

function remember(entry: DetailEntry): void {
  if (!entry.owner) return;
  (holder.last ||= new Map()).set(entry.owner, entry);
  const list = (seenMap().get(entry.owner) || []).slice();
  const id = detailIdentity(entry);
  const at = list.findIndex((had) => detailIdentity(had) === id);
  if (at >= 0) list[at] = entry;
  else list.push(entry);
  seenMap().set(entry.owner, list.slice(-MAX_SEEN));
}

/**
 * 20 Nov 2026 (live-draft review, I): what a thread showed last, whatever
 * closed it since, so its Artifacts button opens the column on that again.
 */
export function lastDetail(owner: string | null | undefined): DetailEntry | null {
  return owner ? (holder.last?.get(owner) || null) : null;
}

/** Everything opened beside a thread, in the order it was first opened. */
export function seenDetails(owner: string | null | undefined): DetailEntry[] {
  return owner ? (seenMap().get(owner) || []) : [];
}

/** The words a thing was shown with, for its row in the picker. */
export function noteDetailLabel(entry: DetailEntry, label: { title: string; line: string | null }): void {
  if (!entry.owner || !label.title) return;
  labelMap().set(`${entry.owner}|${detailIdentity(entry)}`, label);
}

export function detailLabel(owner: string | null | undefined, identity: string): { title: string; line: string | null } | null {
  return owner ? labelMap().get(`${owner}|${identity}`) || null : null;
}

/**
 * Open a thing again as it was. A running preview is asked for again (its
 * frame is the staging overlay's, which put the column's entry away when it
 * closed); everything else reopens in the column.
 */
export function reopenDetail(entry: DetailEntry): void {
  if (entry.kind === 'preview') {
    const view = typeof window !== 'undefined' ? (window as any).AppView : null;
    const sessionId = entry.ref.sessionId;
    if (!valid(sessionId) || !view || typeof view.ensureStaging !== 'function') return;
    const staging = entry.payload?.staging;
    void view.ensureStaging(sessionId, null, null, {
      readOnly: staging ? staging.readOnly : true,
      ...(staging?.slug ? { app: { slug: staging.slug } } : {}),
    });
    return;
  }
  openDetail({ kind: entry.kind, ref: entry.ref, version: entry.version, payload: entry.payload, from: entry.owner });
}

export function isDetailOpen(): boolean {
  return !!holder.state.entry;
}

/** The entry open now (not a hook): for the shims and for tests. */
/** Hear every change to the detail (the preview's placement follows its column). */
export function subscribeDetail(fn: () => void): () => void {
  holder.listeners.add(fn);
  return () => { holder.listeners.delete(fn); };
}

export function detailEntry(): DetailEntry | null {
  return holder.state.entry;
}

/** The entry open now, or null. Null on the server and in the first render. */
export function useDetail(): DetailEntry | null {
  return useSyncExternalStore(
    (fn) => { holder.listeners.add(fn); return () => { holder.listeners.delete(fn); }; },
    () => holder.state.entry,
    () => null,
  );
}

/** The entry and the words it shows, for the pane that draws it. */
export function useDetailState(): DetailState {
  return useSyncExternalStore(
    (fn) => { holder.listeners.add(fn); return () => { holder.listeners.delete(fn); }; },
    () => holder.state,
    () => CLOSED,
  );
}

// ── Escape, once, while something is open ───────────────────────────────

let escapeBound = false;
function bindEscape(): void {
  if (escapeBound || typeof document === 'undefined') return;
  escapeBound = true;
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !holder.state.entry) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('input, textarea, [contenteditable="true"]')) return;
    // The head card's picker is open: Escape closes it, not the column
    // (../detail/detail-card.tsx).
    if (document.querySelector('[data-detail-menu]')) return;
    // The owner of the detail closes it; a surface's own Escape (the
    // Workshop's panel) sees defaultPrevented and stays open.
    e.preventDefault();
    closeDetail();
  }, true);
}
if (typeof document !== 'undefined') bindEscape();

// ── What a surface opened from (the address remembers it) ──────────────

/**
 * Pure: the address's detail suffix, if this entry can be written into one.
 * A text plan has no address of its own.
 */
export function detailAddress(
  kind: DetailKind | null | undefined,
  ref: DetailRef | null | undefined,
  version: number | null | undefined,
): string {
  if (kind === 'plan' && valid(ref?.sessionId)) {
    return `/plan/${ref!.sessionId}${valid(version) ? `/${version}` : ''}`;
  }
  if (kind === 'shots' && valid(ref?.changeId)) return `/shots/${ref!.changeId}`;
  if (kind === 'design') return `/design${valid(version) ? `/${version}` : ''}`;
  return '';
}

/** The store, for the side panel's frame and the legacy shims. */
const api = {
  open: openDetail,
  close: closeDetail,
  get: () => holder.state.entry,
  isOpen: isDetailOpen,
  subscribe: (fn: () => void) => { holder.listeners.add(fn); return () => { holder.listeners.delete(fn); }; },
};

if (typeof window !== 'undefined') {
  const host = ((window as any).UsernodeReact ||= {});
  host.detail = api;
}
