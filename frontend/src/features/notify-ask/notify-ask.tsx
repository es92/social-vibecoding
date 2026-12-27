import { Suspense, lazy, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { Button, buttonVariants } from '@/components/ui/button';
import { BellIcon, CheckIcon } from '@/components/ui/icons';

import { useMessages } from '../../lib/i18n/react';
import {
  askOs,
  askTelemetry,
  claimAsk,
  openNotificationSettings,
  planAsk,
  planAskNow,
  primeAsks,
  recordAsk,
  type AskContext,
  type StoreLink,
} from './ask-state';
import type { NotifyMoment } from './decide';

/*
 * The notification ask: a small card at a moment when somebody has just
 * started waiting on something, saying what they will hear about and asking
 * whether they want to (./decide.ts has the rules, ./ask-state.ts the reads).
 *
 *   In the Homeroom app it is "Notify me / Not now", and only Notify me shows
 *   the phone's own permission prompt (iOS shows it once, Android twice).
 *   Allowed, the card settles to "✓ We'll let you know"; refused, it says
 *   notifications are off, with the way to the phone's settings. When the
 *   phone's answer could not be read it says so, with the way to its
 *   settings, and asks nothing more: every tap settles the card, and the
 *   moment it settled is not asked about again.
 *   In a browser Homeroom has no push, so it is "Get the app": the store on a
 *   phone, a code to scan on a computer (./get-app-sheet.tsx), with "Until
 *   then, we'll email you" where email stands in for that moment.
 *
 * Renders nothing until the answers are read, from an effect: nothing of it
 * is in the prerendered shell, and nothing asks while a page draws. Answers
 * already read on this page put the card in the frame its moment is drawn in;
 * otherwise it comes when they are read. `withPage` is for a card that stands
 * in the middle of a page, where coming later would push down what somebody
 * is reading: it is drawn with the page or, when its answers come after that
 * page's first frame or could not be read, left out until the page is next
 * drawn. One card per moment (claimAsk). Each answer is the account's
 * (POST /api/me/notification-asks), so a Not now holds on every device.
 *
 * On the made screen opened from Create, the ask in the app stays the modal
 * it was (NativeChrome.askForPing, ../dialogs/ping-ask.ts): `app_building`
 * draws this card only in a browser there. On the first session the same
 * ask is the one-line NotifyLine (./notify-line.tsx), in the building state.
 */

type Phase = 'hidden' | 'app' | 'web' | 'asking' | 'on' | 'off' | 'unsure';

// The computer's "Get the app" sheet, loaded on the tap that opens it: the
// sheet's back-button seam (lib/back-stack.ts) listens on the window as it
// loads, which nothing that only asks should pay for.
const GetAppSheet = lazy(() => import('./get-app-sheet').then((m) => ({ default: m.GetAppSheet })));

/** Message ids, literal so each one can be found: title and body per moment, in the app. */
const APP_COPY: Record<Exclude<NotifyMoment, 'app_building' | 'community'>, { title: string; body: string }> = {
  invite_sent: { title: 'notifications:ask.invite_sent.title', body: 'notifications:ask.invite_sent.body' },
  suggestion: { title: 'notifications:ask.suggestion.title', body: 'notifications:ask.suggestion.body' },
  reply: { title: 'notifications:ask.reply.title', body: 'notifications:ask.reply.body' },
  project_opens: { title: 'notifications:ask.project_opens.title', body: 'notifications:ask.project_opens.body' },
};

/** In a browser: the title per moment. */
const WEB_TITLE: Record<NotifyMoment, string> = {
  app_building: 'notifications:ask.web.title.app_building',
  invite_sent: 'notifications:ask.web.title.invite_sent',
  suggestion: 'notifications:ask.web.title.suggestion',
  reply: 'notifications:ask.web.title.reply',
  community: 'notifications:ask.web.title.community',
  project_opens: 'notifications:ask.web.title.project_opens',
};

/** The app's words for a moment: title and body message ids. */
export function appCopy(moment: NotifyMoment, small: boolean): { title: string; body: string } | null {
  if (moment === 'app_building') return null;
  if (moment === 'community') {
    return {
      title: 'notifications:ask.community.title',
      body: small ? 'notifications:ask.community.small.body' : 'notifications:ask.community.large.body',
    };
  }
  return APP_COPY[moment];
}

/**
 * The card's ground: the plane colour (a card on the page), or white where it
 * stands on a sheet that is itself the plane's grey (the invite sheet's
 * preview card is white the same way).
 */
const TONE = {
  plane: 'bg-[color:var(--dc-sheet-solid)]',
  white: 'bg-white dark:bg-zinc-800',
} as const;

/** How the card is drawn for what is known, or null for no card. */
function cardFor(moment: NotifyMoment, { plan, links, os }: AskContext): { phase: Phase; email: boolean; links: StoreLink[]; phone: boolean } | null {
  // The made screen's modal asks this one in the app.
  if (plan.show === 'app' && moment !== 'app_building') return { phase: 'app', email: false, links: [], phone: false };
  if (plan.show === 'web') return { phase: 'web', email: plan.email, links, phone: os !== null };
  return null;
}

export function NotifyAsk({ moment, project = '', small = false, tone = 'plane', withPage = false, className = '' }: {
  moment: NotifyMoment;
  /** The project's name, for the moments that name it. */
  project?: string;
  /**
   * `community` only: a small private group, where every message in its chat
   * notifies everyone (services/group-channel-notify.js), so the promise
   * includes them.
   */
  small?: boolean;
  tone?: keyof typeof TONE;
  /** Drawn in the page's first frame or not at all: see the top of this file. */
  withPage?: boolean;
  /** Spacing from where it sits. */
  className?: string;
}) {
  // Answers already read are used in the first draw itself, so the card costs
  // the page around it no second one.
  const [first] = useState(() => {
    const known = planAskNow(moment);
    return known ? { moment, known, card: cardFor(moment, known) } : null;
  });
  const [phase, setPhase] = useState<Phase>(first?.card?.phase ?? 'hidden');
  const [email, setEmail] = useState(first?.card?.email ?? false);
  const [settings, setSettings] = useState(false);
  const [links, setLinks] = useState<StoreLink[]>(first?.card?.links ?? []);
  const [phone, setPhone] = useState(first?.card?.phone ?? false);
  const [sheet, setSheet] = useState(false);
  const release = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    let live = true;
    let frame = 0;
    const letGo = claimAsk(moment);
    if (!letGo) {
      // This moment's card is up elsewhere.
      setPhase('hidden');
      return undefined;
    }
    release.current = letGo;
    const giveUp = () => {
      letGo();
      release.current = null;
    };
    const draw = (ctx: AskContext) => {
      const card = cardFor(moment, ctx);
      if (!card) {
        giveUp();
        return;
      }
      setEmail(card.email);
      setLinks(card.links);
      setPhone(card.phone);
      setPhase(card.phase);
    };
    const drawn = first?.moment === moment ? first : null;
    if (drawn) {
      if (!drawn.card) giveUp();
      // The phone's permission was read a moment before this: read it once
      // more, and take the card away if it has been answered since.
      if (drawn.card?.phase === 'app') {
        void planAsk(moment).then(({ plan }) => {
          if (!live || plan.show) return;
          setPhase((was) => (was === 'app' ? 'hidden' : was));
        });
      }
    } else if (withPage) {
      // The page is laid out but not on the screen yet. An answer that comes
      // before its first frame is still drawn in that frame.
      frame = requestAnimationFrame(() => { frame = 0; giveUp(); });
      void primeAsks().then(() => {
        const known = live && frame ? planAskNow(moment) : null;
        if (!known) return;
        cancelAnimationFrame(frame);
        flushSync(() => draw(known));
      });
    } else {
      void planAsk(moment).then((ctx) => { if (live) draw(ctx); });
    }
    return () => {
      live = false;
      if (frame) cancelAnimationFrame(frame);
      giveUp();
    };
  }, [moment, withPage, first]);

  const t = useMessages('notifications');
  if (phase === 'hidden') return null;
  const surface = phase === 'web' ? 'web' : 'app';

  const notNow = () => {
    askTelemetry().done('cancelled');
    void recordAsk(surface, moment, 'not_now');
    setPhase('hidden');
    release.current?.();
    release.current = null;
  };

  const notifyMe = async () => {
    if (phase !== 'app') return;
    setPhase('asking');
    const telemetry = askTelemetry();
    const answer = await askOs();
    // Every settled answer is the account's, including one that could not be
    // read: the card has stopped asking, so this moment is done.
    if (answer.outcome !== 'no-app') {
      void recordAsk('app', moment, 'yes');
    }
    if (answer.outcome === 'granted') {
      telemetry.done('success');
      setSettings(answer.settings);
      setPhase('on');
    } else if (answer.outcome === 'denied') {
      telemetry.done('failure', { errorCode: 'access_denied' });
      setSettings(answer.settings);
      setPhase('off');
    } else {
      telemetry.done('failure', { errorCode: 'unknown' });
      setSettings(answer.settings);
      setPhase('unsure');
    }
  };

  // The web's yes: they were given the app. The card goes once it has.
  const gotApp = () => {
    askTelemetry().done('success');
    void recordAsk('web', moment, 'yes');
  };

  const copy = appCopy(moment, small);
  const vars = { project };
  const title = surface === 'web' ? t(WEB_TITLE[moment], vars) : copy ? t(copy.title, vars) : '';
  const body = surface === 'web'
    ? (email ? t('notifications:ask.web.bodyEmail') : t('notifications:ask.web.body'))
    : copy ? t(copy.body, vars) : '';

  return (
    <section
      data-notify-ask={moment}
      data-notify-ask-surface={surface}
      aria-live="polite"
      aria-busy={phase === 'asking' ? 'true' : undefined}
      className={`rounded-[20px] ${TONE[tone]} p-4 shadow-[inset_0_0_0_1px_var(--app-sheet-line)] ${className}`}
    >
      {phase === 'on' ? (
        <p data-notify-ask-done="" className="flex items-center gap-2 text-[15px] font-[650] leading-5 text-zinc-900 dark:text-zinc-100">
          <CheckIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('notifications:ask.on')}</span>
        </p>
      ) : phase === 'off' || phase === 'unsure' ? (
        <div className="flex flex-wrap items-center gap-3">
          {phase === 'off' ? (
            <p data-notify-ask-off="" className="min-w-0 flex-1 text-[15px] leading-5 text-zinc-900 dark:text-zinc-100">{t('notifications:ask.off')}</p>
          ) : (
            <p data-notify-ask-unsure="" className="min-w-0 flex-1 text-[15px] leading-5 text-zinc-900 dark:text-zinc-100">{t('notifications:ask.unsure')}</p>
          )}
          {settings ? (
            <Button variant="pillNeutral" ink="neutral" size="sm" onClick={openNotificationSettings}>{t('notifications:ask.turnOn')}</Button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="flex items-start gap-3">
            <BellIcon className="mt-0.5 h-5 w-5 shrink-0 text-violet-600 dark:text-violet-400" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p data-notify-ask-title="" className="text-[15px] font-[650] leading-5 text-zinc-900 dark:text-zinc-100">{title}</p>
              <p className="mt-0.5 text-[13px] leading-[18px] text-zinc-500 dark:text-zinc-400">{body}</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 ps-8">
            {surface === 'app' ? (
              <Button
                variant="pillAccent"
                size="sm"
                data-notify-ask-yes=""
                disabled={phase === 'asking'}
                onClick={() => { void notifyMe(); }}
              >
                {t('notifications:ask.notifyMe')}
              </Button>
            ) : phone && links[0] ? (
              <a
                href={links[0].url}
                target="_blank"
                rel="noopener noreferrer"
                data-notify-ask-yes=""
                onClick={() => { gotApp(); setPhase('hidden'); release.current?.(); release.current = null; }}
                className={buttonVariants({ variant: 'pillAccent', size: 'sm' })}
              >
                {t('notifications:ask.web.getApp')}
              </a>
            ) : (
              <Button variant="pillAccent" size="sm" data-notify-ask-yes="" onClick={() => { gotApp(); setSheet(true); }}>
                {t('notifications:ask.web.getApp')}
              </Button>
            )}
            <Button variant="pillNeutral" ink="neutral" size="sm" data-notify-ask-no="" disabled={phase === 'asking'} onClick={notNow}>
              {t('notifications:ask.notNow')}
            </Button>
          </div>
        </>
      )}
      {sheet ? (
        <Suspense fallback={null}>
          <GetAppSheet
            links={links}
            onClose={() => {
              setSheet(false);
              setPhase('hidden');
              release.current?.();
              release.current = null;
            }}
          />
        </Suspense>
      ) : null}
    </section>
  );
}
