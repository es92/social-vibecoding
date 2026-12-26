/**
 * #6019 (stage 5): a private thread, one the viewer started in their chat
 * with Homeroom bot (the AI tab). Everything in it is theirs alone until
 * they take it public:
 *
 *   Only you can see this thread.                    ← its head (PrivateThreadNote)
 *   …the thread…
 *   [New project]                                    ← its foot (PrivateThreadDoors)
 *
 * File it files its words as a request on a project; Post it posts them in
 * an existing thread as their own message. Since 1 Nov 2026 both are the
 * bot's to offer (below). Once one has been done the head says where the
 * thread went.
 *
 * An idea for no project yet has a third door (#6019 follow-up, plan v3:
 * "an idea with no community yet: Who is it for? starts a new project"):
 * New project asks who it is for (Just me, A group, A community) and opens
 * Create with the thread's words as the idea and that audience
 * (App.showCreateModal, first-session's make screen).
 *
 * 31 Oct 2026 (Evan): the doors are not at the top of every thread. They
 * come at its foot once Homeroom bot has answered in it, and only the ones
 * that apply (`doorsFor`): a drafted request is filed, a drafted reply is
 * posted, an idea is filed, or starts a project while it is in none, and a
 * question has nothing to take public. A door opens already pointed at the
 * thread's project, and at the thread a reply answers.
 *
 * 1 Nov 2026 (Evan): File it is not at the foot of every thread either. It
 * is Homeroom bot's to offer once there is something ready to file: its
 * offer (homeroom-bot-mayor.js offer_request, a draft's own card) carries
 * File it and Not now, and Post it under a drafted reply. The foot keeps
 * New project alone, for an idea in no project yet: the bot offers a
 * project only from a design (design-bot.js offer_project), so a design
 * thread has no door either. The routes the old doors wrote to stay
 * (routes/conversations.js, services/private-threads.js fileIt, postIt).
 *
 * 9 Nov 2026 (#6523, Evan): New project is not guessed from the kind of
 * thread either. It is the bot's to offer (offer_new_project), from a drawn
 * design, or in a thread it opened for a new project. A question, a filed
 * request or a change to a project that exists has no door, even when the
 * thread is not tied to a project.
 *
 * 17 Nov 2026 (#6763): a "+" thread's project is the chip's preset (New chat
 * starts on the project you were on), not what the idea is about, so the
 * bot's offer opens New project there too, project set or not.
 *
 * The first render is nothing: where the thread stands is read in an effect
 * (`usePrivateThread`, held by the thread's pane for its head and its foot).
 *
 * #6153: once it is filed as a request (or posted on one as its plan), its
 * head is where that request stands, live from the request's track
 * (./bot-track.tsx): the track's word and line, its five steps, and Open
 * request #N. Until the viewer's bot work has a track for it, the line that
 * says where it went.
 */

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { projectChangesOnGithub } from '../../lib/change-ref';
import { useMessages } from '../../lib/i18n/react';

import { t as translate } from '../../lib/i18n/runtime';
import { Button } from '@/components/ui/button';

import { MakeSheet } from './bot-make';
import { reopenThread } from './private-thread-done';
import { TrackBar, trackShort, trackStateWord, useTrackOf } from './bot-track';
import { ThreadFoot } from '../dev-board/topic/thread-card';
import { LIVE_DRAFT_EVENT } from './live-draft-bar';
import { threadChangesOf, type ThreadChange } from './thread-changes';
import type { BotTrack } from './types';

