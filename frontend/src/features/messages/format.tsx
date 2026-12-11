import { createContext, useContext, useMemo, useState, type MouseEvent } from 'react';

import { matchRanges } from '../ai/search';
import { threadFromWorkshopAddress, workshopThreadAddress } from '../dev-board/workshop/thread-address';
import { backsToBot } from '../improve/improve-store.js';
import { useMessages } from '../../lib/i18n/react';
import { t as translate } from '../../lib/i18n/runtime';
import { messageStamp } from '../../lib/timestamp';
import { swatchFor } from '../../lib/community-color';
import { PersonAvatar } from '@/components/ui/feed';
import { requestHue } from './bot-request';
import { dotText } from './bot-shared';
import { decorateRefs } from './channels';
import { findRequestCard, RefCards, revealCard } from './ref-cards';
import type { ConversationUser, SharedObjectCard } from './types';

const NO_CHANNELS: ReadonlySet<string> = new Set();

export function initials(label: string): string {
  return label
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('') || '?';
}

// `relativeTime` lived here — the conversation list's own copy of the ago
// ladder, one of five that had each drifted to a different cutoff. It is
// `agoStamp` from lib/timestamp.ts now (#1808); import that directly.

export function fullTime(value: string): string {
  return messageStamp(value).title;
}

/**
 * 17 Nov 2026 (#6738): the words a search result opened, marked in the
 * message they were found in. The same look as the marked words in the
 * results (../../features/ai/lists.tsx FOUND_MARK): the accent's own tint
 * behind them, the title's ink and weight. A complete literal, so Tailwind
 * compiles it.
 */
const SEARCH_MARK = 'rounded-[3px] bg-[color:var(--accent-tint)] font-semibold text-zinc-900 dark:text-zinc-100';

/** Elements whose text is not a word a person read: no mark goes in one. */
const NO_MARKS = new Set(['SCRIPT', 'STYLE', 'MARK']);

/**
 * Every place `q` is in the text under `root`, each word wrapped in a
 * <mark data-search-mark>. The nodes are built here, never read as markup:
 * the words come out of the message's own text nodes and go back as text.
 * Marks are part of the html the body is drawn with, so a re-render, a
 * scroll or a part drawn later keeps them. A match split across two nodes
 * (a phrase with a bold word inside it) is not marked; a word inside a
 * link, a code span or a request chip is, and leaves the chip working.
 */
export function markSearchHits(root: Node, q: string | null | undefined): void {
  if (!q) return;
  const texts: Text[] = [];
  const collect = (parent: Node) => {
    for (let child = parent.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3) { texts.push(child as Text); continue; }
      if (child.nodeType !== 1) continue;
      if (NO_MARKS.has((child as Element).tagName)) continue;
      collect(child);
    }
  };
  collect(root);
  for (const node of texts) {
    const ranges = matchRanges(node.data, q);
    if (!ranges.length) continue;
    const frag = document.createDocumentFragment();
    let from = 0;
    for (const [start, end] of ranges) {
      if (start > from) frag.appendChild(document.createTextNode(node.data.slice(from, start)));
      const mark = document.createElement('mark');
      mark.setAttribute('data-search-mark', '');
      mark.className = SEARCH_MARK;
      mark.textContent = node.data.slice(start, end);
      frag.appendChild(mark);
      from = end;
    }
    if (from < node.data.length) frag.appendChild(document.createTextNode(node.data.slice(from)));
    node.parentNode?.replaceChild(frag, node);
  }
}

function fallbackMarkdown(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
}

/**
 * A message body: the shared markdown renderer, then its references chipped
 * (#2783) — `@name`, `#123` and `PR#123` as the app chat draws them, and a
 * `#name` that names one of the viewer's channels as a link to it. Built on
 * the sanitized HTML with DOM APIs (./channels.ts `decorateRefs`), never by a
 * regex over markup.
 *
 * `appSlug`: the project the message is about, when it names one (#3770, a
 * Homeroom bot message's request). Its `#N` chips then open that project's
 * requests, and record this conversation as where they were opened from, as
 * a shared card does (`recordObjectOrigin`).
 */
