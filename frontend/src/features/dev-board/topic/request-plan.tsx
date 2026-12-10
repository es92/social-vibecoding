/**
 * HOMEROOM BOT'S PLAN, ON ITS REQUEST'S PAGE, FOR EVERYONE (3 Nov 2026,
 * #6207/#6210; Evan: the plan card is shown to everyone reading the request,
 * and any member may start the build).
 *
 * A request's page is its thread: a ▷ Build it row on the Homeroom bot page
 * opens it, as a Vote or Decide row does, and the plan is decided here. The
 * card is the chat's plan card (../../messages/bot-plan-view.tsx
 * PlanCardView), in the layout of #6221: the plan's title once, who it
 * waits for under it, the plan's own summary and numbered lines (#6220),
 * Read the whole plan, and its questions with the answers picked.
 *
 * 1 Dec 2026 (the decision sits under the plan): the page reads the plan
 * once (`useRequestPlan`), this card draws it to be read, and directly under
 * it `PlanActions` draws Build it and Change something, which send the
 * answers picked here. A refused Build it is said under them (`PlanRefused`).
 * The card's foot (./request-head.tsx RequestFoot) keeps the line saying
 * where the request stands, and Read plan only for a plan with no card.
 *
 *   - Build it (POST …/bot-plan/build): any member; a non-member's press
 *     meets the Join prompt (../../../lib/join-required.ts), and the
 *     presser's own week pays. It is off, and says why, while a change to
 *     the plan is on its way.
 *   - Change something: a public reply on the request, quoting the bot's post
 *     of this plan; the bot reads it as a change and posts the next plan here.
 *
 * The first render is empty (the prerender's, and a hydration's): the plan
 * is read in an effect.
 */

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { RichMessage, useMessages } from '../../../lib/i18n/react';
import { changeHref } from '../../../lib/change-href';
import { WAITING_LINES } from '../../../lib/work-stages';
import { PlanCardView, type PlanCardState } from '../../messages/bot-plan-view';
import { WORK_CHANGED_EVENT } from '../../messages/bot-shared';
import { PlanCrops } from '../../messages/plan-crops';
import { BOT_AVATAR } from '../../messages/format';
import type { HomeroomBotPlan } from '../../messages/types';
import { waitingPlanPost } from '../../group-chat/composer-store';
import { openRequestSpec, type RequestSpecCard } from './request-model';

/** What GET /api/apps/:slug/issues/:number/bot-plan answers (services/homeroom-bot-public-plan.js). */
/** #6860: waiting for Build it, its build under way, or what became of it. */
export type RequestPlanState = 'waiting' | 'building' | 'built' | 'live' | 'stopped';
const PLAN_STATES: readonly string[] = ['waiting', 'building', 'built', 'live', 'stopped'];
/** What a stopped plan stopped by, in the words the page and the bot's page say (core:work.reason.*). */
export type RequestPlanReason = 'build_failed' | 'change_closed';

export interface RequestBotPlan {
  runId: number;
  state: RequestPlanState;
  /** For 'stopped': why it stopped, which is the line it draws. */
  reason: RequestPlanReason | null;
  /** For 'built' and 'live': the change it made, which the card names and opens. */
  change: { id: number; number: number | null } | null;
  title: string | null;
  summary: string;
  lines: Array<{ n: number | null; text: string }>;
  choices: Array<{ question: string; answers: string[] }>;
  /**
   * 10 Dec 2026: the person who asked for it said Build it already: the plan
   * waits only for the answers to its choices, and its button builds with them.
   */
  choicesOnly?: boolean;
  spec: { sessionId: number; version: number | null; chars?: number | null } | null;
  postId: number | null;
  requester: string | null;
  mine: boolean;
  changing: boolean;
  /**
   * T2.4 (19 Nov 2026): the request's stored work state once Build it is
   * pressed (services/homeroom-bot-public-plan.js workOf): its stage and
   * second line, and their words. Null while the plan waits, or with no row.
   */
  work?: RequestPlanWork | null;
}

