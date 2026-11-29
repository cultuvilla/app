import type { SectionStatusMap } from '../useVillageHome';

/** Members a wiki-phase village needs before it asks for an Embajador, absent a post. */
export const AMBASSADOR_ASK_MIN_MEMBERS = 3;

interface VillageActivity {
  eventCount: number;
  newsCount: number;
  peopleCount: number | null;
  sectionStatus: Pick<SectionStatusMap, 'events' | 'news'>;
}

/**
 * Nothing posted yet: no event and no news. Only once both sections have
 * loaded, so a village with posts never flashes the first-post card.
 */
export function isVillageWithoutPosts(a: VillageActivity): boolean {
  return (
    a.sectionStatus.events === 'ready' &&
    a.sectionStatus.news === 'ready' &&
    a.eventCount === 0 &&
    a.newsCount === 0
  );
}

/**
 * The «Quiero ser embajador» ask waits for something to care for: the first
 * event or news, or the third integrante, whichever comes first. A request
 * already sent always shows, so its sender sees it is pending.
 */
export function showAmbassadorAsk(a: VillageActivity & { pendingRequest: boolean }): boolean {
  if (a.pendingRequest) return true;
  return a.eventCount + a.newsCount > 0 || (a.peopleCount ?? 0) >= AMBASSADOR_ASK_MIN_MEMBERS;
}
