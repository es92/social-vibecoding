/**
 * Verifying an account: the sheet a refused public vote opens, and the body
 * Home's card (../home/verify-card.tsx) draws too.
 *
 * #4378: it is asked only at a public step, never right after sign-in:
 *
 *   - a vote on a public app (VOTE_COPY, below);
 *   - making a project public (MAKE_PUBLIC_COPY: the hub's "Make it public",
 *     ../dev-board/workshop/community-card.tsx, whose route answers
 *     identity_required too);
 *   - #6632: asking Homeroom bot for something while it works for verified
 *     accounts only (BOT_COPY; ../../lib/bot-verify-required.ts opens it for
 *     a press the server refused with `bot_verify_required`). That rule is
 *     the bot's own, with its own list of what counts, which the sheet
 *     names; the phone is offered only when it is on that list.
 *
 * Closing the sheet, or its "Not now", records here that the person was
 * asked (ASKED_KEY, kept like the Home card's own dismissal), and only then
 * does Home's card show.
 *
 * With the verified-identity rule on (Admin, Limits; schema.sql
 * identity_needed), a vote on a public app counts only from a verified
 * account (a phone, GitHub AND X, or zkPassport) or one let in before the
 * rule was switched on, and only those get the full AI budget. The vote
 * routes refuse anybody else with `identity_required`
 * (services/communities.js identityVoteRefusal), and the Vote buttons
 * (public/js/app-view.js _castOn) open this instead of a
 * toast nobody can act on:
 *
 *   - the phone, when the server offers phone sign-in: #4080's add-a-phone
 *     card (./add-phone.tsx), whose /api/auth/phone-link/verify links the
 *     number to this account. Verified, the vote is cast again.
 *   - GitHub and X, always: both linked in Settings is verified too.
 *
 * The kit owns the sheet (PlatformUI.sheet); React owns what is in it, a
 * legacy portal mounted on open and dropped on dismiss, the seam
 * ../header/node-pill-sheet.tsx uses. Published on
 * window.UsernodeReact.verifyIdentity for the legacy callers.
 */

import { useEffect, useState } from 'react';

import { RichMessage, useMessages } from '../../lib/i18n/react';
import { mountLegacyPortal, unmountLegacyPortal } from '../../lib/legacy-portals';
import { AddPhoneCard } from './add-phone';
import { waitlistOptions } from './waitlist-shared';


const QUIET = 'py-1 text-[15px] font-medium text-violet-700 dark:text-violet-400 hover:underline';

export type VerifyCopy = {
  title: string;
  /** Under the title, with the phone offered. */
  lead: string;
  /** Under the title, without it: why, before "Link both GitHub and X". */
  reason: string;
};

/** A sheet's own copy as message ids, read when the sheet renders. */
export type VerifyCopyIds = { title: string; lead: string; reason: string };

export const VOTE_COPY: VerifyCopyIds = {
  title: 'auth:verify.vote.title',
  lead: 'auth:verify.vote.lead',
  reason: 'auth:verify.vote.reason',
};

export const MAKE_PUBLIC_COPY: VerifyCopyIds = {
  title: 'auth:verify.public.title',
  lead: 'auth:verify.public.lead',
  reason: 'auth:verify.public.reason',
};

/** #6632: Homeroom bot works for verified accounts. `{{signals}}` is what counts, as a list. */
export const BOT_COPY: VerifyCopyIds = {
  title: 'auth:verify.bot.title',
  lead: 'auth:verify.bot.lead',
  reason: 'auth:verify.bot.reason',
};

/** The signals an admin can tick for the bot's rule, and each one's name in a sentence. */
const BOT_SIGNAL_IDS: Record<string, string> = {
  phone: 'auth:verify.bot.signal.phone',
  x: 'auth:verify.bot.signal.x',
  github: 'auth:verify.bot.signal.github',
  github_x_age: 'auth:verify.bot.signal.githubXAge',
  zkpassport: 'auth:verify.bot.signal.zkpassport',
  oauth: 'auth:verify.bot.signal.oauth',
  email: 'auth:verify.bot.signal.email',
};

/** The minimum age of both accounts for github_x_age when nothing says (homeroom-bot-verified.js). */
export const DEFAULT_MIN_ACCOUNT_AGE_DAYS = 365;

