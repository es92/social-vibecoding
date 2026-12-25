/**
 * #6440: a governance vote's page — a rename, a secret change, a
 * maintenance campaign, a new featured picture, another app for the
 * community, a public link, a connection, the community's name, or a vote
 * to close a request
 * — drawn in the thread layout a request's and a change's page use
 * (../../group-chat/thread-shell.tsx `RequestShell`, its decision layout).
 *
 * This is the head: everything the governance row says. It renders into
 * `#gc-thread-head` and portals the piece every such page has into the
 * shell's other hosts (its `#gc-thread-back` held the full page's
 * "‹ Workshop" chip until stage 6):
 *
 *   - `#gc-thread-bar`: the head card a request's and a change's page lead
 *     with (./thread-head.tsx `ThreadHeadCard`, 15 Dec 2026): the project's
 *     tile, "Rename #N" (the kind in words and its number) with its status
 *     pill, the vote's title, the project's name, the ⋯ disc and, in a
 *     panel, ×. Its rows are the card menu's (`AppView._govDecisionMenu`:
 *     Copy link, then the rows the vote's card in the list offers), so the
 *     disc carries `data-card-menu`. A decision draws no five steps under
 *     it: it is never planned or built, and its status card says where the
 *     vote stands and how it ended. Before ⋯, the page's main action or how
 *     the viewer voted, as a change's head has it (./status-card.tsx
 *     StatusHead).
 *   - `#gc-thread-status`: the status card over the reply box, which is where
 *     a decision is voted on (25 Dec 2026), as a change is: the same card,
 *     the same buttons, the same one yellow Vote (./decision-vote.ts).
 *
 * Then the root post, the card a request's and a change's page show under
 * the head (`.dev-thread-card`): the vote's title, what it does in plain
 * words, who proposed it and when, the vote again while the status card is
 * out of view (`./status-card.tsx` StatusVoteRow), and the votes cast under
 * it in the voters' own words. The
 * replies follow in `#gc-thread-messages`, the proposal's own governance
 * thread.
 *
 * A secret change names its key and never its value: the server strips the
 * ciphertext (routes/issues.js) and ./governance-model.ts has no field for
 * one.
 */

import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { RichMessage, useMessages } from '../../../lib/i18n/react';
import { t as translate } from '../../../lib/i18n/runtime';
import { ChangeTag, IllustrationPreviewRow } from '../card/dev-card';
import type { StatusPillState } from '../card/model';
import { Roster } from './topic-head';
import { CardMenuButton } from './thread-menu-host';
import { ThreadHeadCard } from './thread-head';
import { ThreadBarTile, threadProjectName } from './thread-card';
import { ThreadRootPost } from './thread-root';
import { ThreadExits, ThreadShowList } from './thread-exits';
import { governanceView, outcomeLine, type GovernanceView } from './governance-model';
import { useActionPlaces } from './action-places';
import { decisionStatus, useDecisionVote } from './decision-vote';
import { StatusCard, StatusHead, StatusVoteRow, joinButton, useStatusViewer, type StatusButtons } from './status-card';
import { statusView } from './status-card-model';
import { voteButtons } from './status-parts';
import { threadApp } from './thread-app';

function host(id: string): Element | null {
  return typeof document === 'undefined' ? null : document.getElementById(id);
}

/** The pill an ended vote wears: its ending, in the pill's own shape. */
function endedPill(g: GovernanceView, t: (id: string) => string): StatusPillState | null {
  const id = outcomeLine(g.votes.outcome);
  if (!id) return null;
  return {
    tier: 1, key: g.votes.outcome, label: t(id), tone: 'neutral',
    yes: g.votes.yes, no: 0, majority: 1, advisory: 0, lock: false,
    ...(g.votes.outcome === 'applying' ? { spinner: true, tone: 'progress' } : {}),
  };
}

/** The sheet's header: what kind of vote this is and its number, its status, and ⋯. */
export function GovernanceBar({ g, shortcut = null }: { g: GovernanceView; shortcut?: ReactNode }): ReactNode {
  const t = useMessages('project');
  const pill = g.votes.open ? (g.pill as StatusPillState | null) : endedPill(g, translate);
  const project = threadProjectName();
  return (
    <ThreadHeadCard
      lead={<ThreadShowList />}
      tile={<ThreadBarTile />}
      line={(
        <div className="flex min-w-0 items-center gap-2">
          <div className="messages-thread-kicker min-w-0" data-gov-kicker="">{t(g.kicker.id, g.kicker.values)}</div>
          {pill ? <span className="shrink-0" data-gov-status={pill.key}><ChangeTag s={pill} /></span> : null}
        </div>
      )}
      title={<div className="messages-thread-name line-clamp-2 dev-request-bar-title" data-gov-bar-title={g.id}>{g.title}</div>}
      sub={project ? <div className="messages-thread-sub">{project}</div> : null}
      menu={(
        <>
          {shortcut}
          {g.menuKey ? <CardMenuButton menuKey={g.menuKey} label={t('project:topic.decision.bar.more')} /> : null}
        </>
      )}
      exits={<ThreadExits />}
    />
  );
}

