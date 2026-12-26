/**
 * A channel's messages while its first page is read: four named rows, a face,
 * a name and one or two lines each, in the real row's own padding and gap
 * (`messages-message`), so they stand where the messages will.
 *
 * Drawn in two places that look the same: in the group chat's pane while its
 * stream waits (./general-chat.tsx ChannelWaiting), and on a topic's sheet
 * before that pane is mounted (../dev-board/workshop/project-discussion.tsx).
 * Few elements on purpose:
 * the page is styled again for every one of them, on the way to the messages.
 */

import type { ReactNode } from 'react';

import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';

import { useMessages } from '../../lib/i18n/react';

/** Each row's lines of text, by width. */
const ROWS: readonly (readonly string[])[] = [
  ['w-[78%]', 'w-1/2'],
  ['w-1/2'],
  ['w-[78%]', 'w-2/5'],
  ['w-2/5'],
];

export function TranscriptLoading(): ReactNode {
  const t = useMessages('chat');
  return (
    <SkeletonGroup label={t('chat:group.history.loading')} className="space-y-0.5" data-transcript-loading="">
      {ROWS.map((lines, i) => (
        <div key={i} className="messages-message">
          <Skeleton shape="circle" className="h-9 w-9" />
          <div className="min-w-0 flex-1">
            <Skeleton shape="muted" className="mt-1.5 mb-3 w-28" />
            {lines.map((width) => <Skeleton key={width} shape="muted" className={`mb-2.5 h-3 max-w-[26rem] ${width}`} />)}
          </div>
        </div>
      ))}
    </SkeletonGroup>
  );
}
