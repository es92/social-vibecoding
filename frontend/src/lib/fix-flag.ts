/**
 * The Homeroom bot tab's Fix it opens its change's page with `?fix=<change
 * id>` after the route: the address carries it into whichever document draws
 * the page, the side panel's frame included. The page reads it once
 * (features/dev-board/topic/failed-checks.ts). Every other route ignores a
 * fragment's query (public/js/app.js `fragQuery`).
 */

/** Pure: the change a route asks Fix it for, and the route without the flag. */
export function readFixFlag(hash: string): { changeId: number; rest: string } | null {
  const raw = String(hash || '');
  const at = raw.indexOf('?');
  if (at === -1) return null;
  const params = new URLSearchParams(raw.slice(at + 1));
  const changeId = Number(params.get('fix'));
  if (!Number.isSafeInteger(changeId) || changeId <= 0) return null;
  params.delete('fix');
  const query = params.toString();
  return { changeId, rest: `${raw.slice(0, at)}${query ? `?${query}` : ''}` };
}

/** Pure: a page's route with Fix it asked for `changeId`. */
export function withFixFlag(href: string, changeId: number | null | undefined): string {
  const id = Number(changeId);
  if (!href || !Number.isSafeInteger(id) || id <= 0) return href;
  return `${href}${href.includes('?') ? '&' : '?'}fix=${id}`;
}
