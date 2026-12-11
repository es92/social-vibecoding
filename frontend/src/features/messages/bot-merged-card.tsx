/**
 * IT'S LIVE, AS ONE CARD (10 Dec 2026).
 *
 * The bot's news that a change it built went live (services/homeroom-bot-dm.js
 * noteProposalMerged: `kind: 'merged'`) drew as four loose pieces in a thread:
 * the request's card, the words, an "Open <app>" button standing outside any
 * card, and the change's card, two of them to the same public thread. It is
 * one card now, as the vote is (./bot-ready.tsx):
 *
 *   - its sentence, in the reader's language, from what the message says it
 *     is (live or going live, a change or a first version, an app to open);
 *   - Open <app>, the card's one filled act (the message's own `open_app`
 *     button, ./store.ts tapBotAction). A long name is cut with an ellipsis
 *     so the button stays one line; its accessible name is whole;
 *   - a first version's Open community and Invite people, as the outlined
 *     answers they were;
 *   - Open public thread (./public-thread-link.tsx), the one way to the
 *     change's public page, and Mark done for the thread it ends
 *     (./private-thread-done.tsx ThreadDoneAction).
 *
 * Every message sent before reads the new way too: it is drawn from what the
 * message already carries (its kind, project, request, `live`, buttons and
 * the change's card). Its stored words stay as they were for the inbox, the
 * bell and a push; the card's sentence replaces them only in the transcript.
 *
 * A live card sits on the platform's success tint, the green the Live tick
 * uses, at the softer strength `--state-ok-bg-soft` gives a large surface; a
 * card still going live keeps its plain background (request #7694).
 */

import { useContext, useState, type ReactNode } from 'react';

import { CheckIcon } from '@/components/ui/icons';
import { IconTile } from '@/components/ui/icon-tile';

import { useMessages } from '../../lib/i18n/react';
import { InviteSheet } from '../first-session/made';
import { botMeta, inviteMade, inviterName } from './bot-question';
import { publicThreadHref } from './bot-ready';
import { ThreadDoneAction, ThreadDoneContext } from './private-thread-done';
import { PublicThreadLink } from './public-thread-link';
import { tapBotAction } from './store';
import type { ConversationMessage, HomeroomBotAction, HomeroomBotMeta, SharedObjectCard } from './types';

/** Whether a message is the bot's news that a change went live (or is going live). */
export function isMergedMessage(message: ConversationMessage): boolean {
  if (!message.sender.bot || message.deleted) return false;
  return botMeta(message)?.kind === 'merged';
}

/** Pure: the id of the card's sentence, from what the message says it is. */
export function mergedSentenceId(meta: Pick<HomeroomBotMeta, 'live' | 'firstVersion'>, canOpen: boolean): string {
  const live = meta.live !== false;
  if (!canOpen) return live ? 'messages:bot.liveNews.liveBare' : 'messages:bot.liveNews.goingBare';
  if (meta.firstVersion) return live ? 'messages:bot.liveNews.firstLive' : 'messages:bot.liveNews.firstGoing';
  return live ? 'messages:bot.liveNews.live' : 'messages:bot.liveNews.going';
}

/** Pure: the change the news is of, from the card it carries; null without one. */
export function mergedChangeId(objects: readonly Pick<SharedObjectCard, 'type' | 'sessionId'>[]): number | null {
  const card = objects.find((object) => object.type === 'proposal' && typeof object.sessionId === 'number' && object.sessionId > 0);
  return card ? Number(card.sessionId) : null;
}

export function BotMergedCard({ message }: { message: ConversationMessage }): ReactNode {
  const t = useMessages('messages');
  const meta = botMeta(message);
  const [inviting, setInviting] = useState(false);
  const thread = useContext(ThreadDoneContext);
  if (!meta) return null;
  const actions = meta.actions || [];
  const open = actions.find((action) => action.id === 'open_app' && action.type === 'open') || null;
  const rest = actions.filter((action) => action !== open && (action.type === 'open' || action.type === 'invite'));
  const app = meta.appName || meta.appSlug || '';
  const sentence = t(mergedSentenceId(meta, !!open), { app });
  const publicLink = publicThreadHref(meta, mergedChangeId(message.objects));
  const invite = inviteMade(meta);
  const press = (action: HomeroomBotAction) => {
    if (action.type === 'invite') { if (invite) setInviting(true); return; }
    void tapBotAction(message, action).catch(() => {});
  };
  const title = meta.issueTitle && !meta.firstVersion ? meta.issueTitle : null;
  const live = meta.live !== false;
  return (
    <div
      className={`mt-1 flex max-w-[480px] flex-col gap-2.5 rounded-2xl px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--app-sheet-line)]${live ? ' bg-[color:var(--state-ok-bg-soft)]' : ''}`}
      role="group"
      aria-label={sentence}
      data-bot-merged={live ? 'live' : 'going_live'}
    >
      <div className="flex items-start gap-3">
        <IconTile size="xs" className="h-[38px] w-[38px] shrink-0 rounded-full bg-[color:var(--brand-tint)] text-[color:var(--brand-ink)] dark:bg-[color:var(--brand-tint)] dark:text-[color:var(--brand-ink)]">
          <CheckIcon aria-hidden="true" />
        </IconTile>
        <div className="min-w-0 flex-1">
          <p className="text-[0.9375rem] font-semibold leading-5 text-zinc-900 dark:text-zinc-100" data-bot-merged-said="">{sentence}</p>
          {title ? <p className="line-clamp-2 text-[0.8125rem] leading-[1.125rem] text-zinc-500 dark:text-zinc-400" data-bot-merged-title="">{title}</p> : null}
        </div>
      </div>
      {open ? (
        <div className="messages-bot-answers bot-plan-acts bot-ready-acts">
          <button
            type="button"
            className="messages-bot-primary bot-merged-open"
            aria-label={t('messages:bot.liveNews.open', { app })}
            title={t('messages:bot.liveNews.open', { app })}
            data-bot-merged-action="open_app"
            onClick={() => press(open)}
          >
            <span className="truncate">{t('messages:bot.liveNews.open', { app })}</span>
          </button>
        </div>
      ) : null}
      {rest.length || publicLink || thread ? (
        <div className="messages-bot-answers bot-plan-acts bot-ready-acts" data-bot-merged-acts="">
          {rest.map((action) => (
            <button key={action.id} type="button" className="messages-bot-secondary" data-bot-merged-action={action.id} onClick={() => press(action)}>
              <span>{action.label}</span>
            </button>
          ))}
          {publicLink ? <PublicThreadLink href={publicLink} hook={{ 'data-bot-merged-action': 'public' }} /> : null}
          <ThreadDoneAction />
        </div>
      ) : null}
      {inviting && invite ? <InviteSheet made={invite} me={inviterName()} onClose={() => setInviting(false)} onSent={() => {}} /> : null}
    </div>
  );
}
