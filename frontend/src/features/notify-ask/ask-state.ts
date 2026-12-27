/**
 * What the notification ask reads and writes (see ./decide.ts for the rules).
 *
 * Four reads, each made from an effect, never during a render:
 *   - the account's answers: GET /api/me/notification-asks, once per page
 *     and again after each answer;
 *   - the phone's permission, in the Homeroom app:
 *     NativeChrome.notifyAskPermission (public/js/native-chrome.js). A
 *     rejected read is explicitly unknown, so it draws no ask;
 *   - where the app can be got: GET /api/public/mobile-app;
 *   - this device: a phone (a store link) or a computer (a code to scan).
 * One write: POST /api/me/notification-asks, with the answer.
 *
 * What has been read is also kept as plain values (planAskNow), for a card
 * that has to be drawn with the page around it or not at all: they are asked
 * for as a project's page is read, before its hub is drawn (primeAsks).
 *
 * And one rule that is not the account's but the page's: one card per
 * moment (claimAsk), so a moment drawn in two places asks once.
 */

import { detectMobileOs, storeLabel, type MobileOs, type StoreUrls } from '../mobile-install/detect';
import {
  decideNotifyAsk,
  type AskAnswer,
  type AskPlan,
  type AskState,
  type AskSurface,
  type NotifyMoment,
  type OsPermission,
} from './decide';

interface NativePermission {
  isNative?: boolean;
  platform?: string | null;
  permission?: OsPermission;
  canRequest?: boolean;
  canOpenSettings?: boolean;
}

interface NotifyAskHost {
  NativeChrome?: {
    notifyAskPermission?(): Promise<NativePermission>;
    notifyWhenReady?(): Promise<{ outcome?: string; settings?: boolean }>;
  };
  usernode?: { isNative?: boolean; openNotificationSettings?(): Promise<unknown> };
  App?: { user?: { id?: unknown } | null };
  UITelemetry?: {
    attempt?(event: string, fields: Record<string, unknown>): unknown;
    outcome?(attempt: unknown, outcome: string, fields?: Record<string, unknown>): void;
  };
}

function host(): NotifyAskHost {
  return window as unknown as NotifyAskHost;
}

let answers: Promise<AskState | null> | null = null;
/** The answers once read, for planAskNow. */
let answersNow: AskState | null = null;
/** The account `answers` belong to: a page can outlive a session. */
let answersOf: unknown = null;

function viewer(): unknown {
  return typeof window === 'undefined' ? null : host().App?.user?.id ?? null;
}

function keepAnswers(state: AskState | null): void {
  answers = state ? Promise.resolve(state) : null;
  answersNow = state;
  answersOf = viewer();
}

function asState(body: unknown): AskState | null {
  const b = body as Partial<AskState> | null;
  if (!b || !Array.isArray(b.asks)) return null;
  return { asks: b.asks, phone: b.phone === true, email: b.email === true };
}

/**
 * How a read made ahead of its card is sent. Over HTTP/1.1 a browser opens
 * about six connections at a time to one server; when they are all taken,
 * a low-priority read waits behind the page's own.
 */
const AHEAD = { priority: 'low' } as const;

/** The account's answers, read once per page (null: signed out, or unread). */
export function readAskState(ahead = false): Promise<AskState | null> {
  if (answers && answersOf !== viewer()) keepAnswers(null);
  if (!answers) {
    const read = fetch('/api/me/notification-asks', { credentials: 'same-origin', ...(ahead ? AHEAD : {}) })
      .then((res) => (res.ok ? res.json() : null))
      .then(asState)
      .catch(() => null);
    answers = read;
    answersOf = viewer();
    // An unread answer is read again next time rather than kept.
    void read.then((state) => {
      if (answers !== read) return;
      answersNow = state;
      if (!state) answers = null;
    });
  }
  return answers;
}

/**
 * Record an answer. Best effort: an unrecorded answer is asked again next
 * page. On this page it holds from the tap, so a hub drawn again before the
 * server has answered does not ask a second time.
 */
export async function recordAsk(surface: AskSurface, moment: NotifyMoment, answer: AskAnswer): Promise<void> {
  if (answersNow) {
    const others = answersNow.asks.filter((a) => a.surface !== surface || a.moment !== moment);
    keepAnswers({ ...answersNow, asks: [...others, { surface, moment, answer }] });
  }
  try {
    const res = await fetch('/api/me/notification-asks', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ surface, moment, answer }),
    });
    const state = res.ok ? asState(await res.json()) : null;
    if (state) keepAnswers(state);
  } catch (err) {
    console.warn('[notify-ask] answer not recorded:', err);
  }
}

let storeUrls: Promise<StoreUrls | null> | null = null;
/** The store links once read, for planAskNow. */
let storeUrlsNow: StoreUrls | null = null;

