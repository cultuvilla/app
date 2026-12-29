import { act, fireEvent, render } from '@testing-library/react-native';
import FeedScreen from '../index';
import {
  getPrivateUpcomingFeed,
  getUpcomingFeed,
  watchUpcomingFeed,
} from '@cultuvilla/shared/services/feedService';
import { getAllVillagesFeed } from '@cultuvilla/shared/services/newsService';
import { getActiveCommunities } from '@cultuvilla/shared/services/municipalityService';
import { buildEventData } from '@cultuvilla/shared/models/event/EventDataModel';
import { buildNewsPostData } from '@cultuvilla/shared/models/news/NewsPostDataModel';

jest.mock('@cultuvilla/shared', () => ({
  observability: { track: jest.fn() },
  OBSERVABILITY_EVENTS: {},
}));
/**
 * The screen watches the feeds; each `watch*` mock answers once with what its
 * `get*` twin resolves, so a test sets data on the familiar `get*` mock.
 */
function mockWatchFrom(get: (...args: unknown[]) => unknown, pick = (v: unknown) => v) {
  return (...args: unknown[]) => {
    const onError = args.pop() as (e: unknown) => void;
    const onNext = args.pop() as (v: unknown) => void;
    Promise.resolve(get(...args)).then((v) => onNext(pick(v)), onError);
    return () => undefined;
  };
}
jest.mock('@cultuvilla/shared/services/feedService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/feedService')>(
      '@cultuvilla/shared/services/feedService',
      () => {
        const getUpcomingFeed = jest.fn().mockResolvedValue({ events: [] });
        const getPrivateUpcomingFeed = jest.fn().mockResolvedValue([]);
        return {
          getUpcomingFeed,
          getPrivateUpcomingFeed,
          watchUpcomingFeed: jest.fn(
            mockWatchFrom(getUpcomingFeed, (page) => (page as { events: unknown[] }).events),
          ),
          watchPrivateUpcomingFeed: mockWatchFrom(getPrivateUpcomingFeed),
          haversineKm: jest.fn().mockReturnValue(0),
        };
      },
    ),
);
jest.mock('@cultuvilla/shared/services/newsService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/newsService')>(
      '@cultuvilla/shared/services/newsService',
      () => {
        const getAllVillagesFeed = jest.fn().mockResolvedValue([]);
        return { getAllVillagesFeed, watchAllVillagesFeed: mockWatchFrom(getAllVillagesFeed) };
      },
    ),
);
jest.mock('@cultuvilla/shared/services/municipalityService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/municipalityService')>(
      '@cultuvilla/shared/services/municipalityService',
      () => ({
        getActiveCommunities: jest.fn().mockResolvedValue([]),
      }),
    ),
);
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => {
  // The real hook runs its callback on focus; running it in an effect (rather
  // than during render, which would loop on the setState inside) is close
  // enough for a mounted screen.
  const react = jest.requireActual('react');
  return {
    router: { push: jest.fn() },
    useFocusEffect: (cb: () => void) => react.useEffect(cb, []),
  };
});
const mockRibbonFor = jest.fn((_eventId: string) => null as unknown);
jest.mock('../../../lib/registrations/MyRegistrationsContext', () => ({
  useMyRegistrations: () => ({ ribbonFor: (id: string) => mockRibbonFor(id), refresh: jest.fn() }),
}));
jest.mock('../../../lib/auth/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'uid-1' },
    profile: { activeMunicipalityId: 'mun1' },
    profileChecked: true,
  }),
}));
jest.mock('../../../lib/auth/RegisterGateContext', () => ({
  useRegisterGate: () => ({ requireAuth: jest.fn(() => true), pendingIntent: null, clearPending: jest.fn() }),
}));
jest.mock('../../../lib/firestoreErrorLog', () => ({
  withFirestoreErrorLog: (_label: string, fn: () => unknown) => fn(),
  reportFirestoreError: jest.fn(), reportWatchError: jest.fn(), reportWatchStall: jest.fn(),
}));
jest.mock('../../../components/layout/AppHeader', () => ({
  AppHeader: () => null,
}));
jest.mock('../../../lib/i18n', () => ({
  useT: () => ({
    locale: 'es',
    t: (key: string) => {
      const map: Record<string, string> = {
        'feed.tab.events': 'Eventos',
        'feed.tab.news': 'Artículos',
        'event.ribbon.confirmed': 'Apuntado',
      };
      return map[key] ?? key;
    },
  }),
}));

