/**
 * The shortcut the search field's placeholder names, by the device.
 *
 * The field is focused by Ctrl+K, or Command+K on a Mac (./search-shortcut.ts).
 * A phone or a tablet has no such key to press, so its placeholder names
 * none. Which device this is cannot be known in the prerender, so the first
 * render names none and the hint arrives after mount: a placeholder that
 * gains a few words is quieter than one that swaps them.
 */
import { useEffect, useState } from 'react';

import { useMessages } from '../../lib/i18n/react';
import { DESKTOP_QUERY } from '../../lib/layout';

export type SearchHint = 'none' | 'ctrl' | 'cmd';

/** What to name, from what the browser says of itself. */
export function searchHintFor(env: {
  /** The primary pointer is a finger (a phone, a tablet). */
  coarse: boolean;
  /** `navigator.userAgentData.platform`, else `navigator.platform`. */
  platform: string;
}): SearchHint {
  if (env.coarse) return 'none';
  return /mac/i.test(env.platform) ? 'cmd' : 'ctrl';
}

/** This device's hint. Read after mount only: the prerender cannot know it. */
export function detectSearchHint(): SearchHint {
  try {
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
    return searchHintFor({
      coarse: !!window.matchMedia?.('(pointer: coarse)').matches,
      platform: nav.userAgentData?.platform || nav.platform || '',
    });
  } catch {
    return 'none';
  }
}

/** The hint for this device: 'none' on the first render, the device's own after mount. */
export function useSearchHint(): SearchHint {
  const [hint, setHint] = useState<SearchHint>('none');
  useEffect(() => { setHint(detectSearchHint()); }, []);
  return hint;
}

/**
 * The key Home's search shows as a chip at the field's end (the welcome
 * hero, 18 Dec 2026): this device's own, on a computer's width only. A
 * phone, a tablet and the first render show none.
 */
export function useHomeSearchKey(): SearchHint {
  const hint = useSearchHint();
  const [wide, setWide] = useState(false);
  useEffect(() => {
    let query: MediaQueryList | null = null;
    try { query = window.matchMedia(DESKTOP_QUERY); } catch { return undefined; }
    const read = () => setWide(!!query?.matches);
    read();
    query.addEventListener?.('change', read);
    return () => query?.removeEventListener?.('change', read);
  }, []);
  return wide ? hint : 'none';
}

/**
 * Home's search placeholder: "Search apps and communities" beside the key's
 * chip, and "Search apps and communities…" where there is none. The key is
 * not named in the words any more; the chip and the field's
 * aria-keyshortcuts carry it.
 */
export function useHomeSearchPlaceholder(): string {
  const t = useMessages('home');
  const key = useHomeSearchKey();
  // Whole literals, so the catalog inventory can see each id asked for.
  return key === 'none' ? t('home:search.placeholder') : t('home:search.placeholderPlain');
}