/** The request's stored work state, as the plan card says it. */
export interface RequestPlanWork {
  stage: string;
  reason: string | null;
  line: { code: string } | null;
  words: { stage: { id: string; values?: Record<string, string | number> }; line: { id: string; values?: Record<string, string | number> } | null } | null;
}

const PLAN_PHRASE = /^core:work\.[A-Za-z]+\.[A-Za-z]+$/;

/** Pure (T2.4): a phrase of the row's words the card may say, or null. */
function planPhraseOf(input: unknown): { id: string; values?: Record<string, string | number> } | null {
  const p = input as { id?: unknown; values?: unknown } | null;
  if (!p || typeof p.id !== 'string' || !PLAN_PHRASE.test(p.id)) return null;
  const values: Record<string, string | number> = {};
  for (const [k, v] of Object.entries((p.values && typeof p.values === 'object' ? p.values : {}) as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v)) values[k] = v;
    else if (typeof v === 'string') values[k] = v.slice(0, 200);
  }
  return Object.keys(values).length ? { id: p.id, values } : { id: p.id };
}

/** Pure (T2.4): the row the read carried, field by field, or null. */
function planWorkOf(input: unknown): RequestPlanWork | null {
  const w = input as Record<string, unknown> | null;
  if (!w || typeof w !== 'object' || typeof w.stage !== 'string') return null;
  const words = w.words as { stage?: unknown; line?: unknown } | null;
  const stage = words ? planPhraseOf(words.stage) : null;
  const line = w.line as { code?: unknown } | null;
  return {
    stage: w.stage,
    reason: typeof w.reason === 'string' ? w.reason : null,
    line: line && typeof line.code === 'string' ? { code: line.code } : null,
    words: stage ? { stage, line: planPhraseOf(words!.line) } : null,
  };
}

/** Pure: the plan as the read answered it, or null for anything else. */
export function planFromRead(body: unknown): RequestBotPlan | null {
  const plan = (body as { plan?: unknown } | null)?.plan as RequestBotPlan | null | undefined;
  if (!plan || typeof plan !== 'object' || !(Number(plan.runId) > 0)) return null;
  if (!PLAN_STATES.includes(plan.state)) return null;
  const change = plan.change && Number(plan.change.id) > 0
    ? { id: Number(plan.change.id), number: Number(plan.change.number) > 0 ? Number(plan.change.number) : null }
    : null;
  return {
    ...plan,
    change,
    reason: plan.reason === 'change_closed' ? 'change_closed' : plan.reason === 'build_failed' ? 'build_failed' : null,
    lines: Array.isArray(plan.lines) ? plan.lines.filter((l) => l && typeof l.text === 'string') : [],
    choices: Array.isArray(plan.choices) ? plan.choices : [],
    choicesOnly: plan.choicesOnly === true && Array.isArray(plan.choices) && plan.choices.length > 0,
    work: plan.state === 'waiting' ? null : planWorkOf(plan.work),
  };
}

/**
 * Pure (T2.4, 19 Nov 2026): what the request's stored work state says of a
 * pressed plan, inside its card: its stage word and second line ("Ready to
 * build · Waiting for one of the project's builds to finish", "Taking
 * screenshots · ..."), the words every other surface says, in place of the
 * card's own reading of its run. Null while the plan waits, with no row, or
 * while the row only says it is building (the line under the title does).
 */
export function planWorkLineOf(plan: RequestBotPlan): Array<{ id: string; values?: Record<string, string | number> }> | null {
  const words = plan.state !== 'waiting' ? plan.work?.words : null;
  if (!words) return null;
  // Under way (reading, planning, building, starting, reviewing): the card's
  // own "Building it" says that. Only a wait has words of its own here: the
  // row's second lines that say the bot waits rather than works, the table's
  // (work-stages.json `waits`, lib/work-stages.ts WAITING_LINES).
  if (plan.state === 'building' && !WAITING_LINES.has(plan.work?.line?.code || '')) return null;
  return [words.stage, ...(words.line ? [words.line] : [])];
}