export function MessageMarkdown({ content, channels, appSlug, requestColors = false, marks = null }: { content: string; channels?: ReadonlySet<string>; appSlug?: string | null; requestColors?: boolean; marks?: string | null }) {
  const html = useMemo(() => {
    const rendered = typeof window !== 'undefined' && window.PlatformMarkdown?.render
      ? window.PlatformMarkdown.render(content, { breaks: true })
      : fallbackMarkdown(content);
    if (typeof document === 'undefined') return rendered;
    const root = document.createElement('div');
    root.innerHTML = rendered;
    const me = String(window.App?.user?.username || '').toLowerCase();
    decorateRefs(root, channels || NO_CHANNELS, me, appSlug);
    // One request, one story: in the bot's words, a request's number wears the
    // colour its tag does in the drawer, the chat and its thread's header
    // (./bot-request.ts).
    if (requestColors) {
      for (const chip of root.querySelectorAll<HTMLElement>('.gc-ref-issue[data-ref-number]')) {
        const n = Number(chip.getAttribute('data-ref-number'));
        if (!Number.isInteger(n) || n <= 0) continue;
        chip.classList.add('gc-ref-request');
        chip.style.setProperty('--req-h', String(requestHue(n)));
      }
    }
    // #6738: the words a search result opened, marked after the chips are
    // made, so a word inside one is marked too (./ai/search-mark.ts).
    markSearchHits(root, marks);
    return root.innerHTML;
  }, [content, channels, appSlug, requestColors, marks]);
  // The SAME object while the html is unchanged. React 19 compares this prop
  // by identity and reassigns innerHTML when it differs, so an inline
  // `{ __html }` tore down and rebuilt every message body on every render of
  // its row, even with identical text (board-frame.tsx documents the same).
  const inner = useMemo(() => ({ __html: html }), [html]);
  // #4241: the requests this message's chips opened in place (./ref-cards.tsx).
  const [opened, setOpened] = useState<readonly number[]>([]);
  const openRef = (event: MouseEvent<HTMLDivElement>) => {
    const chip = (event.target as Element | null)?.closest?.('a.gc-ref[href]');
    const href = chip?.getAttribute('href');
    if (!chip || !href) return;
    const n = Number(chip.getAttribute('data-ref-number'));
    // A modified click (a new tab) is the browser's, as NavLink.isNativeClick says.
    const native = event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (appSlug && chip.matches('.gc-ref-issue') && Number.isInteger(n) && n > 0 && !native) {
      // A chip goes to its request's card nearby, else opens one under the
      // message, and folds that away on a second tap.
      event.preventDefault();
      if (opened.includes(n)) { setOpened((list) => list.filter((x) => x !== n)); return; }
      const card = findRequestCard(chip, appSlug, n);
      if (card) revealCard(card);
      else setOpened((list) => (list.includes(n) ? list : [...list, n]));
      return;
    }
    recordObjectOrigin(event, href);
  };
  const body = <div className="messages-markdown gc-msg-content" onClick={appSlug ? openRef : undefined} dangerouslySetInnerHTML={inner} />;
  return appSlug && opened.length ? <>{body}<RefCards appSlug={appSlug} numbers={opened} /></> : body;
}

/**
 * B5: how a sender or a peer is named. The Homeroom bot by its name ("Homeroom
 * bot"), never its handle; a person by their @handle — except in a direct
 * message, where they are named by their bare username (#4655); nobody (a
 * deleted account, the platform's own system line) by the word it carries.
 */
export function senderName(user?: Pick<ConversationUser, 'id' | 'username' | 'bot' | 'displayName'> | null, opts?: { bare?: boolean }): string {
  if (!user) return '';
  if (user.bot && user.displayName) return user.displayName;
  return user.id && !opts?.bare ? `@${user.username}` : user.username;
}

/** B5: the bot's face, the Homeroom mark tile the header's menu button wears. */
export const BOT_AVATAR = '/brand/homeroom-mark.png';

