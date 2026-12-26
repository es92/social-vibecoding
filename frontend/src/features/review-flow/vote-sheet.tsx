/**
 * The change card's vote, pinned at its foot.
 *
 * At rest it is a row on the card, never a sheet over it: first the round
 * step-back arrow to the change shown just before this one (#6919; greyed
 * out and out of the keyboard's way on the first change), then Yes, filled,
 * the card's main action; No, plain and bordered, the same width; then Skip
 * as quiet words. On a project that is just yours the two say Approve and
 * Don't approve, in the same shapes. The arrow stays once a vote is in (going
 * back is as useful after a vote as before), and goes with the row while a
 * panel takes its place, so a panel never has less room than it had.
 *
 * Nothing is cast on the first tap (agreed redesign, Dec 2026). Yes or No
 * turns the row, in place, into a small panel on the card: no sheet, no dim,
 * nothing over the picture, which only gives up the room the panel takes.
 *
 * - Yes: "Yes. Anything to add?", Cancel at its end, one optional line for
 *   whoever made it, and Send yes. Send casts the Yes with the line as its
 *   reason, the way the change page's vote sends its added line
 *   (dev-board/card/dev-card.tsx `send(spec, trimmed || null)`): one
 *   `AppView.voteOn` with `reason`, so the server keeps it beside the vote.
 * - No: "No. What's not working for you?", the four short answers (one is
 *   picked), the same optional line and Send no. The No is sent only with an
 *   answer, which leads its reason ("It does not work: …"), as on the change
 *   page.
 *
 * Cancel puts the row back with nothing cast. Once a vote is in, the row
 * shows it: your answer carries its mark, a tap on it takes the vote back
 * (DELETE /api/sessions/:id/vote through `AppView.voteOn`), a tap on the
 * other answer opens that answer's panel, and Skip's place becomes Next
 * change, or Done on the last one, with how many still wait.
 *
 * Skip is not an answer: it turns the page. The next change slides in at
 * once, nothing is recorded, and the change keeps waiting in Needs you.
 *
 * Help (Ask privately, Discussion, Try it) is opened from the card's details
 * (⌄); each is a sheet over the card, with the card dimmed under it. The row
 * stays where it is under the dim, so nothing moves when the sheet goes.
 *
 * Votes go through the platform's own `AppView.voteOn`, with the approval
 * epoch the server checks, so every other screen hears about them the usual
 * way.
 */

import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';

import { CheckIcon, ChevronLeftIcon, SparklesIcon, StepBackIcon, XIcon } from '@/components/ui/icons';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

import { useMessages } from '../../lib/i18n/react';
import { capCount } from '../../lib/count-cap';
import { callAppView } from '../dev-board/card/fold';
import { FeedThread } from '../dev-board/card/feed-thread';
import { openBot } from '../messages/store';
import { itemHref, type ReviewItem } from './model';

/**
 * #6019: Discussion is the thread's. A change built for a request talks on
 * the request (#5007), so it opens there; a change of its own talks on
 * itself, and a decision on its governance row. Nothing is drawn until the
 * thread has said which, so the sheet never shows one stream and then
 * another.
 */
function ThreadTalk({ item }: { item: ReviewItem }): ReactNode {
  // #6439: a vote to close a request talks on the request, as everything
  // else about the request does; every other decision talks on its own row.
  const talk = item.task ? item.task.talk : null;
  const own = talk ? { type: talk.type, ref: talk.ref }
    : item.kind === 'governance'
      ? (item.request ? { type: 'issue', ref: item.request } : { type: 'governance', ref: item.id })
      : { type: 'session', ref: item.id };
  const number = talk ? talk.number : item.number;
  const asks = (talk ? talk.type === 'session' : item.kind === 'proposal') && !!number;
  const [anchor, setAnchor] = useState<{ type: string; ref: number } | null>(asks ? null : own);
  useEffect(() => {
    if (!asks) { setAnchor(own); return undefined; }
    let live = true;
    fetch(`/api/apps/${encodeURIComponent(item.app.slug)}/threads/${number}`, { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!live) return;
        const lead = data && data.thread && data.thread.lead === 'request' ? Number(data.thread.number) : 0;
        setAnchor(lead > 0 ? { type: 'issue', ref: lead } : own);
      })
      .catch(() => { if (live) setAnchor(own); });
    return () => { live = false; };
  }, [item.app.slug, number, item.id, item.kind]);
  if (!anchor) return null;
  return <FeedThread slug={item.app.slug} type={anchor.type} refId={anchor.ref} canPost />;
}

