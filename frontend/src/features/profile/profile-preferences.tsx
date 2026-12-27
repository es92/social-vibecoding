/** You's Preferences: three doors into Settings, drawn like the Rewards and
 *  Account sections beside them (./account-panel.tsx). */
import { useState } from 'react';
import { GroupedList, ListRow, SectionHeader } from '@/components/ui/grouped-list';
import { IconTile } from '@/components/ui/icon-tile';
import { BellIcon, ShieldCheckIcon, SunIcon } from '@/components/ui/icons';
import { Skeleton } from '@/components/ui/skeleton';
import { useMessages } from '../../lib/i18n/react';
import { useIsomorphicLayoutEffect } from '../../lib/legacy-dom';
import { tabAddress, type YouTab } from './you-tabs';
import { Profile } from './profile.js';

/** The rows' two lines, as account-panel.tsx sets them. */
const TITLE = 'text-base font-semibold';
const SUBTITLE = 'text-[0.8125rem]';

type ThemeMode = 'light' | 'dark' | 'system';
const THEME_LINES: Record<ThemeMode, string> = {
  light: 'profile:preferences.appearanceLight',
  dark: 'profile:preferences.appearanceDark',
  system: 'profile:preferences.appearanceSystem',
};

/**
 * The theme this device is set to: what Appearance's line says. Read from
 * `window.Theme`, the inline head block Settings' own theme control reads and
 * writes (settings/sections/theme.tsx), and read again when it changes. Null
 * until read, and wherever there is no such block.
 */
function useThemeMode(): ThemeMode | null {
  const [mode, setMode] = useState<ThemeMode | null>(null);
  useIsomorphicLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    const theme = (window as { Theme?: { get?: () => string; onChange?: (fn: () => void) => void } }).Theme;
    const sync = () => {
      const current = theme?.get?.();
      setMode(current === 'light' || current === 'dark' || current === 'system' ? current : null);
    };
    sync();
    theme?.onChange?.(sync);
  }, []);
  return mode;
}

/**
 * Appearance, Notifications and Privacy, each a door to its Settings page.
 * The heading sits over the card and the rows are the shared list rows, the
 * same as Rewards and Account (it was a card with the heading inside and bare
 * glyph rows). Appearance's glyph is the sun Settings gives its page; each
 * row's second line says what is behind it, Appearance's the theme this
 * device uses. Push state is not at hand without asking the browser, so
 * Notifications says what the page holds instead.
 */
export function ProfilePreferences() {
  const t = useMessages('profile');
  const theme = useThemeMode();
  return (
    <section id="profile-preferences" className="mt-2">
      <SectionHeader>{t('profile:preferences.title')}</SectionHeader>
      <GroupedList className="mx-0" tone="plane">
        <ListRow
          as="a"
          href="#settings/theme"
          leading={<IconTile size="sm"><SunIcon /></IconTile>}
          title={t('profile:preferences.appearance')}
          titleClassName={TITLE}
          subtitle={theme ? t(THEME_LINES[theme]) : t('profile:preferences.appearanceHint')}
          subtitleClassName={SUBTITLE}
        />
        <ListRow
          as="a"
          href="#settings/alerts"
          leading={<IconTile size="sm"><BellIcon /></IconTile>}
          title={t('profile:settings.notifications.title')}
          titleClassName={TITLE}
          subtitle={t('profile:preferences.notificationsHint')}
          subtitleClassName={SUBTITLE}
        />
        <ListRow
          as="a"
          href="#settings/contact-privacy"
          leading={<IconTile size="sm"><ShieldCheckIcon /></IconTile>}
          title={t('profile:preferences.privacy')}
          titleClassName={TITLE}
          subtitle={t('profile:preferences.privacyHint')}
          subtitleClassName={SUBTITLE}
        />
      </GroupedList>
    </section>
  );
}

/**
 * The card while your page is read (./profile-view.tsx): its name over three
 * rows' tiles and titles, at the rows' height.
 */
export function PreferencesPlaceholder() {
  const t = useMessages('profile');
  return (
    <section id="profile-preferences" className="mt-2">
      <SectionHeader>{t('profile:preferences.title')}</SectionHeader>
      <GroupedList className="mx-0 grid h-[13.5rem] grid-cols-[2.75rem_1fr] items-center gap-x-4 px-4" tone="plane" aria-hidden="true">
        {['w-24', 'w-28', 'w-16'].flatMap((width) => [
          <Skeleton key={`${width}-tile`} shape="block" className="h-11 w-11 rounded-xl" />,
          <Skeleton key={width} className={width} />,
        ])}
      </GroupedList>
    </section>
  );
}

/** The five tabs of the standard profile (#7134). The row looks like tabs, so
 *  it works like tabs: pressing one switches the column below it in place and
 *  stays on the profile, and only the tab that is up wears the sun underline.
 *  A modified click still opens the address in a new tab, as a link would. */
const SECTION_TABS = [
  ['overview', 'profile:sections.projects'],
  ['changes', 'profile:sections.changes'],
  ['requests', 'profile:sections.requests'],
  ['votes', 'profile:sections.votes'],
  ['activity', 'profile:sections.activity'],
] as const;

export function ProfileSectionLinks({ tab }: { tab: string }) {
  const t = useMessages('profile');
  // A tab of another look (Friends) lights Projects: this row has no such tab.
  const current = SECTION_TABS.some(([key]) => key === tab) ? tab : 'overview';
  return <nav className="profile-section-links" aria-label={t('profile:sections.label')}>
    {SECTION_TABS.map(([key, label]) => (
      <a
        key={key}
        href={tabAddress(key as YouTab)}
        aria-current={current === key ? 'page' : undefined}
        onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          Profile.showTab(key as YouTab);
        }}
      >{t(label)}</a>
    ))}
  </nav>;
}
