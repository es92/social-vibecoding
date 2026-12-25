import { openReport } from '../dialogs/report';
/**
 * `#gc-messages` — the group chat transcript, as the only React writer below
 * that host.
 *
 * A person's message here is Messages' own row
 * (../messages/message-row-view.tsx MessageRowView): the named row in a channel
 * and a reply thread, a conversation's bubbles in a request's or a change's
 * stream. What the viewer can do with any row is the one rule's answer
 * (../message-actions/rules.ts), wired through the shared controls
 * (../message-actions/controls.tsx), and reactions are the one chip
 * (../message-actions/reactions.tsx).
 *
 * ── What React owns, and what it deliberately does not ────────────────
 *
 * React owns every row: the shell, the header, the body, the quote block and
 * the reactions — all of which are DATA on the message, so all of which
 * reconcile. That is the point of the conversion: a reaction toggle used to
 * rebuild one row's `innerHTML`, an edit used to rebuild another's, and a
 * bookmark toggle swapped an icon element in place. All three are store
 * updates now.
 *
 * Nothing under a row is a module-filled host any more. The last one was
 * `[data-vote-controls]`, the inline vote buttons on a vote row, which
 * `refreshVoteControls()` filled with AppView's own Yes/No/Admin-merge markup
 * from `AppView.voteState`. #6236 retired it: the row models the vote
 * (`voteRef`, and `vote` — the facts the module resolves from the snapshot
 * and patches in when it moves) and ./vote-card.tsx draws it, as a line that
 * names the change with See the vote on a request's page, and as a small
 * card with Preview and Vote anywhere else. The module still READS the row
 * (`data-vote-session` / `data-vote-pr`, `data-msg-id`) to know which rows
 * to patch, which is the same arrangement the general chat's event rows
 * have had since ./proposal-event.tsx.
 *
 * `[data-gc-spec-share]` was an earlier one, and it was never filled by
 * anything — see SpecShareRow below.
 *
 * ── The inline editor is React's now (Dec 2026) ───────────────────────
 *
 * `GroupChat._startEdit` used to put a `.gc-edit` block into a row: it
 * INSERTED a sibling after `.gc-msg-content` and hid that node with an inline
 * `display:none`, inside a row React draws. Editing is the row's own now: the
 * Edit press opens the shared box (../message-actions/edit-box.tsx, the one
 * Messages draws) in place of the body, from ./edit-store.ts, which says which
 * message is being edited and on which list. The box keeps the group chat's
 * look and its `.gc-edit` class, which the module's tap-to-quote reads to
 * leave a tap inside it alone. Saving still goes over the module's socket
 * (`sendEdit`) and paints the new words through the store (`_patchBody`),
 * as the bookmark's save does (`_paintBookmark`). Those store patches
 * replaced what wrote nodes React owns: the save button's icon and
 * attributes, and the two `.gc-msg-content.innerHTML` assignments the edit
 * paths used, which were not merely redundant — `Body` memoises on the
 * string, so React kept believing the old content and repainted the row from
 * it the next time anything else about the message changed.
 */