const event = {
  ...buildEventData({
    title: 'Verbena',
    description: 'x',
    startDate: new Date('2099-06-15T18:00:00Z'),
    location: { coordinates: { lat: 40.4, lng: -3.7 }, displayName: 'Plaza Mayor' },
    organizerUserIds: ['uid-1'],
    organizerOrgIds: [],
    createdBy: 'uid-1',
    municipalityId: 'mun1',
    villageSlug: 'villa',
    villageName: 'Sotos de Mayorga',
    villageCoordinates: { lat: 40.4, lng: -3.7 },
  }),
  id: 'event1',
};
const post = {
  ...buildNewsPostData({
    municipalityId: 'mun1',
    villageSlug: 'villa',
    createdBy: 'uid-1',
    organizerUserIds: ['uid-1'],
    title: 'Corte de agua',
    body: 'x',
    category: 'fiesta',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  }),
  id: 'news1',
};

// The feed's tab order is driven by the module-level TABS array; the toggle
// labels, the pager pages and the default tab all derive from it. These tests
// pin the observable consequences so the three can't silently drift apart.
describe('FeedScreen tab order', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRibbonFor.mockReturnValue(null);
    (getUpcomingFeed as jest.Mock).mockResolvedValue({ events: [event] });
    (getAllVillagesFeed as jest.Mock).mockResolvedValue([post]);
  });

  it('shows Eventos before Artículos in the toggle', async () => {
    const { findAllByText } = render(<FeedScreen />);
    const labels = (await findAllByText(/^(Artículos|Eventos)$/)).map((n) => n.props.children);
    expect(labels).toEqual(['Eventos', 'Artículos']);
  });

  it('opens on the Eventos feed', async () => {
    const { findByText, queryByText } = render(<FeedScreen />);
    // The news feed only loads once its tab is active. So the event card showing
    // up with no interaction, while the article card is still absent, proves
    // Eventos is the landing tab.
    expect(await findByText('Verbena', undefined, { timeout: 5000 })).toBeTruthy();
    expect(queryByText('Corte de agua')).toBeNull();
  });
});

// The ribbon's own states are covered by EventCard.test.tsx; what this pins is
// the wiring — the feed asks the registrations context about each event it
// renders, and hands the answer to the card.
describe('FeedScreen sign-up ribbon', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRibbonFor.mockReturnValue(null);
    (getUpcomingFeed as jest.Mock).mockResolvedValue({ events: [event] });
    (getAllVillagesFeed as jest.Mock).mockResolvedValue([]);
  });

  it('marks an event the viewer is signed up for', async () => {
    mockRibbonFor.mockReturnValue({ kind: 'confirmed', count: 1 });
    const { findByText } = render(<FeedScreen />);
    expect(await findByText('Apuntado', undefined, { timeout: 5000 })).toBeTruthy();
    expect(mockRibbonFor).toHaveBeenCalledWith('event1');
  });

  it('leaves an event the viewer has no registrations on unmarked', async () => {
    const { findByText, queryByText } = render(<FeedScreen />);
    await findByText('Verbena', undefined, { timeout: 5000 });
    expect(queryByText('Apuntado')).toBeNull();
  });
});

// The private half of the feed is a separate query per org, so the screen is
// what stitches the two lists into one chronological feed — and what has to
// survive the private half failing.
describe('FeedScreen private events', () => {
  const privateEvent = {
    ...event,
    id: 'ev-priv',
    title: 'Cena de la peña',
    visibility: 'organization' as const,
    visibilityOrgId: 'org-1',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockRibbonFor.mockReturnValue(null);
    (getAllVillagesFeed as jest.Mock).mockResolvedValue([]);
  });

  it('shows the viewer’s private events alongside the public ones', async () => {
    (getUpcomingFeed as jest.Mock).mockResolvedValue({ events: [event] });
    (getPrivateUpcomingFeed as jest.Mock).mockResolvedValue([privateEvent]);

    const { findByText } = render(<FeedScreen />);
    expect(await findByText('Verbena', undefined, { timeout: 5000 })).toBeTruthy();
    expect(await findByText('Cena de la peña', undefined, { timeout: 5000 })).toBeTruthy();
  });

  it('still renders the public feed when the private half fails', async () => {
    (getUpcomingFeed as jest.Mock).mockResolvedValue({ events: [event] });
    (getPrivateUpcomingFeed as jest.Mock).mockRejectedValue(new Error('permission-denied'));

    const { findByText } = render(<FeedScreen />);
    expect(await findByText('Verbena', undefined, { timeout: 5000 })).toBeTruthy();
  });
});

