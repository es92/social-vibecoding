/**
 * What a change brings to the status card (./status-card.tsx): its phase,
 * its tally and the viewer's own vote, and the buttons the card may draw for
 * it, every one a press its page already has:
 *
 *   - Vote (or Approve, for a one-person approval on a project that is just
 *     yours) opens the change's own vote picker on the yes side
 *     (../card/dev-card.tsx VoteButton `face`), from the same specs the vote
 *     panel draws its Vote from; Take back my vote is AppView.retractVote.
 *     Both are `voteButtons`, which a group decision's vote is drawn from
 *     too (./decision-vote.ts), so neither can be drawn another way.
 *   - Ask for changes opens the viewer's private chat with Homeroom bot about
 *     the change (AppView.askBotForChanges), the ⋯ row of that name, and
 *     casts no vote.
 *   - Try it is the preview its Preview opens (AppView.swapToStagingForSession);
 *     while the preview is still being built, it is the disabled "Preview
 *     building…" pill instead.
 *   - See checks, See what failed and See what's wrong open the layer its
 *     timeline opens, with its tests or its merge card (`open`).
 *   - Fix it is its Testing card's (./failed-checks.ts askFix).
 *   - Open the change is its own page, from a request's page.
 *   - Open the app is the Open app its card gives a merged change.
 *   - Submit for review is its author's own (its card's `propose-change`,
 *     AppView.runChangeAction 'promote').
 *   - Its Testing card's own presses (run the checks again, start the
 *     preview again, sync with main) and, once Homeroom bot stopped fixing
 *     its tests, Let it try again (AppView.letBotTryAgain): the same specs
 *     that card draws, in the card's own button style.
 *
 * Until 10 Dec 2026 a change's page also drew its old vote panel under the
 * summary, with Preview, Vote, its tests' presses and Submit for review; the
 * card is the one place for all of them now.
 *
 * Stop (`stopButton`) is drawn by both pages: the turn running on a session
 * (a change's own, or the one Homeroom bot builds a request in) is stopped
 * through POST /api/sessions/:id/stop, which lets its owner, a write admin,
 * and for Homeroom bot's build the person who asked or the project's
 * managers (services/homeroom-bot-steer.js mayStopBotBuild) stop it.
 *
 * A request's page draws its one change's section and its status card in
 * two places (./thread-changes.tsx, ./request-head.tsx), so the section
 * publishes these parts as plain data (./step-store.ts partsStore), as it
 * publishes what the timeline reads.
 */

import type { ReactNode } from 'react';

import { t as translate } from '../../../lib/i18n/runtime';
import { changeHref } from '../../../lib/change-href';
import type { Standing } from '../../../lib/work-state';
import { ActionButton, Preview, VoteButton, isVoteSpec } from '../card/dev-card';
import type { ActionSpec, DevCardModel, PreviewSpec } from '../card/model';
import { takeBackOf, votedSide } from '../card/model';
import { changePhase, checksFailure, fixStanding, type ChangePhase, type ChecksFailure } from './card-model';
import { askFix } from './failed-checks';
import type { ChangeThreadView, FixChecksView } from './model';
import type { RailOpen } from './rail-model';
import type { StatusButtons } from './status-card';
import type { StatusActionId } from './status-card-model';
import { threadApp } from './thread-app';

/**
 * A vote as the card takes it, whatever it is on: a change's, or a group
 * decision's (closing a request, a rename, …). The Yes and the No name what
 * casts them and what takes them back (../card/model.ts VOTE_CALLS).
 */
export interface VoteParts {
  /** The vote's two specs, while it may be cast. */
  yes: ActionSpec | null;
  no: ActionSpec | null;
  /** The viewer's own vote on it now. */
  mine: 'yes' | 'no' | null;
}

/** Pure: which of the vote's two buttons it offers now. */
export function voteCan({ yes, no, mine }: VoteParts): Partial<Record<StatusActionId, boolean>> {
  return { approve: !!(yes && no), takeBack: !!(yes && mine) };
}

/** The vote's two buttons: Vote (or Approve), and Take back my vote. */
export function voteButtons({ yes, no, mine }: VoteParts): StatusButtons {
  const out: StatusButtons = {};
  if (yes && no) {
    // #7684: a group's vote reads Vote, the same word the change card's own
    // Vote button uses; only a project that is just yours, where this Yes is
    // the one it needs, reads Approve (dev-card.tsx's own rule).
    const label = translate(yes.approve ? 'project:topic.status.action.approve' : 'project:topic.status.action.vote');
    out.approve = {
      label,
      short: translate('project:card.vote.face.vote'),
      // A place may draw it in words of its own (the head's "Vote"), 11 Dec 2026.
      render: (cls: string, words?: string): ReactNode => <VoteButton yes={yes} no={no} face={{ side: 'yes', label: words || label, className: cls }} />,
    };
  }
  const back = mine ? takeBackOf(yes) : null;
  if (back) out.takeBack = { label: translate('project:topic.status.action.takeBack'), act: back.fn, run: () => call(back.fn, back.args || []) };
  return out;
}