/**
 * Where the vote is: at rest ('ask', or 'voted' once a vote is in), one of
 * the two panels on the card ('yes', or 'reason' for a No), or a help sheet
 * over the card.
 */
export type SheetState = 'ask' | 'voted' | 'yes' | 'reason' | 'askq' | 'talk' | 'try';
export type Vote = 'yes' | 'no';

/** The longest line a vote may carry (the server's VOTE_REASON_MAX). */
export const NO_LINE_MAX = 280;

/** The answers a No picks from; "Something else" takes the same optional line. */
export type NoChoice = 'notWorking' | 'approach' | 'notNeeded' | 'other';

/** Whether a help sheet is up over the card, dimming it. */
export function sheetOpen(state: SheetState): boolean {
  return state === 'askq' || state === 'talk' || state === 'try';
}

/** Whether the row has become a Yes or No panel on the card (no dim). */
export function panelOpen(state: SheetState): boolean {
  return state === 'yes' || state === 'reason';
}

const Icon = {
  check: <CheckIcon aria-hidden="true" width={18} height={18} strokeWidth="2.4" />,
  x: <XIcon aria-hidden="true" width={16} height={16} strokeWidth="2.4" />,
  back: <ChevronLeftIcon aria-hidden="true" width={22} height={22} strokeWidth="2.2" />,
  spark: <SparklesIcon aria-hidden="true" width={20} height={20} />,
};

type AskMsg = { who: 'you' | 'ai'; text: string; pending?: boolean };

