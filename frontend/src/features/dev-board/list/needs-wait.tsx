/**
 * NEEDS YOU'S ROWS WHILE THEY ARE READ (26 Dec 2026): the loading
 * placeholder both task lists draw under Needs you (./task-cards.tsx), so
 * that Waiting on someone and what follows stand where they will be once the
 * rows are in. Until then the sections' heads stood together with nothing
 * under them, and Waiting on someone moved from the top of the list to past
 * the foot of the screen.
 *
 * ONE ELEMENT FOR ALL THE ROWS. app.css (NEEDS YOU, WHILE IT IS READ) draws
 * them as a picture that repeats, at the real rows' height, from three
 * numbers: how many rows have two lines, how many have three, and whether
 * Show more is under them (./needs-rows.ts says where they come from). So a
 * list of twenty rows costs what a list of three does.
 *
 * THE PRERENDER HAS NO NUMBERS ('document'), so the element has no height
 * there. On a cold load app.js's boot step puts this device's numbers on it
 * before anything is painted (App._drawBootNeeds), and the first render
 * takes the ones the document carries, so hydration finds the markup it
 * renders and the rows stand from the first paint.
 */

import type { CSSProperties, ReactNode } from 'react';

import { SkeletonGroup } from '@/components/ui/skeleton';

import type { NeedsRows } from './needs-rows';

export function NeedsWait({ rows, label }: { rows: NeedsRows | 'document'; label: string }): ReactNode {
  const style = rows === 'document' ? undefined : {
    '--needs-two': rows.two, '--needs-three': rows.three, '--needs-more': rows.more ? 1 : 0,
  } as CSSProperties;
  return <SkeletonGroup label={label} className="needs-wait animate-none text-zinc-200 dark:text-zinc-800" style={style} data-needs-wait="" />;
}
