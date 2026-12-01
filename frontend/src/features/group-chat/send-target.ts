/**
 * Where a project chat's thread box sends its next message, when that is not
 * the page's own thread.
 *
 * Fix it on a request's page (../dev-board/topic/failed-checks.ts
 * fixInThread) writes a message to Homeroom bot about one of the request's
 * changes. The page's box posts to the request's discussion, but the bot can
 * update a change its author made in their own coding tool only when it is
 * asked in that change's own discussion (services/homeroom-bot-voice.js,
 * place 'session', #6537 takeover). So the box sends that one message to the
 * change's thread instead, which the request's page reads as part of its one
 * discussion (routes/chat.js selectStream), so it is still shown where it was
 * written.
 *
 * The target is kept per box (its draft scope) and is used once: by the next
 * message that still names Homeroom bot. A message that no longer names it
 * goes to the page's own thread, and the target is dropped either way.
 */

export interface SendThread {
  type: string;
  ref: number;
}

const BOT_MENTION = /(^|\s)@homeroom_bot\b/i;

const targets = new Map<string, SendThread>();

/** The next message from the box drawn for `scope` goes to `thread`. */
export function setSendTarget(scope: string, thread: SendThread | null): void {
  if (!scope) return;
  if (thread && thread.type && Number(thread.ref) > 0) targets.set(scope, { type: thread.type, ref: Number(thread.ref) });
  else targets.delete(scope);
}

/** Pure for a test: whether `content` names Homeroom bot with @. */
export function namesBot(content: string): boolean {
  return BOT_MENTION.test(String(content || ''));
}

/**
 * The thread a message from `scope` goes to: the target set for it when the
 * message still names Homeroom bot, else null (the page's own thread). The
 * target is used up either way.
 */
export function takeSendTarget(scope: string, content: string): SendThread | null {
  const target = targets.get(scope) || null;
  if (!target) return null;
  targets.delete(scope);
  return namesBot(content) ? target : null;
}