/** Pure: the card's state, from what the plan waits for. */
export function planCardState(plan: RequestBotPlan): PlanCardState {
  // T2.4: pressed, and its row says it is not under way yet (waiting its
  // turn, held, waiting for credit): the card says that line, with no
  // spinner, as a settled card says what became of it.
  if (plan.state === 'building' && planWorkLineOf(plan)) return 'closed';
  if (plan.state === 'building') return 'built';
  // #6860: a settled plan is drawn with its lines and what became of it,
  // and no Build it: the change was made, or the build stopped.
  if (plan.state !== 'waiting') return 'closed';
  return plan.changing ? 'changing' : 'open';
}

/**
 * Pure (#6860, 19 Nov 2026): the line a settled plan's card draws inside it,
 * once its build is over: the same words the rest of the request's page says
 * for it under the title ("Up for a vote", "Live", or why it stopped), and
 * never "Building it". It wraps, where the line under the title does not.
 * Null while the plan waits or builds, and when it has no line to draw.
 */
export function planSettledLineOf(plan: RequestBotPlan): { id: string } | null {
  if (plan.state === 'built') return { id: 'project:topic.request.botPlan.settled.vote' };
  if (plan.state === 'live') return { id: 'project:topic.request.botPlan.settled.live' };
  if (plan.state === 'stopped') {
    return { id: plan.reason === 'change_closed'
      ? 'project:topic.request.botPlan.settled.changeClosed'
      : 'project:topic.request.botPlan.settled.buildFailed' };
  }
  return null;
}

/**
 * Pure (#6280, 4 Nov 2026): the line under the plan's title, by what the
 * plan waits for. While it waits: who it waits for ("Plan for #N · waiting
 * for you"). Once Build it is pressed: "Plan for #N · building", never
 * "waiting for you". A settled plan says what became of it inside its card
 * (planSettledLineOf), so it has no line here.
 */
export function planSubOf(plan: RequestBotPlan, number: number): { id: string; values: Record<string, string> } | null {
  const values = { number: String(number) };
  // T2.4: a pressed plan whose row says it is not under way (waiting its
  // turn, held, waiting for credit) is not said as building.
  if (plan.state === 'building' && planWorkLineOf(plan)) return { id: 'project:topic.request.botPlan.subPressed', values };
  if (plan.state === 'building') return { id: 'project:topic.request.botPlan.subBuilding', values };
  if (plan.state !== 'waiting') return null;
  if (plan.mine) return { id: 'project:topic.request.botPlan.subYours', values };
  if (plan.requester) return { id: 'project:topic.request.botPlan.subTheirs', values: { ...values, requester: plan.requester } };
  return { id: 'project:topic.request.botPlan.subAnyone', values };
}

/** What a refused Build it says, by the server's code. */
const REFUSALS: Record<string, string> = {
  plan_changing: 'project:topic.request.botPlan.refused.changing',
  allowance: 'project:topic.request.botPlan.refused.allowance',
  plan_gone: 'project:topic.request.botPlan.refused.gone',
};

/**
 * The request's plan, read once for its page, and what its card does with it
 * (1 Dec 2026): the card draws it to be read, with its questions, and draws
 * Build it and Change something (`PlanActions`) directly under it; Build it
 * sends the answers picked in the card.
 */
export interface RequestPlanControl {
  plan: RequestBotPlan | null;
  /** Build it was pressed here and is on its way. */
  busy: boolean;
  /** What the last Build it pressed here met instead (a message id), or null. */
  refused: string | null;
  /** The answer picked for each of the plan's questions; null keeps its suggested one. */
  picked: Array<string | null>;
  /** Build it was pressed here for this plan: the card shows the answers it went with. */
  pressed: boolean;
  pick: (index: number, answer: string) => void;
  build: () => void;
  change: () => void;
}