export interface ChangeParts extends VoteParts {
  id: number;
  number: number | null;
  phase: ChangePhase;
  fix: 'fixing' | 'stopped' | 'waiting';
  /** 11 Dec 2026: what its checks came to when they did not pass, as its Testing card says (./card-model.ts checksFailure). */
  failure: ChecksFailure | null;
  /**
   * The private chat with Homeroom bot about this change
   * (AppView.askBotForChanges), when the viewer may ask it one: a change the
   * bot built, not a read-only viewer. Null when they may not.
   */
  askBot: { title: string | null } | null;
  /** Its preview, while it runs. */
  preview: { sessionId: number; url: string; observationSha?: string } | null;
  /**
   * Its preview while it is still being built: the card's Try it is then the
   * disabled "Preview building…" pill the vote panel drew (10 Dec 2026).
   */
  previewBuilding: PreviewSpec | null;
  /** Open app, once it is merged. */
  openApp: ActionSpec | null;
  /** Its author's Submit for review, while it is not up for a vote yet. */
  propose: ActionSpec | null;
  /** The Testing card's own presses (run the checks again, start the preview again, sync with main). */
  rerun: ActionSpec[];
  /** Let it try again: Homeroom bot stopped fixing its tests, and this viewer may let it try once more. */
  tryAgain: ActionSpec | null;
  /**
   * A request's page: what the change's vote panel said that the card's own
   * words do not (./change-head.tsx panelDetail), published by its section
   * with the rest.
   */
  detail?: string | null;
  fixSpec: FixChecksView | null;
  tally: { yes: number; needed: number } | null;
  /** How many may still vote, as its Votes card counts them, or null when not known (11 Dec 2026). */
  waiting: number | null;
  work: Standing | null;
  liveAt: string | null;
}

/** Pure: a change's parts, from its card model and its page's view. */
export function changePartsOf(id: number, card: Pick<DevCardModel, 'actions'>, v: ChangeThreadView, number: number | null = v.number ?? null): ChangeParts {
  const all: ActionSpec[] = card.actions || [];
  const yes = all.find((a) => isVoteSpec(a, 'yes')) || null;
  const no = all.find((a) => isVoteSpec(a, 'no')) || null;
  const preview = all.map((a) => a.preview).find((p) => p && p.state === 'live') || null;
  const status = v.status ? { key: v.status.key, label: v.status.label } : null;
  const needed = Number(v.status?.majority) || 0;
  return {
    id,
    number,
    phase: changePhase({ status, votes: v.votes, testing: v.testing, merge: v.merge || null }),
    fix: fixStanding(v.testing),
    failure: checksFailure(v.testing),
    yes: v.votes.hold ? null : yes,
    no: v.votes.hold ? null : no,
    mine: votedSide(yes) || votedSide(no) || v.work?.myVote || null,
    askBot: v.askBot ? { title: v.askBotTitle ?? null } : null,
    preview: preview && preview.state === 'live' ? { sessionId: preview.sessionId, url: preview.url, observationSha: preview.observationSha } : null,
    previewBuilding: preview ? null : all.map((a) => a.preview).find((p) => p && p.state === 'building') || null,
    openApp: all.find((a) => a.key === 'open-app') || null,
    propose: all.find((a) => a.key === 'propose-change') || null,
    // With Fix it on the card, the re-run waits in the layer See what failed
    // opens, beside what failed, as it did under the vote panel.
    rerun: v.testing.fix ? [] : (v.testing.actions || []).filter((a) => a.key !== 'tryAgain'),
    tryAgain: (v.testing.actions || []).find((a) => a.key === 'tryAgain') || null,
    fixSpec: v.testing.fix || null,
    tally: needed > 0 ? { yes: Math.max(0, Number(v.status?.yes) || 0), needed } : null,
    waiting: Number((v.votes.facts || []).find((f) => f.key === 'tally')?.waiting) || null,
    work: v.work || null,
    liveAt: v.liveAt || null,
  };
}

/**
 * Pure: whether this viewer may stop a turn on a session, as far as the page
 * can tell: a write admin, the project's managers, or `own` (the change's
 * author, or the person who asked for the request). The server decides.
 */
export function mayStop(own: boolean): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as any;
  const user = w.App?.user;
  const project = threadApp();
  if (!user || user.isSynthetic || project.readOnly) return false;
  return own || user.canAdminWrite === true || project.data?.can_manage === true;
}

/**
 * Stop, for the turn running on session `sessionId`: asked once (the work
 * stops where it is, and nothing it had not finished is kept), then sent.
 * The page hears the stop through its own live reads; the toast says it
 * went, or that it did not.
 */
export function stopButton(sessionId: number): NonNullable<StatusButtons['stop']> {
  return {
    label: translate('project:topic.status.action.stop'),
    run: () => { void stopTurn(sessionId); },
  };
}

let stopping = 0;

