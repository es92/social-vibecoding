import { useContext, useEffect, useState, type ReactNode } from 'react';

import { CheckIcon } from '@/components/ui/icons';
import { IconTile } from '@/components/ui/icon-tile';
import { ProgressRing } from '@/components/ui/progress-ring';

import { changeHref } from '../../lib/change-href';
import { confirmAction } from '../../lib/confirm';
import { useMessages } from '../../lib/i18n/react';
import { t as translate } from '../../lib/i18n/runtime';
import { releaseSentence } from '../../lib/release-eta';
import { useReleaseNow } from '../../lib/use-release-now';

import * as api from './api';
import { TrackPictures, useTrackOf } from './bot-track';
import { askedPlain } from './plain-text';
import { PublicThreadLink } from './public-thread-link';
import { ThreadDoneAction, ThreadDoneContext } from './private-thread-done';
import { useThreadCards } from './thread-cards';
import { afterYesWords, countOf, waitingWords, type AfterYes } from './approval-words';
import { approvedHere, ensureBotActivity, loadBotActivity, noteApprovedHere, useBotActivity } from './bot-activity-store';
import { NudgeButton, NudgeSaid, useNudge, type Nudge } from './bot-nudge';
import { botMeta } from './bot-question';
import { quoteInComposer } from './store';
import type {
  ConversationMessage, HomeroomBotAction, HomeroomBotGoesLive, HomeroomBotWaits, HomeroomBotMeta, HomeroomBotReady, HomeroomBotReadyNow,
} from './types';
import { dayNumber, inZone } from '../../lib/time-zone';

/*
 * B7: a change Homeroom bot built, ready to try, as a card in place of the
 * message's words (./message-row.tsx), which still say it for the inbox and
 * the push. Sent once its preview is up and its checks passed or were not
 * needed (services/homeroom-bot-dm.js tellReady).
 *
 *   Try it            its preview, over the chat (AppView.ensureStaging);
 *   Approve           when the person's own Yes counts and is not in yet:
 *                     cast from THEIR browser, on the version the card was
 *                     sent for (api.approveChange). The bot never votes. On
 *                     a project of one person's it is the Yes that makes it
 *                     live;
 *   Change something  quotes the card in the composer, for the bot to
 *                     change it (its revise path).
 *
 * Under its title it says what the change is (changeLine): which request it
 * is for ("Request #4537: …", when the card knows it) and the change's own
 * title, else the request's, then what its person asked, if they did. When
 * the card knows where the change lives (changeLink) that line links to its
 * page, so Try it is not the only way in.
 *
 * A change its before & after shots showed part of failing, which the bot
 * could not fix in its own round, says what does not work instead of
 * calling itself ready (brokenLine).
 *
 * In a group the card says who else it waits on, and how many of them, when
 * fewer approvals are needed than the people it names (./approval-words.ts).
 * Once they approve, here or anywhere, the buttons give way to one line on
 * every device, which says what happens next (approvedLine): it goes live in
 * a minute or two, or when the others approve too, or after one more
 * approval from any of them, or on a day if nobody objects. A version that was
 * replaced since the card was sent approves nothing: the card says to try
 * the new version first, and Approve comes back once they have.
 *
 * READ AS IT STANDS NOW (5 October). The card is a message, sent once, and
 * Page Turners' still said "It goes live when one more person approves"
 * long after the change went live. So the DM's activity read also says where
 * each ready card's change stands now (services/homeroom-bot-dm.js
 * readyStates, kept by ./bot-activity-store.ts, read again on the bot's news,
 * on a merge or a close, and on any vote on the change): once it is live the
 * card says so (readyCardState: `live`), with no button: #4228, the news
 * that it went live, right under it, carries the one Open; while it is
 * merged it is going live; closed, it says it was closed; and
 * while it is up for approval, who it waits on and what happens next are
 * the counts as they are now, not as they were when it was sent.
 *
 * #5506: WHAT THE READER CAN DO ON IT, read the same way. A Yes and a
 * preview's rebuild are refused to anybody who does not build on the
 * project, and a requester on a project where building is by invitation got
 * Try it and Approve that both answered "Session not found", and no way to
 * clear the change away. So where `fresh.canBuild` is false the card drops
 * Approve, says approving is up to the people building it (lookOnlyLine),
 * and its Try it opens the look-only preview; and where `fresh.canWithdraw`
 * (they asked for it, or own the project) it adds Withdraw it, which has the
 * bot withdraw the change after the app's confirm dialog, the same withdrawal
 * its "Withdraw it" offer in the chat makes.
 */

export type ReadyCardState = 'open' | 'approved' | 'stale' | 'updated' | 'closed' | 'live' | 'going_live' | 'withdrawn';