/**
 * Read in an effect, so the first render has no plan (the prerender's, and a
 * hydration's), and again when a plan is decided, replaced or changed
 * elsewhere. `enabled` is false while the page draws no plan (a change is
 * built for the request, or it is closed): nothing is read then.
 */
export function useRequestPlan(slug: string, number: number, enabled = true): RequestPlanControl {
  const t = useMessages('project');
  const [plan, setPlan] = useState<RequestBotPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  // Picks and a press belong to one plan: a newer plan starts with neither.
  const [picks, setPicks] = useState<{ runId: number; picked: Array<string | null> }>({ runId: 0, picked: [] });
  const [pressedRun, setPressedRun] = useState(0);
  const read = useCallback(async () => {
    try {
      const res = await fetch(`/api/apps/${encodeURIComponent(slug)}/issues/${number}/bot-plan`, { credentials: 'same-origin' });
      setPlan(res.ok ? planFromRead(await res.json()) : null);
    } catch {
      /* offline: the page says what it can without it */
    }
  }, [slug, number]);
  useEffect(() => {
    if (!enabled || !slug || !number) return undefined;
    void read();
    // A plan decided, replaced or changed elsewhere: read again.
    const again = () => { void read(); };
    window.addEventListener(WORK_CHANGED_EVENT, again);
    return () => window.removeEventListener(WORK_CHANGED_EVENT, again);
  }, [enabled, slug, number, read]);
  const runId = plan ? plan.runId : 0;
  const asked = plan ? plan.choices.length : 0;
  const picked = useMemo(
    () => (picks.runId === runId && picks.picked.length === asked ? picks.picked : Array.from({ length: asked }, () => null)),
    [picks, runId, asked],
  );
  const pick = (index: number, answer: string) => {
    setPicks({ runId, picked: picked.map((value, i) => (i === index ? answer : value)) });
  };
  const build = () => {
    if (!plan || busy) return;
    const answers = picked;
    setBusy(true);
    setRefused(null);
    setPressedRun(plan.runId);
    void (async () => {
      try {
        const res = await fetch(`/api/apps/${encodeURIComponent(slug)}/issues/${number}/bot-plan/build`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ runId: plan.runId, answers }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => null) as { error?: string } | null;
          setRefused(REFUSALS[body?.error || ''] || 'project:topic.request.botPlan.refused.other');
          setPressedRun(0);
        }
      } catch {
        setRefused('project:topic.request.botPlan.refused.other');
        setPressedRun(0);
      } finally {
        setBusy(false);
        await read();
      }
    })();
  };
  // Change something: a public reply on the request, quoting the bot's post
  // of this plan (public/js/group-chat.js setQuote), in the request's own
  // reply box. Without that post, the box alone.
  const change = () => {
    if (!plan) return;
    const chat = (window as any).GroupChat;
    if (plan.postId && chat?.setQuote) {
      chat.setQuote({ source: 'message', refMsgId: plan.postId, author: 'homeroom_bot', snippet: plan.title || t('project:topic.request.botPlan.quote') }, 'thread');
    }
    const input = document.getElementById('gc-thread-input') as HTMLTextAreaElement | null;
    input?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    input?.focus?.({ preventScroll: true });
  };
  return { plan, busy, refused, picked, pressed: runId > 0 && pressedRun === runId, pick, build, change };
}

/** Pure: the plan waits for Build it, and nothing pressed here is on its way: the plan's card offers it. */
export function planWaitsForBuild(ctl: Pick<RequestPlanControl, 'plan' | 'busy'>): boolean {
  return !!ctl.plan && planCardState(ctl.plan) === 'open' && !ctl.busy;
}

/** Pure: the answer each of the plan's questions goes with, a question left alone with its suggested one. */
export function answersOf(plan: RequestBotPlan, picked: ReadonlyArray<string | null>): string[] {
  return plan.choices.map((q, i) => picked[i] || q.answers[0] || '');
}