/** What a yes would mean, a sentence to a line. */
function GovFacts({ lines }: { lines: ReadonlyArray<string | null> }): ReactNode {
  return (
    <ul className="mt-2 list-disc space-y-1 ps-5 text-[15px] text-zinc-700 dark:text-zinc-300" data-gov-facts="">
      {lines.filter((line): line is string => !!line).map((line) => <li key={line}>{line}</li>)}
    </ul>
  );
}

/** What the vote does, in its kind's own words. */
function GovernanceWhat({ g }: { g: GovernanceView }): ReactNode {
  const t = useMessages('project');
  const c = g.content;
  if (c.kind === 'rename') {
    return (
      <p className="mt-1.5 text-[15px] text-zinc-700 dark:text-zinc-300" data-gov-content="rename">
        <RichMessage
          id="project:topic.decision.rename.fromTo"
          values={{ from: c.from || '?', to: c.to }}
          components={[<strong />, <strong />]}
        />
      </p>
    );
  }
  if (c.kind === 'secret') {
    return (
      <p className="mt-1.5 text-[15px] text-zinc-700 dark:text-zinc-300" data-gov-content="secret">
        <RichMessage
          id={c.action === 'remove' ? 'project:topic.decision.secret.remove' : 'project:topic.decision.secret.set'}
          values={{ key: c.key }}
          components={[<code className="rounded bg-zinc-100 px-1 py-0.5 text-[13px] dark:bg-zinc-800" />]}
        />
      </p>
    );
  }
  if (c.kind === 'campaign') {
    return (
      <p className="mt-1.5 whitespace-pre-line text-[15px] text-zinc-700 dark:text-zinc-300" data-gov-content="campaign">
        {c.description || t('project:topic.decision.campaign.empty')}
      </p>
    );
  }
  if (c.kind === 'illustration') {
    return (
      <div data-gov-content="illustration">
        <IllustrationPreviewRow x={{ t: 'illustration', key: `gov:${g.id}`, proposed: c.proposed, current: c.current, remove: c.remove }} />
      </div>
    );
  }
  if (c.kind === 'app') {
    const link = c.link ? t(c.link === 'code' ? 'project:topic.decision.app.linkCode' : 'project:topic.decision.app.linkAddress') : null;
    return (
      <div data-gov-content="app">
        <p className="mt-1.5 whitespace-pre-line text-[15px] text-zinc-700 dark:text-zinc-300">{c.purpose}</p>
        <GovFacts lines={[
          c.template ? t('project:topic.decision.app.fromTemplate', { template: c.template }) : t('project:topic.decision.app.fromWords'),
          t('project:topic.decision.app.people'),
          link,
        ]} />
      </div>
    );
  }
  if (c.kind === 'link') {
    return (
      <div data-gov-content="link">
        <GovFacts lines={[
          t('project:topic.decision.link.what', { app: threadApp().name || '' }),
          t('project:topic.decision.link.look'),
          t('project:topic.decision.link.closed'),
          t(c.link === 'code' ? 'project:topic.decision.link.code' : 'project:topic.decision.link.address'),
        ]} />
      </div>
    );
  }
  if (c.kind === 'connection') {
    return (
      <div data-gov-content="connection">
        {c.why ? <p className="mt-1.5 whitespace-pre-line text-[15px] text-zinc-700 dark:text-zinc-300">{c.why}</p> : null}
        <GovFacts lines={[
          t('project:topic.decision.connection.what', { reader: c.reader, offer: c.offer, provider: c.provider }),
          t('project:topic.decision.connection.only', { provider: c.provider }),
        ]} />
      </div>
    );
  }
  if (c.kind === 'name') {
    return (
      <div data-gov-content="name">
        <p className="mt-1.5 text-[15px] text-zinc-700 dark:text-zinc-300">
          <RichMessage
            id="project:topic.decision.rename.fromTo"
            values={{ from: c.from || '?', to: c.to }}
            components={[<strong />, <strong />]}
          />
        </p>
        <GovFacts lines={[
          t(c.own ? 'project:topic.decision.name.own' : 'project:topic.decision.name.after'),
          t('project:topic.decision.name.apps'),
        ]} />
      </div>
    );
  }
  return (
    <div data-gov-content="close">
      {c.number ? (
        <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">
          <RichMessage
            id="project:topic.decision.close.request"
            values={{ number: c.number, title: c.title }}
            components={[<span className="font-semibold" />]}
          />
        </p>
      ) : null}
      {c.reason ? <p className="mt-1.5 whitespace-pre-line text-[15px] text-zinc-700 dark:text-zinc-300">{c.reason}</p> : null}
    </div>
  );
}

