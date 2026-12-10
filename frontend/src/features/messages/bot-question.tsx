import { useState } from 'react';

import { CheckIcon, InfoCircleIcon, WarningTriangleIcon } from '@/components/ui/icons';

import { useMessages } from '../../lib/i18n/react';
import { t as translate } from '../../lib/i18n/runtime';
import { InviteSheet } from '../first-session/made';
import { MakeSheet, ProjectOfferCard } from './bot-make';
import { NudgeButton, NudgeSaid, useNudge } from './bot-nudge';
import type { Made } from '../first-session/make';
import { AnsweredChoices } from './bot-plan-view';
import { filedNextLine, useTrackOf } from './bot-track';
import { plainText } from './plain-text';
import { botLine, draftAnswerLabel } from './bot-words';
import type { MessagesApiError } from './api';
import { answerBotQuestion, quoteInComposer, tapBotAction } from './store';
import type { BotOutcome, ConversationMessage, HomeroomBotAction, HomeroomBotMeta } from './types';

// Step 3 (11 Nov 2026): what an offer's line says once its buttons went
// because what it was about moved on (services/bot-cards.js retireFor), by
// why, and under a press the server refused, by its code. Whole ids, so the
// inventory can check each exists.
const OFFER_RETIRED: Record<string, string> = {
  close_vote: 'messages:bot.offer.retired.closeVote',
  closed: 'messages:bot.offer.retired.closed',
  building: 'messages:bot.offer.retired.building',
  moved_on: 'messages:bot.offer.retired.movedOn',
  superseded: 'messages:bot.offer.retired.superseded',
};

/** Pure: the line an offer retired for `reason` leaves behind. */
export function retiredLine(reason: string | null | undefined): string {
  return OFFER_RETIRED[reason || ''] || 'messages:bot.offer.retired.other';
}

/** A press refused by the server, as its line says it: the code (and a retired card's why), or failed. */
export interface OfferRefusal { code: string; reason: string | null }

export function refusalOf(error: unknown): OfferRefusal {
  // The server's answer (api.ts MessagesApiError carries its code); anything else did not reach it.
  const answered = error && typeof error === 'object' ? error as Partial<MessagesApiError> : null;
  if (answered && typeof answered.code === 'string' && answered.code) {
    return { code: answered.code, reason: typeof answered.reason === 'string' ? answered.reason : null };
  }
  return { code: 'failed', reason: null };
}

/** Pure: the id of the line a refused press says. */
export function refusalLine(refusal: OfferRefusal): string {
  if (refusal.code === 'retired') return retiredLine(refusal.reason);
  if (refusal.code === 'expired') return 'messages:bot.offer.expired';
  if (refusal.code === 'already_decided') return 'messages:bot.offer.refused.alreadyDecided';
  if (refusal.code === 'no_such_offer' || refusal.code === 'gone') return 'messages:bot.offer.refused.gone';
  return 'messages:bot.offer.refused.failed';
}

/**
 * The line under an offer's buttons when a press was refused, after them
 * (never inside `.messages-bot-answers`, whose last button a declared check
 * selects), until the message's own state says what became of it.
 */
export function OfferRefused({ refusal }: { refusal: OfferRefusal | null }) {
  const t = useMessages('messages');
  if (!refusal) return null;
  return <p className="messages-bot-answered" role="status" data-bot-refused={refusal.code}>{t(refusalLine(refusal))}</p>;
}

/**
 * 18 Nov 2026: what came of an offer, on its card where its buttons were
 * (services/homeroom-bot-mayor.js settleOnCard): "Filed as request #12.",
 * "Posted version 7 as a plan on request #4", "Not filed.". One card per
 * action: no message under it says it again, and the "You chose" line it
 * replaces is not drawn. A settled state gets no fill: a quiet line, a grey
 * check for what was done, red only for what failed.
 */