/** Whether a message is a change's ready card. */
export function isReadyMessage(message: ConversationMessage): boolean {
  const meta = botMeta(message);
  return !!meta && meta.kind === 'proposal' && !!meta.ready && !!meta.actions?.length && !message.deleted;
}

/**
 * "Plant Pal is ready to try", or in a group "Your change to Supper Club is
 * ready to try". A change part of which does not work is never called ready:
 * "Flat 4B Chores is built, but not everything works yet".
 */
export function readyTitle(meta: HomeroomBotMeta): string {
  const project = meta.appName || meta.appSlug || '';
  const broken = !!meta.ready?.broken?.length;
  // #6407: a change that does not match the plan it was built from is never
  // called ready either: "is built, but doesn't match the plan yet".
  const offPlan = !!meta.ready?.offPlan?.misses?.length;
  if (meta.ready?.group && !meta.firstVersion) {
    if (!project) {
      return offPlan ? translate('messages:bot.ready.title.changeUnnamedOffPlan')
        : broken ? translate('messages:bot.ready.title.changeUnnamedBroken') : translate('messages:bot.ready.title.changeUnnamed');
    }
    if (offPlan) return translate('messages:bot.ready.title.changeOffPlan', { project });
    return broken ? translate('messages:bot.ready.title.changeBroken', { project }) : translate('messages:bot.ready.title.change', { project });
  }
  if (!project) {
    return offPlan ? translate('messages:bot.ready.title.unnamedOffPlan')
      : broken ? translate('messages:bot.ready.title.unnamedBroken') : translate('messages:bot.ready.title.unnamed');
  }
  if (offPlan) return translate('messages:bot.ready.title.projectOffPlan', { project });
  return broken ? translate('messages:bot.ready.title.projectBroken', { project }) : translate('messages:bot.ready.title.project', { project });
}

/** Pure: words compared loosely, so a title that only repeats what they asked is said once. */
const same = (a: string, b: string) => a.trim().toLowerCase().replace(/[\s.!?…]+$/, '') === b.trim().toLowerCase().replace(/[\s.!?…]+$/, '');

/**
 * Pure (#3870): what the change is, under the title: its own title (the
 * proposal's), else the request it answers. Null when there is neither, or
 * when it only repeats what they asked ("You asked: …" says it already) and
 * the card cannot even name the request. When the card knows the request
 * (a positive integer `issueNumber`, #4537) it leads with it, so the card
 * says which change is ready: "Request #2: Weekly watering reminder", or
 * just "Request #2" when there is no title of its own to say.
 */
export function changeLine(meta: HomeroomBotMeta): string | null {
  const n = Number(meta.issueNumber);
  const numbered = Number.isInteger(n) && n > 0;
  const what = (meta.changeTitle || meta.issueTitle || '').trim();
  const asked = askedPlain(meta.askedText);
  if (numbered) {
    return what && !(asked && same(what, asked))
      ? translate('messages:bot.ready.change.request', { number: String(n), title: what })
      : translate('messages:bot.ready.change.requestUntitled', { number: String(n) });
  }
  if (!what) return null;
  if (asked && same(what, asked)) return null;
  return what;
}

/**
 * Pure (#4537): where the card's line under the title links, the change's
 * page in the app: the session the card was sent for (`meta.sessionId`),
 * else the Try it action's. Null when there is no app slug or no positive
 * session id, so the line stays plain text, as older cards show it.
 */
export function changeLink(meta: HomeroomBotMeta, actions: HomeroomBotAction[] = []): string | null {
  const preview = actions.find((action) => action.type === 'preview' && typeof action.sessionId === 'number' && action.sessionId > 0);
  const sessionId = typeof meta.sessionId === 'number' && meta.sessionId > 0 ? meta.sessionId : preview?.sessionId;
  if (!meta.appSlug || !sessionId) return null;
  return changeHref(meta.appSlug, sessionId);
}

/**
 * Pure: what does not work, in plain words: "One thing isn’t working yet:
 * Tapping ‘mark as done’ ticks it off". Null when everything it tried works.
 */
export function brokenLine(ready: HomeroomBotReady | undefined): string | null {
  const said = (ready?.broken || []).filter((item) => typeof item === 'string' && item.trim());
  if (!said.length) return null;
  return translate('messages:bot.ready.broken', {
    count: said.length,
    problems: said.reduce((first, second) => translate('messages:bot.ready.brokenPair', { first, second })),
  });
}

/**
 * Pure (#6407): what the plan draws and this change does not, in red:
 * "Not what @evan's plan (version 3) draws: …". Null when it matches the
 * plan, or no plan was checked.
 */