/**
 * "a phone number, X or GitHub", in the page's language. `minAccountAgeDays`
 * is how old both accounts must be for github_x_age.
 */
export function botSignalList(signals: readonly string[], t: (id: string, params?: Record<string, unknown>) => string,
  minAccountAgeDays: number = DEFAULT_MIN_ACCOUNT_AGE_DAYS): string {
  const names = signals.filter((signal) => BOT_SIGNAL_IDS[signal]).map((signal) => (signal === 'github_x_age'
    ? t(BOT_SIGNAL_IDS[signal], { count: minAccountAgeDays })
    : t(BOT_SIGNAL_IDS[signal])));
  try {
    const lang = (typeof document !== 'undefined' && document.documentElement.lang) || undefined;
    return new Intl.ListFormat(lang, { style: 'long', type: 'disjunction' }).format(names);
  } catch {
    return names.join(', ');
  }
}

/** This device: the person was asked at a public step and closed it. Home's card shows after that. */
export const ASKED_KEY = 'usernode:verify-asked';
export const ASKED_EVENT = 'usernode:verify-asked';

export function wasAskedHere(): boolean {
  try { return localStorage.getItem(ASKED_KEY) === '1'; } catch { return false; }
}

function noteAsked(): void {
  try { localStorage.setItem(ASKED_KEY, '1'); } catch { /* the card waits for the next ask */ }
  try { window.dispatchEvent(new Event(ASKED_EVENT)); } catch { /* no listener to tell */ }
}

/** Whether the shell's copy of the account says the verified-identity rule holds it. */
export function identityNeededHere(): boolean {
  if (typeof window === 'undefined') return false;
  const app = (window as unknown as { App?: { user?: { identityNeeded?: boolean } | null } }).App;
  return app?.user?.identityNeeded === true;
}

export function VerifyIdentityBody({ phoneOffered, copy: given, className = 'px-4 pb-5', linkId, note, onVerified, onSettings, onNotNow }: {
  phoneOffered: boolean;
  copy?: VerifyCopy;
  /** A line under the Settings line, such as how old linked accounts must be. */
  note?: string | null;
  /** The line that sends them to Settings, instead of "Link both GitHub and X"; null for none. */
  linkId?: string | null;
  className?: string;
  onVerified: () => void;
  onSettings: () => void;
  /** A way past it, where the sheet or the card offers one. */
  onNotNow?: () => void;
}) {
  const t = useMessages('auth');
  // A caller's copy is already in the language on screen; the default is the vote's.
  const copy = given || { title: t(VOTE_COPY.title), lead: t(VOTE_COPY.lead), reason: t(VOTE_COPY.reason) };
  return (
    <div data-verify-identity="" className={className}>
      {phoneOffered ? (
        <AddPhoneCard groups={[]} title={copy.title} lead={copy.lead} onJoined={() => onVerified()} />
      ) : (
        <section className="mt-3 rounded-2xl bg-white dark:bg-zinc-900 p-5 text-start">
          <h2 className="text-[17px] font-[650] text-zinc-900 dark:text-zinc-100">{copy.title}</h2>
          <p className="mt-1 text-[15px] leading-snug text-zinc-500 dark:text-zinc-400">{copy.reason}</p>
        </section>
      )}
      {linkId === null ? null : (
        <p className="mt-3 text-center text-[14px] text-zinc-500 dark:text-zinc-400">
          <RichMessage id={linkId || (phoneOffered ? 'auth:verify.linkAccountsInstead' : 'auth:verify.linkAccounts')} components={[
          <a href="#settings/linked-accounts" data-verify-identity-settings="" onClick={() => onSettings()} className="font-medium text-violet-700 dark:text-violet-400 hover:underline" />,
          ]} />
        </p>
      )}
      {note ? (
        <p className="mt-2 text-center text-[13px] text-zinc-500 dark:text-zinc-400" data-verify-identity-note="">{note}</p>
      ) : null}
      {onNotNow ? (
        <div className="mt-1 flex justify-center">
          <button type="button" data-verify-identity-not-now="" className={QUIET} onClick={() => onNotNow()}>{t('auth:verify.notNow')}</button>
        </div>
      ) : null}
    </div>
  );
}

