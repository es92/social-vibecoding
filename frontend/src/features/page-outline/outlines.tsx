/**
 * THE OUTLINE OF THE PAGE A LINK OPENS (prototype, loading placeholder survey).
 *
 * Today a link opened cold paints Home's placeholder, then an empty ground,
 * and only then the page's own placeholder. These are the outlines of the
 * pages a link can open, drawn with the pages' own classes so that what
 * arrives lands on them. They hold only what the address says: which page it
 * is. A project's name and colour are added when this device has seen it.
 *
 * All of them are in the document, unshown. `<html data-page-outline="…">`
 * shows one: written by the script in head.html before the first paint, and
 * by ./store.ts for a link followed inside the running app.
 */
import type { ReactNode } from 'react';

import { Skeleton } from '@/components/ui/skeleton';
import { ChevronDownIcon, ListBulletIcon, SearchIcon, XIcon } from '@/components/ui/icons';
import { GroupedList, ListRow } from '@/components/ui/grouped-list';

import { useMessages } from '../../lib/i18n/react';
import { NewLineButton } from '../ai/new-chat-button';
import { HubOutline } from '../dev-board/workshop/hub-outline';
import { ShapeView } from './shape-view';
import { RAIL, SHAPES } from './shapes';

const BAR = 'inline-block max-w-full rounded bg-zinc-200 align-top dark:bg-zinc-800';
const SOFT = 'inline-block max-w-full rounded bg-zinc-200/70 align-top dark:bg-zinc-800/70';
/** A text line's own box, filled. */
const line = (w: string, soft = false): ReactNode => <span className={`${soft ? SOFT : BAR} ${w}`}>{'\u00a0'}</span>;

/**
 * A request's, a change's or a decision's page: its head card, the start of
 * its description card and the reply box. `title` is what the tapped row said.
 */
export function ThreadOutline({ title = null, steps = false, tile = null }: { title?: string | null; steps?: boolean; tile?: string | null }): ReactNode {
  return (
    <div className="to-page" data-thread-outline="">
      <section className="to-card">
        <header className="to-head">
          <span className="to-round to-list"><ListBulletIcon /></span>
          <span className="to-tile">{tile ? <img src={tile} alt="" /> : null}</span>
          <span className="to-round to-more"><i /><i /><i /></span>
          <span className="to-round to-close"><XIcon /></span>
          <div className="to-kicker">{line('w-24', true)}<span className="to-pill" /></div>
          <div className="to-title">{title || <>{line('w-full')}<br />{line('w-1/2')}</>}</div>
          {steps ? <div className="to-steps">{[0, 1, 2, 3, 4].map((i) => <span key={i}><i /><b /></span>)}</div> : null}
        </header>
        <div className="to-body">
          <p>{line('w-full', true)}<br />{line('w-11/12', true)}<br />{line('w-3/5', true)}</p>
          <span className="to-block" />
          <p>{line('w-1/3')}<br />{line('w-3/4', true)}</p>
        </div>
      </section>
      <div className="to-composer"><span /></div>
    </div>
  );
}

/** Rows of a list card (Needs you, All workshop threads), at the row's own box. */
export function CardRowsOutline({ n = 6 }: { n?: number }): ReactNode {
  return (
    <div className="flex flex-col" data-card-rows-outline="">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="ai-row flex w-full items-center gap-3 px-3" data-outline-row="">
          <span className="h-4 w-4 shrink-0 rounded bg-zinc-200 dark:bg-zinc-800" />
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] leading-5">{line(['w-5/6', 'w-2/3', 'w-3/4'][i % 3])}</span>
            <span className="block text-[12px] leading-4">{line(['w-1/4', 'w-1/3', 'w-1/5'][i % 3], true)}</span>
          </span>
          <span className="h-3 w-9 shrink-0 rounded bg-zinc-200/70 dark:bg-zinc-800/70" />
        </div>
      ))}
    </div>
  );
}

/** A project's Workshop: its own controls, which need no answer, over rows. */
export function WorkshopOutline(): ReactNode {
  const t = useMessages('messages');
  return (
    <div className="dev-ws dev-ws-outline" data-workshop-outline="">
      <div className="dev-ws-allbar">
        <span className="dev-ws-switch inline-flex max-w-[14rem] items-center gap-1.5 px-3 text-[12.5px]">
          <span className="app-icon-tile h-5 w-5 rounded-md" />
          <span className="dev-ws-switch-name min-w-0 truncate" data-outline-name="">{line('w-20')}</span>
          <ChevronDownIcon className="h-4 w-4 shrink-0 opacity-60" />
        </span>
        <span className="dev-ws-newchat">
          <NewLineButton label={t('messages:newThread.start')} onOpen={() => {}} tabIndex={-1} />
        </span>
        <span className="dev-ws-search dev-ws-outline-search"><SearchIcon className="h-[17px] w-[17px] opacity-60" />{t('messages:ai.search.placeholder')}</span>
        <span className="dev-ws-outline-filter">{line('w-20', true)}</span>
      </div>
      <div className="dev-ws-outline-card">
        <div className="dev-ws-outline-head">{t('messages:ai.work.title')}</div>
        <CardRowsOutline n={7} />
      </div>
    </div>
  );
}

/** The rows of a project's channel: a face, a name and a line, from the top. */
export function RoomRows({ n = 5 }: { n?: number }): ReactNode {
  const bar = 'block rounded bg-zinc-200 dark:bg-zinc-800';
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex gap-3 px-3 py-2.5">
          <span className="h-9 w-9 shrink-0 rounded-full bg-zinc-200 dark:bg-zinc-800" />
          <span className="min-w-0 flex-1"><span className={`${bar} h-3.5 ${i % 2 ? 'w-32' : 'w-44'}`} /><span className={`${bar} mt-2 h-3.5 opacity-70 ${['w-5/6', 'w-3/5', 'w-11/12'][i % 3]}`} /></span>
        </div>
      ))}
    </>
  );
}