export function offPlanLine(ready: HomeroomBotReady | undefined): string | null {
  const off = ready?.offPlan;
  const misses = (off?.misses || []).filter((miss) => typeof miss === 'string' && miss.trim());
  if (!misses.length) return null;
  const values = { misses: misses.join(' ') };
  return off?.author
    ? translate('messages:bot.ready.offPlan', { ...values, author: off.author, version: String(off.version ?? '') })
    : translate('messages:bot.ready.offPlanUnnamed', values);
}

/**
 * Pure: who it waits on, in a group: "Waiting for approval from you and
 * @ada" when it needs every one of them, "Needs 2 approvals from you, @priya
 * or @mo" when it needs fewer (./approval-words.ts waitingWords). Nothing on
 * a project of one, or when their Yes is the last needed.
 */
export function waitingLine(ready: HomeroomBotReady | undefined, canApprove: boolean): string | null {
  if (!ready?.group || ready.last) return null;
  return waitingWords({
    you: canApprove, names: ready.waitingOn, more: ready.more, missing: ready.missing, needed: ready.needed,
  });
}

/**
 * Pure: the day a change goes live if nobody objects, in the reader's own
 * clock, worded to follow "It goes live": "later today", "tomorrow", "on
 * Wednesday" within the week, else "on October 12". A day already past
 * (an old card, read later) is its date.
 */
export function liveDay(at: string, now: Date = new Date(Date.now()), locale?: string): LiveDay | null {
  const when = new Date(at);
  if (Number.isNaN(when.getTime())) return null;
  // Calendar days apart in the zone picked in Settings › Language (#6479),
  // else the device's; the day and date are written in it too.
  const days = dayNumber(when) - dayNumber(now);
  if (when.getTime() > now.getTime()) {
    if (days === 0) return { kind: 'today' };
    if (days === 1) return { kind: 'tomorrow' };
    if (days < 7) return { kind: 'weekday', weekday: new Intl.DateTimeFormat(locale, inZone({ weekday: 'long' })).format(when) };
  }
  return { kind: 'date', date: new Intl.DateTimeFormat(locale, inZone({ month: 'long', day: 'numeric' })).format(when) };
}

/** Which day it goes live, for the sentence that says so (APPROVED_LINES). */
export type LiveDay =
  | { kind: 'today' }
  | { kind: 'tomorrow' }
  | { kind: 'weekday'; weekday: string }
  | { kind: 'date'; date: string };

/**
 * "You approved it. It goes live …", one whole message per case: whose
 * approval is still needed (./approval-words.ts afterYesWords) by the day it
 * goes live anyway.
 */
const APPROVED_LINES: Record<AfterYes['who'] | 'none', Record<LiveDay['kind'] | 'none', string>> = {
  none: {
    none: 'messages:bot.ready.approved.none.none',
    today: 'messages:bot.ready.approved.none.today',
    tomorrow: 'messages:bot.ready.approved.none.tomorrow',
    weekday: 'messages:bot.ready.approved.none.weekday',
    date: 'messages:bot.ready.approved.none.date',
  },
  person: {
    none: 'messages:bot.ready.approved.person.none',
    today: 'messages:bot.ready.approved.person.today',
    tomorrow: 'messages:bot.ready.approved.person.tomorrow',
    weekday: 'messages:bot.ready.approved.person.weekday',
    date: 'messages:bot.ready.approved.person.date',
  },
  people: {
    none: 'messages:bot.ready.approved.people.none',
    today: 'messages:bot.ready.approved.people.today',
    tomorrow: 'messages:bot.ready.approved.people.tomorrow',
    weekday: 'messages:bot.ready.approved.people.weekday',
    date: 'messages:bot.ready.approved.people.date',
  },
  approvals: {
    none: 'messages:bot.ready.approved.approvals.none',
    today: 'messages:bot.ready.approved.approvals.today',
    tomorrow: 'messages:bot.ready.approved.approvals.tomorrow',
    weekday: 'messages:bot.ready.approved.approvals.weekday',
    date: 'messages:bot.ready.approved.approvals.date',
  },
  anyone: {
    none: 'messages:bot.ready.approved.anyone.none',
    today: 'messages:bot.ready.approved.anyone.today',
    tomorrow: 'messages:bot.ready.approved.anyone.tomorrow',
    weekday: 'messages:bot.ready.approved.anyone.weekday',
    date: 'messages:bot.ready.approved.anyone.date',
  },
};

/**
 * Pure: whose Yes it still needs, worded to follow "It goes live": "when
 * @ada approves too" when that is everybody it names, "after one more
 * approval from @priya or @mo" when any of them will do.
 */
function whoElse({ missing, waitingOn, more }: HomeroomBotGoesLive): AfterYes {
  return afterYesWords({ missing, names: waitingOn, more });
}