async function stopTurn(sessionId: number): Promise<void> {
  const ui = typeof window !== 'undefined' ? (window as any).PlatformUI : null;
  if (stopping === sessionId) return;
  if (ui?.confirm) {
    const ok = await ui.confirm({
      title: translate('project:topic.status.stop.confirmTitle'),
      message: translate('project:topic.status.stop.confirmMessage'),
      confirmLabel: translate('project:topic.status.action.stop'),
      danger: true,
    });
    if (!ok) return;
  }
  stopping = sessionId;
  try {
    const res = await fetch(`/api/sessions/${sessionId}/stop`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    ui?.toast?.(translate(res.ok ? 'project:topic.status.stop.done' : 'project:topic.status.stop.failed'));
    if (res.ok) {
      (window as any).AppView?.refreshDevData?.('stop');
      window.dispatchEvent?.(new CustomEvent('change-detail-refresh', { detail: sessionId }));
    }
  } catch {
    ui?.toast?.(translate('project:topic.status.stop.failed'));
  } finally {
    stopping = 0;
  }
}

function call(fn: string, args: unknown[]): void {
  const av = typeof window !== 'undefined' ? (window as any).AppView : null;
  if (av && typeof av[fn] === 'function') av[fn](...args);
}

/** Pure: which of the card's change buttons this change offers now. */
export function changeCan(parts: ChangeParts, { onRequestPage }: { onRequestPage: boolean }): Partial<Record<StatusActionId, boolean>> {
  return {
    ...voteCan(parts),
    askChanges: !!(parts.yes && parts.no && parts.askBot),
    tryIt: !!parts.preview || !!parts.previewBuilding,
    seeChecks: true,
    seeFailed: true,
    fix: !!parts.fixSpec,
    seeMerge: true,
    openChange: onRequestPage,
    openApp: !!parts.openApp,
    propose: !!parts.propose,
    rerun: (parts.rerun || []).length > 0,
    tryAgain: !!parts.tryAgain,
  };
}

/**
 * The change's own specs drawn as one of the card's buttons: its words, its
 * handler and its `data-act`, in the card's class rather than its own (an
 * accent re-run would read as a second main button).
 */
function specButton(specs: readonly ActionSpec[]): StatusButtons[StatusActionId] {
  const first = specs[0];
  return {
    label: first.label,
    act: first.act?.fn,
    render: (cls: string): ReactNode => <>{specs.map((a) => <ActionButton key={a.key} a={{ ...a, cls }} />)}</>,
  };
}

/** The card's buttons for a change. `open` opens a step of its timeline over the card. */
export function changeButtons(parts: ChangeParts, { slug, open }: { slug: string; open: (step: RailOpen) => void }): StatusButtons {
  const { yes, no } = parts;
  const out: StatusButtons = {
    ...voteButtons(parts),
    seeChecks: { label: translate('project:topic.status.action.seeChecks'), run: () => open({ kind: 'checks', changeId: parts.id }) },
    seeFailed: { label: translate('project:topic.rail.seeFailed'), run: () => open({ kind: 'checks', changeId: parts.id }) },
    seeMerge: { label: translate('project:topic.status.action.seeMerge'), run: () => open({ kind: 'votes', changeId: parts.id }) },
  };
  if (yes && no && parts.askBot) {
    const ask = parts.askBot;
    out.askChanges = {
      label: translate('project:topic.status.action.askChanges'),
      act: 'askBotForChanges',
      run: () => call('askBotForChanges', [parts.id, ask.title, parts.number]),
    };
  }
  if (parts.preview) {
    const p = parts.preview;
    out.tryIt = { observation: p, label: translate('project:topic.status.action.tryIt'), act: 'swapToStagingForSession', run: () => call('swapToStagingForSession', [p.sessionId, p.url, ...(p.observationSha ? [null, true] : [])]) };
  }
  if (!parts.preview && parts.previewBuilding) {
    const building = parts.previewBuilding;
    // Not a press yet: the disabled pill says the preview is on its way.
    out.tryIt = {
      label: translate('project:card.preview.building'),
      render: (): ReactNode => <Preview spec={{ ...building, iconOnly: false }} />,
    };
  }
  if (parts.propose) out.propose = specButton([parts.propose]);
  if (parts.rerun && parts.rerun.length) out.rerun = specButton(parts.rerun);
  if (parts.tryAgain) out.tryAgain = specButton([parts.tryAgain]);
  if (parts.fixSpec) {
    const fix = parts.fixSpec;
    const label = translate('project:topic.change.gate.fix');
    // The Testing card's own Fix it, with its `data-change-fix-checks`, which
    // the declared checks and the vote panel's Fix it carried.
    out.fix = {
      label,
      render: (cls: string): ReactNode => (
        <button type="button" className={cls} data-change-fix-checks={fix.changeId} onClick={() => askFix(fix)}>{label}</button>
      ),
    };
  }
  if (slug) out.openChange = { label: translate('project:topic.status.action.openChange'), href: changeHref(slug, parts.id, parts.number) };
  if (parts.openApp?.act) {
    const act = parts.openApp.act;
    const name = threadApp().name || '';
    out.openApp = {
      label: name ? translate('project:topic.status.action.openAppNamed', { name }) : parts.openApp.label,
      act: act.fn,
      run: () => call(act.fn, act.args || []),
    };
  }
  return out;
}