/** Message bubbles, other people's and yours, standing at the foot as the newest do. */
export function BubblesOutline({ n = 6 }: { n?: number }): ReactNode {
  return (
    <div className="messages-outline-bubbles" data-bubbles-outline="">
      {Array.from({ length: n }, (_, i) => {
        const self = i % 3 === 1;
        return (
          <div key={i} className={`messages-message messages-message-bubble ${self ? 'messages-message-self' : ''}`}>
            {self ? null : <span className="h-8 w-8 shrink-0 rounded-full bg-zinc-200 dark:bg-zinc-800" />}
            <div className="min-w-0 flex-1 messages-bubble-wrap">
              <div className="messages-message-head">{line(self ? 'w-12' : 'w-32', true)}</div>
              <div className="messages-bubble messages-bubble-outline" data-w={i % 3} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** A conversation: who it is with (known after the list has been read), its messages, the box. */
function ConversationOutline(): ReactNode {
  return (
    <section className="flex messages-thread-pane messages-outline-pane">
      <header className="messages-thread-header">
        <span className="h-10 w-10 shrink-0 rounded-full bg-zinc-200 dark:bg-zinc-800" />
        <div className="min-w-0 flex-1">
          <div className="messages-thread-name">{line('w-40')}</div>
          <div className="messages-thread-sub">{line('w-24', true)}</div>
        </div>
      </header>
      <div className="messages-thread-scroll"><BubblesOutline /></div>
      <div className="messages-composer chat-composer-bar platform-safe-bar">
        <div className="messages-composer-card"><div className="messages-composer-row flex items-end"><span className="block h-9" /></div></div>
      </div>
    </section>
  );
}

/** Needs you, across projects: its heading and rows. */
export function NeedsOutline(): ReactNode {
  return (
    <div className="max-w-2xl mx-auto" data-needs-outline="">
      <div className="pt-5" />
      <div className="px-3">
        <div className="text-xs font-bold uppercase tracking-[0.06em] px-4 pb-2 pt-6">{line('w-40', true)}</div>
        <GroupedList tone="plane" className="mx-4">
          {Array.from({ length: 8 }, (_, i) => (
            <ListRow
              key={i}
              leading={<Skeleton shape="block" className="h-[26px] w-[26px] rounded-[7px]" />}
              title={line(['w-5/6', 'w-2/3', 'w-3/4'][i % 3])}
              subtitle={line(['w-1/2', 'w-3/5', 'w-2/5'][i % 3], true)}
            />
          ))}
        </GroupedList>
      </div>
    </div>
  );
}

/** One project's Needs you: the first decision's page. */
export function ReviewOutline(): ReactNode {
  return (
    <div className="rf-page rf-page-outline" data-review-outline="">
      <div className="rf-top"><p className="rf-top-where">{line('w-40', true)}</p></div>
      <div className="rf-page-body">
        <h2 className="rf-title">{line('w-full')}<br />{line('w-2/3')}</h2>
        <div className="rf-about">{line('w-full', true)}<br />{line('w-4/5', true)}</div>
        <span className="block min-h-0 flex-1 rounded-2xl bg-zinc-200/70 dark:bg-zinc-800/70" />
      </div>
    </div>
  );
}

/** Settings: its groups are the same for everybody. */
function SettingsOutline(): ReactNode {
  return (
    <div className="settings-outline">
      <div className="settings-outline-title">{line('w-32')}</div>
      <div className="settings-outline-sub">{line('w-72', true)}</div>
      <span className="settings-outline-search" />
      {[4, 1, 1, 3].map((rows, g) => (
        <div key={g}>
          <div className="settings-outline-head">{line('w-36')}</div>
          <GroupedList tone="plane" className="mx-0">
            {Array.from({ length: rows }, (_, i) => (
              <ListRow key={i} leading={<Skeleton shape="block" className="h-7 w-7 rounded-[8px]" />} title={line(i % 2 ? 'w-32' : 'w-24')} subtitle={g === 0 && i % 2 ? line('w-52', true) : undefined} />
            ))}
          </GroupedList>
        </div>
      ))}
    </div>
  );
}

/** Every outline, one shown at a time by `<html data-page-outline>`. */
export function PageOutlines(): ReactNode {
  return (
    <div id="page-outline" aria-hidden="true">
      <div className="page-outline-bar"><span className="page-outline-back" /><b className="page-outline-name" /></div>
      {/* From 768px: the same pages beside the sidebar (./shapes.ts). */}
      <div className="page-outline-wide">
        <ShapeView regions={[RAIL]} />
        {Object.keys(SHAPES).map((page) => <div key={page} data-outline-wide={page}><ShapeView regions={SHAPES[page]} /></div>)}
      </div>
      <div className="page-outline-page">
        <div data-outline="thread"><ThreadOutline /></div>
        <div data-outline="change"><ThreadOutline steps /></div>
        <div data-outline="hub"><HubOutline /></div>
        <div data-outline="workshop"><WorkshopOutline /></div>
        <div data-outline="review"><ReviewOutline /></div>
        <div data-outline="needs"><NeedsOutline /></div>
        <div data-outline="conversation"><ConversationOutline /></div>
        <div data-outline="settings"><SettingsOutline /></div>
        <div data-outline="app"><div className="app-outline"><span className="app-outline-tile" /><b className="app-outline-name" /><small className="app-outline-says" /></div></div>
      </div>
    </div>
  );
}
