/**
 * THE COMMUNITY'S COLOUR ON THE HEADER, while you are on a project's pages
 * under the Communities tab: the Hub, Discussion, Needs you, the Workshop,
 * and a card or a session under them (#852), and in the running app too
 * (8 Dec 2026): opening the app keeps the bar the Hub and the Workshop wear,
 * so the project reads as one place. The app's own tone (`data-app-tone`)
 * still paints the frame around the app, never the bar.
 *
 * The colour is lib/community-color.ts's, from the header's own record of
 * the app (../improve/improve-store.js). It lands on <html> as
 * `--community-tint` with `data-community-tint`, so app.css paints the bar
 * from it ("The project's colour"), and the page's band and Open app read
 * the same property rather than working it out a second time.
 *
 * HELD ACROSS A SWITCH. Going from one community to another clears the
 * header's record while the next app loads (improve-status.js publishes no
 * target for a pending load, and setTarget(null) resets `tab` to 'app'), and
 * an icon the colour is read from takes a moment more. Dropping the tint for
 * that gap flashed the bar back to its own surface between the two colours;
 * so while the app view is up and no target is known, the last colour stays
 * until the next is.
 *
 * THE DESKTOP BAR WEARS IT ON EVERY PLACE, THE RUNNING APP'S TOO (8 Dec
 * 2026). From 768px the top bar is version H's blue band; on a project's
 * page it takes the project's colour instead, App included. That is a
 * second publication, `data-project-color` with `--project-color`,
 * `--project-color-dark` (the same hue darkened for the dark bar) and
 * `data-project-ink`, which only the H block of app.css reads (the phone's
 * bar reads `--community-tint`). In the running app it wins over the app's
 * own tone, which keeps painting the frame around the app.
 *
 * ONE COLOUR PER PROJECT, THE SAME ON EVERY PLACE. The colour is read only
 * from the app's own record (the one setAppOpen publishes). A launch names
 * the App tab first from a launcher's or this device's remembered record
 * (`pending`), which may lack the colour dapp.json sets: read off its icon,
 * that gave the App tab another colour than the Hub's, kept it for the next
 * reload, and flickered between the two. So a pending record lends only the
 * colour it SETS; otherwise the bar keeps this project's last confirmed
 * colour (`knownBarColor`, kept per project and read back by head.html
 * before a reload's first paint), and nothing is kept until the app's own
 * record is in.
 */

import { useEffect, useRef } from 'react';

import { darkBarColor, takesLightInk, useResolvedCommunityColor, type ColorSource } from '../../lib/community-color';
import { useIsomorphicLayoutEffect } from '../../lib/legacy-dom';
import { useStoreState } from '../../lib/use-store-state';
import { improveStore } from '../improve/improve-store.js';
import { navStore } from '../nav/nav-store.js';

/** Where the last bar colour of each project is kept (head.html reads it before the first paint). */
export const PROJECT_BAR_KEY = 'homeroom:project-bar:';

const confirmed = new Map<string, string>();