function readStoreUrls(ahead = false): Promise<StoreUrls | null> {
  if (!storeUrls) {
    const read = fetch('/api/public/mobile-app', ahead ? AHEAD : undefined)
      .then((res) => (res.ok ? res.json() : null))
      .then((body: StoreUrls | null) => (body && typeof body === 'object' ? body : null))
      .catch(() => null);
    storeUrls = read;
    // A read that failed is made again next time rather than kept.
    void read.then((urls) => {
      if (storeUrls !== read) return;
      storeUrlsNow = urls;
      if (!urls) storeUrls = null;
    });
  }
  return storeUrls;
}

/**
 * The phone's permission as last read, and when, for planAskNow. It can
 * change outside this page, so a reading is used for PHONE_FRESH_MS and no
 * longer, and not once the app has been left (for the phone's settings, say).
 */
let phoneNow: { reading: NativePermission; at: number } | null = null;
export const PHONE_FRESH_MS = 30_000;
function forgetPhone(): void { phoneNow = null; }

/** When the phone was last asked, so parts of one page mounting together ask once. */
let phoneAsked = 0;
const PHONE_SHARED_MS = 5_000;

/** In the Homeroom app: the phone's permission, read afresh every time. */
async function readPhone(): Promise<NativePermission> {
  const chrome = host().NativeChrome;
  if (!chrome || typeof chrome.notifyAskPermission !== 'function') return { isNative: true };
  phoneAsked = Date.now();
  const read = await chrome.notifyAskPermission()
    .catch((): NativePermission => ({ isNative: true, permission: null, canRequest: false }));
  phoneNow = { reading: read, at: Date.now() };
  if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', forgetPhone, { once: true });
  return read;
}

function inApp(): boolean {
  return host().usernode?.isNative === true;
}

/** Only an http(s) link is ever an href: the URLs are an admin's free text. */
function safeUrl(raw: string | null | undefined): string | null {
  const value = (raw || '').trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? value : null;
  } catch {
    return null;
  }
}

/** One store to send a person to: its link and what to call it (a message id). */
export interface StoreLink { os: MobileOs; url: string; label: string }

/**
 * Where this device gets the app. On a phone, its own store's link; on a
 * computer, every store there is, for the sheet's code to scan
 * (`/get-app`, which sends the phone that scans it to its own store).
 *
 * A TestFlight invite counts here, unlike in the install banner: the ask
 * is made only to people who are already in, and the "You're in" email
 * sends them to that same TestFlight link. Its label says it is TestFlight.
 */
export function appLinks(urls: StoreUrls | null, os: MobileOs | null): StoreLink[] {
  if (!urls) return [];
  const all: MobileOs[] = os ? [os] : ['ios', 'android'];
  const links: StoreLink[] = [];
  for (const which of all) {
    const url = safeUrl(urls[which]);
    if (url) links.push({ os: which, url, label: storeLabel(which, url) });
  }
  return links;
}

export interface AskContext {
  plan: AskPlan;
  native: NativePermission;
  /** On the web: this device's phone OS, or null on a computer. */
  os: MobileOs | null;
  links: StoreLink[];
}

function contextOf(moment: NotifyMoment, state: AskState | null, native: NativePermission, urls: StoreUrls | null): AskContext {
  const isNative = inApp();
  const os = isNative ? null : detectMobileOs(navigator.userAgent, navigator.maxTouchPoints || 0);
  const links = appLinks(urls, os);
  const plan = decideNotifyAsk({
    moment,
    state,
    native: isNative,
    permission: native.permission ?? null,
    canRequest: native.canRequest === true,
    appToGet: links.length > 0,
  });
  return { plan, native, os, links };
}

/** Everything the ask needs, and whether to ask. Never throws. */
export async function planAsk(moment: NotifyMoment): Promise<AskContext> {
  const isNative = inApp();
  const [state, native, urls] = await Promise.all([
    readAskState(),
    isNative ? readPhone() : Promise.resolve({ isNative } as NativePermission),
    isNative ? Promise.resolve(null) : readStoreUrls(),
  ]);
  return contextOf(moment, state, native, urls);
}

/**
 * Start what the ask needs before the page it belongs to is drawn, for
 * somebody signed in. No page waits for it, and what has been read on this
 * page already is not asked for again. Settles when what it started is in.
 */
export async function primeAsks(): Promise<void> {
  if (viewer() === null) return;
  const reads: Promise<unknown>[] = [readAskState(true)];
  if (!inApp()) reads.push(readStoreUrls(true));
  else if (Date.now() - phoneAsked > PHONE_SHARED_MS) reads.push(readPhone());
  await Promise.all(reads);
}

/** planAsk from what has been read already, or null while any of it has not. */
export function planAskNow(moment: NotifyMoment): AskContext | null {
  if (!answersNow || answersOf !== viewer()) return null;
  if (!inApp()) return storeUrlsNow ? contextOf(moment, answersNow, { isNative: false }, storeUrlsNow) : null;
  if (!phoneNow || Date.now() - phoneNow.at > PHONE_FRESH_MS) return null;
  return contextOf(moment, answersNow, phoneNow.reading, null);
}

