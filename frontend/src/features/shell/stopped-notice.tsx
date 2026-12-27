import { useState, useSyncExternalStore, type CSSProperties } from 'react';

import { Button } from '@/components/ui/button';
import { XIcon } from '@/components/ui/icons';
import { islandErrors, subscribeIslandErrors } from '../../lib/island-boundary';
import { ReloadButton, STOPPED_SAID, stoppedWords, useLanguageRepaint } from '../../lib/stopped-part';
import { useNoticeInset } from './notice-inset';

/** How many of the parts this line speaks for have stopped. */
const saidCount = () => islandErrors.filter((error) => STOPPED_SAID.has(error.island)).length;

/**
 * `#stopped-notice`: "Part of Homeroom stopped because of an error."
 *
 * For a part that is not a page (the header, the tabs, a menu, the dialogs):
 * a box where it was would stand in odd places, or nowhere, so one line says
 * it where a toast rests, fixed above the tab bar like the language notice
 * (app.css). lib/stopped-part.tsx says which parts it speaks for.
 *
 * One line however many parts stop. It stays until it is answered: Reload, or
 * its close button, after which only another part stopping brings it back.
 *
 * Renders nothing until then, which is what the prerendered document holds.
 */
export function StoppedNotice() {
  const said = useSyncExternalStore(subscribeIslandErrors, saidCount, () => 0);
  const [closedAt, setClosedAt] = useState(0);
  const shown = said > closedAt;
  const inset = useNoticeInset(shown);
  useLanguageRepaint();

  if (!shown) return null;

  return (
    <div
      id="stopped-notice"
      role="alert"
      style={inset > 0 ? { '--language-notice-inset': `${inset}px` } as CSSProperties : undefined}
      className="flex items-center gap-2 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 py-1.5 ps-4 pe-1.5 text-xs text-zinc-700 dark:text-zinc-300 shadow-lg"
    >
      <span className="min-w-0">{stoppedWords.notice()}</span>
      <ReloadButton size="xsText" className="inline-flex items-center h-7 un-touch-target" />
      <Button
        type="button"
        layout="shrink"
        variant="unstyled"
        size="icon"
        ink="none"
        className="w-7 h-7 flex items-center justify-center rounded-full text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors un-touch-target"
        aria-label={stoppedWords.dismiss()}
        data-stopped-dismiss=""
        onClick={() => setClosedAt(said)}
      >
        <XIcon className="w-4 h-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