/** The colour a project's own record last gave the bar, on this device, or null. */
export function knownBarColor(slug: string | null): string | null {
  if (!slug) return null;
  if (confirmed.has(slug)) return confirmed.get(slug) || null;
  try {
    const v = JSON.parse(window.localStorage.getItem(`${PROJECT_BAR_KEY}${slug}`) || 'null');
    if (v && typeof v.c === 'string' && /^#[0-9a-f]{6}$/i.test(v.c)) { confirmed.set(slug, v.c); return v.c; }
  } catch { /* storage blocked or unreadable: nothing known */ }
  return null;
}

function keepBarColor(slug: string, color: string, dark: string, ink: string): void {
  if (confirmed.get(slug) === color) return;
  confirmed.set(slug, color);
  try { window.localStorage.setItem(`${PROJECT_BAR_KEY}${slug}`, JSON.stringify({ c: color, d: dark, ink })); } catch { /* best effort */ }
}

/** The project the address names (`/app/<slug>` or `#app/<slug>`), or null. */
function addressSlug(): string | null {
  const m = window.location.pathname.match(/^\/app\/([^/?#]+)/) || window.location.hash.match(/^#app\/([^/?]+)/);
  try { return m ? decodeURIComponent(m[1]) : null; } catch { return null; }
}

/**
 * What the bar's colour is read from: the app's own record, or only the
 * colour a pending (launch-cached) record SETS, never a reading of its icon,
 * so every place of a project, the running app's too, wears one colour.
 */
export function barColorSource(t: { slug: string | null; iconUrl?: string | null; iconEmoji?: string | null; iconColor?: string | null; pending?: boolean }): ColorSource | null {
  if (!t.slug) return null;
  if (t.pending) return t.iconColor ? { color: t.iconColor, key: t.slug } : null;
  return { color: t.iconColor || null, iconUrl: t.iconUrl || null, iconEmoji: t.iconEmoji || null, key: t.slug };
}

/** How long a reload's remembered colour waits for the app view before the bar is blue again. */
const BOOT_GRACE_MS = 10_000; // PROTOTYPE: was 1500, which a slowed start passes: the bar went blue and back.

export function useCommunityHeaderTint(): string | null {
  const { slug, name, communityName, iconUrl, iconEmoji, iconColor, pending } = useStoreState(improveStore) as {
    slug: string | null; name?: string | null; communityName?: string | null; iconUrl: string | null; iconEmoji: string | null; iconColor: string | null; pending?: boolean;
  };
  const { screen } = useStoreState(navStore) as { screen: string | null };
  const inView = screen === 'app-view';
  // The app's own record, or the colour a pending one sets: never a reading
  // of a pending record's icon.
  const src = inView ? barColorSource({ slug, iconUrl, iconEmoji, iconColor, pending }) : null;
  const live = useResolvedCommunityColor(src);
  const held = useRef<string | null>(null);
  if (!inView) held.current = null;
  else if (live) held.current = live;
  // The phone's bar: every place of the project, the running app's too.
  const tint = inView ? (live || held.current) : null;
  // The desktop bar's colour: any place of the project, the running app too.
  const project = inView ? (live || (slug ? knownBarColor(slug) : null) || held.current) : null;
  const seenView = useRef(false);
  if (inView) seenView.current = true;
  useIsomorphicLayoutEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const root = document.documentElement;
    if (project) {
      const dark = darkBarColor(project) || project;
      const ink = takesLightInk(project) ? 'light' : 'dark';
      root.style.setProperty('--project-color', project);
      root.style.setProperty('--project-color-dark', dark);
      root.setAttribute('data-project-color', '');
      root.setAttribute('data-project-ink', ink);
      // Kept only from the app's own record.
      if (live && slug && !pending) {
        keepBarColor(slug, live, dark, ink);
        // PROTOTYPE: what the bar called it, for the next cold load's outline.
        try { window.localStorage.setItem(`homeroom:project-name:${slug}`, String(communityName || name || '')); } catch { /* best effort */ }
      }
      return undefined;
    }
    // In the app view while its project loads, the colour it shows stays.
    if (inView || screen === null) return undefined;
    const clear = () => {
      root.style.removeProperty('--project-color');
      root.style.removeProperty('--project-color-dark');
      root.removeAttribute('data-project-color');
      root.removeAttribute('data-project-ink');
    };
    if (seenView.current || !root.hasAttribute('data-project-color')) { clear(); return undefined; }
    // A reload of a project's address: the router shows another screen for a
    // moment first, and the colour head.html put back stays through that, but
    // only while the address still names the project and for a moment at most.
    const settle = () => {
      if (seenView.current) return true;
      if (!addressSlug() || performance.now() > BOOT_GRACE_MS) { clear(); return true; }
      return false;
    };
    if (settle()) return undefined;
    const timer = window.setInterval(() => { if (settle()) window.clearInterval(timer); }, 100);
    return () => window.clearInterval(timer);
  }, [project, live, slug, pending, screen, inView]);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (tint) {
      root.style.setProperty('--community-tint', tint);
      root.setAttribute('data-community-tint', '');
    } else if (/^(thread|change|decision|hub|workshop|review|app)$/.test(root.getAttribute('data-page-outline') || '')) {
      // PROTOTYPE: the page's placeholder is up in the colour this device kept.
      return;
    } else {
      root.style.removeProperty('--community-tint');
      root.removeAttribute('data-community-tint');
    }
  }, [tint]);
  return tint;
}