/** The sheet's contents, once the options say whether phone sign-in is offered. */
function VerifySheet({ copy, botSignals, minAccountAgeDays = DEFAULT_MIN_ACCOUNT_AGE_DAYS, onVerified, onSettings, onNotNow }: {
  copy: VerifyCopyIds;
  /** #6632: the bot's rule, with what counts for it; the phone and the Settings line follow the list. */
  botSignals?: readonly string[];
  /** How old both GitHub and X must be, when github_x_age counts. */
  minAccountAgeDays?: number;
  onVerified: () => void;
  onSettings: () => void;
  onNotNow?: () => void;
}) {
  const t = useMessages('auth');
  const [phoneOffered, setPhoneOffered] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void waitlistOptions().then((options) => { if (live) setPhoneOffered(options?.phone_sign_in === true); });
    return () => { live = false; };
  }, []);
  if (phoneOffered === null) return null;
  if (botSignals) {
    const params = { signals: botSignalList(botSignals, t, minAccountAgeDays) };
    const phone = phoneOffered && botSignals.includes('phone');
    const aged = botSignals.includes('github_x_age');
    const linkable = aged || botSignals.includes('x') || botSignals.includes('github');
    return (
      <VerifyIdentityBody
        phoneOffered={phone}
        copy={{ title: t(copy.title), lead: t(copy.lead, params), reason: t(copy.reason, params) }}
        linkId={linkable ? (phone ? 'auth:verify.bot.linkAccountInstead' : 'auth:verify.bot.linkAccount') : null}
        note={aged ? t('auth:verify.bot.accountAgeNote', { count: minAccountAgeDays }) : null}
        onVerified={onVerified}
        onSettings={onSettings}
        onNotNow={onNotNow}
      />
    );
  }
  return <VerifyIdentityBody phoneOffered={phoneOffered} copy={{ title: t(copy.title), lead: t(copy.lead), reason: t(copy.reason) }} onVerified={onVerified} onSettings={onSettings} onNotNow={onNotNow} />;
}

type SheetKit = { sheet?: (opts: { contentEl: HTMLElement; onDismiss?: () => void }) => { dismiss: () => void } | null };

/** How the sheet ended: a phone linked, closed, "Not now", Settings, or no kit to show it. */
export type VerifyOutcome = 'verified' | 'dismissed' | 'not-now' | 'settings' | 'unavailable';

let open: Promise<VerifyOutcome> | null = null;

/**
 * Open the verify sheet. One at a time: a second ask while one is open gets
 * the open one's outcome. `notNow` adds a "Not now". Closed or "Not now",
 * the person has been asked: Home's card follows up.
 */
export function openVerifySheet({ copy = VOTE_COPY, notNow = false, botSignals, minAccountAgeDays }: { copy?: VerifyCopyIds; notNow?: boolean; botSignals?: readonly string[]; minAccountAgeDays?: number } = {}): Promise<VerifyOutcome> {
  if (open) return open;
  const kit = (typeof window !== 'undefined' ? (window as unknown as { PlatformUI?: SheetKit }).PlatformUI : null);
  if (!kit || typeof kit.sheet !== 'function' || typeof document === 'undefined') return Promise.resolve('unavailable');
  open = new Promise<VerifyOutcome>((resolve) => {
    const panel = document.createElement('div');
    let handle: { dismiss: () => void } | null = null;
    let settled = false;
    const finish = (outcome: VerifyOutcome) => {
      if (settled) return;
      settled = true;
      open = null;
      unmountLegacyPortal(panel);
      if (outcome === 'dismissed' || outcome === 'not-now') noteAsked();
      resolve(outcome);
    };
    const leave = (outcome: VerifyOutcome) => { finish(outcome); handle?.dismiss(); };
    handle = kit.sheet!({ contentEl: panel, onDismiss: () => finish('dismissed') });
    if (!handle) { finish('unavailable'); return; }
    mountLegacyPortal(panel, (
      <VerifySheet
        copy={copy}
        botSignals={botSignals}
        minAccountAgeDays={minAccountAgeDays}
        onVerified={() => leave('verified')}
        onSettings={() => leave('settings')}
        onNotNow={notNow ? () => leave('not-now') : undefined}
      />
    ));
  });
  return open;
}

