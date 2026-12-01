/**
 * THE LIST'S CHAT, BESIDE IT (30 Nov 2026). On a wide window the place
 * beside a project's All items list (./board-list.tsx) holds what the
 * Homeroom bot tab's column holds: a new chat set to this project whenever
 * nothing else is open there, or one of the viewer's own private threads,
 * opened from its row. As on the tab (THE COLUMN IS NEVER EMPTY BESIDE THE
 * LISTS, ../../ai/index.tsx, #7039) the new chat is the column's resting
 * state: nothing is made until its first message, and closing a thread lands
 * on a new chat again. An item opened from the list (a request, a change, a
 * decision) takes the column's place in the Workshop's own panel
 * (../workshop/side-panel.tsx), and closing it brings the chat back.
 *
 * IT IS THE TAB'S OWN CHAT. The chat with the bot (../../messages
 * EmbeddedConversation, threads only) is mounted here as a second page that
 * embeds it, named 'workshop' (../../messages/store.ts `host`): only the page
 * on screen draws it, and a page leaving gives back only what it holds, so
 * this column and the tab's take turns and never close each other's thread.
 * The tab's copy is named 'ai'.
 *
 * Into <body>, as the item's panel and the empty box are (./beside.tsx): the
 * Workshop sits inside the page's frosted layers, whose transforms would make
 * `position: fixed` relative to them. app.css draws what is inside it by the
 * tab's column rules, scoped to `#dev-ws-chat` too.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { EmbeddedConversation } from '../../messages';
import { openBotConversation } from '../../messages/api';
import { NewThreadDocked, startNewThread, useNewThread } from '../../messages/new-thread';
import { useMessagesSnapshot } from '../../messages/store';
import { knownBotConversation, noteBotConversation } from '../../ai/door';
import { ListScopeContext } from '../../ai/list-closed';
import { closeDetail, detailEntry, useDetail, useDetailLayout, type DetailEntry } from '../../ai/detail';
import { DetailPane } from '../../detail/detail-pane';
import { useMessages } from '../../../lib/i18n/react';
import { WS_LIST, useWsPreview } from '../workshop/list-closed';
import { SideDivider } from '../workshop/side-divider';

/** This page's name for the chat it embeds (../../messages/store.ts `host`). */
export const WORKSHOP_CHAT_HOST = 'workshop';

/** A place in the chat to open: one of the viewer's private threads, at a message of it when one is named. */
export interface ChatAt {
  threadRootId: number | null;
  focusMessageId: number | null;
}

/**
 * The signed-in person's chat with the bot, asked for once the list wants
 * it (`wanted`): the one the shell already knows, else the server's answer.
 * Null until then, and for a guest.
 */
export function useBotChatId(wanted: boolean): number | null {
  const [botId, setBotId] = useState<number | null>(null);
  useEffect(() => {
    if (!wanted || botId || typeof window === 'undefined') return undefined;
    const known = knownBotConversation();
    if (known) { setBotId(known); return undefined; }
    let live = true;
    void openBotConversation().then((id) => {
      if (!live || !id) return;
      noteBotConversation(id);
      setBotId(id);
    }, () => { /* offline: the list keeps its empty box until the chat is known */ });
    return () => { live = false; };
  }, [wanted, botId]);
  return botId;
}

/**
 * Pure: whether the detail open now is this chat's thread's, to draw beside
 * it: a design's preview or a request draft said in the thread on screen,
 * as the bot tab draws one only beside its own thread; or a live draft's
 * running preview (kind `preview`, ../../staging/placement.ts), which opens
 * the column for the staging overlay to stand over. It used to find no
 * column here and take the whole window.
 */
export function chatPreviewHere(entry: Pick<DetailEntry, 'kind' | 'ref'> | null | undefined, botId: number, rootId: number | null | undefined): boolean {
  if (!entry || !rootId) return false;
  if (entry.kind === 'preview') return true;
  if (entry.kind !== 'design' && entry.kind !== 'draft') return false;
  return entry.ref.conversationId === botId && entry.ref.rootId === rootId;
}

