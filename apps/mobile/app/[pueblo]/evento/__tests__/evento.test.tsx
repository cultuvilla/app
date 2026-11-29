import { fireEvent, render, waitFor } from '@testing-library/react-native';
import EventDetailScreen from '../[evento]';
import { emitWatched, resetWatchers, setWatched, watchersOf } from '../../../../test/watchers';

const mockPush = jest.fn();
const mockCanEdit = { current: false };

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ pueblo: 'villa', evento: 'verbena_e1' }),
  router: {
    back: jest.fn(),
    push: (...args: unknown[]) => mockPush(...args),
    canGoBack: () => true,
    replace: jest.fn(),
  },
}));
jest.mock('../../../../lib/i18n', () => ({ useT: () => ({ locale: 'es', t: (k: string) => k }) }));
jest.mock('../../../../lib/auth/useAuth', () => ({ useAuth: () => ({ user: null }) }));
jest.mock('../../../../lib/auth/RegisterGateContext', () => ({ useRegisterGate: () => ({ requireAuth: jest.fn() }) }));
jest.mock('../../../../lib/deeplink/useShareDeepLink', () => ({ useShareDeepLink: () => jest.fn() }));
jest.mock('../../../../components/feature/LiveOwnerChip', () => ({ LiveOwnerChip: () => null }));
jest.mock('../../../../components/feature/RegisterFab', () => ({ RegisterFab: () => null }));
jest.mock('../../../../components/feature/EntityComments', () => ({ EntityComments: () => null }));
jest.mock('../../../../components/feature/EventAttendees', () => ({ EventAttendees: () => null }));
jest.mock('../../../../components/feature/RegistrationHistory', () => ({ RegistrationHistory: () => null }));
jest.mock('@cultuvilla/shared/services/commentsService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/commentsService')>(
      '@cultuvilla/shared/services/commentsService',
      () => ({ recordEntityView: jest.fn().mockResolvedValue(undefined) }),
    ),
);
jest.mock('../../../../lib/auth/useEntityCapabilities', () => ({
  useEntityCapabilities: () => ({
    canManage: false,
    canApprove: false,
    uid: null,
    loading: false,
    can: (action: string) => (action === 'edit' ? mockCanEdit.current : false),
  }),
}));
jest.mock('@cultuvilla/shared/services/eventService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/eventService')>(
      '@cultuvilla/shared/services/eventService',
      () => ({
        watchEvent: jest.requireActual<typeof import('../../../../test/watchers')>('../../../../test/watchers').mockWatcher('event'),
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/deepLinkService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/deepLinkService')>(
      '@cultuvilla/shared/services/deepLinkService',
      () => ({
        getEventLink: () => ({
          url: 'https://x/villa/evento/verbena_e1',
          path: '/villa/evento/verbena_e1',
          kind: 'content',
          resource: 'event',
        }),
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/personService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/personService')>(
      '@cultuvilla/shared/services/personService',
      () => ({ getPersonByUserId: jest.fn().mockResolvedValue(null) }),
    ),
);
jest.mock('@cultuvilla/shared/services/municipalityService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/municipalityService')>(
      '@cultuvilla/shared/services/municipalityService',
      () => ({
        watchMunicipality: jest.requireActual<typeof import('../../../../test/watchers')>('../../../../test/watchers').mockWatcher('village'),
      }),
    ),
);
jest.mock('@cultuvilla/shared/models/person/PersonDataModel', () => ({ buildNameWithNickname: () => 'N' }));
jest.mock('@cultuvilla/shared/utils', () => ({
  ...jest.requireActual('@cultuvilla/shared/utils'),
  formatDate: () => '12 jul',
  buildGoogleCalendarUrl: () => 'https://cal',
}));

const EVENT = {
  id: 'e1', title: 'Verbena', startDate: new Date('2026-07-12T20:00:00Z'), endDate: null,
  description: 'baile', imageURL: null, villageCoverImage: null, location: null,
  organizerUserIds: [], organizerOrgIds: [], telephoneRequired: false,
  municipalityId: 'm1',
  villageSlug: 'villa', villageName: 'Villapueblo',
};

describe('EventDetailScreen', () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockCanEdit.current = false;
    resetWatchers();
    setWatched('event', EVENT);
    setWatched('village', {
      id: 'm1', name: 'Villapueblo', escudoUrl: null, escudoThumbUrl: null, escudoManualUrl: null,
    });
  });

  it('renders the event title and the guest CTA', async () => {
    const { getByText } = render(<EventDetailScreen />);
    await waitFor(() => expect(getByText('Verbena')).toBeTruthy());
    expect(getByText('guest.eventCta')).toBeTruthy();
  });

  it('renders the Pueblo section and navigates to the village on press', async () => {
    const { getByLabelText, getByText } = render(<EventDetailScreen />);
    await waitFor(() => getByText('event.villageLabel'));
    getByText('Villapueblo');

    fireEvent.press(getByLabelText('Villapueblo'));
    expect(mockPush).toHaveBeenCalledWith('/villa');
  });

  it('shows an edit to the event as soon as the listener delivers it', async () => {
    const { getByText, findByText } = render(<EventDetailScreen />);
    await waitFor(() => getByText('Verbena'));
    emitWatched('event', { ...EVENT, title: 'Verbena de San Juan' });
    expect(await findByText('Verbena de San Juan')).toBeTruthy();
    expect(watchersOf('event')).toHaveLength(1);
    expect(watchersOf('village')[0]?.args).toEqual(['m1']);
  });

  it('says when a weekly event repeats, and nothing for a one-off', async () => {
    const { findByTestId, queryByTestId } = render(<EventDetailScreen />);
    await waitFor(() => expect(queryByTestId('event-series-summary')).toBeNull());
    emitWatched('event', {
      ...EVENT,
      series: { id: 's', index: 0, weekdays: [2, 4], until: new Date('2026-12-15T00:00:00') },
    });
    expect(await findByTestId('event-series-summary')).toHaveTextContent('event.seriesSummary');
  });

  it('lists the prices of a priced event, and nothing for one without', async () => {
    const { findByTestId, queryByTestId } = render(<EventDetailScreen />);
    await waitFor(() => expect(queryByTestId('event-prices-summary')).toBeNull());
    emitWatched('event', {
      ...EVENT,
      prices: { orgId: 'o1', socioCents: 0, adultCents: 1500, childCents: null, childUpToAge: null },
    });
    const summary = await findByTestId('event-prices-summary');
    expect(summary).toHaveTextContent(/event\.prices\.line\.socio/);
    expect(summary).toHaveTextContent(/event\.prices\.line\.adult/);
  });

  it('says a yearly event comes back every year', async () => {
    setWatched('event', { ...EVENT, series: null, repeatsYearly: true });
    const { findByTestId, queryByTestId } = render(<EventDetailScreen />);
    expect(await findByTestId('event-series-summary')).toHaveTextContent('event.yearlySummary');
    // Not an organizer: nothing to repeat.
    expect(queryByTestId('event-repeat-next')).toBeNull();
  });

  it("lets an organizer repeat a yearly event once it is over, into next year's form", async () => {
    mockCanEdit.current = true;
    setWatched('event', { ...EVENT, series: null, repeatsYearly: true, startDate: new Date('2025-08-14T20:00:00Z') });
    const { findByTestId } = render(<EventDetailScreen />);
    fireEvent.press(await findByTestId('event-repeat-next'));
    expect(mockPush).toHaveBeenCalledWith('/crear/evento?copyFrom=e1&villageId=m1');
  });

  it('says a monthly event varies, and repeats it next month', async () => {
    mockCanEdit.current = true;
    setWatched('event', {
      ...EVENT,
      series: null,
      repeatsMonthly: true,
      repeatDateVaries: true,
      startDate: new Date('2025-08-14T20:00:00Z'),
    });
    const { findByTestId, getByText } = render(<EventDetailScreen />);
    expect(await findByTestId('event-series-summary')).toHaveTextContent('event.monthlySummary');
    expect(getByText('event.repeatNextMonth')).toBeTruthy();
    fireEvent.press(await findByTestId('event-repeat-next'));
    expect(mockPush).toHaveBeenCalledWith('/crear/evento?copyFrom=e1&villageId=m1');
  });

  it('offers no repeat before the yearly event has happened', async () => {
    mockCanEdit.current = true;
    setWatched('event', { ...EVENT, series: null, repeatsYearly: true, startDate: new Date('2099-08-14T20:00:00Z') });
    const { findByTestId, queryByTestId } = render(<EventDetailScreen />);
    await findByTestId('event-series-summary');
    expect(queryByTestId('event-repeat-next')).toBeNull();
  });

  it('shows the not-found state for an event that does not exist', async () => {
    setWatched('event', null);
    const { findByText } = render(<EventDetailScreen />);
    expect(await findByText('common.notFound')).toBeTruthy();
    expect(watchersOf('village')).toHaveLength(0);
  });
});
