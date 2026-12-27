import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

/**
 * The shape of content that has not arrived yet.
 *
 * ── Why this is a primitive and not three more copies ─────────────────
 *
 * Four surfaces had already grown their own — the Dev board's cards
 * (features/dev-board/card/skeleton.tsx), the launcher's tiles
 * (features/apps/tile-skeleton.tsx) — and three more screens were still
 * showing the WORD "Loading…" instead: the leaderboard, Messages and Profile.
 * What those three need is not a fourth bespoke skeleton, it is the two or
 * three greys every skeleton is made of, so each screen can lay them out at
 * ITS OWN row geometry. A shared row shape would be the wrong sharing: a
 * 66px conversation row, a bordered leaderboard row and a profile identity
 * card have nothing in common except the colour.
 *
 * ── The two greys, and why they differ ────────────────────────────────
 *
 * `line` is the strong one and stands in for a title; `muted` is dimmer and
 * stands in for the meta row under it, because that is the contrast the real
 * rows have. Rendering both at one weight makes a skeleton read as a graphic
 * rather than as text that has not arrived — the same reason the board's
 * placeholder bars vary in width by row.
 *
 * ── It stands still ───────────────────────────────────────────────────
 *
 * A placeholder for content that is still loading does not move, on any
 * screen: no pulse, no shimmer. It pulsed until 27 Dec 2026. An animation is
 * drawn again with every frame while the page is working to draw what it is
 * waiting for: on Home that took 5 to 14% of a processor core for as long as
 * it loaded, and its first app came later for it on a slow device. What says
 * that something is RUNNING may move: the bot's three dots, a step being
 * built, a status dot. tests/screen-skeletons.test.js holds that list.
 *
 * What a placeholder carries instead is the class `loading-shape`. It has no
 * styles. It is how the page is asked whether it is still loading: the
 * installed app's launch cover waits until none is on screen
 * (public/js/native-chrome.js, firstScreenDrawn). <SkeletonGroup> puts it
 * on; a placeholder drawn without the group names it itself, once, on its
 * outermost element.
 *
 * The group also carries the single `role="status"` label: a screen reader
 * should hear "Loading conversations" once, not a description of fourteen
 * decorative rectangles.
 *
 * Sizes come from the CALLER, as Tailwind literals on `className` — the
 * extractor is a regex over source text, so a computed `w-${n}/4` compiles
 * to nothing, and every width in a skeleton is a property of the row it is
 * standing in for rather than of this file.
 */
const skeleton = cva('shrink-0', {
  variants: {
    shape: {
      /** A title line. Defaults to the real thing's 12px cap height. */
      line: 'h-3 rounded bg-zinc-200 dark:bg-zinc-800',
      /** The dimmer meta line beneath it. */
      muted: 'h-2.5 rounded bg-zinc-200/70 dark:bg-zinc-800/70',
      /** An avatar. The caller sizes it; `rounded-full` is the shape. */
      circle: 'rounded-full bg-zinc-200 dark:bg-zinc-800',
      /** A tile, a card face, a button — anything with a squared corner. */
      block: 'rounded-lg bg-zinc-200 dark:bg-zinc-800',
    },
  },
  defaultVariants: { shape: 'line' },
});

export interface SkeletonProps
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof skeleton> {}

export function Skeleton({ className, shape, ...props }: SkeletonProps) {
  return <div className={cn(skeleton({ shape }), className)} {...props} />;
}

/**
 * A bar standing in for words, inside the line they will be written in. The
 * line keeps the height its own type gives it, so a row or a heading drawn
 * with one is the size it is with its words. A span, because it goes where
 * words go: a heading, a paragraph, a row's title.
 */
export function SkeletonText({ className, shape, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof skeleton>) {
  return <span className={cn(skeleton({ shape }), 'inline-block max-w-full align-middle', className)} {...props} />;
}

/**
 * The wrapper: the mark of a page still loading, one label for assistive
 * tech, and `aria-hidden` over the geometry so the label is all that is
 * announced.
 */
export function SkeletonGroup({
  label,
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { label: string }) {
  return (
    <>
      <div className="sr-only" role="status">{label}</div>
      <div className={cn(className, 'loading-shape')} aria-hidden="true" {...props}>
        {children}
      </div>
    </>
  );
}