// The feed is a live listener (offline-first, docs/plans/ongoing/offline-first-village.md):
// it paints whatever the listener delivers, with no refetch on focus, and a
// failed listener is re-opened by the error state's retry.
describe('FeedScreen live listener', () => {
  type Listener = { next: (v: unknown) => void; fail: (e: Error) => void; closed: boolean };
  let listeners: Listener[];
  const defaultWatch = (watchUpcomingFeed as jest.Mock).getMockImplementation();

  beforeEach(() => {
    jest.clearAllMocks();
    mockRibbonFor.mockReturnValue(null);
    (getAllVillagesFeed as jest.Mock).mockResolvedValue([]);
    (getPrivateUpcomingFeed as jest.Mock).mockResolvedValue([]);
    listeners = [];
    (watchUpcomingFeed as jest.Mock).mockImplementation(
      (_size: number, next: Listener['next'], fail: Listener['fail']) => {
        const listener: Listener = { next, fail, closed: false };
        listeners.push(listener);
        return () => {
          listener.closed = true;
        };
      },
    );
  });

  afterEach(() => {
    (watchUpcomingFeed as jest.Mock).mockImplementation(defaultWatch);
  });

  const current = (): Listener => {
    const live = listeners.filter((l) => !l.closed);
    if (live.length !== 1) throw new Error(`expected one open listener, found ${String(live.length)}`);
    return live[0] as Listener;
  };

  it('shows an event the listener pushes, with no second query', async () => {
    const { findByText, queryByText } = render(<FeedScreen />);
    act(() => current().next([event]));
    expect(await findByText('Verbena')).toBeTruthy();

    act(() => current().next([event, { ...event, id: 'event2', title: 'Romería' }]));
    expect(await findByText('Romería')).toBeTruthy();
    act(() => current().next([{ ...event, id: 'event2', title: 'Romería' }]));
    expect(queryByText('Verbena')).toBeNull();

    expect(getUpcomingFeed).not.toHaveBeenCalled();
    expect(watchUpcomingFeed).toHaveBeenCalledTimes(1);
  });

  const occurrence = (i: number, seriesId = 'yoga') => ({
    ...event,
    id: `${seriesId}-${String(i)}`,
    title: seriesId === 'yoga' ? 'Yoga' : 'Mercadillo',
    startDate: new Date(Date.UTC(2099, 5, 1 + i, 18)),
    endBoundary: new Date(Date.UTC(2099, 5, 1 + i, 18)),
    series: { id: seriesId, index: i, weekdays: [1, 2, 3, 4, 5, 6, 7], until: new Date('2099-12-01') },
  });

  it('shows a weekly series as one card, at its next date', async () => {
    const { findByText, findAllByText } = render(<FeedScreen />);
    act(() => current().next([occurrence(0), occurrence(1), event, occurrence(2)]));
    expect(await findByText('Verbena')).toBeTruthy();
    expect(await findAllByText('Yoga')).toHaveLength(1);
  });

  it('reads further when one series fills the page, keeping the cards up meanwhile', async () => {
    const { findByText, getByText } = render(<FeedScreen />);
    const page = Array.from({ length: 50 }, (_, i) => occurrence(i));
    act(() => current().next(page));
    expect(await findByText('Yoga')).toBeTruthy();

    // The full page made a single card, so the listener re-opens twice as big…
    expect(watchUpcomingFeed).toHaveBeenLastCalledWith(100, expect.any(Function), expect.any(Function));
    expect(getByText('Yoga')).toBeTruthy();

    // …and the event the daily series had pushed out of the first page shows.
    act(() => current().next([...page, { ...event, startDate: new Date('2099-08-01'), endBoundary: new Date('2099-08-01') }]));
    expect(await findByText('Verbena')).toBeTruthy();
  });

  it('re-opens a failed listener from the error state and recovers', async () => {
    const { findByText } = render(<FeedScreen />);
    act(() => current().fail(new Error('unavailable')));
    fireEvent.press(await findByText('common.error.retry'));

    expect(listeners).toHaveLength(2);
    expect(listeners[0]?.closed).toBe(true);
    act(() => current().next([event]));
    expect(await findByText('Verbena')).toBeTruthy();
  });
});