/**
 * Pure: what a card says once its person approved the change, from what
 * happens next (services/homeroom-bot-dm.js goesLiveAfterYes): "You approved
 * it. It goes live in a minute or two." when theirs was the last Yes needed;
 * "You approved it. It goes live when @ada approves too, or on Wednesday if
 * nobody objects." while it waits on others and its lazy-consensus clock
 * runs; "You approved it. It goes live after one more approval from @priya
 * or @mo, or on Wednesday if nobody objects." when either will do.
 */
export function approvedLine(next: HomeroomBotGoesLive, now: Date = new Date(Date.now()), locale?: string): string {
  if (next.soon) return translate('messages:bot.ready.approved.soon');
  // Its approvals are in, and its stored work state says what it still
  // waits on (a sync with main, its checks, GitHub): said in the row's own
  // words, never "in a minute or two".
  const status = next.waits ? waitsWords(next.waits) : '';
  if (status) return translate('messages:bot.ready.approved.waits', { status });
  const day = next.at ? liveDay(next.at, now, locale) : null;
  const who = next.missing ? whoElse(next) : null;
  return translate(APPROVED_LINES[who ? who.who : 'none'][day ? day.kind : 'none'], { ...(who ? who.values : {}), ...(day || {}) });
}

/** Pure: a stored work state's stage and line in its own words ("Approved · Waiting on GitHub's checks"), or '' with none. */
export function waitsWords(waits: HomeroomBotWaits): string {
  const words = waits.words;
  if (!words || !words.stage) return '';
  const stage = translate(words.stage.id, words.stage.values);
  const line = words.line ? translate(words.line.id, words.line.values) : '';
  return line ? translate('messages:bot.ready.approved.waitsOn', { stage, line }) : stage;
}

/**
 * Pure: what happens next when nothing newer says, from what the card was
 * sent with: an older card approved before cards said it, or a Yes whose
 * next step could not be read. No day: only the server knows its clock.
 */
export function goesLiveFromReady(ready: HomeroomBotReady | undefined): HomeroomBotGoesLive {
  if (!ready || ready.last || !ready.group) return { soon: true, at: null, missing: 0, waitingOn: [], more: 0 };
  // One fewer than the card was sent needing, theirs being in; a card sent
  // before cards said how many reads as everybody it names.
  const sent = countOf(ready.missing);
  const missing = sent !== null ? Math.max(sent - 1, 1) : Math.max(ready.waitingOn.length + ready.more, 1);
  return { soon: false, at: null, missing, waitingOn: ready.waitingOn, more: ready.more };
}

/**
 * What the line under a card that is not open says. `goesLive`: what happens
 * next, once it is approved. `release`: a merge of the platform's own app,
 * which waits for the platform's next release and says when ("Merged; goes
 * live in the next release (about 8 minutes)", ../../lib/release-eta.ts),
 * where a child app's goes live in a minute or two and says so now.
 */
export function readyLine(
  state: ReadyCardState, goesLive: HomeroomBotGoesLive | null = null, now: Date = new Date(Date.now()), locale?: string,
  release: unknown = null,
): string | null {
  if (state === 'live') return translate('messages:bot.ready.line.live');
  if (state === 'going_live') {
    const words = release ? releaseSentence(release, now.getTime()) : null;
    return words ? translate('messages:bot.ready.line.release', { release: words }) : translate('messages:bot.ready.line.goingLive');
  }
  if (state === 'withdrawn') return translate('messages:bot.ready.line.withdrawn');
  if (state === 'approved') return goesLive ? approvedLine(goesLive, now, locale) : translate('messages:bot.ready.line.approved');
  if (state === 'stale') return translate('messages:bot.ready.line.stale');
  if (state === 'updated') return translate('messages:bot.ready.line.updated');
  if (state === 'closed') return translate('messages:bot.ready.line.closed');
  return null;
}

/**
 * Pure (#5506): the line an open card says to someone who does not build on
 * its project, or null when they do (or it is not known yet).
 */
export function lookOnlyLine(
  meta: Pick<HomeroomBotMeta, 'appName' | 'appSlug'>,
  fresh: Pick<HomeroomBotReadyNow, 'state' | 'canBuild'> | null,
): string | null {
  if (fresh?.state !== 'open' || fresh.canBuild !== false) return null;
  const project = meta.appName || meta.appSlug || '';
  return project ? translate('messages:bot.ready.line.lookOnly', { project }) : translate('messages:bot.ready.line.lookOnlyUnnamed');
}

/**
 * Pure (#5506): the buttons an open card shows its reader, from the ones it
 * was sent with and what they can do now: no Approve for someone who does
 * not build on the project, and their Try it look-only; Withdraw it after
 * the rest when they may have the change withdrawn. Not on a first version:
 * withdrawing it would leave the project with nothing.
 */
