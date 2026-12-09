/**
 * ONE OF THE WORKSHOP LIST'S CARDS (30 Nov 2026, ./board-list.tsx): a
 * section of the list (Needs you, Waiting on someone, In progress, Done) in
 * one shape, so a first visit reads four numbers rather than four lists.
 *
 *   ┌───────────────────────────────────────────────────────────┐
 *   │  3   👥 Waiting on someone                    ▫▫▫     ›   │
 *   │      1 waiting on @jo · 2 not started                     │
 *   └───────────────────────────────────────────────────────────┘
 *
 * Shut, it is its number, its name over one line saying what it is made of,
 * and its deck (not on a phone, app.css): a card for each of its things, up
 * to eight, the top three its pictures (those with one first, and what a row
 * is where it has none), the rest plain backs, stepping back as a solitaire
 * cascade, each a little smaller. A
 * press anywhere on it opens its rows in place, under the same head, which
 * then says Show less. With nothing in it the card says 0 and why, and is
 * not a button: there is nothing to open. While the filter bar narrows the
 * list, a card with matches is open and stays so (`held`), as every match
 * was in sight before the cards.
 *
 * The heading is the section's name and count, as the bands' was
 * (BandHead's spoken name), and the button inside it is the disclosure.
 *
 * WHAT IT IS MADE OF, DRAWN (30 Nov 2026). When the line names two kinds of
 * thing or more ("3 votes · 16 more to look at"), each fact is led by a dot
 * and the bar under the line has one part for each, in the same order, as
 * long as its share, in the dot's shade: the first in the card's own ink,
 * each after it paler (app.css `--board-card-tone`). One kind is the line
 * alone. Done draws this week's days instead (`days`, ./done-weeks.tsx
 * doneDays). What is moving rides beside the name: one tag (`badge`, the
 * shell's StateTag) for what is new since your last visit or went live today.
 *
 * A CARD THAT IS A DOOR (1 Dec 2026): the Communities page's All
 * communities cards (../../communities/all-cards.tsx), Needs you and All
 * workshop threads, are this card shut, drawn the same way (its number, its
 * name over its facts, the bar, the deck), and `href` makes the whole head a
 * link to the page it sums up rather than a disclosure: it never opens in
 * place. With nothing in it, it is still a link: the page says why.
 *
 * OPEN, THE HEAD IS COMPACT (1 Dec 2026, option B): about 56px, its number
 * smaller, the name and its line on one line (`.board-card-top`) and the bar
 * a thin line under them, so the rows start sooner. Shut, nothing changes:
 * the name over its line over the bar. app.css draws both.
 *
 * THE WORKSHOP'S LOOK (9 Dec 2026, `look="workshop"`, the project's own
 * list only: the Homeroom bot tab and the Communities page keep the card
 * above). The name a size up; its line is said, not shown: the words stay
 * in the head for a screen reader and for the page's checks, and a card's
 * bar shows them in a small label while the pointer is on it or the head
 * has the keyboard (Done's days show its line the same way). A card with
 * nothing in it, or still being read, keeps its line in sight: there it
 * says why. Shut, the chevron points down; and a card opens and shuts by
 * unfolding its rows (`.board-card-fold`): once a card has been opened its
 * rows stay in the page, folded away and inert while it is shut, so shutting
 * it folds them back rather than dropping them. No motion for reduced
 * motion.
 */

import { useId, useState, type CSSProperties, type ReactNode, type Ref } from 'react';

import { ChevronDownIcon, ChevronRightIcon } from '@/components/ui/icons';
import { PersonAvatar } from '@/components/ui/feed';
import { StateTag, type TagState } from '@/components/ui/state-tag';

import { useMessages } from '../../../lib/i18n/react';
import { getDateLocale, listText } from '../../../lib/i18n/runtime';
import { GlyphTile } from '../../ai/glyph-tile';
import type { PeekFace } from '../../ai/tally';
import type { CardKey } from './open-cards';
import { usePageDark } from '../../../lib/page-theme';
import { pictureFor, type CardPerson } from './task-model';
import type { DayBar } from './done-weeks';

/** The first three things a shut card shows, as their rows' pictures. */
export const PEEK_MAX = 3;

/**
 * At most this many cards in a shut card's deck: the three it shows, then up
 * to five plain backs behind them (30 Nov 2026, agreed on the options page).
 * A bigger section draws the same eight; its number says how many.
 */
export const DECK_MAX = 8;

/**
 * Pure: card `i` of a deck (0 = the top card), as a solitaire cascade: how far
 * it stands in from the deck's end (16px apart for the three shown, then 5px
 * for each back), how much smaller it is (2% a card, steadily: the eighth is
 * 87%), and how much darker (its veil, 0 to 1).
 */
