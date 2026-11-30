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
        {/* The column's resting new chat has no ✕ of its own (NewThreadDocked), as on the tab. */}
        <NewThreadDocked.Provider value>
          <EmbeddedConversation conversationId={botId} active at={at} threadsOnly host={WORKSHOP_CHAT_HOST} />
        </NewThreadDocked.Provider>
      </div>
    </aside>
  ), document.body);
}
