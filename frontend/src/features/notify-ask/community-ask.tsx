import { useTourRunning } from '../first-session/tour-running';
import { NotifyAsk } from './notify-ask';

/*
 * The notification ask on a project's hub, for somebody who is in its
 * community but did not make it: the invited person the walk's last card
 * ("Go to community") lands here, or somebody who joined from Discover.
 *
 * What it promises is what rings for that community. In a small private
 * group (2 to 8 people, services/group-channel-notify.js MAX_GROUP_PEOPLE)
 * every message in its chat notifies everyone, so the promise is the group's
 * messages and the votes it needs. Anywhere bigger only mentions and replies
 * ring, so it is the votes and the replies.
 *
 * Held while a first-session tour is on screen, so it comes up as the walk
 * ends rather than under its last card.
 *
 * It stands between the hub's banner and everything else on the hub, so it is
 * in the hub's first frame or not in that hub at all (NotifyAsk `withPage`).
 * What decides it is asked for just before the hub can be drawn: once the
 * project's board is read (AppView._fetchDevData) or just ahead of its record
 * (../dev-board/workshop/community-card.tsx useCommunity), whichever comes
 * first. A hub never waits for it.
 */

/** services/group-channel-notify.js: the size at which a group's chat rings everyone. */
export const SMALL_GROUP_PEOPLE = 8;

export interface CommunityAskData {
  name?: string;
  /** The community's own name, where its first app's record carries its shelf. */
  shelf?: { name?: string } | null;
  is_member: boolean;
  is_creator: boolean;
  audience: 'open' | 'invited' | 'solo';
  member_count: number;
}

/** Whether a community's chat rings every member (a small private group). */
export function ringsEveryone(data: Pick<CommunityAskData, 'audience' | 'member_count'>): boolean {
  return data.audience === 'invited' && data.member_count >= 2 && data.member_count <= SMALL_GROUP_PEOPLE;
}

export function CommunityAsk({ data, name }: { data: CommunityAskData | null | undefined; name: string }) {
  const touring = useTourRunning();
  if (!data || !data.is_member || data.is_creator || touring) return null;
  return <NotifyAsk moment="community" project={data.shelf?.name || data.name || name} small={ringsEveryone(data)} withPage />;
}