export function deckCard(i: number): { x: number; scale: number; veil: number } {
  return {
    x: i <= 2 ? 16 * i : 32 + 5 * (i - 2),
    scale: Math.round(0.98 ** i * 1000) / 1000,
    veil: i === 0 ? 0 : i <= 2 ? 0.06 * i : 0.16 + 0.03 * (i - 2),
  };
}

/** One fact of a card's line and its number: a part of the bar under it. */
export interface CardFact {
  text: string;
  n: number;
}

export interface ListCardProps {
  /** Which section it is; `threads` is the Communities page's All workshop threads card (a door, `href`). */
  id: CardKey | 'threads';
  /**
   * `data-ai-sheet` where it is not the card's key (1 Dec 2026): the
   * Homeroom bot tab's cards keep the names its bands had (open, busy, live)
   * for the checks that find them (../../ai/lists.tsx AiCards).
   */
  sheet?: string;
  /** The card's own element (1 Dec 2026): the bot tab's Done, which #homeroom-bot/history scrolls to. */
  cardRef?: Ref<HTMLDivElement>;
  /** `data-ai-list` of the section: which of the tab's lists it is. */
  list: string;
  name: string;
  icon: ReactNode;
  /** The card's number; null while the section is still being read. */
  count: number | null;
  /** What it is made of, or why it is empty. */
  line: string;
  /** The line's facts with their numbers: two or more draw the dots and the bar. */
  facts?: readonly CardFact[];
  /** Done: this week's days, Monday first. */
  days?: readonly DayBar[] | null;
  /** One tag beside the name ("2 new", "3 today"). */
  badge?: { text: string; state: TagState } | null;
  /** It asks for you (Needs you): its number, name and a dot in the accent ink. */
  owe?: boolean;
  /** Its rows, for the shut card's pictures (a Line, or just what the deck draws of one). */
  peeks?: readonly PeekFace[];
  /**
   * 9 Dec 2026 (the Workshop's look): who the card is about, drawn as faces
   * in the deck's place while it is shut (./task-model.ts cardPeople). With
   * nobody to show, the deck.
   */
  people?: { people: readonly CardPerson[]; total: number } | null;
  /**
   * A door, not a disclosure (above): the head is a link to this address,
   * named `label`, and the card never opens in place.
   */
  href?: string;
  /** The link's accessible name, with `href`. */
  label?: string;
  open: boolean;
  /** There is something to open. */
  some: boolean;
  /** Open whatever the viewer chose (the filter bar narrows the list). */
  held?: boolean;
  onToggle: (open: boolean) => void;
  /** The Workshop's look (above): the name a size up, the line in the bar's label, the rows unfolding. */
  look?: 'workshop';
  children?: ReactNode;
}

/** Pure: the rows a shut card shows, those with a picture first, then the rest in order. */
export function peekLines<T extends PeekFace>(lines: readonly T[]): T[] {
  return [...lines.filter((line) => !!line.pic), ...lines.filter((line) => !line.pic)].slice(0, PEEK_MAX);
}

const SHADES = 4;

/** The line as facts, each led by its part's dot. */
function Facts({ facts }: { facts: readonly CardFact[] }): ReactNode {
  return (
    <span className="board-card-line board-card-facts" data-board-card-line="">
      {facts.map((fact, i) => (
        <span key={fact.text} className="board-card-fact" data-shade={Math.min(i, SHADES - 1)}>
          <i className="board-card-key" aria-hidden="true" />
          {fact.text}
        </span>
      ))}
    </span>
  );
}

/**
 * The Workshop's look: what the line says, in a small label over the bar
 * while the pointer is on it (app.css). The facts with their dots, or the
 * line as it is. Only drawn; the line itself is still in the head. It
 * follows the bar or the days in the head's text, the rule that shows it
 * reading the one before it.
 */
function BarTip({ facts, line }: { facts: readonly CardFact[]; line: string }): ReactNode {
  return (
    <span className="board-card-tip" data-board-card-tip="">
      {facts.length > 1 ? facts.map((fact, i) => (
        <span key={fact.text} className="board-card-fact" data-shade={Math.min(i, SHADES - 1)}>
          <i className="board-card-key" />
          {fact.text}
        </span>
      )) : line}
    </span>
  );
}

/**
 * The bar of the facts' parts. It stands outside the name and its line
 * (`.board-card-top`), so an open card can put those two on one line and
 * the bar under them (1 Dec 2026, the compact open head).
 */
function FactsBar({ facts }: { facts: readonly CardFact[] }): ReactNode {
  return (
    <span className="board-card-bar" aria-hidden="true" data-board-card-bar="">
      {facts.map((fact, i) => <i key={fact.text} data-shade={Math.min(i, SHADES - 1)} style={{ flexGrow: fact.n }} />)}
    </span>
  );
}