/**
 * The plan's decision directly under its card (RequestPlan below): Give
 * input on the plan (until 8 Dec 2026, Change something), then Build it, the
 * main button, while the plan waits for it. Nothing once it is pressed: the
 * card says it is building.
 */
export function PlanActions({ ctl }: { ctl: RequestPlanControl }): ReactNode {
  const t = useMessages('project');
  if (!planWaitsForBuild(ctl)) return null;
  return (
    <>
      <button type="button" className="gc-vote-btn" data-thread-foot-revise="" onClick={ctl.change}>
        {t('project:topic.card.foot.changePlan')}
      </button>
      <button type="button" className="dev-request-primary" data-thread-foot-build="" onClick={ctl.build}>
        {ctl.plan?.choicesOnly
          ? t('project:topic.card.foot.buildWithChoices', { count: ctl.plan.choices.length })
          : t('project:topic.card.foot.build')}
      </button>
    </>
  );
}

/** What a Build it pressed met instead, under the buttons; null when it went through. */
export function PlanRefused({ ctl }: { ctl: RequestPlanControl }): ReactNode {
  const t = useMessages('project');
  if (!ctl.refused) return null;
  return <p className="dev-thread-foot-also" role="status" data-request-plan-refused="">{t(ctl.refused)}</p>;
}

/**
 * THE PLAN IS HOMEROOM BOT'S POST IN THE DISCUSSION (8 Dec 2026). While the
 * plan waits for Build it, it is drawn where the request's discussion ends
 * (`#gc-thread-next`, ../../group-chat/thread-shell.tsx), as the bot's own
 * post, with its decision under it, as a private thread with the bot draws
 * a plan in its stream. The request's card keeps its foot, which says where
 * the request stands and offers See the plan (./request-head.tsx). Once
 * Build it is pressed the plan goes back into the card, where what became of
 * it is said.
 *
 * While it is drawn its post is the waiting plan (waitingPlanPost): a reply
 * quoting it is input on the plan, and the reply box says so.
 */
export function PlanPost({ slug, number, ctl, specs = [] }: {
  slug: string;
  number: number;
  ctl: RequestPlanControl;
  specs?: readonly RequestSpecCard[];
}): ReactNode {
  const t = useMessages('project');
  const postId = ctl.plan?.postId ?? null;
  useEffect(() => {
    waitingPlanPost.set({ postId });
    return () => { if (waitingPlanPost.get().postId === postId) waitingPlanPost.set({ postId: null }); };
  }, [postId]);
  return (
    <article className="messages-message dev-request-plan-post" data-request-plan-post="" tabIndex={-1}
      aria-label={t('project:topic.request.botPlan.postLabel')}>
      <img src={BOT_AVATAR} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" data-bot-avatar="" />
      <div className="min-w-0 flex-1">
        <div className="messages-message-head">
          <span className="messages-message-author">{t('project:topic.request.botPlan.by')}</span>
        </div>
        <RequestPlan slug={slug} number={number} ctl={ctl} specs={specs} />
      </div>
    </article>
  );
}

/**
 * 8 Dec 2026: bring the waiting plan's post into view from a press on
 * the request's page, found from the press itself (another pane can hold the
 * same page, #4640), and move focus to it so a keyboard reader lands there.
 */