export function OfferOutcome({ outcome }: { outcome: BotOutcome }) {
  const next = outcome.filedNext ? filedNextLine(outcome.filedNext) : null;
  // 4 Dec 2026: a plan card's own three (filed, posted, editor) are done too (./bot-plan-offer.tsx).
  const Icon = outcome.state === 'failed' ? WarningTriangleIcon : outcome.state === 'declined' ? null : CheckIcon;
  return (
    <div
      className={`mt-1 flex max-w-[480px] items-start gap-1.5 text-[0.8125rem] leading-[1.125rem] ${outcome.state === 'failed' ? 'text-red-700 dark:text-red-400' : 'text-zinc-500 dark:text-zinc-400'}`}
      role="status"
      data-bot-outcome={outcome.state}
      data-bot-outcome-kind={outcome.kind || undefined}
    >
      {Icon ? <Icon className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
      <div className="min-w-0">
        {/* 4 Dec 2026: a fixed line is worded in the reader's language (./bot-words.ts). */}
        <p className="m-0">{plainText(botLine(outcome.words) || outcome.text)}</p>
        {next ? <p className="m-0 mt-0.5" data-bot-outcome-next={outcome.filedNext?.say}>{next}</p> : null}
      </div>
    </div>
  );
}

/*
 * #3624: what hangs under a message from the Homeroom bot.
 *
 * A QUESTION carries its suggested answers as buttons, the bot's default
 * first and marked as such, and a "Write my own" that quotes the question
 * in the composer for an answer of one's own. Tapping an answer sends it at
 * once, quoting the question, which is how the server knows which request
 * it answers (services/homeroom-bot-dm.js). Once answered (or closed by
 * newer news on the same request) the buttons go and the answer stays:
 * #4197, a filled chip under a small "You answered" label, the tapped
 * answer's look without its button (./bot-plan-view.tsx AnsweredChoices).
 *
 * EVERY ANSWER IS PUBLIC, and the line under an open question says so
 * before anybody taps: the bot posts it on the request's discussion, where
 * the rest of the group reads it. A reply quoting any other message the bot
 * sent about a request is posted there too; the composer's reply bar says
 * that one (./composer.tsx).
 *
 * #3624 stage 2: an OFFER (kind `confirm`) uses the same buttons: File it
 * and Not now under a request the bot offers to file. Nothing is posted
 * anywhere until File it, so it has no public note, no "suggested" and no
 * Write my own (anything typed is read by the bot instead). #3770: File
 * it is the act, filled in the accent; Not now is the neutral fill beside
 * it. A question's answers keep one look: none of them is the act.
 * #11 (WP3): an offer to withdraw one of the bot's proposals is the same
 * pair, Withdraw it and Keep it, named by its own question.
 *
 * B3: buttons are real now. A message that carries `actions` draws them
 * (BotActions), and a tap is decided on the server, once, rather than sent
 * as the button's words in the person's name (store.tapBotAction). Then the
 * buttons give way to one quiet line, "You chose File it", on every device.
 * A message from before carries `answers` only and works as it did.
 */

/**
 * B3: the bot's news a reply is posted publicly for (services/homeroom-bot-
 * dm.js MIRRORED_KINDS): a question, and a message that asks for a reply to
 * look again with. A reply to any other news stays in the DM. Older messages
 * say `mirrors` on everything, so the kind decides here too.
 */
export const MIRRORED_KINDS: ReadonlySet<string> = new Set(['question', 'followup_ask', 'blocked', 'person', 'empty']);

/** Whether a reply quoting this bot message is posted on its request. */
export function mirrorsReplies(meta: HomeroomBotMeta | null | undefined): meta is HomeroomBotMeta {
  return !!meta?.mirrors && MIRRORED_KINDS.has(meta.kind);
}

export function botMeta(message: ConversationMessage): HomeroomBotMeta | null {
  if (!message.sender.bot) return null;
  const meta = message.metadata?.homeroomBot;
  return meta && typeof meta === 'object' ? meta : null;
}

/** "Homeroom request #12", the place an answer is posted. */
/** Where an answer or a reply is posted, one whole sentence per case. */
const POSTED_NOTES = {
  answer: {
    firstVersion: 'messages:bot.posted.answer.firstVersion',
    firstVersionUnnamed: 'messages:bot.posted.answer.firstVersionUnnamed',
    request: 'messages:bot.posted.answer.request',
    requestUnnamed: 'messages:bot.posted.answer.requestUnnamed',
  },
  answers: {
    firstVersion: 'messages:bot.posted.answers.firstVersion',
    firstVersionUnnamed: 'messages:bot.posted.answers.firstVersionUnnamed',
    request: 'messages:bot.posted.answers.request',
    requestUnnamed: 'messages:bot.posted.answers.requestUnnamed',
  },
  reply: {
    firstVersion: 'messages:bot.posted.reply.firstVersion',
    firstVersionUnnamed: 'messages:bot.posted.reply.firstVersionUnnamed',
    request: 'messages:bot.posted.reply.request',
    requestUnnamed: 'messages:bot.posted.reply.requestUnnamed',
  },
} as const;

/**
 * The line that says an answer, a pair of answers or a reply is posted on the
 * request's public discussion, naming the request it is posted on.
 */
export function postedNote(meta: HomeroomBotMeta, what: keyof typeof POSTED_NOTES): string {
  const ids = POSTED_NOTES[what];
  const project = meta.appName || meta.appSlug || '';
  if (meta.firstVersion) return project ? translate(ids.firstVersion, { project }) : translate(ids.firstVersionUnnamed);
  const number = String(meta.issueNumber);
  return project ? translate(ids.request, { project, number }) : translate(ids.requestUnnamed, { number });
}

/**
 * #6427: the line an offer that posts somewhere public carries when a
 * database read happened in its thread (an admin's query_prod_db, whose rows
 * the drafted words could quote). Shown until the offer is decided.
 */
function DbReadNote() {
  const t = useMessages('messages');
  return (
    <p className="messages-bot-note" data-bot-db-read="">
      <InfoCircleIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{t('messages:bot.dbRead.note')}</span>
    </p>
  );
}

export function BotQuestion({ message, conversationId, hidePrompts = false }: {
  message: ConversationMessage;
  conversationId: number;
  /**
   * #4046: a plan or a question in the chat offers its own answers now
   * (./bot-plan.tsx planLayout), so questions to tap give way until it is
   * answered.
   */
  hidePrompts?: boolean;
}) {
  const t = useMessages('messages');
  const meta = botMeta(message);
  // The answer tapped here, until the server's own state comes back.
  const [chosen, setChosen] = useState<string | null>(null);
  // #6783: a private thread's New project card (the bot's offer with a brief)
  // is its own card under the reply, not a row of buttons.
  if (meta?.kind === 'make_offer' && meta.makeProject?.brief) {
    return (
      <ProjectOfferCard
        project={meta.makeProject}
        made={meta.madeSlug ? { slug: meta.madeSlug, name: meta.madeName || meta.madeSlug } : null}
        closedLine={meta.status === 'closed'
          ? (meta.retired ? t(retiredLine(meta.retired)) : meta.expired ? t('messages:bot.offer.expired') : t('messages:bot.actions.closed'))
          : null}
      />
    );
  }
  if (meta?.actions?.length) return <BotActions message={message} meta={meta} conversationId={conversationId} hidePrompts={hidePrompts} />;
  if (!meta || !meta.question) return null;
  const answers = (meta.answers || []).filter((a) => typeof a === 'string' && a.trim());
  const open = meta.status === 'open' && !chosen && !message.deleted;
  const answered = meta.status === 'answered' ? (meta.answer || chosen) : chosen;
  const offer = meta.kind === 'confirm';

  function choose(answer: string) {
    setChosen(answer);
    void answerBotQuestion(message, answer).catch(() => setChosen(null));
  }

  function writeOwn() {
    quoteInComposer(message, conversationId);
  }

  return (
    <div className="messages-bot-question" data-bot-question={meta.status || 'open'}>
      {open ? (
        <div className="messages-bot-answers" role="group" aria-label={offer ? (meta.question || t('messages:bot.question.fileRequest')) : t('messages:bot.question.suggestedAnswers')}>
          {answers.map((answer, index) => (
            <button
              key={answer}
              type="button"
              className={offer ? (index === 0 ? 'messages-bot-primary' : 'messages-bot-secondary') : undefined}
              data-bot-answer={index === 0 ? 'default' : 'other'}
              onClick={() => choose(answer)}
            >
              <span>{answer}</span>
              {index === 0 && !offer ? <span className="messages-bot-default">{t('messages:bot.question.suggested')}</span> : null}
            </button>
          ))}
          {offer ? null : <button type="button" className="messages-bot-other" onClick={writeOwn}>{t('messages:bot.question.writeOwn')}</button>}
        </div>
      ) : null}
      {open && offer && meta.dbRead === true ? <DbReadNote /> : null}
      {meta.outcome ? <OfferOutcome outcome={meta.outcome} /> : null}
      {answered && offer && !meta.outcome ? <p className="messages-bot-answered">{t('messages:bot.question.youChose', { answer: answered })}</p> : null}
      {answered && !offer ? <AnsweredChoices items={[{ question: t('messages:bot.question.youAnswered'), answer: answered }]} /> : null}
      {(open || chosen) && mirrorsReplies(meta) ? (
        <p className="messages-bot-note">
          <InfoCircleIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{postedNote(meta, 'answer')}</span>
        </p>
      ) : null}
      {meta.status === 'closed' && !answered ? <p className="messages-bot-answered">{t('messages:bot.question.closed')}</p> : null}
    </div>
  );
}

/**
 * B3: a bot message's buttons (types.ts HomeroomBotAction). The act is
 * filled in the accent, the rest beside it in the neutral fill. A `server`
 * button is pressed once: the buttons go at once, the line says what was
 * chosen, and the message's own update (decided here or on another device)
 * keeps it that way. A refused press (decided already elsewhere) brings
 * nothing back: that device's choice arrives with the update.
 */
/*
 * Quoting `message` in the composer (store.quoteInComposer) puts the caret
 * there: a reply bar, for them to write what the message asks for, in the
 * request's thread when the message is in one. A phone gets the caret too,
 * since this is a request to type.
 */

/** Whether a message's buttons are all suggestions of what to say next (homeroom-bot-dm.js suggestsOnly). */
export function suggestsOnly(actions: readonly HomeroomBotAction[]): boolean {
  return actions.length > 0 && actions.every((action) => action.type === 'prompt' || action.type === 'reply');
}

// #6153: where a request's track is once its change's vote is decided (bot-track.tsx).
const VOTE_DECIDED: ReadonlySet<string> = new Set(['going_live', 'live', 'stopped', 'closed']);
// Before the build: what a plan is for.
const BEFORE_BUILD: ReadonlySet<string> = new Set(['reading', 'planning', 'waiting_for_you']);

function BotActions({ message, meta, conversationId, hidePrompts = false }: {
  message: ConversationMessage;
  meta: HomeroomBotMeta;
  conversationId: number;
  hidePrompts?: boolean;
}) {
  // The button pressed here, until the server's own state comes back.
  const t = useMessages('messages');
  const [pressed, setPressed] = useState<HomeroomBotAction | null>(null);
  // Step 3: a press the server refused, said under the buttons.
  const [refused, setRefused] = useState<OfferRefusal | null>(null);
  // #4231: the invite sheet, opened in place by Invite people.
  const [inviting, setInviting] = useState(false);
  // 1 Nov 2026 (C2.4): the make sheet, opened in place by Make the project.
  const [making, setMaking] = useState(false);
  // 16 Oct 2026 (C6): a step its request has moved past retires its button.
  // "Read the plan" under the plan stopped meaning the next step once the
  // build began, yet it was the last button in the thread and read as one;
  // the request's card at the top of its thread says where it is now.
  const track = useTrackOf(meta.appSlug || meta.appName ? {
    appSlug: meta.appSlug, appName: meta.appName, issueNumber: meta.issueNumber, firstVersion: meta.firstVersion === true,
  } : null);
  const pastPlan = !!track && !BEFORE_BUILD.has(track.work.stage);
  // #6153: and Vote, under "#14 is up for a vote." in the private thread it
  // came from, once the vote is decided.
  const pastVote = !!track && VOTE_DECIDED.has(track.work.stage);
  const actions = (meta.actions || []).filter((action) => !(pastPlan && action.id === 'read_plan') && !(pastVote && action.id === 'vote'));
  // 4 Dec 2026 (one thread, every step): a Nudge button reminds the people a
  // change waits on, and stays, reading "Nudged" (./bot-nudge.tsx).
  const nudge = useNudge(actions.find((action) => action.type === 'nudge')?.sessionId ?? null);
  if (!actions.length) return null;
  const invite = inviteMade(meta);
  const settled = meta.status === 'answered' || meta.status === 'closed';
  const open = !settled && !pressed && !message.deleted;
  const chosen = meta.status === 'answered' ? (meta.answer || null) : (pressed ? pressed.label : null);
  // B5: a question offered to tap reads back as asked, a choice as chosen.
  const chosenAction = actions.find((action) => action.id === meta.chosen) || pressed;
  const prompts = actions.length > 0 && actions.every((action) => action.type === 'prompt' && !action.quote);
  const suggestions = suggestsOnly(actions);
  // #4097 follow-up: suggestions the bot has moved on from (its newer
  // message closed them, homeroom-bot-dm.js retireSuggestions) go quietly;
  // "No longer needed." is for a decision that was overtaken.
  // A request's own step (Try again, Add detail, Go ahead) closed by newer
  // news about the same request says why in its place (`closedWhy`).
  const closedWhy = meta.status === 'closed' && !chosen ? meta.closedWhy || null : null;
  if (meta.status === 'closed' && !chosen && suggestions && !closedWhy) return null;
  // #4046: one set of suggestions at a time: while a plan or a question
  // offers its own answers, what to say next waits (a button that quotes,
  // such as Try again, is not a suggestion). Asked already, it still says so.
  if (open && hidePrompts && actions.every((action) => (action.type === 'prompt' && !action.quote) || action.type === 'reply')) return null;
  // A tap that is posted where the group reads it says so, before the tap.
  const posts = open && !!meta.mirrors && actions.some((action) => action.type === 'prompt' && action.quote);

  function press(action: HomeroomBotAction) {
    if (action.type === 'open') {
      void tapBotAction(message, action).catch(() => {});
      return;
    }
    // #4231: decided here, on the device, and the buttons stay.
    if (action.type === 'invite') {
      if (invite) setInviting(true);
      return;
    }
    // C2.4: Make the project, decided on the device: the sheet makes it,
    // and the server settles the card on every device.
    if (action.type === 'make') {
      if (meta.makeProject) setMaking(true);
      return;
    }
    // A reply to write: the message quoted in the composer. Nothing is
    // decided yet, so the buttons stay.
    if (action.type === 'reply') {
      quoteInComposer(message, conversationId);
      return;
    }
    // A prompt is their own message; the buttons give way at once, and the
    // server settles them on every device when it lands. A refused press
    // brings them back with a line under them that says why.
    setPressed(action);
    setRefused(null);
    void tapBotAction(message, action).catch((error: unknown) => {
      setPressed(null);
      if (action.type !== 'prompt') setRefused(refusalOf(error));
    });
  }

  return (
    <div className="messages-bot-question" data-bot-question={meta.status || 'open'}>
      {open ? (
        <div className="messages-bot-answers" role="group" aria-label={meta.question || (prompts ? t('messages:bot.actions.questionsYouCanAsk') : suggestions ? t('messages:bot.actions.whatNext') : t('messages:bot.actions.choices'))}>
          {actions.map((action, index) => (action.type === 'nudge' ? (
            <NudgeButton key={action.id} nudge={nudge} label={action.label}
              className={action.style === 'primary' ? 'messages-bot-primary' : 'messages-bot-secondary'}
              hook={{ 'data-bot-answer': index === 0 ? 'default' : 'other' }} />
          ) : (
            <button
              key={action.id}
              type="button"
              // B5: a prompt keeps the suggestion pill's look; a choice is
              // filled, and so is a step to take on the message ("Try again").
              className={action.type === 'prompt' && !action.quote ? undefined : action.style === 'primary' ? 'messages-bot-primary' : 'messages-bot-secondary'}
              data-bot-answer={index === 0 ? 'default' : 'other'}
              data-bot-prompt={action.type === 'prompt' ? '' : undefined}
              onClick={() => press(action)}
            >
              {/* 4 Dec 2026: a draft's own two answers, in the reader's language (./bot-words.ts). */}
              <span>{meta.kind === 'confirm' ? draftAnswerLabel(action) : action.label}</span>
            </button>
          )))}
        </div>
      ) : null}
      {open ? <NudgeSaid nudge={nudge} /> : null}
      {!settled ? <OfferRefused refusal={refused} /> : null}
      {posts ? (
        <p className="messages-bot-note">
          <InfoCircleIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{postedNote(meta, 'answer')}</span>
        </p>
      ) : null}
      {open && meta.dbRead === true ? <DbReadNote /> : null}
      {meta.outcome ? <OfferOutcome outcome={meta.outcome} /> : null}
      {chosen && !meta.outcome ? <p className="messages-bot-answered">{chosenAction?.type === 'prompt' && !chosenAction.quote ? t('messages:bot.actions.youAsked', { question: chosen }) : t('messages:bot.actions.youChose', { choice: chosen })}</p> : null}
      {meta.status === 'closed' && !chosen ? (
        <p className="messages-bot-answered" data-bot-closed-why={closedWhy ? '' : undefined} data-bot-retired={meta.retired ? meta.retired : undefined}>
          {closedWhy || (meta.retired ? t(retiredLine(meta.retired)) : meta.expired ? t('messages:bot.offer.expired') : t('messages:bot.actions.closed'))}
        </p>
      ) : null}
      {inviting && invite ? (
        <InviteSheet made={invite} me={inviterName()} onClose={() => setInviting(false)} onSent={() => {}} />
      ) : null}
      {making && meta.makeProject ? (
        <MakeSheet
          project={meta.makeProject}
          onClose={() => setMaking(false)}
          onMade={() => { setMaking(false); setPressed(actions.find((action) => action.type === 'make') || null); }}
        />
      ) : null}
      {meta.madeSlug ? (
        <p className="messages-bot-answered" data-bot-made="">
          <a className="font-semibold text-violet-700 dark:text-violet-300" href={`#app/${encodeURIComponent(meta.madeSlug)}`}>{t('messages:bot.make.open', { project: meta.madeName || meta.madeSlug })}</a>
        </p>
      ) : null}
    </div>
  );
}

/**
 * #4231: the project an Invite people button invites to, as the first
 * session's invite sheet takes it (../first-session/made.tsx InviteSheet):
 * the message's own project, live already. Null without one.
 */
export function inviteMade(meta: HomeroomBotMeta): Made | null {
  const slug = meta.appSlug || '';
  if (!slug) return null;
  return {
    slug, name: meta.appName || slug, emoji: null, description: null, example: null, conversationId: null,
  };
}

/** The signed-in person's name, for the invite's "<name> made <project>" (empty: "Made: <project>"). */
/** The inviter's name an invite sheet says (./bot-merged-card.tsx too). */
export function inviterName(): string {
  const name = typeof window !== 'undefined' ? window.App?.user?.username : null;
  return typeof name === 'string' ? name : '';
}