const PERSON_PX = { sm: 28, md: 36, lg: 44 } as const;

/**
 * A conversation's face, from what Messages knows of it. A person is the one
 * round picture every surface draws (@/components/ui/feed.tsx PersonAvatar),
 * whatever `shape` asks for: a person is round everywhere. The bot is its
 * mark, and a group conversation (a title, no person) its rounded-square
 * tile in the group's own colour, both in `shape`.
 */
export function UserAvatar({ user, title, size = 'md', shape = 'circle' }: {
  user?: ConversationUser | null;
  title?: string;
  size?: 'sm' | 'md' | 'lg';
  shape?: 'circle' | 'square';
}) {
  if (user && !user.bot) return <PersonAvatar name={title || user.username} src={user.avatarUrl} size={PERSON_PX[size]} aria-hidden="true" />;
  const sizeClass = size === 'sm' ? 'w-7 h-7 text-[10px]' : size === 'lg' ? 'w-11 h-11 text-sm' : 'w-9 h-9 text-xs';
  const radius = shape === 'square' ? (size === 'sm' ? 'rounded-lg' : 'rounded-xl') : 'rounded-full';
  if (user?.bot) {
    return <img src={BOT_AVATAR} alt="" className={`${sizeClass} ${radius} object-cover shrink-0`} data-bot-avatar="" />;
  }
  const label = title || 'Conversation';
  return (
    <span aria-hidden="true" className={`${sizeClass} ${radius} text-white font-bold flex items-center justify-center shrink-0`} style={{ backgroundColor: swatchFor(label) }}>
      {initials(label)}
    </span>
  );
}

// Message ids, read when a card renders so the words follow the language on screen.
const OBJECT_LABELS: Record<SharedObjectCard['type'], string> = {
  // B4: a code proposal is a change, as the bot and the rest of the shell say.
  app: 'messages:object.kind.app',
  issue: 'messages:object.kind.issue',
  proposal: 'messages:object.kind.proposal',
  governance: 'messages:object.kind.governance',
  spec: 'messages:object.kind.spec',
  // #3660: the two pages a pasted Homeroom link can name that are not items.
  hub: 'messages:object.kind.hub',
  discussion: 'messages:object.kind.discussion',
};

/**
 * The composer's chip for an item waiting to be sent, read the way the card
 * it becomes reads: what it is, its title, its project and where it is
 * ("Change · Show whose turn each chore is · Flat 4B Chores · waiting for
 * approval"). `card` is the server's reading of it for this viewer
 * (api.resolveLinkCards, the same hydration a sent card gets); until it
 * comes, or when it cannot, the title the page that staged it knew. Never the
 * project's short name, and never "Proposal" and an id.
 */
export function pendingObjectLabel(
  object: { type: SharedObjectCard['type']; title?: string | null; issueNumber?: number; proposalId?: number; version?: number },
  card?: SharedObjectCard | null,
): string {
  const kind = translate(OBJECT_LABELS[object.type] || 'messages:object.kind.unknown');
  if (card && card.available && card.title) {
    const project = card.subtitle && card.subtitle !== card.title ? card.subtitle : null;
    const state = object.type === 'app' ? null : card.state;
    return dotText([kind, card.title, project, state]);
  }
  const number = object.type === 'issue' ? object.issueNumber : object.type === 'governance' ? object.proposalId : null;
  const named = object.title || (number ? `#${number}` : (object.type === 'spec' && object.version ? `v${object.version}` : null));
  return dotText([kind, named]);
}

// The glyph tile a card leads with: the app's diamond for an app and its
// community, the `#` a channel is named with for a discussion, the section
// sign for a spec, and the number sign for everything that has one.
function objectGlyph(type: SharedObjectCard['type']): string {
  if (type === 'app' || type === 'hub') return '◆';
  if (type === 'spec') return '§';
  return '#';
}

/**
 * The tile itself. An app and its community wear the app's own icon when the
 * card knows it (its image, else its emoji), as its Home tile does; run four
 * (13 Oct 2026): the bot's card for the maker's new app read "◆". Without
 * one, the glyph.
 */