/** Done's week: a bar a day, as tall as what went live that day. */
function Days({ days }: { days: readonly DayBar[] }): ReactNode {
  const t = useMessages('project');
  const most = Math.max(1, ...days.map((day) => day.n || 0));
  let letter: Intl.DateTimeFormat | null = null;
  let name: Intl.DateTimeFormat | null = null;
  try {
    letter = new Intl.DateTimeFormat(getDateLocale(), { weekday: 'narrow', timeZone: 'UTC' });
    name = new Intl.DateTimeFormat(getDateLocale(), { weekday: 'long', timeZone: 'UTC' });
  } catch { /* a day without its letter */ }
  return (
    <span className="board-card-days" aria-hidden="true" data-board-card-days="">
      {days.map((day) => {
        const at = new Date(day.at);
        const kind = day.later ? 'later' : day.n == null ? 'unread' : day.n ? 'some' : 'none';
        const dayName = name ? name.format(at) : '';
        const title = day.later ? undefined : day.n == null
          ? t('project:boardList.card.dayUnread', { day: dayName })
          : t('project:boardList.card.day', { day: dayName, count: day.n });
        return (
          <span key={day.at} className="board-card-day" data-day={kind} data-today={day.today ? '' : undefined} title={title}>
            <i style={kind === 'some' ? { height: `${Math.round(5 + ((day.n || 0) / most) * 17)}px` } : undefined} />
            <b>{letter ? letter.format(at) : ''}</b>
          </span>
        );
      })}
    </span>
  );
}

/**
 * The shut card's deck: one card for each thing in the section, up to
 * DECK_MAX, the top card at the end beside the chevron and the rest stepping
 * back towards the line, smaller and darker, each casting a shadow on the one
 * behind it. The top three are the section's things, pictures first; a row
 * with no picture is what it is (../../ai/glyph-tile.tsx). The rest are
 * plain backs. Drawn back to front, so the top card is last and in front.
 */
function Peek({ lines }: { lines: readonly PeekFace[] }): ReactNode {
  // 1 Dec 2026: each picture in the page's mode, as the row draws it (task-model.ts pictureFor).
  const dark = usePageDark();
  const n = Math.min(lines.length, DECK_MAX);
  if (!n) return null;
  const faces = peekLines(lines);
  const cards = Array.from({ length: n }, (_, i) => ({ i, ...deckCard(i), line: faces[i] || null }))
    .map((card) => ({ ...card, src: card.line ? pictureFor(card.line.pic, dark) : null })).reverse();
  return (
    <span className="board-card-peek" aria-hidden="true" data-board-card-peek="" data-deck={n} style={{ width: `${64 + deckCard(n - 1).x}px` }}>
      {cards.map((card) => (
        <span
          key={card.line ? card.line.key : `back:${card.i}`}
          className="board-card-peek-one"
          data-board-card-peek-one={card.line ? (card.src ? 'shot' : 'glyph') : 'back'}
          data-cast={card.i < n - 1 ? '' : undefined}
          style={{
            insetInlineEnd: `${card.x}px`,
            transform: card.scale !== 1 ? `scale(${card.scale})` : undefined,
            '--peek-veil': card.veil.toFixed(2),
          } as CSSProperties}
        >
          {card.line ? (card.src ? <img src={card.src} alt="" loading="lazy" decoding="async" /> : <GlyphTile glyph={card.line.glyph} />) : null}
          <i className="board-card-peek-veil" />
        </span>
      ))}
    </span>
  );
}

/**
 * WHO IT IS ABOUT (9 Dec 2026, the Workshop's look): up to CARD_FACES faces
 * in the deck's place, each the one round picture every surface draws for
 * that name (@/components/ui/feed.tsx PersonAvatar: the initial on the
 * person's colour), Homeroom bot by its mark, overlapping and ringed in the
 * card's surface, then "+N" for the rest. A screen reader hears who, in the
 * card's own words ("Asked by @sam, @pat and 18 more").
 */
const BOT_MARK = '/brand/homeroom-mark.png';
const PEOPLE_WORDS: Readonly<Record<'needs' | 'others' | 'progress', string>> = Object.freeze({
  needs: 'project:boardList.card.people.needs',
  others: 'project:boardList.card.people.others',
  progress: 'project:boardList.card.people.progress',
});

function Faces({ card, people, total }: { card: 'needs' | 'others' | 'progress'; people: readonly CardPerson[]; total: number }): ReactNode {
  const t = useMessages('project');
  const tm = useMessages('messages');
  const rest = Math.max(0, total - people.length);
  const names = listText(people.map((p) => (p.bot ? tm('messages:ai.row.byBot') : `@${p.name}`)));
  const said = rest ? t('project:boardList.card.people.namesAndMore', { names, count: rest }) : names;
  return (
    <span className="board-card-faces" data-board-card-faces={String(total)}>
      <span className="board-card-faces-row" aria-hidden="true">
        {people.map((p) => (p.bot
          ? <img key="bot" className="board-card-face" src={BOT_MARK} alt="" data-board-card-face="bot" />
          : <PersonAvatar key={p.name!} name={p.name!} size={null} className="board-card-face" data-board-card-face="" />))}
        {rest ? <span className="board-card-face board-card-face-more">{t('project:boardList.card.people.more', { count: rest })}</span> : null}
      </span>
      <span className="sr-only">{t(PEOPLE_WORDS[card], { people: said })}</span>
    </span>
  );
}