export function VoteSheet({ item, vote, state, setState, onVote, onOpen, onUndo, onNext, hasNext, maxHeight, left = 0, onSkip, onPrev, hasPrev = false }: {
  item: ReviewItem;
  vote: Vote | null;
  state: SheetState;
  setState: (s: SheetState) => void;
  /** Cast a vote with its line, if any; resolves once the server has it (false: it did not take). */
  onVote: (vote: Vote, reason?: string) => Promise<boolean>;
  /** The main button of a card that is not a vote was pressed: it is a link, and goes to its page itself. */
  onOpen?: () => void;
  onUndo: () => Promise<boolean>;
  /** Next change, or Done on the last one: the flow decides where it goes. */
  onNext: () => void;
  hasNext: boolean;
  /** The tallest a help sheet may be: the card's own room, less a little. */
  maxHeight: number;
  /** How many changes still wait after this one (Next's number). */
  left?: number;
  /** Turn the page: on to the next change, or the end, with nothing recorded. */
  onSkip: () => void;
  /** #6919: back to the change shown just before this one. */
  onPrev?: () => void;
  /** Whether there is one: on the first change the arrow is greyed out. */
  hasPrev?: boolean;
}) {
  const t = useMessages('communities');
  useMessages('messages');
  const restRef = useRef<HTMLElement>(null);
  const overRef = useRef<HTMLElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [line, setLine] = useState('');
  // The answer a No picks from the reason list; the No is only sent with one.
  const [choice, setChoice] = useState<NoChoice | null>(null);
  // The line sent with this change's vote, shown above the row.
  const [shared, setShared] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asks, setAsks] = useState<AskMsg[]>([]);
  // #6098: where focus goes once the row is drawn again: the answer just
  // sent, or the one whose panel was cancelled.
  const [refocus, setRefocus] = useState<{ to: Vote; n: number } | null>(null);
  const headId = useId();
  const sendRef = useRef<HTMLButtonElement>(null);
  // The change on show, so an answer that comes back late is not drawn on the next one.
  const keyRef = useRef(item.key);
  keyRef.current = item.key;

  // A new change starts with an empty line, no answer and no questions.
  useEffect(() => { setLine(''); setChoice(null); setShared(null); setAsks([]); }, [item.key]);

  // #6098: a panel's Send or Cancel unmounts it, which would drop focus to
  // the page. It comes back to the answer it was about, so the next Tab
  // carries on from there.
  useEffect(() => {
    if (!refocus) return;
    restRef.current?.querySelector<HTMLElement>(`[data-rf-vote="${refocus.to}"]`)?.focus({ preventScroll: true });
  }, [refocus]);

  // A panel opens on its first thing to do: Send for a Yes (its line is
  // optional, and focusing the box would raise a phone's keyboard for a
  // one-tap vote; Shift+Tab reaches it), the answers for a No (the picked
  // one, else the first, as the strip's tab stop).
  useEffect(() => {
    if (state === 'yes') sendRef.current?.focus({ preventScroll: true });
    else if (state === 'reason') {
      const root = restRef.current;
      (root?.querySelector<HTMLElement>('[data-rf-why-choice][aria-checked="true"]')
        || root?.querySelector<HTMLElement>('[data-rf-why-choice]'))?.focus({ preventScroll: true });
    }
  }, [state]);

  const whyChoices: { key: NoChoice; text: string }[] = [
    { key: 'notWorking', text: t('communities:review.why.notWorking') },
    { key: 'approach', text: t('communities:review.why.approach') },
    { key: 'notNeeded', text: t('communities:review.why.notNeeded') },
    { key: 'other', text: t('communities:review.why.other') },
  ];
  const choiceText = whyChoices.find((c) => c.key === choice)?.text || '';
  // One tab stop, and the arrow keys move the pick (#6510).
  const whyValues = whyChoices.map((c) => c.key);
  // The whole reason stays within the server's limit: the line gets what the
  // answer and its ": " leave.
  const lineMax = state === 'reason' && choice ? Math.max(0, NO_LINE_MAX - choiceText.length - 2) : NO_LINE_MAX;

  // A help sheet grows and shrinks to what it holds, animated (app.css .rf-sheet-over).
  useLayoutEffect(() => {
    const el = overRef.current;
    if (!el) return;
    const inner = el.firstElementChild as HTMLElement | null;
    if (!inner) return;
    setHeight(Math.min(maxHeight, inner.scrollHeight));
  });

  // Ask privately: this viewer's earlier questions about the change.
  useEffect(() => {
    // A request has no questions of this kind: they are kept by a change or a decision.
    if (state !== 'askq' || asks.length || talk?.type === 'issue') return undefined;
    let live = true;
    const qs = `kind=${item.kind === 'governance' ? 'gov' : 'proposal'}&ref=${encodeURIComponent(String(talk ? talk.ref : item.id))}`;
    fetch(`/api/apps/${encodeURIComponent(item.app.slug)}/workshop/ask/thread?${qs}`, {
      credentials: 'same-origin', headers: { accept: 'application/json' },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!live || !data || !Array.isArray(data.messages)) return;
        setAsks((cur) => (cur.length ? cur : data.messages.map((m: { who?: string; text?: string }) => ({
          who: m.who === 'ai' ? 'ai' as const : 'you' as const, text: String(m.text || ''),
        }))));
      })
      .catch(() => {});
    return () => { live = false; };
  }, [state, item.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const talk = item.task ? item.task.talk : null;
  // #6019: Ask privately is the Homeroom bot tab's (messages/store.ts
  // openBot, as the change page's Ask for changes does). 14 Nov 2026: a
  // change opens the private thread about it, by its number; a group
  // decision, which has no such thread, a new chat set to its project with
  // the decision attached in its box. The questions asked here before stay
  // readable.
  const askInAi = () => {
    if (talk && talk.type === 'issue') {
      void openBot({ type: 'issue', appSlug: item.app.slug, issueNumber: talk.ref, title: item.title });
      return;
    }
    if (talk && talk.type === 'session') {
      void openBot({ type: 'proposal', sessionId: talk.ref, appSlug: item.app.slug, title: item.title, number: talk.number });
      return;
    }
    void openBot(item.kind === 'governance'
      ? {
        type: 'governance', proposalId: item.id, appSlug: item.app.slug, title: item.title,
        // #6439: a vote to close a request is about the request, so the
        // reference carries its number and the bot's answer names the request.
        ...(item.request ? { issueNumber: item.request } : {}),
      }
      : { type: 'proposal', sessionId: item.id, appSlug: item.app.slug, title: item.title, number: item.number || null });
  };

  const cast = async (v: Vote, reason?: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try { return await onVote(v, reason); } finally { setBusy(false); }
  };
  const undo = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (await onUndo()) { setShared(null); setLine(''); setChoice(null); }
    } finally { setBusy(false); }
  };
  const rest = vote ? 'voted' : 'ask';
  // A panel for an answer: empty, with nothing picked.
  const ask = (v: Vote) => {
    setChoice(null);
    setLine('');
    setState(v === 'yes' ? 'yes' : 'reason');
  };
  // Your own answer again takes the vote back; the other one opens its
  // panel. Nothing is cast until the panel is sent.
  const tap = (v: Vote) => {
    // #6098: `aria-disabled` (below) keeps the button focusable while a vote
    // is on its way, so the press itself has to be refused here.
    if (busy) return;
    if (vote === v) { void undo(); return; }
    ask(v);
  };
  const cancel = () => {
    const from: Vote = state === 'yes' ? 'yes' : 'no';
    setState(rest);
    setRefocus((r) => ({ to: from, n: (r ? r.n : 0) + 1 }));
  };
  // A vote the server did not take puts its panel back as it was, the line
  // and the answer still in it, so nothing written is lost.
  const sent = (ok: boolean, v: Vote, text: string | null, from: SheetState, key: string) => {
    if (keyRef.current !== key) return;
    if (!ok) { setState(from); return; }
    setShared(text);
    setRefocus((r) => ({ to: v, n: (r ? r.n : 0) + 1 }));
  };
  const send = async () => {
    const detail = line.replace(/\s+/g, ' ').trim();
    const from = state;
    const key = item.key;
    if (state === 'yes') {
      // A Yes carries its line, when one is written, as the change page's does.
      sent(await cast('yes', detail || undefined), 'yes', detail || null, from, key);
      return;
    }
    if (!choice) return;
    const text = (detail
      ? t('communities:review.why.withDetail', { choice: choiceText, detail })
      : choiceText).slice(0, NO_LINE_MAX);
    sent(await cast('no', text), 'no', text, from, key);
  };
  // Escape inside a panel cancels it (the run's own Escape leaves the run).
  const panelKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation();
    cancel();
  };

  const yesWord = item.approve ? t('communities:review.vote.approve') : t('communities:review.vote.yes');
  const noWord = item.approve ? t('communities:review.vote.dontApprove') : t('communities:review.vote.no');
  const placeholder = item.author
    ? t('communities:review.note.placeholder', { name: item.author })
    : t('communities:review.note.placeholderNoName');
  const href = item.app ? itemHref(item) : '';

  let restBody: ReactNode;
  if (panelOpen(state)) {
    const yes = state === 'yes';
    const head = yes
      ? (item.approve ? t('communities:review.panel.approveHead') : t('communities:review.panel.yesHead'))
      : (item.approve ? t('communities:review.panel.dontApproveHead') : t('communities:review.panel.noHead'));
    const sendWord = yes
      ? (item.approve ? t('communities:review.panel.sendApprove') : t('communities:review.panel.sendYes'))
      : (item.approve ? t('communities:review.panel.sendDontApprove') : t('communities:review.panel.sendNo'));
    restBody = (
      // The row, turned into its answer's panel in the same place.
      <div className="rf-panel" role="group" aria-labelledby={headId} data-rf-panel={yes ? 'yes' : 'no'} onKeyDown={panelKey}>
        <div className="rf-panel-head">
          <h3 className="rf-panel-title" id={headId}>{head}</h3>
          <button type="button" className="rf-panel-cancel" data-rf-cancel="" onClick={cancel}>{t('core:common.cancel')}</button>
        </div>
        {yes ? null : (
          // The shared strip's radio kind in the chip look (@/components/ui/tabs.tsx):
          // one tab stop, and the arrow keys pick. The four answers wrap rather
          // than scroll, so none is ever out of sight.
          <Tabs kind="radio" look="chip" values={whyValues} value={choice || ''} onValueChange={(next) => setChoice(next as NoChoice)}>
            <TabsList className="rf-why-chips flex-wrap overflow-visible" aria-label={head}>
              {whyChoices.map((c) => (
                <TabsTrigger key={c.key} value={c.key} data-rf-why-choice={c.key}>{c.text}</TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}
        <form className="rf-panel-form" onSubmit={(e: FormEvent) => { e.preventDefault(); void send(); }}>
          <input
            className="rf-panel-line"
            aria-label={placeholder}
            placeholder={placeholder}
            maxLength={lineMax}
            value={line}
            onChange={(e) => setLine(e.target.value)}
            data-rf-line=""
          />
          <button
            ref={sendRef}
            type="submit"
            className="rf-panel-send"
            data-rf-send={yes ? 'yes' : 'no'}
            // A No goes with one of its answers; a Yes needs nothing more.
            disabled={busy || (!yes && !choice)}
          >{sendWord}</button>
        </form>
      </div>
    );
  } else {
    // #6919: the previous change, first in the row; the native disabled attribute keeps it out of the keyboard's order on the first change.
    const back = (
      <button
        type="button"
        className="rf-round rf-prev"
        data-rf-prev=""
        disabled={!hasPrev}
        aria-label={t('communities:review.vote.prevLabel')}
        onClick={onPrev}
      >
        <StepBackIcon aria-hidden="true" width={20} height={20} strokeWidth="2.2" />
      </button>
    );
    // At rest: the row on the card. A line sent with the vote shows above it;
    // a No cast elsewhere, with no known line, offers to add one.
    let why: ReactNode = null;
    if (vote && shared) {
      why = <span className="rf-why-said" data-rf-why-said="">&ldquo;{shared}&rdquo;</span>;
    } else if (vote === 'no') {
      why = (
        <button type="button" className="rf-why-add" data-rf-why="" onClick={() => ask('no')}>
          {t('communities:review.reason.add')}
        </button>
      );
    }
    restBody = (
      <div className="rf-vote">
        {why ? <div className="rf-why">{why}</div> : null}
        <div className="rf-vrow" data-rf-vrow="">
          {back}
          {item.task ? (
            // Not a vote: one main button, a link to the page it is answered on.
            <div className="rf-choice" data-rf-one="">
              <a className="rf-vote-btn rf-vote-yes" href={item.task.href} data-rf-act="" onClick={onOpen}><span>{t(item.task.action)}</span></a>
            </div>
          ) : (
            <div className="rf-choice" role="group" aria-label={t('communities:review.sheet.label')} data-rf-voted={vote || undefined}>
              <button type="button" className="rf-vote-btn rf-vote-yes" aria-pressed={vote === 'yes'} data-rf-vote="yes" aria-disabled={busy || undefined} onClick={() => tap('yes')}>
                {vote === 'yes' ? <span className="rf-vote-mark">{Icon.check}</span> : null}
                <span>{yesWord}</span>
              </button>
              <button type="button" className="rf-vote-btn rf-vote-no" aria-pressed={vote === 'no'} data-rf-vote="no" aria-disabled={busy || undefined} onClick={() => tap('no')}>
                {vote === 'no' ? <span className="rf-vote-mark">{Icon.x}</span> : null}
                <span>{noWord}</span>
              </button>
            </div>
          )}
          <button
            type="button"
            className="rf-morph"
            data-rf-morph={vote ? 'next' : 'skip'}
            data-rf-next={vote ? '' : undefined}
            data-rf-skip={vote ? undefined : ''}
            aria-label={vote ? (hasNext ? t('communities:review.said.nextLeft', { count: left }) : t('communities:review.said.done')) : t('communities:review.vote.skipLabel')}
            onClick={vote ? onNext : onSkip}
          >
            {vote ? (
              <span className="rf-morph-in" aria-hidden="true">
                <span>{hasNext ? t('communities:review.said.nextShort') : t('communities:review.said.done')}</span>
                {hasNext && left > 0 ? <span className="rf-count" data-rf-count="" aria-hidden="true">{capCount(left)}</span> : null}
              </span>
            ) : <span className="rf-morph-in" aria-hidden="true">{t('communities:review.vote.skip')}</span>}
          </button>
        </div>
        <p className="sr-only" role="status" data-rf-said={vote || undefined}>
          {vote === 'yes' ? t('communities:review.said.yes') : vote === 'no' ? t('communities:review.said.no') : ''}
        </p>
      </div>
    );
  }

  // A help sheet's head: its back arrow closes it, back to the card.
  const sub = (title: string) => (
    <div className="rf-sub">
      <button type="button" aria-label={t('communities:review.sheet.close')} onClick={() => setState(rest)}>{Icon.back}</button>
      <h2>{title}</h2>
    </div>
  );
  let over: ReactNode = null;
  if (state === 'askq') {
    over = (
      <>
        {sub(t('communities:review.help.ask'))}
        <div className="rf-body">
          <p className="rf-note">{t(item.request || talk?.type === 'issue' ? 'communities:review.ask.inAiNoteClosing' : 'communities:review.ask.inAiNote')}</p>
          {asks.length ? <p className="rf-note">{t('communities:review.ask.earlier')}</p> : null}
          {asks.map((m, i) => (m.who === 'you'
            ? <div key={i} className="rf-me">{m.text}</div>
            : <div key={i} className="rf-ai"><small>{Icon.spark}<span>{t('communities:review.ask.who')}</span></small><p>{m.text}</p></div>))}
        </div>
        <div className="rf-ask-form">
          <button type="button" className="rf-go" data-rf-ask-in-ai="" onClick={askInAi}>{t('communities:review.ask.inAi')}</button>
        </div>
      </>
    );
  } else if (state === 'talk') {
    over = (
      <>
        {sub(t('communities:review.help.talk'))}
        <div className="rf-body rf-thread">
          <ThreadTalk item={item} />
        </div>
      </>
    );
  } else if (state === 'try') {
    over = (
      <>
        {sub(t('communities:review.help.try'))}
        <div className="rf-body">
          {item.stagingUrl ? (
            <>
              <p className="rf-note">{t('communities:review.try.note')}</p>
              <button
                type="button"
                className="rf-go rf-go-wide"
                data-rf-try=""
                onClick={() => callAppView('ensureStaging', item.id, item.stagingUrl, null, { app: { slug: item.app.slug, name: item.app.name } })}
              >{t('communities:review.try.open')}</button>
            </>
          ) : (
            <>
              <p className="rf-note">{t('communities:review.try.none')}</p>
              <a className="rf-link" href={href}>{t('communities:review.more.open')}</a>
            </>
          )}
        </div>
      </>
    );
  }

  const label = item.task ? t('communities:review.task.label') : t('communities:review.sheet.label');
  return (
    <>
      <section
        ref={restRef}
        className="rf-sheet rf-sheet-rest"
        aria-label={label}
        data-rf-sheet={panelOpen(state) ? state : rest}
        inert={sheetOpen(state) || undefined}
      >
        <div className="rf-sheet-inner">{restBody}</div>
      </section>
      {over ? (
        <section
          ref={overRef}
          className="rf-sheet rf-sheet-over"
          aria-label={label}
          style={height == null ? { maxHeight } : { height, maxHeight }}
          data-rf-sheet={state}
        >
          <div className="rf-sheet-inner">
            <button type="button" className="rf-grab" aria-label={t('communities:review.sheet.close')} onClick={() => setState(rest)}><span /></button>
            {over}
          </div>
        </section>
      ) : null}
    </>
  );
}