export function openReadyActions(
  all: HomeroomBotAction[], meta: Pick<HomeroomBotMeta, 'firstVersion'>, fresh: HomeroomBotReadyNow | null, withdrawLabel: string,
): HomeroomBotAction[] {
  const lookOnly = fresh?.canBuild === false;
  const out = all
    .filter((action) => !(lookOnly && action.type === 'vote'))
    .map((action) => (lookOnly && action.type === 'preview' ? { ...action, readOnly: true, style: 'primary' as const } : action));
  const sessionId = all.find((action) => action.type === 'preview' && typeof action.sessionId === 'number')?.sessionId;
  if (fresh?.canWithdraw && sessionId && !meta.firstVersion) {
    out.push({ id: 'withdraw', label: withdrawLabel, style: 'secondary', type: 'withdraw', sessionId });
  }
  return out;
}

/**
 * Pure: which state a card is drawn in, from its message (`meta`, as it was
 * sent and as its updates since say), where its change stands now
 * (`fresh`, readyStates; null until read), and what happened on this device:
 * a Yes just cast here (`approved`), or a version found replaced (`stale`).
 * A card a newer version's card replaced stays that. Otherwise where the
 * change stands wins: live, going live or closed is what it is now, whatever
 * the card was sent saying.
 */
export function readyCardState({
  meta, fresh = null, approved = false, stale = false,
}: { meta: HomeroomBotMeta; fresh?: HomeroomBotReadyNow | null; approved?: boolean; stale?: boolean }): ReadyCardState {
  if (meta.status === 'closed' && meta.updated) return 'updated';
  if (fresh?.state === 'live') return 'live';
  if (fresh?.state === 'going_live') return 'going_live';
  if (fresh?.state === 'closed') return 'withdrawn';
  if (approved || (meta.status === 'answered' && meta.chosen === 'approve') || fresh?.approval?.approved) return 'approved';
  if (meta.status === 'closed') return 'closed';
  if (stale) return 'stale';
  return 'open';
}

/**
 * Pure: who a card waits on, as it stands now when that was read (`fresh`),
 * else as it was sent: the sent card's own shape, with the counts, the
 * names and whether the reader's Yes would be the last one needed brought
 * up to date.
 */
export function readyNow(ready: HomeroomBotReady | undefined, fresh: HomeroomBotReadyNow | null = null): HomeroomBotReady | undefined {
  if (!ready || !fresh?.approval) return ready;
  const { missing, needed, last, waitingOn, more } = fresh.approval;
  return { ...ready, missing, needed, last, waitingOn, more };
}

export interface ReadyCardViewProps {
  meta: HomeroomBotMeta;
  state: ReadyCardState;
  /** Where its change stands now (readyStates), when read: who it waits on, and what happens next. */
  fresh?: HomeroomBotReadyNow | null;
  /** The buttons to show: all of them when open; Try it alone when stale. */
  actions: HomeroomBotAction[];
  error?: string | null;
  busy?: boolean;
  onPress?: (action: HomeroomBotAction) => void;
  /** What happens next, from the Yes just cast here, until the message's own update says it. */
  goesLive?: HomeroomBotGoesLive | null;
  /** For a test: the moment and the locale the day it goes live is worded in. */
  now?: Date;
  locale?: string;
  /** 4 Dec 2026: the change the card is of, for its public thread and its nudge. */
  sessionId?: number | null;
  /** 4 Dec 2026: the nudge of the people it still waits on (./bot-nudge.tsx); none, no button. */
  nudge?: Nudge | null;
  /**
   * 10 Dec 2026 (pinned bar, plain card): as the one card of its change in a
   * private thread, the before and after pictures of the card that followed
   * the change there, and the change's one way out to its public thread
   * (./public-thread-link.tsx). With that link, the line under the title
   * stays words: the thread's one link says where the change is.
   */
  pictures?: ReactNode;
  publicLink?: string | null;
}

/**
 * Pure (4 Dec 2026, one thread, every step): what an approved card that
 * still waits on other people adds under its line: how many approvals are in
 * of how many it needs, and who a nudge would go to. Null for any other
 * card: one not approved by its reader, one with nothing left but going
 * live, or one whose approvals are in and waits on something else.
 */
export function waitingOnOthers(
  state: ReadyCardState, next: HomeroomBotGoesLive | null, needed: number | null,
): { yes: number | null; needed: number | null; names: string[]; more: number } | null {
  if (state !== 'approved' || !next || next.soon || next.waits || !(next.missing > 0)) return null;
  const total = needed !== null && needed >= next.missing ? needed : null;
  return {
    yes: total !== null ? total - next.missing : null,
    needed: total,
    names: next.waitingOn || [],
    more: Math.max(Number(next.more) || 0, 0),
  };
}

