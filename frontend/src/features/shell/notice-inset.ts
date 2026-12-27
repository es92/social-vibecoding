import { useEffect, useState } from 'react';

type ShellUI = { toastClearance?: () => number };

/**
 * How far up a notice at the foot of the screen has to rest to clear a
 * composer pinned above the tab bar: PlatformUI.toastClearance(), what a toast
 * uses, taken again when the screen or the window changes. 0 while `shown` is
 * false, and where nothing is in the way.
 */
export function useNoticeInset(shown: boolean): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    if (!shown) return undefined;
    const measure = () => {
      const ui = (window as unknown as { PlatformUI?: ShellUI }).PlatformUI;
      setInset(ui?.toastClearance?.() || 0);
    };
    measure();
    window.addEventListener('hashchange', measure);
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('hashchange', measure);
      window.removeEventListener('resize', measure);
    };
  }, [shown]);
  return inset;
}