function ObjectIcon({ object }: { object: SharedObjectCard }) {
  const app = object.type === 'app' || object.type === 'hub';
  if (app && object.iconUrl) {
    return (
      <span className="messages-object-icon overflow-hidden" data-object-icon="image">
        <img src={object.iconUrl} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" draggable="false" />
      </span>
    );
  }
  if (app && object.iconEmoji) {
    return <span className="messages-object-icon text-[22px] leading-none" data-object-icon="emoji" aria-hidden="true">{object.iconEmoji}</span>;
  }
  return <span className="messages-object-icon">{objectGlyph(object.type)}</span>;
}

// #3103: a shared card that opens a Workshop topic records
// the conversation it was tapped in, so that page's back returns here rather
// than to the app's Workshop. The Improve store's own "where from" is the last
// APP route, and a Messages conversation is not one. Plain clicks only: a
// modified click opens a new tab, which navigates nothing here. Not in the side
// panel's document, whose links are the top window's to follow.
//
// #3660: `inboxOnly` is for a card under a message in an app's discussion,
// which is drawn on the app's own pages as well as in this inbox. There the
// page's own back already leads to the discussion, so the card records an
// origin only while the discussion is open here.
//
// #3770: a request's `#N` chip in a message about its project records one
// too (MessageMarkdown), from a press on the message body.
//
// 7 Dec 2026: the origin is where the card was pressed (`objectOriginAt`),
// not the inbox whenever the address is not a conversation's.
export function recordObjectOrigin(event: MouseEvent<Element>, href: string, inboxOnly = false): void {
  const w = window as unknown as {
    NavLink?: { isNativeClick?: (e: unknown) => boolean };
    App?: { embeddedPanel?: boolean };
    Improve?: { enterTopicFrom?: (href: string) => void };
  };
  if (!href.startsWith('#app/') || w.App?.embeddedPanel) return;
  if (w.NavLink?.isNativeClick?.(event)) return;
  const here = window.location.hash;
  if (inboxOnly && !here.startsWith('#messages')) return;
  const origin = objectOriginAt(here, window.location.pathname);
  if (!origin) return;
  // `sessions` is a change's old address, which the router takes to its page.
  if (/\/dev\/(?:issues|proposals|changes|governance|sessions)\//.test(href)) w.Improve?.enterTopicFrom?.(origin);
}

/**
 * WHERE A CARD WAS PRESSED, FOR THE PAGE IT OPENS TO GO BACK TO (7 Dec 2026).
 *
 * #3103 took every card to be pressed on the Messages screen, and answered
 * the bare inbox wherever the address was not a conversation's. The chat with
 * Homeroom bot has since left Messages (its own tab, and the Workshop's chat
 * column beside a project's list), so "Request #3" pressed in a private
 * thread beside the list opened the request with "‹ Messages", to an inbox
 * that never lists that thread. The origin is the place on screen:
 *
 *   - a Messages address (`#messages…`): that conversation, as before;
 *   - All workshop threads (`#workshop…`, once `#homeroom-bot…`): that page, at its thread, and
 *     the chip says Homeroom bot (../improve/improve-store.js backsToBot);
 *   - a private thread in a project's Workshop column, whose address is
 *     `/app/<slug>/workshop/thread/<id>` (../dev-board/workshop/thread-address.ts):
 *     that address as an app hash, which App._canStepBackTo matches against
 *     the entry below, so the page's back steps Back onto the thread, and
 *     the Workshop reopens it beside the list;
 *   - anywhere else: nothing, and the page goes back to its own Workshop.
 *
 * Pure: the address's hash and pathname in, the origin or null out.
 */
export function objectOriginAt(hash: string, pathname: string): string | null {
  const at = String(hash || '');
  if (at.startsWith('#messages') || backsToBot(at)) return at;
  // An app route's hash is canonicalised to its clean path on arrival, so a
  // thread's address is the pathname; its hash spelling reads the same.
  const thread = threadFromWorkshopAddress(at || String(pathname || ''));
  const address = thread ? workshopThreadAddress(thread.slug, thread.rootId) : null;
  return address ? `#${address.slice(1)}` : null;
}

/**
 * #4212: what a card says it is. A request names its number ("Request #51"),
 * as the bot's words and its activity card's link do, so "RecipeBot #51" in
 * the text is plainly the card under it.
 */
export function objectEyebrow(object: Pick<SharedObjectCard, 'type' | 'issueNumber'>): string {
  if (object.type === 'issue' && object.issueNumber) return translate('messages:object.requestNumber', { number: object.issueNumber });
  return translate(OBJECT_LABELS[object.type]);
}

/**
 * #5303: THE PROJECT A ROOM BELONGS TO, for the cards drawn in it: a
 * project's channel provides its slug (dev-board/workshop/project-discussion.tsx).
 * A card about another project's item then says where it is from ("From
 * KasirKU") where its subline named the project plainly, so a request from
 * elsewhere does not read as one of the room's own. Null (the default)
 * changes nothing: Messages' own rooms belong to no project.
 */
export const CardHomeContext = createContext<string | null>(null);

/**
 * The card's subline project words: its project's name, or "From <name>"
 * when the card is about another project's item than the room's (`home`).
 * An app, a hub or a discussion card is the project itself, so it never says
 * "From". Pure.
 */
export function cardProjectWords(object: Pick<SharedObjectCard, 'type' | 'appSlug' | 'subtitle'>, home: string | null): string | null {
  const project = object.subtitle || null;
  if (!project || !home || !object.appSlug || object.appSlug === home) return project;
  if (object.type === 'app' || object.type === 'hub' || object.type === 'discussion') return project;
  return translate('messages:object.fromProject', { project });
}

export function ObjectCard({ object, compact = false, inboxOnly = false, onOpen }: {
  object: SharedObjectCard;
  compact?: boolean;
  /** Drawn in an app's discussion: see `recordObjectOrigin`. */
  inboxOnly?: boolean;
  /**
   * #6248: what pressing a card with no `href` does (a draft offered for
   * filing): it becomes a button with the › every openable card shows.
   */
  onOpen?: () => void;
}) {
  const t = useMessages('messages');
  const home = useContext(CardHomeContext);
  if (!object.available) {
    return (
      <div className="messages-object-card messages-object-unavailable" aria-disabled="true">
        <span className="messages-object-icon">?</span>
        <div className="min-w-0"><div className="text-base font-semibold">{t('messages:object.unavailable.title')}</div><div className="text-sm text-zinc-500 dark:text-zinc-400">{t('messages:object.unavailable.detail')}</div></div>
      </div>
    );
  }
  const body = (
    <>
      <ObjectIcon object={object} />
      <div className="min-w-0 flex-1">
        <div className="text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400 font-semibold">{objectEyebrow(object)}</div>
        <div className="text-base font-semibold text-zinc-900 dark:text-zinc-100 truncate">{object.title || t('messages:object.untitled')}</div>
        {!compact && (object.subtitle || object.state || object.author) ? (
          <div className="text-sm text-zinc-500 dark:text-zinc-400 truncate">
            {dotText([cardProjectWords(object, home), object.state, object.author ? t('messages:object.byAuthor', { author: object.author }) : null])}
          </div>
        ) : null}
      </div>
      {object.href || onOpen ? <span aria-hidden="true" className="text-zinc-500 dark:text-zinc-400">›</span> : null}
    </>
  );
  return object.href ? (
    <a href={object.href} className="messages-object-card" target={object.href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" onClick={(event) => recordObjectOrigin(event, object.href as string, inboxOnly)}>{body}</a>
  ) : onOpen ? <button type="button" className="messages-object-card w-full text-start" onClick={onOpen}>{body}</button>
    : <div className="messages-object-card">{body}</div>;
}

// #7136: a byte formatter is shared with the request draft's list of files,
// so it lives in lib/file-size.ts. It is still exported here for the chat
// surfaces that already import it from this module.
export { fileSize } from '../../lib/file-size';