/** What the phone said: allowed, refused, not the Homeroom app, or unreadable. */
export type AskOutcome = 'granted' | 'denied' | 'no-app' | 'unknown';

/** One read of the phone's notification permission, swallowed if it fails. */
interface PermissionReading {
  permission: OsPermission;
  /** This build has a way to Homeroom's notification settings. */
  canOpenSettings: boolean;
}

async function rereadPermission(chrome: NonNullable<NotifyAskHost['NativeChrome']>): Promise<PermissionReading> {
  try {
    if (typeof chrome.notifyAskPermission !== 'function') return { permission: null, canOpenSettings: false };
    const reading = await chrome.notifyAskPermission();
    return {
      permission: reading?.permission ?? null,
      canOpenSettings: reading?.canOpenSettings === true,
    };
  } catch {
    return { permission: null, canOpenSettings: false };
  }
}

/** How long a tap waits for the phone's own answer before reading once more. */
export const ASK_OS_LIMIT_MS = 60_000;

/**
 * `promise`, or null when it has not settled within `ms`. A rejection is the
 * same nothing: the caller reads the permission again. The timer is cleared
 * the moment the answer lands, so a late answer is simply ignored.
 */
function withinLimit<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      () => { clearTimeout(timer); resolve(null); },
    );
  });
}

/**
 * The OS prompt, in the Homeroom app (NativeChrome.notifyWhenReady: the
 * platform's own prompt, then push registration and this phone's Activity
 * notifications on). Resolves the phone's outcome, and whether a refusal can
 * be undone from the OS settings page.
 *
 * The outcome is kept apart on purpose: only a real refusal may be drawn as
 * notifications being off. A missing bridge is 'no-app'; an answer that
 * cannot be read is 'unknown', so the card can stop asking without guessing.
 *
 * A 'granted' answer is trusted. Anything else, a refusal, an unreadable
 * answer, or no answer at all within ASK_OS_LIMIT_MS (a bridge that never
 * settles), is read once more before it is trusted, since a grant can land
 * just after the phone's watch ended or its answer was lost: granted becomes
 * 'granted', denied stays 'denied' (with a way to the settings page), and
 * anything else is 'unknown'. Never throws.
 */
export async function askOs(limitMs: number = ASK_OS_LIMIT_MS): Promise<{ outcome: AskOutcome; settings: boolean }> {
  const chrome = host().NativeChrome;
  if (!chrome || typeof chrome.notifyWhenReady !== 'function') return { outcome: 'no-app', settings: false };
  // The phone is about to be asked: what it said before no longer holds.
  phoneNow = null;
  try {
    const answer = await withinLimit(chrome.notifyWhenReady(), limitMs);
    const outcome = answer?.outcome;
    if (outcome === 'granted') return { outcome: 'granted', settings: false };
    if (outcome === 'no-app') return { outcome: 'no-app', settings: false };
    const settings = answer?.settings === true;
    const again = await rereadPermission(chrome);
    if (again.permission === 'granted') return { outcome: 'granted', settings: false };
    if (again.permission === 'denied') {
      return { outcome: 'denied', settings: settings || again.canOpenSettings };
    }
    return { outcome: 'unknown', settings: again.canOpenSettings };
  } catch {
    return { outcome: 'unknown', settings: false };
  }
}

/** The OS settings page for Homeroom's notifications (a refusal's way back). */
export function openNotificationSettings(): void {
  void host().usernode?.openNotificationSettings?.()?.catch?.(() => {});
}

/**
 * services/ui-telemetry.js push_permission, as the made screen's ask counts
 * it, on the `notify_ask` screen: success, failure (refused), cancelled (Not
 * now).
 */
export function askTelemetry(): { done(outcome: string, fields?: Record<string, unknown>): void } {
  const telemetry = host().UITelemetry;
  const attempt = telemetry && typeof telemetry.attempt === 'function'
    ? telemetry.attempt('push_permission', { screen: 'notify_ask' }) : null;
  return {
    done(outcome, fields) {
      if (attempt && telemetry && typeof telemetry.outcome === 'function') telemetry.outcome(attempt, outcome, fields);
    },
  };
}

const held = new Set<NotifyMoment>();

/**
 * One card per moment: the first to claim a moment holds it until it lets
 * go, so a moment drawn in two places at once (two composers) asks once.
 * Per moment, not per page: the shell keeps every screen mounted while it is
 * hidden, so a page-wide hold let a project hub's card, left on a hidden
 * screen, silence "Hear when they answer?" in Messages. Resolves a release
 * function, or null when this moment's card is up elsewhere.
 */
export function claimAsk(moment: NotifyMoment): (() => void) | null {
  if (held.has(moment)) return null;
  held.add(moment);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    held.delete(moment);
  };
}

/** Tests only: forget what this page has read and claimed. */
export function resetAskStateForTests(): void {
  keepAnswers(null);
  storeUrls = null;
  storeUrlsNow = null;
  phoneNow = null;
  phoneAsked = 0;
  held.clear();
}