// An empty feed under a search or a filter means "nothing matches", not
// "nothing exists" — so it says so, and offers the way back.
describe('FeedScreen empty states', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRibbonFor.mockReturnValue(null);
    (getAllVillagesFeed as jest.Mock).mockResolvedValue([]);
    (getPrivateUpcomingFeed as jest.Mock).mockResolvedValue([]);
    (getActiveCommunities as jest.Mock).mockResolvedValue([
      { id: 'mun1', name: 'Sotos de Mayorga', coordinates: null },
    ]);
  });

  it('keeps the plain empty state when no filter is set', async () => {
    (getUpcomingFeed as jest.Mock).mockResolvedValue({ events: [] });
    const { findByText, queryByText } = render(<FeedScreen />);
    expect(await findByText('feed.empty', undefined, { timeout: 5000 })).toBeTruthy();
    expect(queryByText('feed.emptyFiltered.events')).toBeNull();
    expect(queryByText('feed.emptyFiltered.clear')).toBeNull();
  });

  it('says nothing matches a search that hides every event, and clears it', async () => {
    (getUpcomingFeed as jest.Mock).mockResolvedValue({ events: [event] });
    const { findByText, findByTestId, getByTestId, queryByText } = render(<FeedScreen />);
    await findByText('Verbena', undefined, { timeout: 5000 });

    fireEvent.press(await findByTestId('filter-search'));
    fireEvent.changeText(getByTestId('filter-search-input'), 'zzz');

    expect(await findByText('feed.emptyFiltered.events')).toBeTruthy();
    expect(queryByText('feed.empty')).toBeNull();

    fireEvent.press(getByTestId('feed-clear-filters'));
    expect(await findByText('Verbena')).toBeTruthy();
    expect(queryByText('feed.emptyFiltered.events')).toBeNull();
  });

  it('finds an accented event from a search typed without the accent', async () => {
    const concierto = { ...event, id: 'e-musica', title: 'Concierto de Música', description: 'En la plaza' };
    (getUpcomingFeed as jest.Mock).mockResolvedValue({ events: [event, concierto] });
    const { findByText, findByTestId, getByTestId, queryByText } = render(<FeedScreen />);
    await findByText('Verbena', undefined, { timeout: 5000 });

    fireEvent.press(await findByTestId('filter-search'));
    fireEvent.changeText(getByTestId('filter-search-input'), 'musica');

    expect(await findByText('Concierto de Música')).toBeTruthy();
    expect(queryByText('Verbena')).toBeNull();
  });
});

// What `pnpm smooth:where` reads: the screen says its content is there when the
// events are, not while it shows its spinner.
jest.mock('../../../lib/observability/screenWait', () => ({ useScreenWait: jest.fn(), noteScreenTap: jest.fn() }));
const screenWaitCalls = () =>
  jest.requireMock<{ useScreenWait: jest.Mock }>('../../../lib/observability/screenWait').useScreenWait.mock.calls;

describe('FeedScreen wait report', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRibbonFor.mockReturnValue(null);
    (getUpcomingFeed as jest.Mock).mockResolvedValue({ events: [event] });
    (getAllVillagesFeed as jest.Mock).mockResolvedValue([post]);
  });

  it('reports Explora as waiting until the events are on screen', async () => {
    const { findByText } = render(<FeedScreen />);
    expect(screenWaitCalls()[0]).toEqual(['explora', false]);
    await findByText('Verbena', undefined, { timeout: 5000 });
    expect(screenWaitCalls().at(-1)).toEqual(['explora', true]);
  });
});

// A card keeps its photo in memory while it is mounted. With the list's default
// window (ten screens each way) a feed of 50 kept every photo: 528 MB after
// scrolling Explora, against 423 MB with two screens each way
// (docs/ops/smoothness/tabs.md). The numbers do not run in CI; this does.
describe('FeedScreen keeps only nearby cards mounted', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRibbonFor.mockReturnValue(null);
    (getUpcomingFeed as jest.Mock).mockResolvedValue({ events: [event] });
    (getAllVillagesFeed as jest.Mock).mockResolvedValue([post]);
  });

  it('gives both feeds a window of two screens each way', async () => {
    const { FlatList } = jest.requireActual<typeof import('react-native')>('react-native');
    const { findByText, UNSAFE_getAllByType } = render(<FeedScreen />);
    await findByText('Verbena', undefined, { timeout: 5000 });
    const windows = UNSAFE_getAllByType(FlatList).map((list) => list.props.windowSize);
    expect(windows.length).toBeGreaterThanOrEqual(1);
    expect(windows.every((size) => size === 5)).toBe(true);
  });
});
