// The way into one private request (#5048) from elsewhere: a private request
// has no page or address, so a door (the bell's private platform request
// row, through UsernodeReact.devBoard.showPrivateRequest) names the one to
// open, then opens Homeroom's Workshop, whose Private requests section
// (private-requests.tsx) expands it and scrolls to it.
// The section may mount after the door is used, so the id waits here until
// the section takes it.

export const PRIVATE_REQUEST_OPEN = 'usernode:private-request-open';

let pending: { slug: string; id: number } | null = null;

export function openPrivateRequest(slug: string, id: number): void {
  if (!slug || !Number.isInteger(id) || id <= 0) return;
  pending = { slug, id };
  window.dispatchEvent(new CustomEvent(PRIVATE_REQUEST_OPEN, { detail: { slug, id } }));
}

/**
 * The id a door asked for on this project's Workshop and nobody has taken
 * yet; taking it clears it. Another project's section leaves it waiting.
 */
export function takePendingPrivateRequest(slug: string): number | null {
  if (!pending || pending.slug !== slug) return null;
  const { id } = pending;
  pending = null;
  return id;
}

/**
 * Whether a door is waiting to open one of this project's private requests,
 * without taking it: the Workshop's Private requests row opens its page for
 * it (./private-requests.tsx PrivateRequestsDoor), whose list then takes it.
 */
export function peekPendingPrivateRequest(slug: string): boolean {
  return !!pending && pending.slug === slug;
}

/**
 * The id a door is waiting to open on this project, without taking it, or
 * null. The List's Private requests section (../list/private-card.tsx) takes
 * it only once its rows hold that request: the page can start as the List
 * for a frame before a viewer's stored Board view is read, and the Board's
 * row must still find the id waiting then.
 */
export function pendingPrivateRequestId(slug: string): number | null {
  return pending && pending.slug === slug ? pending.id : null;
}