export interface PrivateThreadState {
  /** #6159: `done` once it was finished (its request went live or closed, Mark done, or asked). */
  state: 'open' | 'filed' | 'posted' | 'dropped' | 'done';
  /**
   * What it is: absent from an older server, which reads as an idea. 14 Nov
   * 2026: the kinds the bot opens itself are `hello` (its hello), `note`
   * (anything else it says to the person), `first_version` (a project's
   * first version) and `earlier` (the person's old Main Chat messages).
   */
  kind?: 'draft_request' | 'draft_reply' | 'idea' | 'ask' | 'design' | 'hello' | 'note' | 'first_version' | 'earlier';
  /**
   * 14 Nov 2026: the thread's name, when the server names it by what it is
   * ("Earlier chat", "Plant Pal, first version": services/private-threads.js
   * kindTitle) and not by its words. Absent for any other thread.
   */
  title?: string | null;
  /**
   * #6764 (17 Nov 2026): the thread's name is a stored one, an automatic
   * summary ('auto') or the person's own ('person'), so the row and this
   * head both take it ahead of the first words.
   */
  titled?: 'auto' | 'person';
  /**
   * 1 Nov 2026: whether it is the viewer's private thread at all: a row of
   * theirs, or a root that is their own message (services/private-threads.js
   * stateOf). Absent from an older server (isOwnPrivateThread).
   */
  mine?: boolean;
  number?: number | null;
  app?: { slug: string; name: string } | null;
  /** A drafted reply: the number of the thread it answers. */
  target?: number | null;
  href?: string | null;
  /**
   * B04 (audit 2 Nov 2026): a screen drawn in it for no project yet, its
   * newest version: New project makes the project from it (./bot-make.tsx).
   */
  design?: { title: string | null; version: number } | null;
  /**
   * #6784 (17 Nov 2026): a project was made from this idea thread. Its head
   * says "Made into {project}." with a link, and New project is gone.
   */
  made?: boolean;
  /**
   * 4 Dec 2026 (one thread, every step): the changes going in the thread,
   * oldest first, each with its step and whose turn it is
   * (services/private-thread-changes.js). The head draws them as lines
   * (./thread-changes.tsx); absent or empty, the head is as it was.
   */
  changes?: ThreadChange[];
}

/**
 * The window event that has an open private thread read where it stands
 * again (4 Dec 2026): a card in it was answered, or its draft changed, so
 * its head's lines may have moved. Told by the thread's own pane
 * (./index.tsx), which sees its cards change.
 */
export const PRIVATE_THREAD_EVENT = 'private-thread-changed';

/** Pure: where a thread stands as the server sent it, its changes read field by field (./thread-changes.tsx). */
export function privateThreadStateOf(data: unknown): PrivateThreadState | null {
  if (!data || typeof data !== 'object' || typeof (data as { state?: unknown }).state !== 'string') return null;
  const row = data as PrivateThreadState & { changes?: unknown };
  const changes = threadChangesOf(row.changes);
  const { changes: _sent, ...rest } = row;
  return changes.length ? { ...rest, changes } : rest;
}

/** Pure: whether the thread's head draws its changes as lines: it is the reader's own, and something is going in it. */
export function hasThreadChanges(where: PrivateThreadState | null | undefined): boolean {
  return !!where && where.mine !== false && Array.isArray(where.changes) && where.changes.length > 0;
}

export type Door = 'new';

/**
 * Pure: the doors a private thread offers at its foot. None until Homeroom
 * bot has answered in it (there is nothing shaped to take public yet), and
 * none once it went somewhere. File it and Post it are never here: they are
 * the bot's to offer, under its own reply, once something is ready. New
 * project is the bot's to offer too (#6523): `invited` is true when its
 * newest reply offered one, or when the bot opened this thread for a new
 * project. A screen drawn for no project yet keeps it regardless.
 */
export function doorsFor(where: PrivateThreadState | null, botReplied: boolean, invited = false): Door[] {
  if (!where || where.state !== 'open' || !botReplied || where.mine === false) return [];
  // B04: a screen drawn for no project yet is made into one, with its drawing.
  if (where.design && !where.app && where.kind !== 'draft_request' && where.kind !== 'draft_reply') return ['new'];
  // #6763: a "+" thread's project is the chip's preset, not what the idea is
  // about, so the bot's offer opens New project there even with one set.
  if (where.kind === 'ask' && invited) return ['new'];
  // A design thread's bot offers the project itself (design-bot.js offer_project).
  if (where.kind === 'draft_request' || where.kind === 'draft_reply' || where.kind === 'design' || where.app) return [];
  return invited ? ['new'] : [];
}