/**
 * Pure (4 Dec 2026): the change's public thread, from its card: its
 * request's page when the card names the request, else the change's own.
 */
export function publicThreadHref(meta: Pick<HomeroomBotMeta, 'appSlug' | 'issueNumber' | 'firstVersion' | 'sessionId'>, sessionId: number | null = null): string | null {
  if (!meta.appSlug) return null;
  const n = Number(meta.issueNumber);
  if (Number.isInteger(n) && n > 0 && !meta.firstVersion) return `#app/${encodeURIComponent(meta.appSlug)}/dev/issues/${n}`;
  const change = typeof meta.sessionId === 'number' && meta.sessionId > 0 ? meta.sessionId : sessionId;
  return change ? `#app/${encodeURIComponent(meta.appSlug)}/dev/proposals/${change}` : null;
}

/**
 * Pure (#4227): whether a card says something is under way right now, and
 * leads with the spinner instead of its check: going live, or approved with
 * nothing left but going live in a minute or two.
 */
export function readyMoving(state: ReadyCardState, next: HomeroomBotGoesLive | null): boolean {
  return state === 'going_live' || (state === 'approved' && !!next?.soon);
}

/** One card, from its message and its state: pure, so a test can draw every state. */
export function ReadyCardView({
  meta, state, actions, fresh = null, error = null, busy = false, onPress, goesLive = null, now, locale,
  sessionId = null, nudge = null, pictures = null, publicLink = null,
}: ReadyCardViewProps) {
  const t = useMessages('messages');
  const canApprove = actions.some((action) => action.type === 'vote');
  const waiting = state === 'open' ? waitingLine(readyNow(meta.ready, fresh), canApprove) : null;
  // What happens next: as read now, else as this device's Yes or the
  // message's own update said it, else from what the card was sent with.
  const next = fresh?.goesLive || meta.goesLive || goesLive || goesLiveFromReady(meta.ready);
  const broken = state === 'open' ? brokenLine(meta.ready) : null;
  const offPlan = state === 'open' ? offPlanLine(meta.ready) : null;
  const what = changeLine(meta);
  const changeUrl = what && !publicLink ? changeLink(meta, actions) : null;
  const asked = askedPlain(meta.askedText);
  // A merge of Homeroom itself counts down to the platform's next release.
  const release = state === 'going_live' ? fresh?.release || null : null;
  const tick = useReleaseNow(release);
  const line = readyLine(state, next, now || new Date(tick), locale, release) || (state === 'open' ? lookOnlyLine(meta, fresh) : null);
  // #4564: the request this card names — "Request #N: …", what changeLine
  // leads with — so a `#N` chip elsewhere in its block finds this card
  // (./ref-cards.tsx findRequestCard) when the block's lead row dropped its
  // own request card. Nothing visible; no key when the card names no request.
  const n = Number(meta.issueNumber);
  const requestKey = meta.appSlug && Number.isInteger(n) && n > 0 && !meta.firstVersion
    ? `${meta.appSlug}#${n}`
    : undefined;
  // 4 Dec 2026: approved by its reader and still waiting on others: how many
  // approvals are in, a nudge for the people it waits on, and its public thread.
  const others = waitingOnOthers(state, next, countOf(fresh?.approval?.needed) ?? countOf(meta.ready?.needed));
  const publicHref = others ? publicThreadHref(meta, sessionId) : null;
  const ended = state === 'withdrawn' || state === 'closed';
  const threadDone = useContext(ThreadDoneContext);
  return (
    <div
      className="mt-1 flex max-w-[480px] flex-col gap-2.5 rounded-2xl bg-[color:var(--messages-surface)] px-3 py-2.5"
      role="group"
      aria-label={readyTitle(meta)}
      data-bot-ready={state}
      data-bot-ready-request={requestKey}
    >
      <div className="flex items-center gap-3">
        {readyMoving(state, next) ? (
          <ProgressRing pct={0} title={t('messages:bot.ready.goingLive')} spinning trackClassName="dark:stroke-zinc-700" />
        ) : (
          <IconTile size="xs" className="h-[38px] w-[38px] rounded-full bg-[color:var(--brand-tint)] text-[color:var(--brand-ink)] dark:bg-[color:var(--brand-tint)] dark:text-[color:var(--brand-ink)]">
            <CheckIcon aria-hidden="true" />
          </IconTile>
        )}
        <div className="min-w-0 flex-1">
          <div className="text-[0.9375rem] font-semibold text-zinc-900 dark:text-zinc-100" data-bot-ready-title="">{readyTitle(meta)}</div>
          {what ? (
            <p className="line-clamp-2 text-[0.8125rem] leading-[1.125rem] text-zinc-500 dark:text-zinc-400" data-bot-ready-change="">
              {changeUrl ? <a href={changeUrl} className="underline underline-offset-2 hover:text-zinc-700 dark:hover:text-zinc-200" data-bot-ready-change-link="">{what}</a> : what}
            </p>
          ) : null}
          {asked ? <p className="line-clamp-2 text-[0.8125rem] leading-[1.125rem] text-zinc-500 dark:text-zinc-400" data-bot-ready-asked="">{t('messages:bot.ready.youAsked', { request: asked })}</p> : null}
          {offPlan ? <p className="text-[0.8125rem] leading-[1.125rem] text-red-700 dark:text-red-400" data-bot-ready-off-plan="">{offPlan}</p> : null}
          {broken ? <p className="text-[0.8125rem] leading-[1.125rem] text-red-700 dark:text-red-400" data-bot-ready-broken="">{broken}</p> : null}
          {waiting ? <p className="text-[0.8125rem] leading-[1.125rem] text-zinc-500 dark:text-zinc-400" data-bot-ready-waiting="">{waiting}</p> : null}
        </div>
      </div>
      {pictures}
      {/* The one link, once: approved and waiting on others, it is that row's (below).
          10 Dec 2026: a change withdrawn or closed ends here, so the thread's
          Mark done stands beside it (./private-thread-done.tsx). */}
      {(publicLink && !(others && publicHref)) || (ended && threadDone) ? (
        <div className="messages-bot-answers bot-plan-acts bot-ready-acts" data-bot-ready-links="">
          {publicLink && !(others && publicHref) ? <PublicThreadLink href={publicLink} hook={{ 'data-bot-ready-action': 'open' }} /> : null}
          {ended ? <ThreadDoneAction /> : null}
        </div>
      ) : null}
      {others && others.yes !== null && others.needed !== null ? (
        <p className="bot-ready-count" data-bot-ready-count="">{t('messages:ready.approvals', { yes: others.yes, count: others.needed })}</p>
      ) : null}
      {line ? <p className="messages-bot-answered" role="status">{line}</p> : null}
      {others && ((nudge && others.names.length) || publicHref) ? (
        <div className="messages-bot-answers bot-plan-acts" role="group" aria-label={t('messages:ready.waitingActs')} data-bot-ready-waiting-acts="">
          {nudge && others.names.length ? (
            <NudgeButton nudge={nudge} names={others.names} more={others.more} className="messages-bot-secondary" hook={{ 'data-bot-ready-action': 'nudge' }} />
          ) : null}
          {publicHref ? <a className="bot-plan-link" href={publicHref} data-bot-ready-action="open">{t('messages:ready.openPublic')}</a> : null}
        </div>
      ) : null}
      {others && nudge ? <NudgeSaid nudge={nudge} /> : null}
      {actions.length ? (
        // 10 Dec 2026: the card's quiet answers (Try it, Change something,
        // Withdraw it) are the plan card's outlined pills (app.css
        // .bot-plan-acts): filled with the card's own ground they read as bare
        // words beside the filled Approve. On a phone each is 44px tall.
        <div className="messages-bot-answers bot-plan-acts bot-ready-acts" role="group" aria-label={t('messages:bot.ready.choices')}>
          {actions.map((action) => (
            <button
              key={action.id}
              type="button"
              disabled={busy}
              className={action.style === 'primary' || actions.length === 1 ? 'messages-bot-primary' : 'messages-bot-secondary'}
              data-bot-ready-action={action.id}
              onClick={() => onPress?.(action)}
            >
              <span>{action.label}</span>
            </button>
          ))}
        </div>
      ) : null}
      {error ? <p className="text-sm text-red-700 dark:text-red-400" role="alert">{error}</p> : null}
    </div>
  );
}