export function BesideChat({ botId, slug, at }: {
  botId: number;
  /** The project the list is of: a new chat here is set to it, as the tab's is to the project picked there. */
  slug: string;
  /** A private thread a row of the list asked for (taken once, as the tab's `at` is). */
  at: ChatAt | null;
}): ReactNode {
  const snap = useMessagesSnapshot();
  const blank = useNewThread(botId);
  const here = !!snap.route.embedded && snap.route.conversationId === botId && snap.route.host === WORKSHOP_CHAT_HOST;
  const threadOpen = here && !!snap.route.threadRootId;
  // A PREVIEW BESIDE THE THREAD (1 Dec 2026), as on the Homeroom bot tab: a
  // design's Open preview, or a request draft's, opens the one detail column
  // (../../ai/detail.ts, drawn by ../../detail/detail-pane.tsx) beside the
  // thread it was said in. Where the Workshop's room holds the List, the
  // thread and the preview, the three side by side, the List at its floor;
  // where it does not, the thread and the preview in halves and the List
  // stepped aside (../workshop/list-closed.ts), back when the preview closes.
  const t = useMessages('messages');
  const detail = useDetail();
  const layout = useDetailLayout('workshop');
  const rootId = threadOpen ? snap.route.threadRootId : null;
  const previewHere = chatPreviewHere(detail, botId, rootId);
  useWsPreview(previewHere ? layout : null);
  // The preview is its thread's: another thread, or the chat leaving (an
  // item opened from the List takes the column), closes it, so it never
  // stands beside a page it was not opened from.
  useEffect(() => () => {
    const entry = detailEntry();
    if (!entry || !rootId) return;
    if (entry.kind === 'preview' || ((entry.kind === 'design' || entry.kind === 'draft') && entry.ref.conversationId === botId && entry.ref.rootId === rootId)) closeDetail();
  }, [botId, rootId]);
  // A thread a row asked for counts as open until the chat has taken it, so
  // the resting new chat below does not close it on its way in.
  const asked = useRef<number | null>(null);
  useEffect(() => { asked.current = at?.threadRootId ?? null; }, [at]);
  // NEVER EMPTY: a new chat set to this project whenever nothing else is
  // open in the column, as the tab's column does (#7039).
  useEffect(() => {
    if (threadOpen && snap.route.threadRootId === asked.current) asked.current = null;
    if (blank || threadOpen || asked.current) return;
    startNewThread(botId, { project: slug, builder: 'homeroom' });
  }, [botId, slug, blank, threadOpen, snap.route.threadRootId, at]);
  if (typeof document === 'undefined') return null;
  return createPortal((
    <aside id="dev-ws-chat" className="dev-ws-side dev-ws-side-chat" data-ws-side-chat="">
      <SideDivider />
      <div className="ai-main-pane" data-ai-main="" data-ai-column={blank ? 'new' : threadOpen ? 'thread' : undefined}>
        {/* The column's resting new chat has no ✕ of its own (NewThreadDocked), as on the tab.
            Its heads' list button brings back the Workshop's list, not the tab's (1 Dec 2026). */}
        <ListScopeContext.Provider value={WS_LIST}>
          <NewThreadDocked.Provider value>
            <EmbeddedConversation conversationId={botId} active at={at} threadsOnly host={WORKSHOP_CHAT_HOST} />
          </NewThreadDocked.Provider>
        </ListScopeContext.Provider>
      </div>
      {previewHere && detail ? (
        <section
          className="dev-ws-chat-preview"
          data-ws-chat-preview={layout}
          aria-label={detail.kind === 'draft' ? t('messages:draft.pane.label') : t('messages:design.pane.labelOpening')}
        >
          <ListScopeContext.Provider value={WS_LIST}>
            <DetailPane layout={layout} card />
          </ListScopeContext.Provider>
        </section>
      ) : null}
    </aside>
  ), document.body);
}