interface ThreadMessage {
  content?: string | null;
  sender: { id: number; bot?: boolean };
  metadata?: {
    homeroomBot?: {
      kind?: string; designTitle?: string; projectIdea?: string; projectName?: string; draftTitle?: string;
      aboutKind?: 'request' | 'change'; aboutNumber?: number; aboutTitle?: string;
      /** #6523: the kind of thread the bot opened here; 'project' for a new one. */
      changeKind?: string;
      /** #6523: Homeroom bot offered to make this idea a project in this reply. */
      newProject?: boolean;
      /** #6783: the offer came as its own card under the reply, with what it will do. */
      makeProject?: { brief?: string };
    } | null;
  } | null;
}

/**
 * Pure (#6523): whether Homeroom bot invited a new project in this thread.
 * True when its newest reply carries `newProject`, or when the root is the
 * line it opened for a new project (start_project_thread). An earlier
 * offer alone does not count: only its latest reply. #6783: false once the
 * offer came as its own card under the reply, which is the door itself.
 */
export function newProjectInvited(root: ThreadMessage | null | undefined, replies: readonly ThreadMessage[]): boolean {
  // #6783: the offer is a card under the reply now, so the foot shows no
  // second door: the card is the one way to make it. Older replies that
  // carry `newProject` without a card keep the pill.
  for (const message of replies) {
    if (!message.sender.bot) continue;
    const card = message.metadata?.homeroomBot;
    if (card?.kind === 'make_offer' && card.makeProject?.brief) return false;
  }
  const meta = root?.sender.bot ? root.metadata?.homeroomBot || null : null;
  if (meta?.kind === 'opened_thread' && meta.changeKind === 'project') return true;
  for (let i = replies.length - 1; i >= 0; i -= 1) {
    const message = replies[i];
    if (!message.sender.bot) continue;
    return message.metadata?.homeroomBot?.newProject === true;
  }
  return false;
}

/**
 * Pure: whether a thread is the viewer's private thread, by the server's
 * word (`mine`); an older server, which does not say, by the old rule: the
 * root is their own message.
 */
export function isOwnPrivateThread(where: PrivateThreadState | null, root: ThreadMessage | null | undefined, meId: number): boolean {
  if (typeof where?.mine === 'boolean') return where.mine;
  return !!root && !root.sender.bot && !!meId && root.sender.id === meId;
}