/**
 * Open a change's preview over the chat, or its page when there is no
 * preview overlay to open. Also the strip's Try it (./bot-strip.tsx).
 */
export function tryChange(meta: Pick<HomeroomBotMeta, 'appSlug'>, sessionId: number, { readOnly = false }: { readOnly?: boolean } = {}) {
  const view = typeof window !== 'undefined' ? window.AppView : null;
  if (meta.appSlug && view && typeof view.ensureStaging === 'function') {
    // #5506: someone who does not build on the project opens the look-only
    // preview (its GET twin); the rebuilding POST would be refused them.
    void view.ensureStaging(sessionId, null, null, { readOnly, app: { slug: meta.appSlug } });
    return;
  }
  if (meta.appSlug) window.location.hash = `#app/${encodeURIComponent(meta.appSlug)}/dev/proposals/${sessionId}`;
}

export function BotReadyCard({ message, conversationId }: { message: ConversationMessage; conversationId: number }) {
  const meta = botMeta(message);
  // Where its change stands now, from the DM's activity read.
  const snap = useBotActivity();
  const fresh = snap.ready.get(message.id) || null;
  useEffect(() => { ensureBotActivity(); }, []);
  // What happened here, until the message's own update says it everywhere:
  // the Yes, and what the vote said happens next.
  const [approved, setApproved] = useState(false);
  const [goesLive, setGoesLive] = useState<HomeroomBotGoesLive | null>(null);
  const [stale, setStale] = useState<{ epoch: number | null; tried: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = useMessages('messages');
  // 4 Dec 2026: the change the card is of, for its nudge and its public
  // thread: the one it was sent for, else its Try it's or its Approve's.
  const changeId = (typeof meta?.sessionId === 'number' && meta.sessionId > 0 ? meta.sessionId : null)
    || (meta?.actions || []).find((action) => (action.type === 'preview' || action.type === 'vote') && typeof action.sessionId === 'number')?.sessionId
    || null;
  const nudge = useNudge(changeId);
  // 10 Dec 2026 (pinned bar, plain card): the one card of its change in a
  // private thread carries the pictures and links of the card that followed it.
  const thread = useThreadCards();
  const n = Number(meta?.issueNumber);
  const track = useTrackOf(thread.oneCard && meta?.appSlug && Number.isInteger(n) && n > 0 && !meta.firstVersion
    ? { appSlug: meta.appSlug, appName: meta.appName, issueNumber: n, firstVersion: false } : null);
  if (!meta?.ready) return null;
  const all = meta.actions || [];
  // #5483: a Yes cast here is kept for the page's lifetime, at the version it
  // was cast at (./bot-activity-store), so a card reopened before any read
  // says the vote — the chat unmounted the Yes this component held.
  const vote = all.find((action) => action.type === 'vote');
  const kept = vote && typeof vote.sessionId === 'number' ? approvedHere(vote.sessionId, vote.epoch ?? null) : null;

  const state = readyCardState({ meta, fresh, approved: approved || !!kept, stale: !!stale });
  // Stale: Try it, and Approve back (on the version it is at now) once
  // tried. Live: none, the news under it opens the app (#4228).
  const actions = state === 'open' ? openReadyActions(all, meta, fresh, t('messages:bot.ready.withdraw'))
    : state === 'stale' ? all.filter((action) => action.type === 'preview' || (stale?.tried && action.type === 'vote'))
      : [];

  async function press(action: HomeroomBotAction) {
    if (!meta) return;
    setError(null);
    if (action.type === 'preview' && action.sessionId) {
      tryChange(meta, action.sessionId, { readOnly: !!action.readOnly || fresh?.canBuild === false });
      if (stale) setStale({ ...stale, tried: true });
      return;
    }
    if (action.type === 'reply') {
      // Change something: quoted in the composer, its request's thread's
      // when the card is in one (store.quoteInComposer).
      quoteInComposer(message, conversationId);
      return;
    }
    if (action.type === 'withdraw' && action.sessionId) {
      const ok = await confirmAction({
        title: t('messages:bot.ready.withdrawConfirm.title'),
        message: t('messages:bot.ready.withdrawConfirm.message'),
        confirmLabel: t('messages:bot.ready.withdrawConfirm.confirm'),
        danger: true,
      });
      if (!ok) return;
      setBusy(true);
      const out = await api.withdrawChange(action.sessionId);
      setBusy(false);
      // Withdrawn: the card reads where its change stands again, closed now.
      if (out.ok) { await loadBotActivity(); return; }
      setError(out.error);
      return;
    }
    if (action.type === 'vote' && action.sessionId) {
      setBusy(true);
      const epoch = stale ? stale.epoch : (action.epoch ?? null);
      const out = await api.approveChange(action.sessionId, epoch);
      setBusy(false);
      if (out.ok) { noteApprovedHere(action.sessionId, epoch, out.goesLive || null); setGoesLive(out.goesLive || null); setApproved(true); setStale(null); return; }
      if (out.stale) { setStale({ epoch: out.epoch, tried: false }); return; }
      setError(out.error);
    }
  }

  const one = thread.oneCard && !meta.firstVersion;
  const shots = one && meta.appSlug && (track?.proposalId || changeId)
    ? { appSlug: meta.appSlug, proposalId: track?.proposalId || changeId, sessionId: track?.sessionId || changeId } : null;
  const publicLink = one ? publicThreadHref(meta, changeId) : null;
  return (
    <ReadyCardView
      meta={meta} state={state} actions={actions} fresh={fresh} error={error} busy={busy} goesLive={goesLive || kept?.goesLive || null}
      sessionId={changeId} nudge={changeId ? nudge : null}
      pictures={shots ? <TrackPictures track={shots} viewer /> : null} publicLink={publicLink}
      onPress={(action) => { void press(action); }}
    />
  );
}
