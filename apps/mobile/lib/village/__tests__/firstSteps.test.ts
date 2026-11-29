import { isVillageWithoutPosts, showAmbassadorAsk } from '../firstSteps';

const ready = { events: 'ready', news: 'ready' } as const;

describe('isVillageWithoutPosts', () => {
  it('is true once both sections loaded empty', () => {
    expect(isVillageWithoutPosts({ eventCount: 0, newsCount: 0, peopleCount: 1, sectionStatus: ready })).toBe(true);
  });
  it('is false while either section is loading', () => {
    expect(
      isVillageWithoutPosts({ eventCount: 0, newsCount: 0, peopleCount: 1, sectionStatus: { events: 'loading', news: 'ready' } }),
    ).toBe(false);
    expect(
      isVillageWithoutPosts({ eventCount: 0, newsCount: 0, peopleCount: 1, sectionStatus: { events: 'ready', news: 'error' } }),
    ).toBe(false);
  });
  it('is false with one event or one news', () => {
    expect(isVillageWithoutPosts({ eventCount: 1, newsCount: 0, peopleCount: 1, sectionStatus: ready })).toBe(false);
    expect(isVillageWithoutPosts({ eventCount: 0, newsCount: 1, peopleCount: 1, sectionStatus: ready })).toBe(false);
  });
});

describe('showAmbassadorAsk', () => {
  const base = { eventCount: 0, newsCount: 0, peopleCount: 1, sectionStatus: ready, pendingRequest: false };
  it('stays hidden in an empty village with fewer than three integrantes', () => {
    expect(showAmbassadorAsk(base)).toBe(false);
    expect(showAmbassadorAsk({ ...base, peopleCount: 2 })).toBe(false);
    expect(showAmbassadorAsk({ ...base, peopleCount: null })).toBe(false);
  });
  it('shows after the first post', () => {
    expect(showAmbassadorAsk({ ...base, eventCount: 1 })).toBe(true);
    expect(showAmbassadorAsk({ ...base, newsCount: 1 })).toBe(true);
  });
  it('shows at the third integrante', () => {
    expect(showAmbassadorAsk({ ...base, peopleCount: 3 })).toBe(true);
  });
  it('always shows a request already sent', () => {
    expect(showAmbassadorAsk({ ...base, pendingRequest: true })).toBe(true);
  });
});