import { createContext, memo, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { NewMessagesDivider, groupsWithPrevious } from '@/components/ui/chat';
import { Avatar } from '@/components/ui/feed';

import { projectChangesOnGithub } from '../../lib/change-ref';
import { RichMessage, useMessages } from '../../lib/i18n/react';
import { timeOfDay } from '../../lib/timestamp';
import { useStoreState } from '../../lib/use-store-state';
import { PostedViaChip } from './posted-via-chip';
import { BotRequestCardView } from './bot-request';
import { ImageViewer, openInViewer, useInlineImageViewer } from '../image-viewer/image-viewer';
import { useCanSaveImage } from '../image-viewer/save-image';
import { EventRow } from './proposal-event';
import { VoteCard, VoteLine } from './vote-card';
import { Body } from './long-body';
import { chatEditStore, saveChatEdit, startChatEdit, stopChatEdit } from './edit-store';
import { QuietCard } from './quiet-card';
import { swatchFor } from './swatch';
import { LinkEmbeds } from '../messages/link-cards';
import { UserAvatar } from '../messages/format';
import { MessageRowView, barPlacement } from '../messages/message-row-view';
import { BuildNoteView, buildNoteOf } from '../messages/bot-cards/build-note';
import { openAppTarget } from '../messages/bot-shared';
import { setUserBlocked } from '../messages/store';
import { firstUnreadId, transcriptRow } from '../messages/unread-anchor';
import { displayName, BOT_NAME, footAskStore, OPEN_ASK_EVENT, openRequestSpec, replyCount, requestChangesStore, requestStream } from '../dev-board/topic/request-model';
import { changeLine, changeReplyCount, changeStream, keptOnRequest, requestVotePosts } from '../dev-board/topic/change-model';
import { toast } from '../message-actions/clipboard';
import { useMessageControls, type MessageControls } from '../message-actions/controls';
import { MessageEditBox } from '../message-actions/edit-box';
import { MessageReactions } from '../message-actions/reactions';
import { messageActions } from '../message-actions/rules';
import { ThreadActivityCard } from '../message-actions/thread-activity';
import { ThreadSummaryChip } from '../message-actions/thread-summary';
import {
  transcriptStore,
  type Attachment,
  type BotOfferView,
  type BotSuggestView,
  type Quote,
  type TranscriptMarker,
  type TranscriptMessage,
  type TranscriptView,
} from './transcript-store';
import { MergedTopicCard } from '../dev-board/workshop/merged-topic-card';
import { FileManyRows, picksOf, type FileManyRow } from '../messages/bot-cards/file-many';
import { ChangePictures } from '../messages/bot-cards/gallery';
import { ThreadComparison } from '../messages/bot-cards/thread-comparison';

function controller(): any {
  return (typeof window !== 'undefined' ? (window as any).GroupChat : null) || null;
}

/**
 * The buttons under Homeroom bot's offer in a thread (File it / Not now,
 * Withdraw it / Keep it, Propose to close / Keep it open), for the one
 * person it was offered to (GroupChat._botOfferView says who). A tap is sent
 * once, for its card (GroupChat.decideBotOffer with the offer's id); the
 * buttons then go for everybody when the room hears it was decided. A
 * refused tap is said under them by BotOfferStatus, which outlives them.
 */
export function BotOfferButtons({ id, offer }: { id: number | null; offer: BotOfferView }) {
  const [busy, setBusy] = useState(false);
  // #6305: a many-project offer's rows, ticked here and sent with the tap.
  const rows = (offer.rows || []) as unknown as FileManyRow[];
  const [ticked, setTicked] = useState<boolean[]>(() => rows.map((r) => r.ticked));
  const [chosen, setChosen] = useState<Record<number, string>>({});
  if (id == null) return null;
  const many = offer.kind === 'file_many' && rows.length > 0;
  const picks = many ? picksOf(rows, ticked, chosen) : [];
  // #6211: an overlap note's three choices include `first` (this one first).
  const decide = async (choice: 'yes' | 'no' | 'first') => {
    if (busy) return;
    setBusy(true);
    try {
      await controller()?.decideBotOffer?.(id, choice, many ? picks : undefined, offer.id);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 flex flex-col gap-2" data-gc-bot-offer="">
      {many ? (
        <FileManyRows
          data={{ state: 'open', title: '', details: '', rows, forMe: true }}
          ticked={ticked}
          chosen={chosen}
          onToggle={(i) => setTicked((was) => was.map((on, j) => (j === i ? !on : on)))}
          onChoose={(i, slug) => {
            setChosen((was) => ({ ...was, [i]: slug }));
            setTicked((was) => was.map((on, j) => (j === i ? true : on)));
          }}
        />
      ) : null}
      <div className="flex flex-wrap gap-2">
        {offer.actions.map((action) => (
          <Button
            key={action.id}
            type="button"
            onClick={() => { void decide(action.id); }}
            disabled={busy || (many && action.id === 'yes' && !picks.length)}
            variant={action.primary ? 'pillAccent' : 'pillNeutral'}
            ink={action.primary ? 'solid' : 'neutral'}
            size="sm"
            className="font-semibold"
          >
            {action.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

/**
 * 1 Dec 2026 (the decision sits at the foot): an overlap note whose question
 * the request's foot is asking (../dev-board/topic/request-ask.tsx FootAsk)
 * keeps its words here, and its buttons give way to one line that opens the
 * choices there. Without the foot, the note keeps its buttons.
 */
export function BotOfferInFoot({ id }: { id: number }) {
  const t = useMessages('chat');
  return (
    <button
      type="button"
      className="mt-2 text-start text-[13px] font-semibold text-violet-700 hover:underline dark:text-violet-300"
      data-gc-bot-offer-foot={id}
      onClick={() => window.dispatchEvent(new CustomEvent(OPEN_ASK_EVENT, { detail: id }))}
    >
      {t('chat:group.botOffer.inFoot')}
    </button>
  );
}

/** The offer's buttons, or the line that points at the foot asking its question. */
function BotOfferChoices({ id, offer }: { id: number | null; offer: BotOfferView }) {
  const carried = useStoreState(footAskStore).messageId;
  if (id != null && carried === id) return <BotOfferInFoot id={id} />;
  return <BotOfferButtons id={id} offer={offer} />;
}

// The line under an offer whose tap was refused, by the server's code
// (homeroom-bot-voice.js decideOffer), and under one whose buttons went
// because what it was about moved on, by why (bot-cards.js retireFor).
// Whole ids, so the inventory can check each exists.
const OFFER_REFUSED: Record<string, string> = {
  already_decided: 'chat:group.botOffer.refused.alreadyDecided',
  not_for_you: 'chat:group.botOffer.refused.notForYou',
  not_this_message: 'chat:group.botOffer.refused.notThisMessage',
  expired: 'chat:group.botOffer.expired',
};
const OFFER_RETIRED: Record<string, string> = {
  close_vote: 'chat:group.botOffer.retired.closeVote',
  closed: 'chat:group.botOffer.retired.closed',
  building: 'chat:group.botOffer.retired.building',
  moved_on: 'chat:group.botOffer.retired.movedOn',
  superseded: 'chat:group.botOffer.retired.superseded',
};

/** Pure: the id of the line an offer's state says under it, or null for none. */
export function offerStatusLine(offer: BotOfferView): string | null {
  const gone = (kind?: string) => (kind === 'close_request' ? 'chat:group.botOffer.goneClose' : 'chat:group.botOffer.gone');
  const retired = (reason?: string) => OFFER_RETIRED[reason || ''] || 'chat:group.botOffer.retired.other';
  if (offer.status === 'retired') return retired(offer.retired);
  if (offer.status === 'expired') return 'chat:group.botOffer.expired';
  if (offer.status === 'gone') return gone(offer.kind);
  const refused = offer.refused;
  if (!refused) return null;
  if (refused.code === 'retired') return retired(refused.reason);
  if (refused.code === 'gone') return gone(offer.kind);
  return OFFER_REFUSED[refused.code] || 'chat:group.botOffer.failed';
}

/**
 * Step 3 (11 Nov 2026): what became of an offer's buttons, under where they
 * were, for the person they were for: a tap refused (already decided, not
 * theirs, under another message), the offer expired, retired because what
 * it was about moved on, or gone. It is drawn from the message's state and
 * the refusal GroupChat keeps for it, so it stays once the buttons go (the
 * side panel beside Homeroom bot's page draws the same transcript).
 */
export function BotOfferStatus({ offer }: { offer: BotOfferView }) {
  const t = useMessages('chat');
  const line = offerStatusLine(offer);
  if (!line) return null;
  const why = offer.status === 'gone' || offer.refused?.code === 'gone' ? 'gone'
    : offer.status === 'retired' || offer.refused?.code === 'retired' ? 'retired'
      : offer.status === 'expired' || offer.refused?.code === 'expired' ? 'expired' : (offer.refused?.code || '');
  // #6988: a close offer that is gone or expired still lets the requester
  // propose the close. Its own buttons are gone, so this line carries one
  // that opens the close-request dialog with the bot's reason in its box.
  const goneOrExpired = offer.status === 'gone' || offer.status === 'expired'
    || offer.refused?.code === 'gone' || offer.refused?.code === 'expired';
  const issueNumber = Number(offer.issueNumber);
  const canPropose = offer.kind === 'close_request' && goneOrExpired
    && Number.isSafeInteger(issueNumber) && issueNumber > 0;
  const statusLine = (
    <p
      className={canPropose
        ? 'text-[12px] text-zinc-500 dark:text-zinc-400'
        : 'mt-1 text-[12px] text-zinc-500 dark:text-zinc-400'}
      role="status"
      data-gc-bot-offer-status={why}
      data-gc-bot-offer-gone={why === 'gone' ? '' : undefined}
      data-gc-bot-offer-error={offer.refused ? '' : undefined}
    >
      {t(line)}
    </p>
  );
  if (!canPropose) return statusLine;
  return (
    <div className="mt-1 flex flex-col gap-2">
      {statusLine}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="pillNeutral"
          ink="neutral"
          size="sm"
          className="font-semibold"
          data-gc-bot-offer-close=""
          onClick={() => {
            // Its own document's entry point, as the page's ⋯ row is.
            (window as unknown as {
              AppView?: { promptCloseIssue?: (n: number, reason?: string) => void };
            }).AppView?.promptCloseIssue?.(issueNumber, offer.why || '');
          }}
        >
          {t('chat:group.botOffer.proposeClose')}
        </Button>
      </div>
    </div>
  );
}

/**
 * 3 Nov 2026: the suggested replies under Homeroom bot's message in a
 * request's or a change's discussion, for the people it names. A tap sends
 * its words as that person's own reply (GroupChat.sendBotSuggestion), and
 * the row waits for the room to retire it.
 */
export function BotSuggestButtons({ id, suggest }: { id: number | null; suggest: BotSuggestView }) {
  const [busy, setBusy] = useState(false);
  if (id == null) return null;
  const send = (label: string) => {
    if (busy) return;
    setBusy(true);
    controller()?.sendBotSuggestion?.(id, label);
  };
  return (
    <div className="mt-2 flex flex-wrap gap-2" data-gc-bot-suggest={suggest.audience || ''}>
      {suggest.actions.map((action) => (
        <Button
          key={action.id}
          type="button"
          onClick={() => send(action.label)}
          disabled={busy}
          variant={action.primary ? 'pillAccent' : 'pillNeutral'}
          ink={action.primary ? 'solid' : 'neutral'}
          size="sm"
          className="font-semibold"
        >
          {action.label}
        </Button>
      ))}
    </div>
  );
}

// `Body`, the sanitized markdown the module produced, lives in
// ./long-body.tsx since it folds a long message behind "Show more" (#6022).

/**
 * The quoted reply above a message (#15).
 *
 * ── Why this is not a widget primitive ────────────────────────────────
 *
 * It was, briefly, and that is what went wrong: the conversion reached for
 * `ThreadReplySummary`, the language's "N replies" control for a thread, so a
 * quoted reply rendered "1 reply alice" — no icon, no snippet, and the wrong
 * sentence. `.gc-quoted` is restored here, class for class.
 *
 * It stays on app.css for now, beside `.gc-reply-preview-inner`, the
 * composer's staged-reply strip. The two open with the same accent border and
 * author line; since #2391 the strip is sized for the composer (the Messages
 * screen's reply draft) while this block keeps its compact in-transcript
 * form. Both convert together when the composer does.
 *
 * ── The attributes are the handler's ──────────────────────────────────
 *
 * No `onClick`. `_attachQuoteHandlers` binds one listener on the messages
 * container, checks `.gc-quoted` BEFORE its "real links and buttons win" rule,
 * and dispatches on `data-quote-source`: a PR opens `data-quote-href` in a new
 * tab, anything else scrolls to `data-quote-ref` and flashes it. Those three
 * attributes and the class are the whole contract.
 */
function QuoteBlock({ quote }: { quote: Quote }) {
  return (
    <div
      className="gc-quoted"
      data-quote-source={quote.source}
      {...(quote.source === 'pr'
        ? { 'data-quote-href': quote.href || '' }
        : { 'data-quote-ref': quote.targetId ?? '' })}
    >
      <span className="gc-quoted-author">{`${quote.icon} ${quote.username}`}</span>
      <span className="gc-quoted-snippet">{quote.excerpt}</span>
    </div>
  );
}

/**
 * The files on a message.
 *
 * Four shapes, exactly as the string renderer this replaces drew them: an
 * image is an inline thumbnail wrapped in a link to full size; a markdown
 * file is a chip whose name opens the spec side panel; an HTML file is a chip
 * with a sandboxed Preview beside its download; anything else is one download
 * chip. It is rendered outside the message body because DOMPurify strips
 * `<img>` out of untrusted markdown and must keep doing so — these elements
 * point only at the app-gated attachment routes the module resolved.
 *
 * ── Two seams stay the module's ───────────────────────────────────────
 *
 * The markdown chip keeps `data-att-md` / `data-att-name` and NO onClick:
 * `_ensureAttachClickHandler` binds one capture-phase listener on the
 * document, and the capture plus `stopPropagation()` is what keeps the same
 * click from also staging a tap-to-quote. Per-row handlers would not have
 * that ordering.
 *
 * And `_quoteFromRow` reads `.dc-msg-attachments .dc-attach-name` (falling
 * back to an `img`'s `alt`) to caption a reply to a file-only message, so
 * those two hooks are a contract, not decoration.
 */
function AttachmentBadge({ badge }: { badge: string | null }) {
  return badge ? <span className="dc-attach-kind">{badge}</span> : null;
}

function AttachmentImage({ att }: { att: Attachment }) {
  const t = useMessages('chat');
  // A staging clone copies chat_messages but not attachment bytes
  // (staging:private), so a thumbnail whose blob is gone degrades to a plain
  // chip rather than a broken-image icon. The module used to rewrite the
  // anchor in place; this is the same anchor, drawn the other way.
  const [broken, setBroken] = useState(false);
  // #3286: a plain tap opens the picture in the app's own viewer, which has
  // a way out; the link is still the file for a new tab on purpose.
  const [viewing, setViewing] = useState(false);
  // Polish board #19: until the picture is in, its box is held at the size a
  // picture is drawn at (app.css `.dc-msg-att-img[data-pending]`). A room's
  // pictures load late and lazily, and each one grew its row from nothing to
  // 120px under the reader: two of them moved Homeroom Maps' #general 236px.
  const [drawn, setDrawn] = useState(false);
  const drawnRef = (img: HTMLImageElement | null) => {
    if (img && !drawn && img.complete && img.naturalWidth > 0) setDrawn(true);
  };
  if (broken) {
    return (
      <a href={att.url} target="_blank" rel="noopener" className="dc-msg-att-chip">
        {`🖼 ${att.name}`}
      </a>
    );
  }
  return (
    <>
      <a
        href={att.url}
        target="_blank"
        rel="noopener"
        title={att.unnamed ? t('chat:group.attachment.openFullSizeUnnamed') : t('chat:group.attachment.openFullSize', { file: att.name })}
        data-image-open=""
        onClick={(event) => openInViewer(event, () => setViewing(true))}
      >
        <img
          ref={drawnRef}
          className="dc-msg-att-img"
          src={att.url}
          alt={att.name}
          data-pending={drawn ? undefined : ''}
          loading="lazy"
          onLoad={() => setDrawn(true)}
          onError={() => setBroken(true)}
        />
      </a>
      {viewing ? <ImageViewer src={att.url} alt={att.name} onClose={() => setViewing(false)} /> : null}
    </>
  );
}

function AttachmentChip({ att }: { att: Attachment }) {
  const t = useMessages('chat');
  const size = <span className="dc-attach-size">{att.size}</span>;
  const download = (
    <a
      className="gc-att-action"
      href={att.url}
      download={att.name}
      title={att.unnamed ? t('chat:group.attachment.downloadUnnamed') : t('chat:group.attachment.download', { file: att.name })}
      aria-label={att.unnamed ? t('chat:group.attachment.downloadUnnamed') : t('chat:group.attachment.download', { file: att.name })}
    >
      <span aria-hidden="true">↓</span>
    </a>
  );
  if (att.kind === 'markdown') {
    return (
      <span className="dc-msg-att-chip">
        <AttachmentBadge badge={att.badge} />
        <button
          type="button"
          className="dc-attach-name gc-att-open"
          data-att-md={att.url}
          data-att-name={att.name}
          data-att-unnamed={att.unnamed ? '' : undefined}
          title={att.unnamed ? t('chat:group.attachment.viewUnnamed') : t('chat:group.attachment.view', { file: att.name })}
        >
          {att.name}
        </button>
        {size}
        {download}
      </span>
    );
  }
  if (att.kind === 'html') {
    return (
      <span className="dc-msg-att-chip">
        <AttachmentBadge badge={att.badge} />
        <span className="dc-attach-name">{att.name}</span>
        {size}
        <a
          className="gc-att-action"
          href={`${att.url}/view`}
          target="_blank"
          rel="noopener"
          title={att.unnamed ? t('chat:group.attachment.previewTitleUnnamed') : t('chat:group.attachment.previewTitle', { file: att.name })}
        >
          {t('chat:group.attachment.preview')}
        </a>
        {download}
      </span>
    );
  }
  return (
    <a
      className="dc-msg-att-chip"
      href={att.url}
      download={att.name}
      title={att.unnamed ? t('chat:group.attachment.downloadUnnamed') : t('chat:group.attachment.download', { file: att.name })}
    >
      <AttachmentBadge badge={att.badge} />
      <span className="dc-attach-name">{att.name}</span>
      {size}
    </a>
  );
}

export function Attachments({ items }: { items: Attachment[] }) {
  if (!items.length) return null;
  return (
    <div className="dc-msg-attachments">
      {items.map((att) => (att.kind === 'image'
        ? <AttachmentImage key={att.id} att={att} />
        : <AttachmentChip key={att.id} att={att} />))}
    </div>
  );
}

/**
 * The reactions under a notice or a shared plan in a stream: the one chip
 * every message row draws (../message-actions/reactions.tsx), in the
 * stream's own container (`.gc-reactions`, centred under a notice). A tap
 * goes to the module's `sendReact`, over the chat socket, with the server's
 * aggregate coming back as a `reaction` frame and landing through
 * `patchTranscriptMessage`.
 */
function ChatReactions({ msg, onToggle }: { msg: TranscriptMessage; onToggle: ((emoji: string) => void) | null }) {
  return <MessageReactions className="gc-reactions" reactions={msg.reactions} onToggle={onToggle} />;
}

/**
 * A row's controls in a project's chat: the shared bar, its picker and ⋯
 * menu, and the long-press sheet (../message-actions/controls.tsx), offered
 * by the one rule (../message-actions/rules.ts) for this viewer, this
 * message and this place. Its acts are the module's own — `sendReact`,
 * `toggleBookmark`, `_startEdit`, `replyToMessage`, `deleteMessage`,
 * `markUnread`, `openReplyThread`, `makeBotRequest` on `GroupChat` — over
 * the app's own socket and routes. The module's own long press stands down
 * for these rows (see `_attachQuoteHandlers`), and a click inside the bar is
 * never a tap-to-quote.
 */
function useChatControls(msg: TranscriptMessage, { surface, stream = false, barClassName }: {
  /** `main` is a channel; `thread` a reply thread, or with `stream` a request's or a change's page. */
  surface: 'main' | 'thread';
  stream?: boolean;
  barClassName: string;
}): MessageControls {
  const t = useMessages('chat');
  // The menu's labels (../message-actions/message-menu.ts) are read in the
  // language on screen.
  useMessages('messages');
  const chat = controller();
  const id = msg.id;
  const said = msg.kind === 'message';
  const signedIn = typeof window !== 'undefined' && !!(window as any).App?.user;
  const allowed = messageActions({
    viewer: { signedIn, canWrite: signedIn && !chat?._readOnly?.() },
    author: { mine: !!msg.mine, known: !!msg.senderId },
    place: surface === 'main' ? 'channel' : stream ? 'stream' : 'thread',
    message: {
      live: !msg.deleted && !!id,
      said,
      hasText: !!msg.text,
      threadable: said && !!msg.canThread,
      askable: !!msg.canAskBot,
    },
  });
  const senderId = msg.senderId;
  return useMessageControls({
    allowed,
    reacted: (emoji) => msg.reactions.some((r) => r.emoji === emoji && r.mine),
    acts: {
      react: (emoji) => chat?.sendReact?.(id, emoji),
      reply: () => chat?.replyToMessage?.(id, surface),
      save: { saved: !!msg.bookmarked, toggle: () => chat?.toggleBookmark?.(id) },
      thread: { started: !!msg.thread, open: () => chat?.openReplyThread?.(id) },
      edit: () => { if (id != null) startChatEdit(id, surface); },
      text: msg.text,
      // #4055: its pictures onto the device, whoever posted them.
      pictures: (msg.attachments || []).filter((att) => att.kind === 'image').map((att) => ({ src: att.url, name: att.name })),
      link: id ? chat?.messageAddress?.(id) || null : null,
      markUnread: () => Promise.resolve(chat?.markUnread?.(id)),
      remove: () => Promise.resolve(chat?.deleteMessage?.(id)),
      report: () => { if (id) openReport({ targetType: 'app_message', target: id, label: msg.usernameMissing ? t('chat:group.report.labelUnknown') : t('chat:group.report.label', { username: msg.username }), userId: senderId ?? undefined }); },
      block: senderId ? {
        who: msg.usernameMissing ? { unknown: 'handle' } : { name: `@${msg.username}` },
        run: () => setUserBlocked(senderId, true),
      } : null,
      makeRequest: () => { if (id) void chat?.makeBotRequest?.(id); },
      // The module's errors are for developers; the menu's sentence is the one to show.
      failed: (_error, fallback) => toast(fallback),
    },
    preview: { who: displayName(msg.username), text: msg.text || '' },
    barClassName,
    // `gc-msg-more-action`: what dapp.json's checks find ⋯ by in a channel.
    moreClassName: 'messages-action-more gc-msg-more-action',
  });
}

/**
 * #6519: the newest COMMENT in a stream — a person's message, or (on a
 * request's page, where GitHub's comments are merged in) a GitHub comment.
 * Everything else a stream carries (a shared spec, a vote, a notice, a
 * system line) is something that happened, not something said, so it leaves
 * this alone. Suggested replies hang under the newest one only.
 */
export function newestComment(rows: TranscriptMessage[], withGithub: boolean): TranscriptMessage | null {
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const m = rows[i];
    if (m.kind === 'message' && !m.deleted && !m.voteReasonPost) return m;
    if (withGithub && m.kind === 'github' && !m.githubSpec) return m;
  }
  return null;
}

/**
 * #6519: the stream's newest comment, published to the rows beneath it.
 * RequestRows' row props are pinned by a check that reads its source, so
 * the newest row is handed down here rather than as one more prop on the
 * call; a row under no publisher reads null and is never the newest.
 */
const NewestCommentContext = createContext<TranscriptMessage | null>(null);

/**
 * Consecutive system lines that say the same thing fold into one, with a
 * count: a merge gate that re-runs on every check posts "PR #N reached the
 * vote threshold but has 1 test failing…" each time, and eight copies of
 * one sentence were the longest thing on a topic page. The last copy is
 * the one kept, so a reaction or a save lands on the newest. Vote rows and
 * people's messages never fold.
 */
export function foldRepeats(messages: TranscriptMessage[]): TranscriptMessage[] {
  const out: TranscriptMessage[] = [];
  let run = 0;
  for (const m of messages) {
    const prev = out[out.length - 1];
    const foldable = m.kind === 'system' && !!m.systemText;
    if (foldable && prev && prev.kind === 'system' && prev.systemText === m.systemText) {
      run += 1;
      out[out.length - 1] = { ...m, repeat: run + 1 };
    } else {
      run = 0;
      out.push(m);
    }
  }
  return out;
}

/**
 * #6236: on a request's page, the change a row about a vote belongs to, as
 * the page read it from its thread (requestChangesStore): the row then draws
 * the line with See the vote rather than the card, since the change's own
 * section is below. Null anywhere else.
 */
export interface SeeVote {
  sessionId: number;
  number: number | null;
  title: string | null;
  /** The change is live, so its vote is over: the line offers the change, not the vote (#116). */
  live?: boolean;
}

/**
 * A system or vote row — one line of text, and under a vote row the vote
 * card (./vote-card.tsx). The topic threads' form; the general chat draws
 * its two proposal events as ./proposal-event.tsx's row instead, and nothing
 * else of this kind.
 */
export const SystemRow = memo(function SystemRow({ msg, seeVote = null, surface = 'thread', stream = false }: {
  msg: TranscriptMessage;
  seeVote?: SeeVote | null;
  /** Which transcript the row is in: `main` is a channel, `thread` a reply thread or a page's stream. */
  surface?: 'main' | 'thread';
  /** A request's or a change's own stream. */
  stream?: boolean;
}) {
  const t = useMessages('chat');
  const vote = msg.kind === 'vote' && msg.voteRef ? msg.voteRef : null;
  const controls = useChatControls(msg, { surface, stream, barClassName: 'messages-message-actions gc-row-actions' });
  return (
    <div
      className={`gc-msg-system ${msg.kind === 'vote' ? 'gc-msg-vote' : ''}${msg.voteRowClass ? ` ${msg.voteRowClass}` : ''}${msg.flash ? ' gc-msg-flash' : ''}`}
      data-msg-id={msg.id ?? ''}
      // What `GroupChat.refreshVoteControls` reads back to resolve the row
      // against the vote snapshot, and patch `vote` and the tint onto its
      // model. Only on a row that is about a change.
      {...(vote ? { 'data-vote-session': vote.sessionId, 'data-vote-pr': vote.prNumber } : {})}
      {...controls.longPress}
    >
      <span className="gc-msg-system-text">{msg.systemText}</span>
      {msg.repeat && msg.repeat > 1 ? (
        <span className="gc-msg-system-repeat" title={t('chat:group.row.repeated', { count: msg.repeat })}>{` · ×${msg.repeat}`}</span>
      ) : null}
      {vote ? (seeVote
        ? <VoteLine sessionId={seeVote.sessionId} number={seeVote.number} title={seeVote.title} live={!!seeVote.live} />
        : <VoteCard msg={msg} />) : null}
      {/*
          A notice or a vote line can be saved, reacted to and replied to,
          and its words and link copied: the shared bar and sheet, offered by
          the one rule, which never offers edit, delete, report or block on
          something nobody said.
      */}
      {controls.bar}
      <ChatReactions msg={msg} onToggle={controls.toggleReaction} />
      {controls.sheet}
    </div>
  );
});

/**
 * A shared spec, as a card in the transcript.
 *
 * ── It had stopped rendering ──────────────────────────────────────────
 *
 * This host — `[data-gc-spec-share]` — was emitted empty for group-chat.js to
 * fill, exactly like the vote controls below it. Nothing filled it: the card's
 * only renderer lived in `GroupChat.renderMessageHtml`, which the transcript
 * conversion left with no callers, so a shared spec has been an invisible
 * empty div in the chat ever since. Found by publishing a spec_share row into
 * a running transcript and counting what came out.
 *
 * ── The button owns its own in-flight state ───────────────────────────
 *
 * "View full spec" used to be reached by a click delegate on the messages
 * container, which wrote `disabled` and `textContent` back onto it. Those two
 * writes are exactly what a React-owned row must not receive from outside, so
 * `GroupChat.openSharedSpec` returns a promise and this brackets it. The
 * address bookkeeping, the fetch and every failure wording stay in the module.
 */
export const SpecShareRow = memo(function SpecShareRow({ msg, surface = 'thread' }: { msg: TranscriptMessage; surface?: 'main' | 'thread' }) {
  const t = useMessages('chat');
  const [loading, setLoading] = useState(false);
  const controls = useChatControls(msg, { surface, barClassName: 'messages-message-actions gc-row-actions' });
  const spec = msg.specShare;
  if (!spec) return null;
  return (
    <div
      {...controls.longPress}
      className={msg.flash ? 'gc-spec-card gc-msg-flash' : 'gc-spec-card'}
      data-msg-id={msg.id ?? ''}
      data-spec-title={spec.previewTitle}
      data-session-id={spec.sessionId ?? ''}
      data-shared-by={spec.sharedBy}
      data-shared-by-unknown={spec.sharedByUnknown ? '' : undefined}
    >
      <div className="gc-spec-card-header">
        <span className="gc-spec-card-icon">📋</span>
        <span className="gc-spec-card-title">{spec.title}</span>
        <span className="gc-msg-time" title={msg.timeTitle}>{msg.time}</span>
      </div>
      <div className="gc-spec-card-attribution">
        {/* One sentence per shape, so the name, the version, the date and
            the link keep their order in the language on screen. */}
        <RichMessage
          id={spec.sharedByUnknown
            ? (spec.built
              ? (spec.prNumber ? 'chat:group.specCard.sharedBySomeoneBuiltPr' : 'chat:group.specCard.sharedBySomeoneBuilt')
              : (spec.prNumber ? 'chat:group.specCard.sharedBySomeonePr' : 'chat:group.specCard.sharedBySomeone'))
            : (spec.built
              ? (spec.prNumber ? 'chat:group.specCard.sharedByBuiltPr' : 'chat:group.specCard.sharedByBuilt')
              : (spec.prNumber ? 'chat:group.specCard.sharedByPr' : 'chat:group.specCard.sharedBy'))}
          values={{ name: spec.sharedBy, version: spec.version, built: spec.built, number: spec.prNumber }}
          components={[
            <strong />,
            <a className="gc-spec-pr" href="#" data-pr={spec.prNumber ?? undefined} />,
          ]}
        />
      </div>
      {spec.snippetHtml ? <SpecSnippet html={spec.snippetHtml} /> : null}
      {spec.snippetText ? (
        <div className="gc-spec-card-snippet">{spec.snippetText}</div>
      ) : null}
      <div className="gc-spec-card-actions">
        <button
          className="gc-spec-card-view"
          data-session-id={spec.sessionId ?? ''}
          data-version={spec.version}
          disabled={loading}
          onClick={async (e) => {
            e.preventDefault();
            setLoading(true);
            try {
              await controller()?.openSharedSpec?.(spec.sessionId, spec.version, spec.previewTitle);
            } finally {
              setLoading(false);
            }
          }}
        >
          {loading ? t('chat:group.specCard.loading') : t('chat:group.specCard.view')}
        </button>
      </div>
      <ChatReactions msg={msg} onToggle={controls.toggleReaction} />
      {controls.bar}
      {controls.sheet}
    </div>
  );
});

/** Memoised on the string, for the reason `Body` gives. */
function SpecSnippet({ html }: { html: string }) {
  const wrapper = useMemo(() => ({ __html: html }), [html]);
  return <div className="gc-spec-card-snippet" dangerouslySetInnerHTML={wrapper} />;
}

/**
 * A person's message in a project's chat — Messages' own row
 * (../messages/message-row-view.tsx MessageRowView), on every surface: a topic's
 * channel and the general chat, a reply thread, and a request's or a
 * change's stream. Where it is drawn decides its shape, as it does in
 * Messages: a channel and a reply thread are rooms, so a message there is
 * the flat named row, the viewer's own on the right in a channel (#7163);
 * a request's or a change's stream (`stream`) is a conversation about one
 * thing, so a person's words sit in a bubble on their side, yours on the
 * right without your face, as a group conversation draws them. Homeroom
 * bot's rows stay flat everywhere: its cards and laid-out answers would
 * not fit a bubble.
 *
 * `grouped` is a continuation of the same person's previous message
 * (`groupsWithPrevious`): no face and no name line, the time in the gutter.
 * The row keeps the chat's own hooks beside Messages' classes: `gc-msg`,
 * which the module's long press, editor and quote handlers find it by;
 * `gc-msg-self` on the viewer's own and `gc-msg-end` on the right-hand
 * rows; `data-msg-id` and the rest of the data-* the module reads back.
 *
 * memo()'d, as Messages' row is (#3104): an appended message, a reaction or
 * an edit changes one row's object and leaves every other row's alone
 * (./mount.ts keeps them), so only that row renders. Everything the row
 * draws must therefore arrive as a prop (or, for a whole stream's answer
 * like `NewestCommentContext`'s, as a context it reads, which reaches a
 * memo()'d row too), never from module state. `threadOpen` is one: it was
 * read from the controller here, and a memo()'d row would have kept the
 * answer from its last render.
 */
export const MessageRow = memo(function MessageRow({ msg, grouped = false, surface = 'main', stream = false, threadOpen = false, tag = null, seeVote = null, latest = false }: {
  msg: TranscriptMessage;
  grouped?: boolean;
  /** #2387: `thread` inside a reply thread or a page's stream, where the row offers no thread of its own. */
  surface?: 'main' | 'thread';
  /** A request's or a change's own stream: a person's words in a bubble on their side. */
  stream?: boolean;
  /** #2387: this row's reply thread is the one open beside the channel, which lights its chip. */
  threadOpen?: boolean;
  /** 1 Nov 2026: on a request's page, the change a reply was written on ("on Change #6063"), after its time. */
  tag?: string | null;
  /** #6236: on a request's page, the change this post's vote is about, whose section is below: the line with See the vote, not the card. */
  seeVote?: SeeVote | null;
  /** #6519: this row is the newest comment in its stream, so the bot's suggested replies are still worth showing. */
  latest?: boolean;
}) {
  const t = useMessages('chat');
  const chat = controller();
  const bot = displayName(msg.username) === BOT_NAME;
  // #7163: your own message in a channel sits on the right, the chat's "me"
  // side; a reply thread keeps the left-hand row, and a stream's bubbles
  // have their own side.
  const right = !!msg.mine && surface === 'main';
  const sided = stream && !bot;
  const placement = barPlacement({ sided, mine: !!msg.mine, grouped });
  // #4055: in the app, whether its build can save a picture is known only
  // once asked; asking re-renders the row so the menu's Download line can
  // appear. Nothing is asked for a row without a picture.
  useCanSaveImage((msg.attachments || []).find((att) => att.kind === 'image')?.url || '');
  const controls = useChatControls(msg, {
    surface,
    stream,
    barClassName: `messages-message-actions ${placement === 'bubble' ? 'msgx-bar-on-bubble' : ''}`,
  });
  // Your own message, being edited in place on this list (./edit-store.ts).
  const editing = useSyncExternalStore(chatEditStore.subscribe, () => {
    const now = chatEditStore.get();
    return now.id != null && msg.id != null && String(now.id) === String(msg.id) && now.surface === surface;
  }, () => false);
  const editNotice = useSyncExternalStore(chatEditStore.subscribe, () => (editing ? chatEditStore.get().notice : null), () => null);
  const edited = msg.editedTitle && !msg.deleted ? (
    <span className="gc-msg-edited" title={msg.editedTitle}>{t('chat:group.row.edited')}</span>
  ) : null;
  const body = msg.deleted ? <p className="gc-msg-deleted-text">{t('chat:group.row.deleted')}</p> : (
    <>
      {msg.quote ? <QuoteBlock quote={msg.quote} /> : null}
      {/* Task 2020 follow-up: Homeroom bot's reply laid out, in place of its words (./long-body.tsx). */}
      {editing && msg.id != null ? (
        <MessageEditBox
          look="chat"
          initial={msg.text || ''}
          notice={editNotice}
          maxHeight={140}
          onSave={(content) => saveChatEdit(msg.id as number, content)}
          onCancel={() => stopChatEdit(msg.id)}
        />
      ) : <Body html={msg.bodyHtml} rich={msg.botHtml} />}
      {/*
          #6268: a message posted for somebody by their own coding agent
          that Homeroom bot will not answer says so under it, quietly, so
          nobody waits for a reply that is not coming.
      */}
      {msg.botSkipped ? (
        <p className="gc-msg-bot-skip mt-1 text-[12px] text-zinc-500 dark:text-zinc-400" data-bot-skip="">
          {t('chat:group.row.botSkipped')}
        </p>
      ) : null}
    </>
  );
  const extras = msg.deleted ? null : (
    <>
      <Attachments items={msg.attachments} />
      {/*
          #3660: a link in the words to one of Homeroom's own pages —
          a request, a proposal, a community's hub or discussion — as
          the card it names, the same card a DM draws for it, resolved
          for whoever is reading (../messages/link-cards.tsx).
      */}
      {msg.text ? <LinkEmbeds text={msg.text} outside /> : null}
      {/*
          #3288: a message that carries a proposal (the Homeroom bot's
          "built this" post, now an ordinary message from its user) hangs
          the same vote card a vote row does (#6236, ./vote-card.tsx): on
          a request's page the line that names the change and offers See
          the vote, elsewhere the small card with Preview and Vote.
      */}
      {msg.voteRef ? (seeVote
        ? <VoteLine sessionId={seeVote.sessionId} number={seeVote.number} title={seeVote.title} live={!!seeVote.live} />
        : <VoteCard msg={msg} />) : null}
      {/* #6533: what a change looks like under Homeroom bot's reply. */}
      {msg.botGallery ? <ChangePictures card={msg.botGallery} /> : null}
      {/* 20 Nov 2026: the comparison the bot laid out, drawn under its reply. */}
      {msg.botComparison ? <ThreadComparison comparison={msg.botComparison} /> : null}
      {/* #4238: Homeroom bot's first-version line opens the app. */}
      {msg.openApp ? (
        <Button
          type="button"
          data-gc-open-app=""
          onClick={() => openAppTarget(msg.openApp?.target)}
          variant="pillAccent"
          size="sm"
          className="mt-2 font-semibold"
        >
          {msg.openApp.label}
        </Button>
      ) : null}
      {/* Homeroom bot's offer in a thread: its buttons, for the person it was offered to. */}
      {msg.botOffer && msg.botOffer.forMe && msg.botOffer.status === 'open' && msg.botOffer.actions.length ? (
        <BotOfferChoices id={msg.id} offer={msg.botOffer} />
      ) : null}
      {/* Step 3: what became of them (a refused tap, expired, retired, gone), outliving them. */}
      {msg.botOffer && msg.botOffer.forMe ? <BotOfferStatus offer={msg.botOffer} /> : null}
      {/* #6684: a note sent into a build from this request: the same card
          the bot's chat shows, with no buttons of its own (a redo's are
          the offer's, above). */}
      {msg.botBuildNote ? <BuildNoteView data={buildNoteOf(msg.botBuildNote)} /> : null}
      {/* 3 Nov 2026: suggested replies under Homeroom bot's message in a
          thread — only while it is the newest comment (#6519). */}
      <BotSuggestGate msg={msg} latest={latest} />
      <MessageReactions className="messages-reactions" reactions={msg.reactions} onToggle={controls.toggleReaction} />
      {/* B9: the card under your own message that asked Homeroom bot, yours alone. */}
      {msg.mine && msg.botCard ? (
        <BotRequestCardView
          card={msg.botCard}
          actions={{
            onProgress: () => chat?.openBotChat?.(msg.botCard?.issueNumber || null),
            onRequest: (n) => chat?.openBotRequest?.(n),
            onFile: () => chat?.makeBotRequest?.(msg.id),
            onDismiss: () => chat?.dismissBotRequest?.(msg.id),
            onOpenChat: () => chat?.openBotChat?.(),
            onTry: (sessionId) => chat?.tryBotChange?.(sessionId),
            onChange: (sessionId) => chat?.openBotChange?.(sessionId),
          }}
        />
      ) : null}
      {msg.thread && surface === 'main' && msg.id ? (
        <ThreadSummaryChip
          replyCount={msg.thread.replyCount}
          lastReplyAt={msg.thread.lastReplyAt}
          active={threadOpen}
          avatars={msg.thread.participants.slice(0, 3).map((name) => (
            <UserAvatar key={name} user={{ id: 0, username: name }} size="sm" shape="square" />
          ))}
          lastReply={msg.thread.lastReply ? {
            face: <span className="msgx-thread-face"><UserAvatar user={{ id: 0, username: msg.thread.lastReply.name }} size="sm" shape="square" /></span>,
            name: msg.thread.lastReply.name,
            ...(msg.thread.lastReply.unnamed ? { unnamed: 'someone' as const } : {}),
            text: msg.thread.lastReply.text,
          } : null}
          onOpen={() => chat?.openReplyThread?.(msg.id)}
        />
      ) : null}
    </>
  );
  return (
    <MessageRowView
      className={`gc-msg${msg.mine ? ' gc-msg-self' : ''}${right ? ' gc-msg-end' : ''}${msg.flash ? ' gc-msg-flash' : ''}${msg.deleted ? ' gc-msg-deleted' : ''}`}
      attrs={{
        'data-msg-id': msg.id ?? '',
        // #6441: a dotted message on screen has been seen. The transcript's
        // observer (TranscriptRows) reads these rows back by this attribute
        // and clears the dot without waiting for a click.
        'data-gc-unread': msg.unread ? '' : undefined,
        'data-username': msg.username,
        'data-username-missing': msg.usernameMissing ? '' : undefined,
        // #2236: only when set, so an ordinary row's attribute set is exactly
        // what it was.
        'data-posted-via': msg.postedVia || undefined,
        // #6236: what `GroupChat.refreshVoteControls` reads back to resolve a
        // post about a change against the vote snapshot and patch its `vote`.
        'data-vote-session': msg.voteRef ? msg.voteRef.sessionId ?? '' : undefined,
        'data-vote-pr': msg.voteRef ? msg.voteRef.prNumber ?? '' : undefined,
      }}
      sided={sided}
      mine={!!msg.mine}
      end={right}
      grouped={grouped}
      state={{ saved: !!msg.bookmarked, deleted: !!msg.deleted }}
      // F18 (#5683): Homeroom bot wears its own name and logo, as Messages
      // draws it, rather than reading as a person called "homeroom_bot".
      avatar={<UserAvatar user={{ id: msg.senderId || 0, username: msg.username, bot }} size="md" shape="square" />}
      author={displayName(msg.username)}
      lead={msg.unread ? <span className="gc-unread-dot" aria-label={t('chat:group.row.unreadMention')} /> : null}
      bot={bot}
      badge={<PostedViaChip via={msg.postedVia} className="ms-1.5" />}
      at={msg.at || ''}
      time={msg.time}
      timeTitle={msg.timeTitle}
      timeClassName="gc-msg-time"
      meta={(
        <>
          {tag ? <span
            className="gc-msg-on-change"
            data-msg-on-change={msg.changeOf ? (msg.changeOf.sessionId ?? '') : undefined}
            data-msg-on-request={msg.requestOf ? (msg.requestOf.number ?? '') : undefined}
          >{tag}</span> : null}
          {edited}
        </>
      )}
      gutter={timeOfDay(msg.at || '') || msg.time}
      continuedMeta={edited}
      body={body}
      rich={sided && !!msg.botHtml}
      extras={extras}
      bar={controls.bar}
      barInHead={placement === 'head'}
      sheet={controls.sheet}
      longPress={controls.longPress}
    />
  );
});

/**
 * #6519: Homeroom bot's suggested replies, drawn under its message only
 * while that message is the newest comment in its stream. A stream that can
 * hand the answer down as a prop does (`latest`); a request's rows are pinned
 * by a check that reads their call, so that stream publishes its newest
 * through the context above instead, and a row under no publisher is never
 * the newest.
 */
const BotSuggestGate = memo(function BotSuggestGate({ msg, latest }: { msg: TranscriptMessage; latest?: boolean }) {
  const publishedNewest = useContext(NewestCommentContext);
  const newest = latest || (publishedNewest != null && publishedNewest === msg);
  return newest && msg.botSuggest && msg.botSuggest.forMe && msg.botSuggest.status === 'open' && msg.botSuggest.actions.length
    ? <BotSuggestButtons id={msg.id} suggest={msg.botSuggest} />
    : null;
});

/**
 * `source` names which transcript this host shows — `main` for the general
 * chat, `thread` for the topic sub-view. One component for both: they are the
 * same rows in different containers, and the differences (a "Load earlier"
 * control, an empty/loading line) are data.
 */
export function Transcript({ source = 'main' }: { source?: string }) {
  const state = useStoreState(transcriptStore);
  const view = state.byKey[source];

  /**
   * Resolve the rows about a change against the vote snapshot once they are
   * on screen (#6236: their `vote` and tint, patched onto the model by
   * `GroupChat.refreshVoteControls`, which reads the rows' data-vote-*).
   *
   * `AppView.loadVotePanel` calls `refreshVoteControls` whenever the vote
   * state moves, which covers a vote being cast — but not a vote row arriving
   * on a transcript that has already rendered, and not the first paint of a
   * chat whose panel finished loading before it. The string renderer had no
   * such gap: it filled the wrapper inline as it built the row.
   *
   * Keyed on WHICH vote rows are present, not on every render: the rows
   * themselves repaint on every reaction. `refreshVoteControls` patches
   * each row's facts and tint back, and `patchTranscriptMessage` drops a
   * patch that says nothing new — which is what keeps this from looping.
   */
  const voteRows = (view ? view.messages : [])
    // #5458: a message row can be about a change too — an ordinary message
    // whose metadata names the proposal (the Homeroom bot's "built this"
    // post). Keying on vote rows alone left that card blank whenever the
    // vote snapshot had already landed before the transcript rendered:
    // refreshVoteControls had run against no row, and nothing called it
    // again, so returning to a chat whose card you had voted on drew
    // nothing of the vote at all.
    .filter((m) => m.kind === 'vote' || m.voteRef)
    .map((m) => m.id)
    .join(',');
  useEffect(() => {
    if (voteRows) controller()?.refreshVoteControls?.();
  }, [voteRows]);

  if (!state.ready || !view) return null;
  // #4453: a request's page draws its own stream.
  if (source !== 'main' && view.lead.language === 'request') return <RequestRows view={view} />;
  // #4455: so does a change's page.
  if (source !== 'main' && view.lead.language === 'change') return <ChangeRows view={view} />;
  return <TranscriptRows view={view} source={source} />;
}

/**
 * One row, by kind. `fallbackKey` is for a row the server has not stamped
 * with an id yet. In the general chat (`main`) a person's message is a
 * bubble, on the right when it is the viewer's own, and a row that carries a
 * proposal event is that event's message row; the thread draws every row
 * flat, and the line itself where the general chat draws an event.
 */
/**
 * The thread-head copy of a message (`thread: null`), one per message
 * OBJECT: a copy built during render is a new object every time, and the
 * memo()'d row it is handed would render every time with it.
 */
const threadHeads = new WeakMap<TranscriptMessage, TranscriptMessage>();
function threadHead(msg: TranscriptMessage): TranscriptMessage {
  let head = threadHeads.get(msg);
  if (!head) {
    head = { ...msg, thread: null };
    threadHeads.set(msg, head);
  }
  return head;
}

function renderRow(msg: TranscriptMessage, fallbackKey: string, main = false, chat = false, previous: TranscriptMessage | null = null, newest: TranscriptMessage | null = null) {
  const key = msg.id != null ? `m${msg.id}` : fallbackKey;
  // #6519: the bot's suggested replies stay under the newest comment only.
  const latest = msg === newest;
  // #2387: the message a reply thread hangs off, drawn at the thread's head —
  // a row of its own (never grouped with the first reply), with its thread
  // chip left off since the thread is what is open.
  if (msg.threadRoot) return <MessageRow key={key} msg={threadHead(msg)} surface="thread" latest={latest} />;
  if (msg.kind === 'spec_share') return <SpecShareRow key={key} msg={msg} surface={main ? 'main' : 'thread'} />;
  // `chat` is a change page's own Discussion, drawn in the general chat's
  // language: every notice as a message (its rows arrive with an event from
  // `GroupChat._threadEvent`). A person's message is the same named row on
  // every surface, grouped under the previous one when it continues it.
  if (msg.kind === 'message') {
    const grouped = !!previous && previous.kind === 'message' && !previous.event && !msg.event
      && !previous.threadRoot && !msg.deleted && !previous.deleted
      && !!msg.at && !!previous.at
      && groupsWithPrevious(
        { author: previous.username, at: previous.at },
        { author: msg.username, at: msg.at, reply: !!msg.quote },
      );
    // Whether this row's reply thread is the open one: read here, on every
    // render of the rows, and handed down, because the row itself is memo()'d.
    const threadOpen = main && !!msg.thread && msg.id != null && !!controller()?.isReplyThreadOpen?.(msg.id);
    return <MessageRow key={key} msg={msg} grouped={grouped} surface={main ? 'main' : 'thread'} threadOpen={threadOpen} latest={latest} />;
  }
  if ((main || chat) && msg.event) return <EventRow key={key} msg={msg} />;
  return <SystemRow key={key} msg={msg} surface={main ? 'main' : 'thread'} />;
}

/**
 * #4453: a comment on the request's GitHub issue, in a request's stream. The
 * same named row a Homeroom reply is (so the two read as one conversation),
 * with "· on GitHub" after the time. It is GitHub's to edit and react to, so
 * it carries none of the row's controls.
 */
const GitHubRow = memo(function GitHubRow({ msg }: { msg: TranscriptMessage }) {
  const t = useMessages('project');
  const name = displayName(msg.username);
  return (
    <MessageRowView
      className="gc-msg gc-msg-github"
      attrs={{
        'data-github-comment': msg.key || '',
        'data-username': msg.username,
        'data-username-missing': msg.usernameMissing ? '' : undefined,
      }}
      sided
      mine={false}
      end={false}
      grouped={false}
      avatar={<UserAvatar user={{ id: 0, username: name }} size="md" shape="square" />}
      author={name}
      at={msg.at || ''}
      time={msg.time}
      timeTitle={msg.timeTitle}
      gutter={msg.time}
      stamp={msg.time ? (
        <RichMessage
          id="project:topic.request.stream.timeOnGitHub"
          values={{ time: msg.time }}
          // A <time>, so the sentence reads as every row's time does (app.css
          // `.messages-message-head time` and the `~ span` after it).
          components={[<time className="gc-msg-time" dateTime={msg.at || undefined} title={msg.timeTitle} />, <span className="gc-msg-via" />]}
        />
      ) : <span className="gc-msg-via">{t('project:topic.request.stream.onGitHub')}</span>}
      body={<Body html={msg.bodyHtml} />}
    />
  );
});

/** Whether a shared plan is Homeroom bot's, which a request's page words in its own sentence. */
function isBotPlan(spec: { sharedBy: string; sharedByUnknown?: boolean; botNote?: string | null }): boolean {
  return !!spec.botNote || (!spec.sharedByUnknown && /^homeroom_bot$/i.test(spec.sharedBy));
}

/**
 * #4453: something that happened on a request — a claim, a spec posted, a
 * notice — as one quiet line with a glyph, where the stream reached it.
 * `.gc-msg-system` keeps the module's row hooks (tap-to-quote's row
 * selector, the repeat fold's count).
 */
const RequestEvent = memo(function RequestEvent({ msg, onRead }: { msg: TranscriptMessage; onRead?: () => void }) {
  const spec = msg.kind === 'spec_share' ? msg.specShare : null;
  const gh = msg.kind === 'github' ? msg.githubSpec : null;
  const claim = /^(\S+) claimed this (?:issue|request)$/.exec((msg.systemText || '').trim());
  const t = useMessages('project');
  const tChat = useMessages('chat');
  let glyph = '•';
  let text: ReactNode = msg.systemText;
  // Each line is one whole message, with <0> around who did it.
  if (spec && isBotPlan(spec)) {
    // Homeroom bot's plan says where it stands, in its own sentence:
    // "Plan v1: Dark mode. I'm building it now." (homeroom-bot-live.js specCard).
    glyph = '📋';
    const values = { version: spec.version, title: spec.title };
    text = spec.botNote === 'building' ? t('project:topic.request.stream.botPlanBuilding', values)
      : spec.botNote === 'replaced' ? t('project:topic.request.stream.botPlanReplaced', values)
      : spec.botNote === 'stopped' ? t('project:topic.request.stream.botPlanStopped', values)
      : spec.botNote === 'waiting' && spec.waitingChoices
        ? (spec.waitingFor
          ? t('project:topic.request.stream.botPlanChoices', { ...values, requester: spec.waitingFor, count: spec.waitingChoices })
          : t('project:topic.request.stream.botPlanChoicesUnnamed', { ...values, count: spec.waitingChoices }))
      : spec.botNote === 'waiting'
        ? (spec.waitingFor
          ? t('project:topic.request.stream.botPlanWaiting', { ...values, requester: spec.waitingFor })
          : t('project:topic.request.stream.botPlanWaitingUnnamed', values))
        : t('project:topic.request.stream.botPlan', values);
  } else if (spec) {
    glyph = '📋';
    text = spec.sharedByUnknown
      ? <RichMessage id="project:topic.request.stream.postedSpecVersionUnnamed" values={{ version: spec.version }} components={[<b />]} />
      : <RichMessage id="project:topic.request.stream.postedSpecVersion" values={{ author: spec.sharedBy, version: spec.version }} components={[<b />]} />;
  } else if (gh) {
    glyph = '📋';
    text = msg.planMirror
      ? <RichMessage id="project:topic.request.stream.postedSpecVersion" values={{ author: msg.planMirror.author, version: msg.planMirror.version }} components={[<b />]} />
      : msg.usernameMissing
        ? <RichMessage id="project:topic.request.stream.postedSpecSystem" components={[<b />]} />
        : <RichMessage id="project:topic.request.stream.postedSpec" values={{ author: displayName(msg.username) }} components={[<b />]} />;
  } else if (claim) {
    glyph = '✋';
    text = <RichMessage id="project:topic.request.stream.claimed" values={{ member: claim[1] }} components={[<b />]} />;
  }
  return (
    <div className="gc-msg-system dev-request-event" data-msg-id={msg.id ?? ''} data-request-event={spec || gh ? 'spec' : claim ? 'claim' : 'notice'}>
      <span className="dev-request-event-glyph" aria-hidden="true">{glyph}</span>
      <span className="dev-request-event-text">
        {text}
        {msg.repeat && msg.repeat > 1 ? (
          <span className="gc-msg-system-repeat" title={tChat('chat:group.row.repeated', { count: msg.repeat })}>{` · ×${msg.repeat}`}</span>
        ) : null}
        {onRead ? <>{' · '}<button type="button" className="dev-request-event-link" onClick={onRead}>{t('project:topic.request.stream.read')}</button></> : null}
        {/* Its own muted line under the sentence, with nothing before it (#116). */}
        {msg.time ? <span className="dev-request-event-time" title={msg.timeTitle}>{msg.time}</span> : null}
      </span>
    </div>
  );
});

/**
 * #4453: a request's stream. Under the request (the topic head, drawn above
 * this host) comes "N replies", then every reply in the order it was
 * written, wherever it was written: the thread's messages and the issue's
 * GitHub comments are merged by time in `GroupChat.renderThread`. A person's
 * message is the named row; a claim, a spec posted or a notice is a line.
 * Homeroom bot's GitHub copy of a spec that was posted here is the same
 * posting twice, so it is left out (../dev-board/topic/request-model.ts).
 */
export function RequestRows({ view }: { view: TranscriptView }) {
  const t = useMessages('project');
  // 1 Nov 2026 (one page per thread): the thread's one discussion. Its
  // changes' rows are in it (`changeOf`), each tagged with its change, and
  // of what happened to a change only what keptOnRequest keeps.
  const changes = useStoreState(requestChangesStore);
  // #7216: a vote's reason is that person's ordinary post, with the change's
  // vote line above it as its note (change-model.ts requestVotePosts), rather
  // than words swallowed into the vote line or a plain unlabelled message.
  const stream = useMemo(
    () => requestStream(requestVotePosts(foldRepeats(view.messages)).filter((m) => !(m.changeOf || m.closeOf) || keptOnRequest(m))),
    [view.messages],
  );
  // #6519: the newest comment, with its GitHub comments, under which the
  // bot's suggested replies are still shown.
  const newest = newestComment(stream.rows, true);
  const specs = stream.specs;
  const count = replyCount(stream.rows);
  const loaded = !!view.lead.request?.loaded;
  const more = view.lead.request?.githubMore;
  // #3908: a screenshot in a GitHub comment opens in the app's viewer over
  // the page, as one in the request's own words does (request-head.tsx).
  const images = useInlineImageViewer();
  const drawn: ReactNode[] = [];
  let previous: TranscriptMessage | null = null;
  const tagOf = (msg: TranscriptMessage): string | null => {
    // #6421: a message written on another request of a merged thread says so.
    if (msg.requestOf && Number(msg.requestOf.number)) {
      return t('project:topic.request.stream.onRequest', { number: msg.requestOf.number });
    }
    if (msg.closeOf) return t('project:topic.request.stream.onClose');
    const id = msg.changeOf ? Number(msg.changeOf.sessionId) : 0;
    if (!id) return null;
    const n = changes.numbers[id];
    return n
      ? t(projectChangesOnGithub() ? 'project:topic.request.stream.onChangePr' : 'project:topic.request.stream.onChange', { number: n })
      : t('project:topic.request.stream.onChangeUnnumbered');
  };
  // #6236: a row about a vote on one of THIS request's changes draws the
  // line with See the vote (the change's section is below); one about any
  // other change draws the card. One object per change, so the memo()'d
  // rows keep their props between renders.
  const seeVotes = useMemo(() => {
    const out = new Map<number, SeeVote>();
    for (const key of Object.keys(changes.numbers)) {
      const id = Number(key);
      out.set(id, { sessionId: id, number: changes.numbers[id] ?? null, title: changes.titles?.[id] ?? null, live: !!changes.live?.[id] });
    }
    return out;
  }, [changes]);
  const seeVoteOf = (msg: TranscriptMessage): SeeVote | null => {
    if (!msg.voteRef) return null;
    const id = Number(msg.voteRef.sessionId) || Number(msg.changeOf?.sessionId) || 0;
    return (id && seeVotes.get(id)) || null;
  };
  stream.rows.forEach((msg, i) => {
    const key = msg.id != null ? `m${msg.id}` : (msg.key ? `g${msg.key}` : `i${i}`);
    if ((msg.changeOf || msg.closeOf) && msg.kind !== 'message') {
      drawn.push(<ChangeEvent key={key} msg={msg} changeId={msg.changeOf?.sessionId ?? null} tag={tagOf(msg)} />);
    } else if (msg.kind === 'message') {
      // A reply on a change is not run into one on the request: its tag is
      // on its own head.
      const grouped = !!previous && previous.kind === 'message' && !msg.deleted && !previous.deleted
        && !!msg.at && !!previous.at
        && (previous.changeOf?.sessionId ?? null) === (msg.changeOf?.sessionId ?? null)
        && groupsWithPrevious(
          { author: previous.username, at: previous.at },
          { author: msg.username, at: msg.at, reply: !!msg.quote },
        );
      // #7221: the vote's note right above names the change (ChangeEvent),
      // so its reason post shows only its time.
      const afterVoteNote = !!previous && previous.voteNote === true;
      drawn.push(<MessageRow key={key} msg={msg} grouped={grouped} surface="thread" stream tag={afterVoteNote ? null : tagOf(msg)} seeVote={seeVoteOf(msg)} />);
    } else if (msg.kind === 'github' && !msg.githubSpec) {
      drawn.push(<GitHubRow key={key} msg={msg} />);
    } else if (msg.kind === 'vote') {
      drawn.push(<SystemRow key={key} msg={msg} seeVote={seeVoteOf(msg)} stream />);
    } else {
      const card = msg.kind === 'spec_share' && msg.specShare
        ? specs.find((c) => c.read.kind === 'shared' && c.read.sessionId === Number(msg.specShare?.sessionId))
        : msg.kind === 'github' ? specs.find((c) => c.key === `g${msg.key}`) : null;
      // A spec's line opens the version it posted, which may be older than
      // the card's.
      const read = msg.kind === 'spec_share' && msg.specShare && msg.specShare.sessionId
        ? () => controller()?.openSharedSpec?.(msg.specShare?.sessionId, msg.specShare?.version, msg.specShare?.previewTitle)
        : card ? () => openRequestSpec(card) : undefined;
      drawn.push(<RequestEvent key={key} msg={msg} onRead={read} />);
    }
    previous = msg;
  });
  return (
    <NewestCommentContext.Provider value={newest}>
      <div className="messages-reply-count" data-request-replies={count}>
        <span>{count ? t('project:topic.request.stream.replies', { count }) : loaded ? t('project:topic.request.stream.noReplies') : t('project:topic.request.stream.loading')}</span>
      </div>
      {view.lead.earlier ? (
        <div className="text-center py-1">
          <button type="button" id="gc-thread-earlier" className="messages-load-older" onClick={() => controller()?.loadThreadHistoryForOpen?.()}>
            {t('project:topic.request.stream.loadEarlier')}
          </button>
        </div>
      ) : null}
      {more ? (
        <div className="dev-request-event dev-request-gh-more">
          <span className="dev-request-event-glyph" aria-hidden="true">•</span>
          <span className="dev-request-event-text">
            {more.url ? (
              <RichMessage
                id="project:topic.request.stream.earlierOnGitHub"
                components={[<a href={more.url} target="_blank" rel="noopener" className="dev-request-event-link" />]}
              />
            ) : t('project:topic.request.stream.earlierNotShown')}
          </span>
        </div>
      ) : null}
      {view.lead.error ? (
        <div role="alert" className="gc-history-error flex items-center gap-2 px-4 py-2 text-xs text-zinc-500 dark:text-zinc-400">
          <span>{view.lead.error}</span>
          <Button type="button" variant="neutral" size="xsText" ink="neutral" onClick={() => controller()?.loadThreadHistoryForOpen?.()}>
            {t('core:common.tryAgain')}
          </Button>
        </div>
      ) : null}
      {images.viewer}
      <div className="dev-request-stream" {...images.scope}>{drawn}</div>
    </NewestCommentContext.Provider>
  );
}

/**
 * #4455: something that happened to a change, as one quiet line in its
 * page's stream (../dev-board/topic/change-model.ts `changeLine` words it):
 * the request page's own line (`.dev-request-event`), so the two pages read
 * alike. `.gc-msg-system` keeps the module's row hooks.
 */
const ChangeEvent = memo(function ChangeEvent({ msg, changeId = null, tag = null }: {
  msg: TranscriptMessage;
  /** 1 Nov 2026: on a request's page, the change the line happened to, and its tag ("on Change #6063"). */
  changeId?: number | null;
  tag?: string | null;
}) {
  const t = useMessages('project');
  const tChat = useMessages('chat');
  const line = changeLine(msg);
  if (!line) return null;
  const sessionId = Number(changeId || msg.event?.sessionId || msg.voteRef?.sessionId || controller()?.activeThread?.ref || 0);
  // #7221: a vote's line now names the change in its own sentence, joined to
  // what happened ("evan voted no · on Change #6063"), so the reason post
  // under it carries only its time (#7216). Other rows keep the tag on their
  // time line.
  const shownTag = msg.voteNote ? null : tag;
  return (
    <div
      className={`gc-msg-system dev-request-event${msg.voteNote ? ' dev-request-vote-note' : ''}`}
      data-msg-id={msg.id ?? ''}
      data-change-event={line.kind}
      data-change-event-on={changeId || undefined}
    >
      <span className="dev-request-event-glyph" aria-hidden="true">{line.glyph}</span>
      <span className="dev-request-event-text">
        {/* A line the page words is one whole message: <0> is who did it,
            <1> a vote's reason. */}
        {line.id
          ? <RichMessage id={line.id} values={line.values} components={[<b />, <span className="dev-change-event-reason" />]} />
          : line.text}
        {/* #7221: a vote's note names the change in its own sentence, so the
            vote and its change read as one line. */}
        {msg.voteNote && tag ? <span className="dev-request-vote-note-on" data-change-event-tag="">{` · ${tag}`}</span> : null}
        {msg.repeat && msg.repeat > 1 ? (
          <span className="gc-msg-system-repeat" title={tChat('chat:group.row.repeated', { count: msg.repeat })}>{` · ×${msg.repeat}`}</span>
        ) : null}
        {line.tryIt && sessionId ? (
          <>{' · '}<button type="button" className="dev-request-event-link" onClick={() => (window as any).AppView?._tryChangePreview?.(sessionId)}>{t('project:topic.change.stream.tryIt')}</button></>
        ) : null}
        {/* A plan's line opens the version it posted, as the request page's does. */}
        {line.kind === 'spec' && msg.specShare?.sessionId ? (
          <>{' · '}<button type="button" className="dev-request-event-link" onClick={() => controller()?.openSharedSpec?.(msg.specShare?.sessionId, msg.specShare?.version, msg.specShare?.previewTitle)}>{t('project:topic.request.stream.read')}</button></>
        ) : null}
        {/* The time and the change it happened to are their own muted line
            under the sentence (phone review #116, 23 Nov 2026): a separator
            baked into the start of the time began that line with a stray
            "·" whenever the sentence wrapped. The tag rides inside the
            time's span, so the dot is only ever between the two. */}
        {msg.time ? (
          <span className="dev-request-event-time" title={msg.timeTitle}>
            {msg.time}
            {shownTag ? <span data-change-event-tag="">{` · ${shownTag}`}</span> : null}
          </span>
        ) : shownTag ? <span className="dev-request-event-time" data-change-event-tag="">{shownTag}</span> : null}
      </span>
    </div>
  );
});

/**
 * #4455: a change's stream. Under the change (the topic head, drawn above
 * this host) comes "N replies", then every reply and every thing that
 * happened in the order it happened: a person's message is the Messages
 * row, a vote, the ask for approval, the preview being ready or a notice is
 * one line. While nobody else can see the change, the stream is the one
 * line that says so (`lead.change.closed`).
 */
/**
 * #5007: the line that says where a change built for a request carries its
 * conversation: on the request, whose number is a link that opens it, the
 * same way the head's Built for chip does. Drawn in place of the "No
 * replies yet" row while the change has none of its own, and above the "N
 * replies" row once it has some.
 */
function IssuePointer({ issue, id }: { issue: { n: number; href: string }; id: string }) {
  return (
    <RichMessage
      id={id}
      values={{ number: issue.n }}
      components={[<a
        key="link"
        href={issue.href}
        className="dev-change-issue-link"
        data-issue-ref={issue.n}
        onClick={(event) => {
          if (!issue.href.startsWith('#') && !issue.href.startsWith('/app/')) return;
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          (window as any).AppView?.openTopic?.('issue', issue.n);
        }}
      />]}
    />
  );
}

export function ChangeRows({ view }: { view: TranscriptView }) {
  const rows = useMemo(() => changeStream(foldRepeats(view.messages)), [view.messages]);
  const count = changeReplyCount(rows);
  const lead = view.lead.change;
  const loaded = !!lead?.loaded;
  const issue = lead?.issue || null;
  const t = useMessages('project');
  if (lead?.closed) {
    return (
      <>
        {issue ? (
          <div className="messages-reply-count dev-change-issue-pointer" data-change-issue={issue.n}>
            <span><IssuePointer issue={issue} id="project:topic.change.stream.conversationOn" /></span>
          </div>
        ) : (
          <div className="messages-reply-count" data-change-replies="0"><span>{t('project:topic.change.stream.noReplies')}</span></div>
        )}
        <p className="dev-change-closed-note">{lead.closed}</p>
      </>
    );
  }
  const drawn: ReactNode[] = [];
  let previous: TranscriptMessage | null = null;
  // #6519: a change's stream has no GitHub rows.
  const newest = newestComment(rows, false);
  rows.forEach((msg, i) => {
    const key = msg.id != null ? `m${msg.id}` : `i${i}`;
    if (msg.kind === 'message') {
      const grouped = !!previous && previous.kind === 'message' && !msg.deleted && !previous.deleted
        && !!msg.at && !!previous.at
        && groupsWithPrevious(
          { author: previous.username, at: previous.at },
          { author: msg.username, at: msg.at, reply: !!msg.quote },
        );
      drawn.push(<MessageRow key={key} msg={msg} grouped={grouped} surface="thread" stream latest={msg === newest} />);
    } else {
      drawn.push(<ChangeEvent key={key} msg={msg} />);
    }
    previous = msg;
  });
  return (
    <>
      {issue && count ? (
        <p className="dev-change-issue-pointer" data-change-issue={issue.n}>
          <span><IssuePointer issue={issue} id="project:topic.change.stream.moreConversationOn" /></span>
        </p>
      ) : null}
      {count || !loaded || !issue ? (
        <div className="messages-reply-count" data-change-replies={count}>
          <span>{count
            ? t('project:topic.change.stream.replies', { count })
            : loaded
              ? t('project:topic.change.stream.noReplies')
              : t('project:topic.change.stream.loading')}</span>
        </div>
      ) : (
        <div className="messages-reply-count dev-change-issue-pointer" data-change-issue={issue.n}>
          <span><IssuePointer issue={issue} id="project:topic.change.stream.conversationOn" /></span>
        </div>
      )}
      {view.lead.earlier ? (
        <div className="text-center py-1">
          <button type="button" id="gc-thread-earlier" className="messages-load-older" onClick={() => controller()?.loadThreadHistoryForOpen?.()}>
            {t('project:topic.change.stream.loadEarlier')}
          </button>
        </div>
      ) : null}
      {view.lead.error ? (
        <div role="alert" className="gc-history-error flex items-center gap-2 px-4 py-2 text-xs text-zinc-500 dark:text-zinc-400">
          <span>{view.lead.error}</span>
          <Button type="button" variant="neutral" size="xsText" ink="neutral" onClick={() => controller()?.loadThreadHistoryForOpen?.()}>
            {t('core:common.tryAgain')}
          </Button>
        </div>
      ) : null}
      <div className="dev-request-stream dev-change-stream">{drawn}</div>
    </>
  );
}

/** A reply's face on a thread card: the chat's letter swatch at 22px. */
function ReplyFace({ name }: { name: string }) {
  return (
    <span className="msgx-thread-face">
      <Avatar shape="square" size="sm" color={swatchFor(name)} aria-hidden="true">{name.charAt(0).toUpperCase()}</Avatar>
    </span>
  );
}

/** A run of one reply thread's replies in the general chat (#2387 follow-up). */
function ThreadActivityRun({ run }: { run: TranscriptMessage[] }) {
  const first = run[0];
  const last = run[run.length - 1];
  const replyOf = first.replyOf as NonNullable<TranscriptMessage['replyOf']>;
  const time = first.time === last.time ? last.time : `${first.time} – ${last.time}`;
  return (
    <ThreadActivityCard
      rootText={replyOf.rootText}
      rootDeleted={replyOf.rootDeleted}
      time={time}
      timeTitle={last.timeTitle}
      replies={run.map((m, index) => ({
        key: m.id ?? `r${index}`,
        face: <ReplyFace name={m.username} />,
        name: m.username,
        text: m.text || '',
      }))}
      onOpen={() => controller()?.openReplyThread?.(replyOf.rootId)}
    />
  );
}

/**
 * What the general chat draws: people, shared specs, and the two proposal
 * events. Every other notice the platform posts into the stream — a request
 * closing, a check verdict, main's suite going red, a settings change — is
 * left in the data and in the topic thread it was dual-posted to, and not
 * drawn here. The thread transcript keeps them all (see TranscriptRows).
 */
export function drawnInGeneralChat(m: TranscriptMessage): boolean {
  return m.kind === 'message' || m.kind === 'spec_share' || !!m.event;
}

/** A card in the general chat: a proposal event, which is never a person's message. */
/**
 * The rows of one transcript, given its view: the lead, the rows, and for the
 * general chat the two things that make a quiet app's Discussion readable.
 *
 * ── The general chat draws people and proposals; the thread draws all ──
 *
 * `source === 'main'` keeps only the rows `drawnInGeneralChat` admits — people,
 * shared specs, and a proposal put up for a vote or merged, each of those a
 * message from whoever did it (./proposal-event.tsx). The thread transcript
 * is a proposal's or an issue's own Discussion, where every notice is the
 * story of that topic, so it keeps them all, in the centred form.
 *
 * And when no message from a PERSON is among the loaded rows, the general
 * chat ends with the quiet card (./quiet-card.tsx). The rows decide that,
 * not the module: a reply that lands live is appended to the same list, and
 * the card goes with the next render.
 *
 * Separate from `Transcript` so it can be rendered from a view directly,
 * without the store, which is how tests/group-chat-proposal-events.test.js
 * checks it.
 */
export function TranscriptRows({ view, source }: {
  view: TranscriptView;
  source: string;
}) {
  const t = useMessages('chat');
  const main = source === 'main';
  // A change page's Discussion (`lead.language === 'chat'`) keeps every row,
  // as a thread does, and draws each in the general chat's language — and
  // ends with the quiet card when nobody has commented, as the general chat
  // does when nobody has posted.
  const chat = !main && view.lead.language === 'chat';
  // Folded once per message list: a fold is a new object, and one rebuilt on
  // every render would redraw its memo()'d row every time.
  const folded = useMemo(() => foldRepeats(view.messages), [view.messages]);
  const rows = folded.filter((m) => !main || drawnInGeneralChat(m));
  const quiet = (main || chat) && view.lead.quiet && !view.messages.some((m) => m.kind === 'message' && !m.openApp)
    ? view.lead.quiet
    : null;
  // #6441: SEEING IT READS IT. A message with an unread dot that is (mostly)
  // on screen while the tab is in front has been seen, so its dot clears and
  // the bell drops by one without a click. One observer per transcript,
  // over the rows already drawn with `data-gc-unread`; it is re-armed when
  // the message list changes, which is how a reply that arrives while the
  // thread is open is read too. A row scrolled out of view, or a background
  // tab, reads nothing: the visibility check is repeated when the tab comes
  // back, in case the observer's own callback did not fire again.
  useEffect(() => {
    if (typeof document === 'undefined' || typeof IntersectionObserver !== 'function') return undefined;
    const nodes = Array.from(document.querySelectorAll('[data-gc-unread]'));
    if (!nodes.length) return undefined;
    const seen = new Set<number>();
    const showing = new Set<Element>();
    const read = (el: Element) => {
      showing.delete(el);
      observer.unobserve(el);
      const id = Number(el.getAttribute('data-msg-id'));
      if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) return;
      seen.add(id);
      controller()?._clearMessageDot?.(id);
    };
    const flush = () => {
      if (document.visibilityState === 'hidden') return;
      for (const el of [...showing]) read(el);
    };
    const observer = new IntersectionObserver((records) => {
      for (const record of records) {
        if (record.isIntersecting && record.intersectionRatio >= 0.6) showing.add(record.target);
        else showing.delete(record.target);
      }
      flush();
    }, { threshold: 0.6 });
    for (const node of nodes) observer.observe(node);
    document.addEventListener('visibilitychange', flush);
    return () => {
      document.removeEventListener('visibilitychange', flush);
      observer.disconnect();
    };
  }, [view.messages]);
  // The general chat's "New" line: above the first message after where
  // reading stood when the channel opened (`lead.unread`), or above the
  // first row drawn after it when that message is not drawn itself. The
  // pane opens with it near the top (mount.ts openAtUnreadLine).
  const unread = main ? view.lead.unread : null;
  const lineAt = useMemo(
    () => (unread ? firstUnreadId(view.messages.map(transcriptRow), unread.lastReadId) : null),
    [unread, view.messages],
  );
  let lineDrawn = lineAt === null;
  const drawn: ReactNode[] = [];
  // #4417: the cards drawn by time (a merged topic's), oldest first, each
  // before the first row written after it. One older than every loaded row
  // waits for "Load earlier" to reach it, unless the history is all here.
  const markers = useMemo(
    () => (view.lead.markers || []).filter((m) => m && Number.isFinite(Date.parse(m.at)))
      .slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    [view.lead.markers],
  );
  let marker = 0;
  const markersBefore = (row: TranscriptMessage | null) => {
    const at = row && row.at ? Date.parse(row.at) : Infinity;
    while (marker < markers.length && Date.parse(markers[marker].at) <= at) {
      const m = markers[marker];
      marker += 1;
      if (Number.isFinite(at) && !drawn.length && (view.lead.earlier || view.lead.moreBefore)) continue;
      drawn.push(<TranscriptMarkerCard key={`marker-${m.key}`} marker={m} />);
    }
  };
  // The row the next one groups under; a thread-activity card resets it, so
  // the message after a card always carries its own name.
  let previous: TranscriptMessage | null = null;
  // #6519: where the bot's suggested replies may still be shown.
  const newest = newestComment(rows, false);
  for (let i = 0; i < rows.length; i += 1) {
    // #2387 follow-up: in the general chat a reply-thread reply is drawn
    // where it landed — one card for a run of replies to one thread with
    // nothing else said between them. A deleted reply leaves the run.
    const replyOf = main ? rows[i].replyOf : null;
    if (markers.length) markersBefore(rows[i]);
    if (!lineDrawn && rows[i].id != null && (rows[i].id as number) >= (lineAt as number)) {
      lineDrawn = true;
      drawn.push(<NewMessagesDivider key="unread-line" />);
    }
    if (replyOf) {
      const run = [rows[i]];
      while (i + 1 < rows.length && rows[i + 1].replyOf?.rootId === replyOf.rootId) {
        run.push(rows[i + 1]);
        i += 1;
      }
      const live = run.filter((m) => !m.deleted);
      if (live.length) drawn.push(<ThreadActivityRun key={`thread-activity-${live[0].id ?? i}`} run={live} />);
      previous = null;
      continue;
    }
    drawn.push(renderRow(rows[i], `i${i}`, main, chat, previous, newest));
    previous = rows[i];
    // #2387: under a reply thread's first message, how many replies follow —
    // the line Slack draws between a thread's head and its replies.
    if (rows[i].threadRoot) {
      const replies = rows.length - i - 1;
      drawn.push(
        <div key="reply-count" className="gc-reply-count">
          <span>{replies ? t('chat:group.thread.replies', { count: replies }) : t('chat:group.thread.noReplies')}</span>
        </div>,
      );
    }
  }
  return (
    <>
      {view.lead.earlier ? (
        <div className="text-center py-1">
          <button
            type="button"
            id="gc-thread-earlier"
            className="gc-vote-btn"
            onClick={() => controller()?.loadThreadHistoryForOpen?.()}
          >
            {t('chat:group.history.loadEarlier')}
          </button>
        </div>
      ) : null}
      {/* Derived at render from the rows, like the quiet card above, rather
          than trusted from the lead: `appendTranscriptMessage` copies `lead`
          through untouched, so a placeholder published for an empty thread
          ("No messages yet…", or "Loading…" before the history returns)
          outlived the first row that landed on it and only went away on the
          next full publish — a remount or a refresh (#2498). */}
      {view.lead.placeholder && !rows.length ? (
        <div className="text-xs text-zinc-500 dark:text-zinc-400 px-2 py-2">{view.lead.placeholder}</div>
      ) : null}
      {/* #2992: the history request failed. The module keeps the failure on
          its own state and republishes; "Try again" re-enters the same load
          the channel or thread opened with, and a success clears the line. */}
      {view.lead.error ? (
        <div role="alert" className="gc-history-error flex items-center gap-2 px-2 py-2 text-xs text-zinc-500 dark:text-zinc-400">
          <span>{view.lead.error}</span>
          <Button
            type="button"
            variant="neutral"
            size="xsText"
            ink="neutral"
            onClick={() => (main ? controller()?.loadHistory?.() : controller()?.loadThreadHistoryForOpen?.())}
          >
            {t('core:common.tryAgain')}
          </Button>
        </div>
      ) : null}
      {drawn}
      {/* #5683: a topic's channel that has nothing in it yet invites the
          first post, centred, rather than saying so in a corner. Someone who
          cannot post reads the same block without the invitation. */}
      {view.lead.emptyChannel && !drawn.length ? (
        <div className="gc-channel-empty" data-channel-empty={view.lead.emptyChannel.handle}>
          <span className="gc-channel-empty-hash" aria-hidden="true">#</span>
          <div className="gc-channel-empty-title">
            {view.lead.emptyChannel.canPost
              ? t('chat:group.topicChannel.start', { handle: view.lead.emptyChannel.handle })
              : t('chat:group.topicChannel.empty')}
          </div>
          {view.lead.emptyChannel.about ? <p className="gc-channel-empty-about">{view.lead.emptyChannel.about}</p> : null}
          {view.lead.emptyChannel.canPost ? <p className="gc-channel-empty-invite">{t('chat:group.topicChannel.invite')}</p> : null}
        </div>
      ) : null}
      {markers.length ? <TrailingMarkers markers={markers.slice(marker)} /> : null}
      {quiet ? <QuietCard {...quiet} /> : null}
    </>
  );
}

/** #4417: the cards newer than every loaded row, after them. */
function TrailingMarkers({ markers }: { markers: TranscriptMarker[] }) {
  return <>{markers.map((m) => <TranscriptMarkerCard key={`marker-${m.key}`} marker={m} />)}</>;
}

/** #4417: one card drawn by time: a topic merged into this one. */
function TranscriptMarkerCard({ marker }: { marker: TranscriptMarker }) {
  if (marker.kind === 'merged-topic') return <MergedTopicCard from={marker.from} at={marker.at} />;
  return null;
}