function firstLine(text: string | null | undefined, max = 90): string {
  const line = String(text || '').split('\n').map((part) => part.trim()).find(Boolean) || '';
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** Pure: the viewer's first message in the thread, its root aside. */
function firstOwn(replies: readonly ThreadMessage[], meId: number): ThreadMessage | null {
  return replies.find((message) => !message.sender.bot && !!meId && message.sender.id === meId) || null;
}

/** Pure: "#18 Dark mode", "Change #19 Night theme": what a thread opened from a request's or a change's page is about. */
export function aboutThreadTitle(kind: 'request' | 'change', number: number, title: string | null | undefined,
  onGithub = projectChangesOnGithub()): string {
  const named = firstLine(title);
  if (kind === 'change') {
    return named
      ? translate(onGithub ? 'messages:ai.thread.aboutChangePr' : 'messages:ai.thread.aboutChange', { number: String(number), title: named })
      : translate(onGithub ? 'messages:ai.thread.aboutChangeUntitledPr' : 'messages:ai.thread.aboutChangeUntitled', { number: String(number) });
  }
  return named ? translate('messages:ai.thread.aboutRequest', { number: String(number), title: named })
    : translate('messages:ai.thread.aboutRequestUntitled', { number: String(number) });
}

/**
 * Pure: a private thread's name over it in the bot tab's column, as the
 * Homeroom bot tab's list names it (services/ai-work.js shapePrivate): a
 * design thread by its screen; a thread off the bot's "+" by the viewer's
 * first words in it (1 Nov 2026: one the bot opened to draw a screen, by
 * the screen); a thread about a request or a change by it ("#18 Dark
 * mode"); anything else by its root's first line. Null while none of them
 * says anything (a "+" thread nobody has written in yet).
 */
export function privateThreadTitle(root: ThreadMessage | null | undefined, replies: readonly ThreadMessage[], meId: number): string | null {
  if (!root) return null;
  const meta = root.sender.bot ? root.metadata?.homeroomBot || null : null;
  if (meta?.kind === 'opened_design' && meta.designTitle) return firstLine(meta.designTitle);
  if (meta?.kind === 'opened_about' && (meta.aboutKind === 'request' || meta.aboutKind === 'change') && meta.aboutNumber) {
    return aboutThreadTitle(meta.aboutKind, meta.aboutNumber, meta.aboutTitle);
  }
  // B08 (audit 2 Nov 2026): a new project's thread by its idea, never by
  // their newest words in it ("Yes please. Just the three of us").
  if (meta?.kind === 'opened_thread' && meta.projectIdea) return firstLine(meta.projectIdea);
  if (meta?.kind === 'opened_thread') return firstLine(firstOwn(replies, meId)?.content) || firstLine(meta.designTitle) || null;
  // B19: a draft's thread by what it drafts, not the bot's line opening it.
  if (meta?.kind === 'opened_draft' && meta.draftTitle) return firstLine(meta.draftTitle);
  return firstLine(root.content) || null;
}

/**
 * Pure: the words File it and Post it start from: the brief Homeroom bot
 * wrote when it offered New project (17 Nov 2026, #6781: the project as
 * agreed, with their answers folded in); else (1 Nov 2026: a thread off a
 * line of the bot's) the idea it opened for; else everything the viewer
 * wrote in the thread, in order, not only their first message.
 */
export function privateThreadWords(root: ThreadMessage | null | undefined, replies: readonly ThreadMessage[], meId: number): string {
  // #6781: the newest offer's brief wins, over the root's words and theirs.
  for (let i = replies.length - 1; i >= 0; i -= 1) {
    const message = replies[i];
    if (!message.sender.bot) continue;
    const brief = message.metadata?.homeroomBot?.projectIdea;
    if (brief && brief.trim()) return brief;
  }
  // B04 (audit 2 Nov 2026): a new project's thread starts from its idea,
  // not from whatever they answered the bot with first.
  const idea = root?.sender.bot && root.metadata?.homeroomBot?.kind === 'opened_thread' ? root.metadata.homeroomBot.projectIdea : null;
  if (idea) return idea;
  return ownWords(root, replies, meId);
}

/**
 * Pure (#6781): every message the viewer wrote in the thread, in order, a
 * blank line between them, cut at 4000 characters (BRIEF_MAX): the make
 * screen's start when no brief was offered.
 */
function ownWords(root: ThreadMessage | null | undefined, replies: readonly ThreadMessage[], meId: number): string {
  const mine: string[] = [];
  if (root && !root.sender.bot && !!meId && root.sender.id === meId) mine.push(String(root.content || ''));
  for (const message of replies) {
    if (message.sender.bot || !meId || message.sender.id !== meId) continue;
    mine.push(String(message.content || ''));
  }
  return mine.map((part) => part.trim()).filter(Boolean).join('\n\n').slice(0, 4000);
}

/**
 * Pure (#6781): the name Homeroom bot suggested with its newest offer, for
 * the make screen's "What should we call it?"; '' when it named none.
 */
export function privateThreadName(root: ThreadMessage | null | undefined, replies: readonly ThreadMessage[]): string {
  for (let i = replies.length - 1; i >= 0; i -= 1) {
    const message = replies[i];
    if (!message.sender.bot) continue;
    const name = message.metadata?.homeroomBot?.projectName;
    if (name && name.trim()) return name;
  }
  return '';
}

// ── A thread the server names (14 Nov 2026) ─────────────────────────────
//
// Earlier chat and a project's first version are named by what they are,
// never by their first words (services/private-threads.js kindTitle): the
// Homeroom bot page's row says "Earlier chat", and the open thread's head
// must say the same, not the first thing the person said in their old Main
// Chat. The name comes with the row (GET /api/ai/work) and with where the
// thread stands (GET …/threads/<root>); whichever is read first is kept
// here, so the head is right from its first paint and not a beat later.

/** The kinds a thread is named by, as the server's kindTitle knows them. */
export const KINDS_NAMED: ReadonlySet<string> = new Set(['earlier', 'first_version']);

const serverNames = new Map<number, string>();
/** The row last pressed to open a thread, and its title (noteRowTitle). */
let pressed: { rootId: number; title: string } | null = null;
/** Whose names these are: another account on this page starts with none. */
let namesOf = 0;

function ownNames(): Map<number, string> {
  const viewer = Number(typeof window !== 'undefined' ? (window as { App?: { user?: { id?: unknown } } }).App?.user?.id : 0) || 0;
  if (viewer !== namesOf) {
    namesOf = viewer;
    serverNames.clear();
    pressed = null;
  }
  return serverNames;
}

/** Keep the server's name for a thread. Anything that is not a name is ignored. */
export function noteThreadName(rootId: number | null | undefined, name: string | null | undefined): void {
  const said = typeof name === 'string' ? name.trim() : '';
  if (rootId && said) ownNames().set(rootId, said);
}

/**
 * 26 Dec 2026: the title of the row that was pressed, for the thread it
 * opens. The thread was called "Thread" until it had been read, though the
 * row had just said its name. Kept for the last row alone, and given back
 * for that thread alone (serverThreadName), until where the thread stands
 * has been read and says what it is called.
 */
export function noteRowTitle(rootId: number | null | undefined, title: string | null | undefined): void {
  ownNames();
  const said = typeof title === 'string' ? title.trim() : '';
  pressed = rootId && said ? { rootId, title: said } : null;
}

/** Keep the names of the rows the server names itself: by kind, or by a stored title (#6764). */
export function noteThreadNames(rows: ReadonlyArray<{ rootId?: number | null; kind?: string | null; title?: string | null; titled?: string | null }> | null | undefined): void {
  for (const row of rows || []) {
    if (row && (KINDS_NAMED.has(String(row.kind)) || row.titled)) noteThreadName(row.rootId, row.title);
  }
}

/**
 * The server's name for a thread, when it gave one: from where it stands,
 * else as its row said it. Until where it stands has been read, the title of
 * the row that opened it stands in.
 */
export function serverThreadName(rootId: number | null | undefined, where: PrivateThreadState | null = null): string | null {
  const said = typeof where?.title === 'string' ? where.title.trim() : '';
  if (said || !rootId) return said || null;
  return ownNames().get(rootId) || (!where && pressed?.rootId === rootId ? pressed.title : null);
}

/** Where a private thread stands, read when it opens; null for no thread, or until it is read. */
export function usePrivateThread(rootId: number | null): [PrivateThreadState | null, (next: PrivateThreadState) => void] {
  const [where, setWhere] = useState<PrivateThreadState | null>(null);
  useEffect(() => {
    setWhere(null);
    if (!rootId) return undefined;
    let live = true;
    const read = () => {
      fetch(`/api/conversations/homeroom-bot/threads/${rootId}`, { credentials: 'same-origin' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          const next = privateThreadStateOf(data);
          if (!next) return;
          noteThreadName(rootId, next.title);
          if (live) setWhere(next);
        })
        .catch(() => {});
    };
    read();
    // #6764: an automatic title written after the bot's answer reaches an
    // open head without a reload, as the lists re-read on the same push.
    window.addEventListener('homeroom-bot-work-changed', read);
    // 4 Dec 2026: the head's lines follow the thread's cards and its draft.
    window.addEventListener(PRIVATE_THREAD_EVENT, read);
    window.addEventListener(LIVE_DRAFT_EVENT, read);
    return () => {
      live = false;
      window.removeEventListener('homeroom-bot-work-changed', read);
      window.removeEventListener(PRIVATE_THREAD_EVENT, read);
      window.removeEventListener(LIVE_DRAFT_EVENT, read);
    };
  }, [rootId]);
  return [where, setWhere];
}
type Audience = 'solo' | 'invited' | 'open';

/** The projects to pick from: the communities the viewer is in, in the switcher's order. Pure. */
export function projectChoices(scope: { list: string[] | null; info: Record<string, { name?: string }> }): Array<{ slug: string; name: string }> {
  return (scope.list || []).map((slug) => ({ slug, name: scope.info[slug]?.name || slug }));
}

/**
 * Pure (#6153): the request a thread was filed as, or posted on, with the
 * page its Open request goes to; null while it went nowhere, or nowhere a
 * request's track can follow.
 */
export function filedRequestOf(where: PrivateThreadState | null): { slug: string; name: string; number: number; href: string } | null {
  if (!where || (where.state !== 'filed' && where.state !== 'posted') || !where.app?.slug) return null;
  const number = Number(where.number);
  if (!Number.isInteger(number) || number <= 0) return null;
  return {
    slug: where.app.slug,
    name: where.app.name || where.app.slug,
    number,
    href: where.href || `#app/${encodeURIComponent(where.app.slug)}/dev/issues/${number}`,
  };
}

/**
 * #6153: the one-line strip at the head of a thread filed as a request:
 * where the request stands, in the track's own words (its status word, then
 * where it is and why, which a narrow column cuts short), its five steps,
 * and Open request #N, to its page. Drawn from `track`, which the head reads
 * live (useTrackOf), so it moves as the request does.
 */
export function RequestTrackStrip({ track, number, href }: { track: BotTrack; number: number; href: string }): ReactNode {
  const t = useMessages('messages');
  const word = trackStateWord(track);
  const short = trackShort(track);
  // A stage with no second line says its word once, not twice.
  const line = short === word ? '' : short;
  return (
    <div className="messages-bot-note items-center gap-2 px-4 py-2" data-private-thread="track" data-private-track={track.work.stage}>
      <span className="shrink-0 font-semibold text-zinc-700 dark:text-zinc-200" data-private-track-state="">{word}</span>
      <span className="min-w-0 flex-1 truncate" title={line || undefined}>{line}</span>
      <TrackBar track={track} className="w-16 shrink-0" />
      <a className="shrink-0 font-semibold text-violet-700 dark:text-violet-300" href={href} data-private-track-open="">
        {t('messages:privateThread.openRequest', { number })}
      </a>
    </div>
  );
}

/** The thread's head: that only they can see it, or where it went (#6153: where its request stands). */
export function PrivateThreadNote({ where, rootId = null, onChanged }: {
  where: PrivateThreadState | null;
  /** #6159: the thread, for Reopen on a done one. */
  rootId?: number | null;
  onChanged?: (state: PrivateThreadState['state']) => void;
}): ReactNode {
  const t = useMessages('messages');
  const filed = filedRequestOf(where);
  const track = useTrackOf(filed ? { appSlug: filed.slug, appName: filed.name, issueNumber: filed.number } : null);
  if (!where) return null;
  if (where.state === 'done') {
    return (
      <div className="messages-bot-note px-4 py-2" data-private-thread="done">
        {t('messages:privateThread.done')}
        {rootId ? <>{' · '}<button type="button" className="font-semibold text-violet-700 hover:underline dark:text-violet-300" data-private-thread-reopen=""
          onClick={() => { void reopenThread(rootId).then((next) => { if (next) onChanged?.(next); }); }}>{t('messages:privateThread.reopen')}</button></> : null}
      </div>
    );
  }
  if (filed && track) return <RequestTrackStrip track={track} number={filed.number} href={filed.href} />;
  // #6784: an idea thread made into a project says so, and links it, ahead
  // of the filed line (which is for a request, and this thread has none).
  if (where.made && where.app?.slug) {
    return (
      <div className="messages-bot-note px-4 py-2" data-private-thread="made">
        {t('messages:privateThread.made', { project: where.app.name || where.app.slug })}
        {' · '}
        <a href={`#app/${encodeURIComponent(where.app.slug)}`}>{t('messages:privateThread.open')}</a>
      </div>
    );
  }
  if (where.state === 'filed' || where.state === 'posted') {
    // 20 Nov 2026: a thread whose project is not known says the number
    // alone; it read "Filed as request #6861 on ." (notePrivateDraft kept no
    // project for a thread started on none, and now does).
    const project = where.app?.name || where.app?.slug || '';
    const id = where.state === 'filed'
      ? (project ? 'messages:privateThread.filed' : 'messages:privateThread.filedNoProject')
      : (project ? 'messages:privateThread.posted' : 'messages:privateThread.postedNoProject');
    return (
      <div className="messages-bot-note px-4 py-2" data-private-thread={where.state}>
        {t(id, { number: where.number ?? '', project })}
        {where.href ? <>{' · '}<a href={where.href}>{t('messages:privateThread.open')}</a></> : null}
      </div>
    );
  }
  return <div className="messages-bot-note px-4 py-2" data-private-thread="open">{t('messages:privateThread.label')}</div>;
}

/**
 * WHERE THE THREAD WENT, AS ITS OPENING CARD'S FOOT (20 Nov 2026). A private
 * thread is drawn on a public thread's page (../group-chat/thread-page.tsx),
 * and a request's card says where it stands in its foot, so the opening card
 * of a private thread says where the thread went in the same foot
 * (dev-board/topic/thread-card.tsx ThreadFoot): filed, posted, made into a
 * project or done, with the way there, or Reopen. A filed thread whose
 * request can be followed says where the request stands now, in the track's
 * own words with its steps, as the strip over the thread did
 * (RequestTrackStrip). Nothing while it is open: the head already says that
 * only they can see it. It replaces PrivateThreadNote on that page, which
 * stands loose between the head and the thread elsewhere.
 */
export function PrivateThreadFoot({ where, rootId = null, onChanged }: {
  where: PrivateThreadState | null;
  rootId?: number | null;
  onChanged?: (state: PrivateThreadState['state']) => void;
}): ReactNode {
  const t = useMessages('messages');
  const filed = filedRequestOf(where);
  const track = useTrackOf(filed ? { appSlug: filed.slug, appName: filed.name, issueNumber: filed.number } : null);
  if (!where) return null;
  if (where.state === 'done') {
    return (
      <ThreadFoot what="private-done" headline={t('messages:privateThread.foot.done')} sub={t('messages:privateThread.done')}>
        {rootId ? (
          <button type="button" className="gc-vote-btn" data-private-thread-reopen=""
            onClick={() => { void reopenThread(rootId).then((next) => { if (next) onChanged?.(next); }); }}>
            {t('messages:privateThread.reopen')}
          </button>
        ) : null}
      </ThreadFoot>
    );
  }
  if (filed && track) {
    const word = trackStateWord(track);
    const short = trackShort(track);
    return (
      <ThreadFoot what="private-track" headline={word} sub={short === word ? null : short}>
        <TrackBar track={track} className="w-16 shrink-0" />
        <a className="gc-vote-btn inline-flex items-center" href={filed.href} data-private-track-open="">
          {t('messages:privateThread.openRequest', { number: filed.number })}
        </a>
      </ThreadFoot>
    );
  }
  const project = where.app?.name || where.app?.slug || '';
  if (where.made && where.app?.slug) {
    return (
      <ThreadFoot what="private-made" headline={t('messages:privateThread.foot.made')} sub={project}>
        <a className="gc-vote-btn inline-flex items-center" href={`#app/${encodeURIComponent(where.app.slug)}`}>{t('messages:privateThread.open')}</a>
      </ThreadFoot>
    );
  }
  if (where.state === 'filed' || where.state === 'posted') {
    const number = where.number ?? '';
    const sub = where.state === 'filed'
      ? (project ? t('messages:privateThread.foot.filedOn', { number, project }) : t('messages:privateThread.foot.filedAs', { number }))
      : (project ? t('messages:privateThread.foot.postedOn', { number, project }) : t('messages:privateThread.foot.postedAs', { number }));
    return (
      <ThreadFoot
        what={`private-${where.state}`}
        headline={where.state === 'filed' ? t('messages:privateThread.foot.filed') : t('messages:privateThread.foot.posted')}
        sub={sub}
      >
        {where.href ? (
          <a className="gc-vote-btn inline-flex items-center" href={where.href} data-private-thread-open="">
            {where.number ? t('messages:privateThread.openRequest', { number: where.number }) : t('messages:privateThread.open')}
          </a>
        ) : null}
      </ThreadFoot>
    );
  }
  return null;
}

/** The thread's foot: New project, when Homeroom bot offers one, and who it is for. */
export function PrivateThreadDoors({ rootId, text, name = '', where, botReplied, invited = false, working = false }: {
  rootId: number;
  text: string;
  /** #6781: the name Homeroom bot suggested with its offer, when it did. */
  name?: string;
  where: PrivateThreadState | null;
  /** Homeroom bot has answered in the thread. */
  botReplied: boolean;
  /** #6523: Homeroom bot offered a new project in its newest reply, or opened this thread for one. */
  invited?: boolean;
  /** Homeroom bot is working in the thread: its working card is its foot. */
  working?: boolean;
}): ReactNode {
  const t = useMessages('messages');
  const [door, setDoor] = useState<Door | null>(null);
  const [made, setMade] = useState<{ slug: string; name: string } | null>(null);

  useEffect(() => { setDoor(null); setMade(null); }, [rootId]);
  // The chip, not a form left open, is what comes back when the bot is done.
  useEffect(() => { if (working) setDoor(null); }, [working]);

  if (made) {
    return (
      <div className="px-4 py-2" data-private-made="">
        <a className="font-semibold text-violet-700 dark:text-violet-300" href={`#app/${encodeURIComponent(made.slug)}`}>{t('messages:bot.make.open', { project: made.name })}</a>
      </div>
    );
  }
  // While the bot works, its working card is the thread's one thing at the foot.
  if (working) return null;
  const doors = doorsFor(where, botReplied, invited);
  if (!where || !doors.length) return null;
  // B04 (audit 2 Nov 2026): a drawn screen is made into its project in
  // place, with its name and its drawing (the bot's own Make the project
  // sheet), never the generic create screen.
  const drawn = where.design && !where.app ? where.design : null;

  const startProject = (audience: Audience) => {
    const app = typeof window !== 'undefined' ? (window as any).App : null;
    app?.showCreateModal?.({ idea: text, name, audience, threadRootId: rootId });
  };
  return (
    <div className="px-4 py-2" data-private-doors={doors.join(' ')}>
      <div className="flex flex-wrap items-center gap-2">
        {doors.map((d) => (
          <Button key={d} type="button" variant="pillNeutral" size="sm" ink="neutral" data-private-door={d} aria-pressed={door === d} onClick={() => setDoor(d)}>
            {t('messages:privateThread.newProject')}
          </Button>
        ))}
      </div>
      {door === 'new' && drawn ? (
        <MakeSheet
          project={{ name: (drawn.title || '').slice(0, 60), rootId, version: drawn.version }}
          onClose={() => setDoor(null)}
          onMade={(app) => { setDoor(null); setMade(app); }}
        />
      ) : null}
      {door === 'new' && !drawn ? (
        <div className="mt-2 flex flex-col gap-2" data-private-form="new">
          <p className="messages-bot-note">{t('messages:privateThread.whoFor')}</p>
          <div className="messages-bot-answers" role="group" aria-label={t('messages:privateThread.whoFor')}>
            <button type="button" className="messages-bot-primary" data-private-audience="solo" onClick={() => startProject('solo')}><span>{t('messages:privateThread.forMe')}</span></button>
            <button type="button" className="messages-bot-secondary" data-private-audience="invited" onClick={() => startProject('invited')}><span>{t('messages:privateThread.forGroup')}</span></button>
            <button type="button" className="messages-bot-secondary" data-private-audience="open" onClick={() => startProject('open')}><span>{t('messages:privateThread.forCommunity')}</span></button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
