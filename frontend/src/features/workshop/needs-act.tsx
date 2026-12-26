/**
 * The Needs you page's "Waiting on you to act" list (#7928): everything in
 * the shared Needs you band that is not a vote or question card reviewed by
 * the review flow — a setup hand-back, a plan, a fix of yours, an @ mention,
 * an unfinished private thread, and the open threads whose next move is
 * yours. Each row opens its request, change or thread, in the same grouped
 * list and tile as the page's other on-page rows.
 *
 * Rendered only while the page is open, never in the first render.
 */

import type { CSSProperties, ReactNode } from 'react';

import { GroupedList, ListRow, SectionHeader } from '@/components/ui/grouped-list';
import { Skeleton } from '@/components/ui/skeleton';
import { useMessages } from '../../lib/i18n/react';
import { AppIconContent, appIconKind } from '../apps/app-card-view';
import { botTabAddress } from '../ai/door';
import { nextWords, type AiApp, type AiThread, type Phrase, type WorkRow } from '../ai/model';

export interface NeedsActListProps {
  rows: WorkRow[];
  threads: AiThread[];
}

function tile(app: AiApp | null): ReactNode {
  const shown = app || { slug: '', name: '', icon_url: null, icon_emoji: null };
  return (
    <span className="app-icon-tile workshop-reel-tile" data-icon={appIconKind(shown as never)} aria-hidden="true">
      <AppIconContent app={shown as never} />
    </span>
  );
}

export function NeedsActList({ rows, threads }: NeedsActListProps): ReactNode {
  const t = useMessages('communities');
  const tm = useMessages('messages');
  const say = (p: Phrase | null): string => {
    if (!p) return '';
    const nested = p.nested ? Object.fromEntries(Object.entries(p.nested).map(([k, q]) => [k, say(q)])) : null;
    return tm(p.id, nested ? { ...p.values, ...nested } : p.values);
  };
  const hrefOf = (row: WorkRow): string => row.href || (row.rootId != null ? botTabAddress({ threadRootId: row.rootId }) : '');
  return (
    <section data-needs-acts="">
      <SectionHeader className="px-4 pb-2 pt-6">{t('communities:reel.act.title')}</SectionHeader>
      <GroupedList tone="plane" aria-label={t('communities:reel.act.label')} data-needs-act="">
        {rows.map((row) => (
          <ListRow
            key={`row:${row.key}`}
            as="a"
            href={hrefOf(row)}
            data-needs-act-row={row.key}
            leading={tile(row.app)}
            title={row.title}
            subtitle={say(row.sub)}
          />
        ))}
        {threads.map((th) => (
          <ListRow
            key={`thread:${th.threadId}`}
            as="a"
            href={th.href}
            data-needs-act-row={`thread:${th.threadId}`}
            leading={tile(th.app)}
            title={th.title || ''}
            subtitle={say(nextWords(th))}
          />
        ))}
      </GroupedList>
    </section>
  );
}

/** As many rows as fill any screen: the list stops at the window's height (app.css `.needs-load-rows`). */
export const ROWS_FILL = 40;

/**
 * The list's place while it is read: its heading's box and its card, with
 * `rows` rows in it, or a screenful when the number is not known. The rows are
 * one element whatever their number (app.css `.needs-load-rows`).
 */
export function NeedsActLoading({ rows }: { rows: number | null }): ReactNode {
  return (
    <section data-needs-acts="" data-needs-loading="" aria-hidden="true">
      <div className="px-4 pb-2 pt-6"><Skeleton className="my-0.5 w-40" /></div>
      <GroupedList tone="plane">
        <div className="needs-load-rows bg-zinc-200 dark:bg-zinc-800" style={{ '--needs-rows': rows ?? ROWS_FILL } as CSSProperties} />
      </GroupedList>
    </section>
  );
}
