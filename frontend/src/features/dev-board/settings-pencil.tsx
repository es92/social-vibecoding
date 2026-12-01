/**
 * THE HEAD'S PENCIL (1 Dec 2026). A round pencil on the first line of a
 * list's head, right after its project chip, that opens the project's
 * Settings & rules at once: the panel the hub's ⋯ opens from its Settings &
 * rules row, without the ⋯'s first list in front of it. A pencil because it
 * says "change this", and every row in there proposes or makes a change.
 *
 * Two heads draw it:
 *   - the new Workshop's List (./workshop/workshop.tsx `.dev-ws-allbar`),
 *     for its project;
 *   - the Homeroom bot tab's head card (../ai/lists.tsx), while exactly one
 *     project is picked in its project picker.
 *
 * ONE PANEL, NOT TWO. It renders `DevPlusMenu` (./actions-row.tsx) in its
 * `direct` mode: the same rows, gates and words, with no ids (the hub's ⋯
 * keeps `#dev-plus-btn` / `#dev-plus-menu` / `#dev-plus-settings` to itself,
 * which `AppView._wirePlusMenu` looks up), and React doing what
 * `_wirePlusMenu` does for the ⋯: open and close, Escape and a press
 * outside, the phone's sheet (the + menu's Settings & rules sheet, through
 * `AppView._plusSheetActions`), and each row's act (`run` below).
 *
 * WHO SEES IT: whoever can open Settings & rules from the ⋯, which is
 * anyone signed in who is not read-only on the project (`can_collaborate`
 * is not false; `AppView.readOnly`'s rule). Signed out, or until the
 * project's record has been read, it is not drawn.
 *
 * A row that acts on the OPEN project (Members & approvals, Project name,
 * Project secrets: `AppView`'s own dialogs, which read `AppView.appData`)
 * opens that project's hub first when another one is open, as it is from
 * the Homeroom bot tab, then opens there.
 */

import { useEffect, useState, type ReactNode } from 'react';

import { DevPlusMenu, type SettingsDirect } from './actions-row';
import { useCommunity } from './workshop/community-card';

type Win = Window & {
  App?: { user?: unknown; navigateToApp?: (slug: string, tab?: string) => void };
  AppView?: any;
  Secrets?: { openForCurrentApp?: () => void };
  UsernodeReact?: any;
};

const win = (): Win | null => (typeof window === 'undefined' ? null : (window as unknown as Win));

/** The project's record: the open app's when it is this one, else read once. */
function useAppRecord(slug: string): any {
  const open = win()?.AppView?.appData;
  const [read, setRead] = useState<{ slug: string; app: any } | null>(null);
  const own = open && open.slug === slug ? open : null;
  useEffect(() => {
    if (!slug || own || !win()?.App?.user) return undefined;
    let live = true;
    fetch(`/api/apps/${encodeURIComponent(slug)}`, { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => { if (live && body?.app) setRead({ slug, app: body.app }); })
      .catch(() => { /* no record, no pencil */ });
    return () => { live = false; };
  }, [slug, !!own]);
  return own || (read && read.slug === slug ? read.app : null);
}

/** `AppView._plusMenuShowsMembers`, for this project's record. */
function showsMembersFor(a: any): boolean {
  if (!a) return false;
  if (a.self_hosted) return !!a.can_manage;
  return !!(a.can_manage
    || (a.collab_visibility === 'private' && a.can_collaborate)
    || (a.approver_policy === 'invited' && a.can_collaborate));
}

/** Run `fn` with this project open, opening its hub first when it is not. */
function withProjectOpen(slug: string, fn: () => void): void {
  const w = win();
  if (!w) return;
  if (w.AppView?.appData?.slug === slug) { fn(); return; }
  try { w.AppView?._landOnHub?.(slug); } catch { /* the page as it opens */ }
  w.App?.navigateToApp?.(slug, 'dev');
  const started = Date.now();
  const wait = () => {
    if (w.AppView?.appData?.slug === slug) { fn(); return; }
    if (Date.now() - started < 10000) setTimeout(wait, 100);
  };
  setTimeout(wait, 100);
}

export function SettingsPencil({ slug, name, showName = false }: { slug: string; name: string; showName?: boolean }): ReactNode {
  const app = useAppRecord(slug);
  const community = useCommunity(slug);
  if (!slug || !win()?.App?.user || !app || app.can_collaborate === false) return null;
  const dialogs = () => win()?.UsernodeReact?.dialogs;
  const run = (key: string) => {
    const w = win();
    if (key === 'app-settings') dialogs()?.appSettings?.open({ slug });
    else if (key === 'domain') dialogs()?.appDomain?.open({ slug });
    else if (key === 'fork') w?.AppView?.promptFork?.({ slug, name: app.name || name });
    else if (key === 'members') withProjectOpen(slug, () => w?.AppView?.openMembersModal?.());
    else if (key === 'rename') withProjectOpen(slug, () => w?.AppView?.promptRename?.());
    else if (key === 'secrets') withProjectOpen(slug, () => w?.Secrets?.openForCurrentApp?.());
  };
  const direct: SettingsDirect = { slug, name: name || app.name || slug, app, run, showName };
  return (
    <DevPlusMenu
      direct={direct}
      illustrationApp={app}
      canManageIllustration={!!app.can_manage}
      selfHosted={!!app.self_hosted}
      readOnly={false}
      canCollaborate={!!app.can_collaborate}
      showsMembers={showsMembersFor(app)}
      onWhoDecides={community?.can_manage ? () => { dialogs()?.whoDecides?.open({ slug }); } : null}
      // Leave is not a setting: it stays the hub ⋯'s.
      onLeave={null}
      appName={community?.name || app.name || name || slug}
    />
  );
}