/**
 * The model for one published row: what AppView knows (the viewer's name,
 * the ⋯ menu's rows, the roster it read) applied to ./governance-model.ts.
 * The page publishes the ROW and this reads it, so a repaint that only
 * refreshed the roster redraws the same page with it.
 */
function viewOf(row: any): GovernanceView {
  // `window` may be absent (the head is also rendered server-side by the
  // topic-head tests), so every global is reached through one guarded read.
  // `typeof (window as any).X` alone would not do: its operand is evaluated
  // first, so it throws on an undefined `window`.
  const win: any = typeof window === 'undefined' ? null : (window as any);
  const av = win ? win.AppView : null;
  const app = win ? win.App : null;
  const id = Number(row && row.id) || 0;
  const menuKey = av && typeof av._registerCardMenu === 'function'
    ? av._registerCardMenu(`gov:${id}:decision`, av._govDecisionMenu?.(row) || [])
    : '';
  const pill = av && typeof av._govCardModel === 'function'
    ? (av._govCardModel(row, { noNav: true }) || {}).pill?.state || null
    : null;
  const stamp = win && typeof win.GroupChat?._stamp === 'function' && row && row.created_at
    ? win.GroupChat._stamp(row.created_at) : null;
  return governanceView(row, {
    username: app && app.user ? app.user.username : '',
    appName: threadApp().name || '',
    menuKey,
    roster: av && av._govVoteRoster ? av._govVoteRoster[id] || null : null,
    atText: stamp ? stamp.text : '',
    pill,
  });
}

/**
 * A governance vote's head. `row` is the governance row the page published
 * (AppView `_renderTopicHead` → topicHeadStore) on every repaint, so the
 * roster and the tally keep up with the vote. `view` is the model, for a
 * caller that already has it (the tests).
 */
export function GovernanceHead({ row, view = null }: { row: any; view?: GovernanceView | null }): ReactNode {
  const slug = threadApp().slug || '';
  // 25 Dec 2026: the vote is where a change's is: in the status card over the
  // reply box, in the head, and in this card's foot, drawn from one view by
  // the change's own pieces (./decision-vote.ts). The rest of the page (the
  // head's pill, its ⋯, how it ended) is drawn from the row that vote was
  // read from, so the two never say different counts.
  const vote = useDecisionVote(slug || null, Number(view ? view.id : row && row.id) || null, { seed: row });
  const g = view || viewOf(vote ? vote.row : row);
  const t = useMessages('project');
  const bar = host('gc-thread-bar');
  const who = g.by || t('project:topic.thread.page.someone');
  const statusHost = host('gc-thread-status');
  const viewer = useStatusViewer(slug);
  const standing = vote ? decisionStatus(vote, 'other') : null;
  const status = statusView({
    kind: 'change',
    row: null,
    decision: { about: 'other', outcome: g.votes.outcome },
    tally: { yes: g.votes.yes, needed: g.votes.need },
    myVote: g.votes.mine,
    ...(standing || {}),
    viewer: { signedIn: viewer.signedIn, member: viewer.member },
    can: { join: viewer.canJoin, ...(standing ? standing.can : {}) },
  });
  const buttons: StatusButtons = { ...(vote ? voteButtons(vote) : {}), join: joinButton(slug, t('core:join.prompt.join')) };
  const places = useActionPlaces(status);
  return (
    <>
      {bar ? createPortal(<GovernanceBar g={g} shortcut={<StatusHead buttons={buttons} places={places} />} />, bar) : null}
      {statusHost ? createPortal(<StatusCard view={status} buttons={buttons} places={places} />, statusHost) : null}
      <ThreadRootPost className="dev-thread-card" attrs={{ 'data-gov-root': g.id, 'data-thread-card': 'decision' }} author={who}>
        <div className="messages-message-head">
          <span className="messages-message-author">{who}</span>
          {g.atText ? <time dateTime={g.at || undefined}>{g.atText}</time> : null}
        </div>
        <h1 className="dev-request-title" data-gov-title={g.id}>{g.title}</h1>
        <GovernanceWhat g={g} />
        {/* The card puts the author row away (app.css), as a request's
            does, so who proposed it and when are said under its words. */}
        <p className="dev-thread-by" data-thread-by="proposer">
          <span>{t('project:topic.decision.card.proposedBy', { name: who })}</span>
          {g.atText ? <time dateTime={g.at || undefined}>{g.atText}</time> : null}
        </p>
        <div data-gov-vote={g.id} data-gov-outcome={vote ? vote.outcome : g.votes.outcome}>
          <StatusVoteRow view={status} buttons={buttons} places={places} />
        </div>
        {g.roster ? <div className="dev-topic-roster"><Roster r={g.roster} /></div> : null}
      </ThreadRootPost>
    </>
  );
}