export function ListCard({
  id, sheet, cardRef, list, name, icon, count, line, facts = [], days = null, badge = null,
  owe = false, peeks = [], people = null, href, label, open, some, held = false, onToggle, look, children = null,
}: ListCardProps): ReactNode {
  const t = useMessages('project');
  const tm = useMessages('messages');
  const bodyId = useId();
  const loading = count == null;
  // Open while it has something; a card that holds nothing, or is still
  // being read, is its head alone.
  const shown = !href && !loading && some && (open || held);
  const toggles = !href && !loading && some && !held;
  // The Workshop's look: once opened, the rows stay, folded while shut, so
  // the card can fold them away as it unfolded them.
  const folds = look === 'workshop' && !href;
  const [unfolded, setUnfolded] = useState(false);
  if (folds && shown && !unfolded) setUnfolded(true);
  const mounted = shown || (folds && unfolded);
  // Its line is said, not shown, while it has something to open (the bar's label shows it).
  const quiet = look === 'workshop' && !loading && some;
  const tip = quiet ? <BarTip facts={facts} line={line} /> : null;
  const spoken = count ? t('project:boardList.heading.count', { count, group: name }) : name;
  const head = (
    <>
      <span className="board-card-n" aria-hidden="true" data-board-card-n="">{loading ? '' : count}</span>
      <span className="board-card-text">
        <span className="board-card-top">
          <span className="board-card-name">
            <span className="board-card-icon" aria-hidden="true">{icon}</span>
            <span className="truncate" aria-hidden="true">{name}</span>
            {!loading && badge ? <StateTag state={badge.state} className="board-card-badge" data-board-card-badge="">{badge.text}</StateTag> : null}
          </span>
          <span className="sr-only">{spoken}</span>
          {!loading && facts.length > 1 ? <Facts facts={facts} /> : <span className="board-card-line" data-board-card-line="">{line}</span>}
        </span>
        {!loading && facts.length > 1 ? <FactsBar facts={facts} /> : null}
        {!loading && days && days.length ? <Days days={days} /> : null}
        {tip}
      </span>
      {!loading && !shown && some ? (
        look === 'workshop' && people && people.people.length && id !== 'done' && id !== 'threads'
          ? <Faces card={id} people={people.people} total={people.total} />
          : <Peek lines={peeks} />
      ) : null}
      {href ? <ChevronRightIcon className="board-card-chev" aria-hidden="true" /> : toggles ? (
        shown ? (
          <span className="board-card-less" data-board-card-less="">
            {tm('messages:ai.work.showLess')}
            <ChevronDownIcon className="board-card-chev rotate-180" aria-hidden="true" />
          </span>
        ) : look === 'workshop'
          ? <ChevronDownIcon className="board-card-chev" aria-hidden="true" />
          : <ChevronRightIcon className="board-card-chev" aria-hidden="true" />
      ) : null}
    </>
  );
  return (
    <div
      ref={cardRef}
      className="board-card"
      data-ai-sheet={sheet || id}
      data-board-card={shown ? 'open' : 'shut'}
      data-owe={owe && count ? '' : undefined}
      data-empty={!loading && !some ? '' : undefined}
      data-board-card-look={look}
      data-board-card-quiet={quiet ? '' : undefined}
    >
      <section data-ai-list={list} data-board-list-group={id}>
        <h3 className="m-0">
          {href ? (
            <a href={href} className="board-card-head" aria-label={label} data-board-card-door="">
              {head}
            </a>
          ) : toggles ? (
            <button
              type="button"
              className="board-card-head"
              aria-expanded={shown}
              aria-controls={mounted ? bodyId : undefined}
              onClick={() => onToggle(!shown)}
              data-board-card-toggle=""
            >
              {head}
            </button>
          ) : (
            <span className="board-card-head">{head}</span>
          )}
        </h3>
        {mounted && folds ? (
          <div id={bodyId} className="board-card-fold" data-board-card-body="" data-fold={shown ? 'open' : 'shut'} inert={!shown}>
            <div className="board-card-fold-in">
              <div className="pt-1">{children}</div>
            </div>
          </div>
        ) : mounted ? <div id={bodyId} className="pt-1" data-board-card-body="">{children}</div> : null}
      </section>
    </div>
  );
}
