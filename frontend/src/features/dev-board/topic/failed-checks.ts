/**
 * A change's failed checks, said and fixed from its own page: the Testing
 * card (./change-head.tsx) and the Checks step under Details
 * (./topic-head.tsx).
 *
 * - The plain-words sentence for a failed run, read from
 *   GET /api/sessions/:id/checks-explanation (services/checks-explanation.js)
 *   once per run and language for the whole page, so the card and the step
 *   share one read. Until it answers, and when it has nothing, both show the
 *   failure's own words (app-view.js `_failureInWords`). Read in an effect:
 *   the first render is the failure's own words on the server and in the
 *   browser alike.
 * - Fix it: a message to Homeroom bot in the page's own reply box, ready for
 *   its author to send, asking it to fix what failed (fixInThread). On a
 *   request's page that carries the change it goes to the change's own
 *   thread (../../group-chat/send-target.ts), where the bot may update it.
 *   "Ask privately instead" keeps the viewer's private thread with the bot
 *   about the change (askFixPrivately).
 */

import { useEffect, useSyncExternalStore } from 'react';

import { getLanguage, t as translate } from '../../../lib/i18n/runtime';
import { putInComposer } from '../../messages/composer';
import { shownChatScope } from '../../group-chat/composer';
import { setSendTarget } from '../../group-chat/send-target';
import { readFixFlag } from '../../../lib/fix-flag';
import type { ChecksExplainView, FixChecksView } from './model';

const listeners = new Set<() => void>();
const notify = () => { for (const listener of [...listeners]) listener(); };
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

// ── The sentence ─────────────────────────────────────────────────────

/** Run and language → the sentence, or null once read with none. */
const explained = new Map<string, string | null>();
const reading = new Set<string>();

/** `&demo=1` on a staging ?demo=1 page, whose mock changes answer for themselves. */
function demoQS(): string {
  const av = typeof window === 'undefined' ? null : (window as any).AppView;
  return av && typeof av._demoQS === 'function' && av._demoQS() ? '&demo=1' : '';
}

function readExplanation(ex: ChecksExplainView, language: string, key: string) {
  if (explained.has(key) || reading.has(key)) return;
  reading.add(key);
  fetch(`/api/sessions/${ex.id}/checks-explanation?lang=${encodeURIComponent(language)}${demoQS()}`, {
    credentials: 'same-origin',
    cache: 'no-store',
  })
    .then((response) => (response.ok ? response.json() : null))
    .then((body) => {
      const text = body && typeof body.explanation === 'string' ? body.explanation.trim() : '';
      explained.set(key, text || null);
    })
    .catch(() => { explained.set(key, null); })
    .finally(() => {
      reading.delete(key);
      notify();
    });
}

/** The model's sentence for this run, or null while it is read and when there is none. */
export function useChecksExplanation(ex: ChecksExplainView | null | undefined): string | null {
  const language = getLanguage() || 'en';
  const key = ex ? `${ex.id}|${ex.at}|${language}` : '';
  const text = useSyncExternalStore(subscribe, () => (key ? explained.get(key) ?? null : null), () => null);
  useEffect(() => {
    if (ex && key) readExplanation(ex, language, key);
  }, [key]);
  return text;
}

// ── Fix it ───────────────────────────────────────────────────────────

/** Homeroom bot's handle: an @ of it in a thread is a mention of the bot. */
const BOT_HANDLE = 'homeroom_bot';

/**
 * Pure: the ready message Fix it writes, "@homeroom_bot please fix what
 * failed in PR 12: Home loads.", naming the first failing check when there is
 * one. The handle is not translated: it is what makes it a mention.
 */
