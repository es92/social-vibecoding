/**
 * The title the tapped row said, for the thread it opens (prototype, loading
 * placeholder survey): the head says it while the thread is read, instead of
 * "Thread".
 */
const hints = new Map<number, string>();
export function hintThreadTitle(rootId: number | null | undefined, title: string | null | undefined): void {
  if (rootId && title) hints.set(Number(rootId), title);
}
export function threadTitleHint(rootId: number | null | undefined): string | null {
  if (!rootId) return null;
  const known = hints.get(Number(rootId));
  if (known) return known;
  // The thread that opens within a moment of a tap is the row's.
  if (tapped && Date.now() - tapped.at < 1500) { hints.set(Number(rootId), tapped.title); return tapped.title; }
  return null;
}

let tapped: { title: string; at: number } | null = null;
/** The row just tapped, whatever it opens. */
export function tappedTitle(title: string | null | undefined): void {
  tapped = title ? { title, at: Date.now() } : null;
}
