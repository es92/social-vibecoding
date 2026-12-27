/**
 * What a card that is not a vote is about (./task.ts), in the picture's
 * place: a plan's lines, the checks that failed, what Homeroom bot said, the
 * message that names the person, or the versions to pick from.
 *
 * It is as tall as what it holds, up to the room the card has left, and the
 * card keeps its height and its buttons their place whatever it holds. What
 * does not fit fades out at its foot: the main button opens all of it.
 *
 * Everything in it was written by a person or by Homeroom bot, so it is drawn
 * as text, never as markup, and reads in its own direction (`dir="auto"`).
 */

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { XIcon } from '@/components/ui/icons';

import { useMessages } from '../../lib/i18n/react';
import { agoStamp } from '../../lib/timestamp';
import { plainSummary } from '../dev-board/card/change';
import type { NeedsBox } from './task';

const HEAD: Record<NeedsBox['kind'], string> = {
  plan: 'communities:review.task.box.plan',
  choices: 'communities:review.task.box.choices',
  checks: 'communities:review.task.box.checks',
  said: 'communities:review.task.box.said',
  wrong: 'communities:review.task.box.wrong',
  messages: 'communities:review.task.box.messages',
  versions: 'communities:review.task.box.versions',
};

/** A numbered or marked line, with a second line under it when there is one. */
function Line({ mark = null, text, sub }: { mark?: ReactNode; text: string; sub?: string | null }): ReactNode {
  return (
    <li className="rf-box-line">
      {mark}
      <span className="rf-box-words">
        <span className="rf-box-text" dir="auto">{text}</span>
        {sub ? <span className="rf-box-sub" dir="auto">{sub}</span> : null}
      </span>
    </li>
  );
}

export function TaskBox({ box }: { box: NeedsBox }): ReactNode {
  const t = useMessages('communities');
  useMessages('messages');
  const ref = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => setCut(el.scrollHeight - el.clientHeight > 1);
    read();
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(read) : null;
    watch?.observe(el);
    return () => watch?.disconnect();
  }, [box]);
  const number = (n: number) => <b className="rf-box-n" aria-hidden="true">{n}</b>;
  let body: ReactNode;
  if (box.kind === 'plan') {
    // The numbers are the plan's own, as its page draws them
    // (../messages/bot-plan-view.tsx): a note among its steps has none.
    body = <ul>{box.lines.map((line, i) => <Line key={i} mark={line.n ? number(line.n) : null} text={plainSummary(line.text)} />)}</ul>;
  } else if (box.kind === 'choices') {
    body = <ol>{box.lines.map((line, i) => <Line key={i} mark={number(i + 1)} text={plainSummary(line)} />)}</ol>;
  } else if (box.kind === 'checks') {
    const mark = <span className="rf-box-x" aria-hidden="true"><XIcon width={11} height={11} strokeWidth="3" /></span>;
    body = <ul>{box.failing.map((c, i) => <Line key={i} mark={mark} text={c.name} sub={c.why} />)}</ul>;
  } else if (box.kind === 'versions') {
    // The letters its page gives them.
    const letter = (i: number) => <b className="rf-box-n" aria-hidden="true">{String.fromCharCode(65 + i)}</b>;
    body = (
      <ul>
        {box.lines.map((v, i) => (
          <Line key={i} mark={letter(i)} text={v.title || t('communities:reel.fallbackTitle.change')} sub={v.by ? t('communities:review.desc.by', { name: v.by }) : null} />
        ))}
        {box.close ? <Line mark={letter(box.lines.length)} text={t('communities:review.task.box.close')} /> : null}
      </ul>
    );
  } else if (box.kind === 'messages') {
    body = box.messages.map((m, i) => {
      const name = m.bot ? t('messages:ai.named.bot') : m.by || t('messages:ai.named.somebody');
      return (
        // The last one is the message that names the person.
        <div key={m.id} className="rf-box-msg" data-named={i === box.messages.length - 1 ? '' : undefined}>
          <span className="rf-box-face" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
          <div className="rf-box-words">
            <p className="rf-box-who">{name}{m.at ? <span>{agoStamp(m.at).text}</span> : null}</p>
            <p className="rf-box-said" dir="auto">{plainSummary(m.text)}</p>
          </div>
        </div>
      );
    });
  } else {
    body = <p className="rf-box-said" dir="auto">{plainSummary((box as { text: string }).text)}</p>;
  }
  const more = 'more' in box ? Number(box.more) || 0 : 0;
  return (
    <div className="rf-box-room">
      <div ref={ref} className="rf-box" data-rf-box={box.kind} data-cut={cut ? '' : undefined}>
        <h3 className="rf-box-head">{t(HEAD[box.kind])}</h3>
        {body}
        {more ? <p className="rf-box-more">{t('communities:review.task.box.more', { count: more })}</p> : null}
      </div>
    </div>
  );
}