export function fixMessage(fix: FixChecksView, t: (id: string, values?: Record<string, unknown>) => string = translate): string {
  const test = String(fix.failing || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const number = fix.prNumber || null;
  const words = number
    ? (test ? t('project:topic.change.gate.fixAsk', { number, test }) : t('project:topic.change.gate.fixAskChecks', { number }))
    : (test ? t('project:topic.change.gate.fixAskUnnumbered', { test }) : t('project:topic.change.gate.fixAskChecksUnnumbered'));
  return `@${BOT_HANDLE} ${words}`;
}

/**
 * Pure: what the box holds once Fix it wrote in it. An empty box takes the
 * message; words already typed stay, with the message after them, unless the
 * message is already there.
 */
export function withFixMessage(existing: string, message: string): string {
  const typed = String(existing || '');
  if (!typed.trim()) return message;
  if (typed.includes(message)) return typed;
  return `${typed.trimEnd()}\n${message}`;
}

function appSlug(): string {
  const av = typeof window === 'undefined' ? null : (window as any).AppView;
  return (av && av.appData && av.appData.slug) || '';
}

/**
 * Fix it, in the thread: the page's own reply box, scrolled into view, with
 * the ready message in it and the caret at its end. Nothing is sent: the
 * author sends it, or changes it first. On the change's own page the box
 * posts to its thread already; on a request's page that carries the change,
 * that one message goes to the change's thread, which the request's page
 * shows as part of its discussion. False when no reply box for this change
 * is on the page.
 */
export function fixInThread(fix: FixChecksView): boolean {
  if (typeof document === 'undefined') return false;
  const slug = appSlug();
  const scope = shownChatScope('thread');
  const input = document.getElementById('gc-thread-input') as HTMLTextAreaElement | null;
  if (!slug || !scope || !input || !input.isConnected || !input.getClientRects().length) return false;
  const key = String(scope);
  if (key === `app:${slug}:session:${fix.changeId}`) setSendTarget(key, null);
  else if (key.startsWith(`app:${slug}:issue:`)) setSendTarget(key, { type: 'session', ref: fix.changeId });
  else return false;
  if (!putInComposer(scope, withFixMessage(input.value, fixMessage(fix)))) return false;
  const form = document.getElementById('gc-thread-form');
  try { (form || input).scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { /* an old browser: the focus is enough */ }
  return true;
}

/**
 * Ask privately instead: the viewer's thread with Homeroom bot about the
 * change, started or found (app-view.js `askBotForChanges`).
 */
export function askFixPrivately(fix: FixChecksView): void {
  (window as any).AppView?.askBotForChanges?.(fix.changeId, fix.title ?? null, fix.prNumber);
}

/**
 * Fix it: the message in the thread when Homeroom bot can update the change
 * from there (`inThread`: made in its author's own coding tool), else, and
 * when the page has no reply box for it, the private thread.
 */
export function askFix(fix: FixChecksView): void {
  if (fix.inThread && fixInThread(fix)) return;
  askFixPrivately(fix);
}

// ── Fix it from the address ──────────────────────────────────────────
//
// The Homeroom bot tab's Fix it opens the change's page with `?fix=<change
// id>` after its route (features/ai/index.tsx). The page reads it once: the
// flag leaves the address at once, and the first Fix it drawn for that change
// writes its message, when the change's thread is where the bot can fix it.

const FLAG_MS = 30000;
let flagged: { changeId: number; at: number } | null = null;

/**
 * The flag, once: as the router held it (public/js/app.js restoreFromHash,
 * which rewrites the route without it), else still in the address.
 */
function takeFlag(): void {
  if (typeof window === 'undefined') return;
  const w = window as any;
  const held = w.__usernodeFixFlag;
  if (held && Number(held.changeId) > 0) {
    w.__usernodeFixFlag = null;
    flagged = { changeId: Number(held.changeId), at: Number(held.at) || Date.now() };
    notify();
    return;
  }
  const where = window.location;
  const read = where ? readFixFlag(where.hash) : null;
  if (!read) return;
  try {
    history.replaceState(history.state, '', `${where.pathname}${where.search}${read.rest}`);
  } catch { /* the flag stays in the address; it is read once all the same */ }
  flagged = { changeId: read.changeId, at: Date.now() };
  notify();
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('usernode:fix-flag', takeFlag);
  window.addEventListener('hashchange', takeFlag);
}

/**
 * Write the message once the page's reply box is drawn: the page's
 * discussion and its box arrive a moment after its card. One wait at a time,
 * for the page, not for the component that started it.
 */
let waiting: number | null = null;
function fixWhenReady(fix: FixChecksView): void {
  if (waiting != null) window.clearInterval(waiting);
  let tries = 0;
  const attempt = () => {
    tries += 1;
    if (fixInThread(fix) || tries >= 40) {
      if (waiting != null) window.clearInterval(waiting);
      waiting = null;
      return true;
    }
    return false;
  };
  if (attempt()) return;
  waiting = window.setInterval(attempt, 250);
}

/**
 * The bot tab's Fix it, on the page it opened: the first Fix it drawn for the
 * flagged change writes its message, once the page's reply box is there.
 * Nothing in the first render: it is read in an effect.
 */
export function useFixFromAddress(fix: FixChecksView | null | undefined): void {
  const want = useSyncExternalStore(subscribe, () => flagged, () => null);
  useEffect(() => { if (fix?.inThread) takeFlag(); }, [fix?.inThread]);
  useEffect(() => {
    // One Fix it takes it: the card and its foot may both be drawn.
    if (!fix || !want || want !== flagged || want.changeId !== fix.changeId) return undefined;
    flagged = null;
    if (Date.now() - want.at > FLAG_MS || !fix.inThread) return undefined;
    fixWhenReady(fix);
    return undefined;
  }, [want, fix?.changeId]);
}