/**
 * A phone is linked: the account is verified, and Home's card goes. The
 * shell's copy of the account and the nav store say so at once, and this
 * device's snapshot keeps it for the next boot.
 */
export function noteVerified(): void {
  const w = window as unknown as {
    App?: { user?: Record<string, unknown> | null; saveSessionSnapshot?: (user: unknown) => void };
    UsernodeReact?: { nav?: { setIdentityNeeded?: (on: boolean) => void } };
  };
  if (w.App?.user) {
    w.App.user.identityNeeded = false;
    try { w.App.saveSessionSnapshot?.(w.App.user); } catch { /* the next boot reads the server */ }
  }
  w.UsernodeReact?.nav?.setIdentityNeeded?.(false);
}

/**
 * The vote's ask. Resolves true once a phone is linked (the caller casts the
 * vote again), false when the sheet is closed or there is no kit to show it
 * with.
 */
export function askToVerifyIdentity(): Promise<boolean> {
  return openVerifySheet().then((outcome) => {
    if (outcome !== 'verified') return false;
    noteVerified();
    return true;
  });
}

/**
 * "Make it public" (../dev-board/workshop/community-card.tsx): asked when
 * the account still needs verifying. Resolves true once a phone is linked,
 * and the visibility change goes on as before; false for "Not now" or a
 * closed sheet, which leaves the project private.
 */
export function askToVerifyForPublic(): Promise<boolean> {
  return openVerifySheet({ copy: MAKE_PUBLIC_COPY, notNow: true }).then((outcome) => {
    if (outcome !== 'verified') return false;
    noteVerified();
    return true;
  });
}

/**
 * #6632: Homeroom bot works for verified accounts only, and this one is not
 * yet (../../lib/bot-verify-required.ts, and the Verify button under the
 * bot's own reply). `signals` is what counts, from the refusal or from the
 * account (`homeroomBotVerify`). Resolves true once a phone is linked, when
 * the phone counts: the shell's copy of the account then says the bot is
 * theirs, and the caller sends the press again.
 */
export function askToVerifyForBot(signals?: readonly string[], opts: { minAccountAgeDays?: number } = {}): Promise<boolean> {
  const w = window as unknown as { App?: { user?: Record<string, any> | null; saveSessionSnapshot?: (user: unknown) => void } };
  const known = Array.isArray(signals) && signals.length ? signals : w.App?.user?.homeroomBotVerify?.signals;
  const list: readonly string[] = Array.isArray(known) && known.length ? known : ['phone', 'github_x_age'];
  const days = [opts.minAccountAgeDays, w.App?.user?.homeroomBotVerify?.minAccountAgeDays]
    .find((n) => Number.isInteger(n) && (n as number) >= 0) as number | undefined;
  return openVerifySheet({ copy: BOT_COPY, botSignals: list, minAccountAgeDays: days ?? DEFAULT_MIN_ACCOUNT_AGE_DAYS }).then((outcome) => {
    if (outcome !== 'verified') return false;
    noteVerified();
    if (w.App?.user) {
      w.App.user.homeroomBotDm = true;
      w.App.user.homeroomBotVerify = null;
      try { w.App.saveSessionSnapshot?.(w.App.user); } catch { /* the next boot reads the server */ }
    }
    return true;
  });
}

if (typeof window !== 'undefined') {
  const host = window as unknown as { UsernodeReact?: Record<string, unknown> };
  const bridge = (host.UsernodeReact ||= {});
  bridge.verifyIdentity = { ask: askToVerifyIdentity, askForPublic: askToVerifyForPublic, askForBot: askToVerifyForBot };
}

// `?shot=verify-public`: "Verify to make it public" for the before/after
// shots, once the shell has a signed-in viewer. Staging holds nobody to the
// rule, so the hub's "Make it public" never asks there.
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  let shot: string | null = null;
  try { shot = new URLSearchParams(window.location.search).get('shot'); } catch { /* no shot */ }
  if (shot === 'verify-public') {
    const show = () => { setTimeout(() => { void openVerifySheet({ copy: MAKE_PUBLIC_COPY, notNow: true }); }, 450); };
    const app = (window as unknown as { App?: { user?: unknown } }).App;
    if (app?.user) show();
    else document.addEventListener('sv:authed', show, { once: true });
  }
}