export function showPlanPost(from: Element | null, smooth = true): boolean {
  const page = from?.closest('.dev-request') || null;
  const post = page?.querySelector<HTMLElement>('[data-request-plan-post]') || null;
  if (!post) return false;
  post.scrollIntoView?.({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
  post.focus?.({ preventScroll: true });
  return true;
}

/**
 * The plan's card, drawn to be read: its title, who it waits for, its
 * summary and lines, its screens, Read the whole plan and its questions.
 * Its decision sits directly under it (`PlanActions`), with a refused
 * Build it's words under the buttons (`PlanRefused`).
 */
export function RequestPlan({ slug, number, ctl, specs = [] }: {
  slug: string;
  number: number;
  ctl: RequestPlanControl;
  specs?: readonly RequestSpecCard[];
}): ReactNode {
  const t = useMessages('project');
  const { plan } = ctl;
  // #6221: the plan's HTML, for its fold-out of before-and-after crops.
  const specKey = plan?.spec?.version ? `${plan.spec.sessionId}/${plan.spec.version}` : '';
  const [specHtml, setSpecHtml] = useState<string | null>(null);
  useEffect(() => {
    setSpecHtml(null);
    if (!specKey) return undefined;
    let live = true;
    fetch(`/api/sessions/${specKey.split('/')[0]}/specs/${specKey.split('/')[1]}`, { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        const html = body?.spec?.content_html;
        if (live && typeof html === 'string' && html.trim()) setSpecHtml(html);
      })
      .catch(() => {});
    return () => { live = false; };
  }, [specKey]);
  if (!plan) return null;
  const spec = plan.spec ? specs.find((card) => card.read.kind === 'shared'
    && card.read.sessionId === plan.spec!.sessionId && (!plan.spec!.version || card.read.version === plan.spec!.version)) || null : null;
  const view: HomeroomBotPlan = {
    bullets: plan.lines.map((line) => line.text),
    questions: plan.choices,
    complicated: true,
    ...(plan.choicesOnly ? { choicesOnly: true } : {}),
  } as HomeroomBotPlan;
  const sub = planSubOf(plan, number);
  const settled = planSettledLineOf(plan);
  const worked = planWorkLineOf(plan);
  return (
    <div className="dev-request-plan" data-request-plan={planCardState(plan)}>
      <PlanCardView
        appName=""
        plan={view}
        state={planCardState(plan)}
        busy={ctl.busy}
        building={plan.state === 'building'}
        // The decision is the foot's; the answers picked here go with it.
        actions={false}
        picked={ctl.picked}
        onPick={ctl.pick}
        choices={ctl.pressed ? answersOf(plan, ctl.picked) : undefined}
        // #6860: a settled card says what became of it, in the page's own words.
        settledLine={worked ? (
          <p className="messages-bot-answered" role="status" data-request-plan-settled="">
            {worked.map((p) => t(p.id, p.values)).join(' · ')}
          </p>
        ) : settled ? (
          <p className="messages-bot-answered" role="status" data-request-plan-settled="">{t(settled.id)}</p>
        ) : undefined}
        surface="request"
        request={plan.title || ''}
        sub={sub ? t(sub.id, sub.values) : null}
        card={{ summary: plan.summary, lines: plan.lines }}
        planSpec={<PlanCrops html={specHtml} lines={plan.lines} />}
        readWhole={spec ? (
          <button type="button" className="dev-request-plan-read" data-request-plan-read="" onClick={() => { void openRequestSpec(spec); }}>
            {plan.spec?.chars ? (
              <RichMessage
                id="project:topic.request.botPlan.readWholeLength"
                values={{ chars: (Math.max(1, Math.round(plan.spec.chars / 1000)) * 1000).toLocaleString() }}
                components={[<span />, <small />]}
              />
            ) : <span>{t('project:topic.request.botPlan.readWhole')}</span>}
          </button>
        ) : null}
        footer={plan.change ? (
          <a
            className="mt-1 inline-flex h-9 items-center text-[0.9375rem] font-medium text-violet-700 hover:underline dark:text-violet-300"
            href={changeHref(slug, plan.change.id, plan.change.number)}
            data-request-plan-change=""
          >
            {plan.change.number
              ? t('project:topic.request.botPlan.change', { number: String(plan.change.number) })
              : t('project:topic.request.botPlan.changeUnnumbered')}
          </a>
        ) : null}
      />
      {planWaitsForBuild(ctl) ? (
        <div className="dev-thread-foot-acts dev-request-plan-acts" data-request-plan-acts="">
          <PlanActions ctl={ctl} />
        </div>
      ) : null}
      <PlanRefused ctl={ctl} />
    </div>
  );
}
