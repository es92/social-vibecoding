/**
 * A DESIGN'S PREVIEW — the detail column with a design in it (#6230,
 * 3 Nov 2026). The store, the layout rule and the address live in
 * ./detail.ts; these are the design card's and a bot card's ways to open
 * one. Where it stands is the Workshop's chat column's to say
 * (../dev-board/list/beside-chat.tsx), on a project's page and on All
 * workshop threads alike (10 Dec 2026).
 */

import { openDetail, type DetailDraftCopy } from './detail';

/** What the message says about a draft, shown until the saved row is read. */
export type PreviewDraftCopy = DetailDraftCopy;

/**
 * Open the preview of the design in thread `rootId` of the chat
 * `conversationId`, at `version` (null: the newest). `artifactId` (20 Nov
 * 2026, live-draft review K): which of the thread's artifacts; none is its first.
 */
export function openPreview(at: { conversationId: number; rootId: number; version?: number | null; from?: string | null; artifactId?: number | null }): void {
  const artifactId = Number(at?.artifactId) > 0 ? Number(at.artifactId) : undefined;
  openDetail({
    kind: 'design',
    ref: { conversationId: at?.conversationId, rootId: at?.rootId, ...(artifactId ? { artifactId } : {}) },
    version: at?.version ?? null,
    from: at?.from ?? null,
  });
}

/**
 * #6248: open the preview of a request draft the bot offered to file. It is
 * read only: the card keeps File it and Not now. Off the bot's tab it goes
 * there first, to the thread the draft was said in.
 */
export function openDraftPreview(at: { conversationId: number; rootId: number | null; actionId: number; copy?: PreviewDraftCopy }): void {
  openDetail({
    kind: 'draft',
    ref: { conversationId: at?.conversationId, rootId: at?.rootId ?? undefined, actionId: at?.actionId },
    payload: at?.copy ? { draft: at.copy } : undefined,
  });
}
