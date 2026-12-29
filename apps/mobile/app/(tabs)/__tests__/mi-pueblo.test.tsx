import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { ensureVillageMembership } from '@cultuvilla/shared/services/villageMemberService';
import VillageTabScreen from '../mi-pueblo';
import { getMunicipality, getBarrios, getPlaces } from '@cultuvilla/shared/services/municipalityService';
import { getMyOrganizerRequests } from '@cultuvilla/shared/services/organizerRequestService';
import { getOrganizationsByMunicipality } from '@cultuvilla/shared/services/organizationService';
import { router } from 'expo-router';
import {
  buildMunicipalityData,
  buildVillageCommunity,
  buildBarrioData,
  buildPlaceData,
} from '@cultuvilla/shared/models/municipality/MunicipalityDataModel';
import { buildOrganizationData } from '@cultuvilla/shared/models/organization/OrganizationDataModel';
import { buildFestivalPosterData } from '@cultuvilla/shared/models/festivalPoster/FestivalPosterDataModel';
import { getFestivalPosters } from '@cultuvilla/shared/services/festivalPosterService';
import { getEventsByMunicipality } from '@cultuvilla/shared/services/eventService';
import { getHomeFeed } from '@cultuvilla/shared/services/newsService';
import { buildEventData } from '@cultuvilla/shared/models/event/EventDataModel';
import { buildNewsPostData } from '@cultuvilla/shared/models/news/NewsPostDataModel';

/** A `watch*` mock that answers once with whatever its `get*` twin resolves. */
function mockWatchFrom(get: (...args: unknown[]) => unknown) {
  return (...args: unknown[]) => {
    const onError = args.pop() as (e: unknown) => void;
    const onNext = args.pop() as (v: unknown) => void;
    Promise.resolve(get(...args)).then(onNext, onError);
    return () => undefined;
  };
}

const mockOfferPush = jest.fn();
jest.mock('../../../lib/push/PushProvider', () => ({
  usePush: () => ({
    offerPush: mockOfferPush,
    permission: 'undetermined',
    refreshPermission: jest.fn(),
    requestPermission: jest.fn(),
  }),
}));
jest.mock('@cultuvilla/shared/services/municipalityService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/municipalityService')>(
      '@cultuvilla/shared/services/municipalityService',
      () => {
        const getMunicipality = jest.fn();
        const getBarrios = jest.fn().mockResolvedValue([]);
        const getPlaces = jest.fn().mockResolvedValue([]);
        return {
          getMunicipality,
          getBarrios,
          getPlaces,
          watchMunicipality: mockWatchFrom(getMunicipality),
          watchBarrios: mockWatchFrom(getBarrios),
          watchPlaces: mockWatchFrom(getPlaces),
        };
      },
    ),
);
jest.mock('@cultuvilla/shared/services/villageMemberService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/villageMemberService')>(
      '@cultuvilla/shared/services/villageMemberService',
      () => ({
        ensureVillageMembership: jest.fn().mockResolvedValue(undefined),
        getVillageMemberRole: jest.fn().mockResolvedValue(null),
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/municipalityPersonService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/municipalityPersonService')>(
      '@cultuvilla/shared/services/municipalityPersonService',
      () => ({
        getMunicipalityPeople: jest.fn().mockResolvedValue([]),
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/organizationService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/organizationService')>(
      '@cultuvilla/shared/services/organizationService',
      () => {
        const getOrganizationsByMunicipality = jest.fn().mockResolvedValue([]);
        return {
          getOrganizationsByMunicipality,
          watchOrganizationsByMunicipality: mockWatchFrom(getOrganizationsByMunicipality),
        };
      },
    ),
);
jest.mock('@cultuvilla/shared/services/orgMemberService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/orgMemberService')>(
      '@cultuvilla/shared/services/orgMemberService',
      () => ({
        getUserOrgIds: jest.fn().mockResolvedValue([]),
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/personService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/personService')>(
      '@cultuvilla/shared/services/personService',
      () => ({
        getPersonByUserId: jest.fn().mockResolvedValue(null),
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/userService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/userService')>(
      '@cultuvilla/shared/services/userService',
      () => ({
        getUserProfile: jest.fn().mockResolvedValue(null),
        getPublicProfile: jest.fn().mockResolvedValue(null),
      }),
    ),
);
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@cultuvilla/shared/services/eventService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/eventService')>(
      '@cultuvilla/shared/services/eventService',
      () => {
        const getEventsByMunicipality = jest.fn().mockResolvedValue([]);
        const getPrivateEventsByMunicipality = jest.fn().mockResolvedValue([]);
        return {
          getEventsByMunicipality,
          getPrivateEventsByMunicipality,
          watchEventsByMunicipality: mockWatchFrom(getEventsByMunicipality),
          watchPrivateEventsByMunicipality: mockWatchFrom(getPrivateEventsByMunicipality),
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
        const getHomeFeed = jest.fn().mockResolvedValue([]);
        return { getHomeFeed, watchHomeFeed: mockWatchFrom(getHomeFeed) };
      },
    ),
);
jest.mock('@cultuvilla/shared/services/festivalPosterService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/festivalPosterService')>(
      '@cultuvilla/shared/services/festivalPosterService',
      () => {
        const getFestivalPosters = jest.fn().mockResolvedValue([]);
        return { getFestivalPosters, watchFestivalPosters: mockWatchFrom(getFestivalPosters) };
      },
    ),
);
jest.mock('@cultuvilla/shared/services/villageRankingService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/villageRankingService')>(
      '@cultuvilla/shared/services/villageRankingService',
      () => ({
        watchRankedVillages: (next: (rows: never[]) => void) => {
          next([]);
          return () => undefined;
        },
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/historyService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/historyService')>(
      '@cultuvilla/shared/services/historyService',
      () => ({
        watchHistoryEntries: mockWatchFrom(() => []),
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/vocabularyService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/vocabularyService')>(
      '@cultuvilla/shared/services/vocabularyService',
      () => ({
        watchVocabularyTerms: mockWatchFrom(() => []),
        watchVocabularyDefinitions: mockWatchFrom(() => []),
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/organizerRequestService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/organizerRequestService')>(
      '@cultuvilla/shared/services/organizerRequestService',
      () => ({
        getMyOrganizerRequests: jest.fn().mockResolvedValue([]),
      }),
    ),
);
// The family ask watches the user's personas; FamilyVillagePrompt's own tests cover it.
jest.mock('../../../components/feature/FamilyVillagePrompt', () => ({ FamilyVillagePrompt: () => null }));
// The fiestas card watches its own data; FiestasHomeCard's own tests cover it.
jest.mock('../../../components/feature/fiestas/FiestasHomeCard', () => ({ FiestasHomeCard: () => null }));
jest.mock('@cultuvilla/shared/services/deepLinkService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/deepLinkService')>(
      '@cultuvilla/shared/services/deepLinkService',
      () => ({
        getVillageViewLink: jest.fn().mockReturnValue('https://example.test'),
      }),
    ),
);
jest.mock('../../../lib/deeplink/useShareDeepLink', () => ({
  useShareDeepLink: () => jest.fn(),
}));
jest.mock('../../../lib/auth/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'uid-1' },
    profile: { activeMunicipalityId: 'mun1' },
    profileChecked: true,
    refreshProfile: jest.fn().mockResolvedValue(undefined),
  }),
}));
jest.mock('../../../lib/auth/useIsAppAdmin', () => ({
  useIsAppAdmin: () => ({ isAppAdmin: false }),
}));
jest.mock('../../../lib/village/useActiveVillageId', () => ({
  useActiveVillageId: () => 'mun1',
}));
jest.mock('../../../lib/auth/RegisterGateContext', () => ({
  useRegisterGate: () => ({ requireAuth: jest.fn(() => false), pendingIntent: null, clearPending: jest.fn() }),
}));
jest.mock('../../../lib/firestoreErrorLog', () => ({
  withFirestoreErrorLog: (_label: string, fn: () => unknown) => fn(),
}));
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useFocusEffect: jest.fn(),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('../../../components/layout/AppHeader', () => ({
  AppHeader: () => null,
}));
jest.mock('../../../components/feature/VillageDiscovery', () => ({
  VillageDiscovery: () => null,
}));
jest.mock('../../../lib/i18n', () => ({
  useT: () => ({
    locale: 'es',
    t: (key: string) => {
      const map: Record<string, string> = {
        'village.hub.events': 'Eventos',
        'village.hub.organizations': 'Organizaciones',
        'village.hub.censo': 'Censo',
        'village.hub.news': 'Anuncios',
        'village.notRegistered.body': 'Aún no hay vecinos en Cultuvilla.',
        'village.noOrganizer.body': 'Este pueblo todavía no tiene administrador.',
        'village.noOrganizer.cta': 'Administrar este pueblo',
        'village.noOrganizer.pending': 'Tu solicitud de administrador está pendiente de revisión',
        'village.admin.open': 'Administrar pueblo',
        'village.festivalPosters.title': 'Carteles de fiestas',
        'village.newsFeed.title': 'Artículos',
        'village.events.label': 'Eventos del pueblo',
      };
      return map[key] ?? key;
    },
  }),
}));

const base = buildMunicipalityData({
  name: 'Sotos de Mayorga',
  province: 'Valladolid',
  comunidadAutonoma: 'Castilla y León',
  codigoINE: '47001',
  slug: 'villa',
});
const activeMuni = {
  ...base,
  id: 'mun1',
  communityActive: true,
  community: buildVillageCommunity({ description: 'x', organizerId: 'admin-1' }),
};
// Active but "started" — no organizer granted yet (organizerId === null).
const activeNoOrganizer = {
  ...base,
  id: 'mun1',
  communityActive: true,
  community: buildVillageCommunity({ description: 'x' }),
  // The Embajador ask waits for a lived-in village: a first post or a third member.
  peopleCount: 3,
};
const inactiveMuni = { ...base, id: 'mun1' }; // communityActive: false, community: null

describe('VillageTabScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
  });

  it('renders the villageId param village instead of the active one (transient share-link entry)', async () => {
    // useActiveVillageId is mocked to 'mun1' (the viewer's home); the query
    // param must win so a resolved share link shows the shared village.
    mockParams = { villageId: 'shared-village' };
    (getMunicipality as jest.Mock).mockResolvedValue({ ...activeMuni, id: 'shared-village' });
    render(<VillageTabScreen />);
    expect(getMunicipality).toHaveBeenCalledWith('shared-village');
  });

  it('renders the village page when the community is active and has an organizer', async () => {
    (getMunicipality as jest.Mock).mockResolvedValue(activeMuni);
    const { findByText, queryByText } = render(<VillageTabScreen />);
    // Active community renders the redesigned village page (hero + sections);
    // neither the start CTA nor the no-organizer banner must appear.
    expect(await findByText('Sotos de Mayorga', undefined, { timeout: 5000 })).toBeTruthy();
    expect(queryByText('Aún no hay vecinos en Cultuvilla.')).toBeNull();
    expect(queryByText('Administrar este pueblo')).toBeNull();
  });

  it('invites a viewer to join a dormant village, with no separate start step', async () => {
    (getMunicipality as jest.Mock).mockResolvedValue(inactiveMuni);
    (getMyOrganizerRequests as jest.Mock).mockResolvedValue([]);
    const { findByText, queryByText, getByTestId } = render(<VillageTabScreen />);
    expect(await findByText('Aún no hay vecinos en Cultuvilla.')).toBeTruthy();
    // "Organizaciones" only renders on the active village page, not the invitation.
    expect(queryByText('Organizaciones')).toBeNull();

    // Joining starts the village in the same tap: ensureVillageMembership runs
    // startVillage for a dormant municipality.
    fireEvent.press(getByTestId('village-join-dormant'));
    await waitFor(() => expect(ensureVillageMembership).toHaveBeenCalledWith('mun1', 'uid-1'));
    expect(router.push).not.toHaveBeenCalled();
  });

  it('shows the organize CTA when active but with no organizer and no pending request', async () => {
    (getMunicipality as jest.Mock).mockResolvedValue(activeNoOrganizer);
    (getMyOrganizerRequests as jest.Mock).mockResolvedValue([]);
    const { findByText } = render(<VillageTabScreen />);
    expect(await findByText('Administrar este pueblo')).toBeTruthy();
  });

  it('shows the pending status when an organizer request is already pending', async () => {
    (getMunicipality as jest.Mock).mockResolvedValue(activeNoOrganizer);
    (getMyOrganizerRequests as jest.Mock).mockResolvedValue([
      { id: 'r1', userId: 'uid-1', municipalityId: 'mun1', status: 'pending' },
    ]);
    const { findByText, queryByText } = render(<VillageTabScreen />);
    expect(
      await findByText('Tu solicitud de administrador está pendiente de revisión'),
    ).toBeTruthy();
    expect(queryByText('Administrar este pueblo')).toBeNull();
  });

  describe('card navigation (non-admin viewer)', () => {
    const barrio = { ...buildBarrioData({ name: 'El Barrio', municipalityId: 'mun1' }), id: 'barrio1' };
    const place = { ...buildPlaceData({ name: 'La Iglesia', kind: 'church', municipalityId: 'mun1' }), id: 'place1' };
    const agrupacion = {
      ...buildOrganizationData({ name: 'Ayuntamiento', type: 'ayuntamiento', municipalityId: 'mun1', villageSlug: 'villa', requestedBy: 'uid-1', status: 'approved' }),
      id: 'org1',
    };
    const pena = {
      ...buildOrganizationData({ name: 'Peña La Juerga', type: 'peña', municipalityId: 'mun1', villageSlug: 'villa', requestedBy: 'uid-1', status: 'approved' }),
      id: 'org2',
    };

    beforeEach(() => {
      (getMunicipality as jest.Mock).mockResolvedValue(activeMuni);
      (getBarrios as jest.Mock).mockResolvedValue([barrio]);
      (getPlaces as jest.Mock).mockResolvedValue([place]);
      (getOrganizationsByMunicipality as jest.Mock).mockResolvedValue([agrupacion, pena]);
    });

    it('tapping a barrio card pushes the barrio detail route', async () => {
      const { findByText } = render(<VillageTabScreen />);
      fireEvent.press(await findByText('El Barrio', undefined, { timeout: 5000 }));
      expect(router.push).toHaveBeenCalledWith('/villa/barrio/el-barrio_barrio1');
    });

    it('tapping a lugar card pushes the place detail route', async () => {
      const { findByText } = render(<VillageTabScreen />);
      fireEvent.press(await findByText('La Iglesia', undefined, { timeout: 5000 }));
      expect(router.push).toHaveBeenCalledWith('/villa/lugar/la-iglesia_place1');
    });

    it('tapping an agrupación card pushes the org detail route', async () => {
      const { findByText } = render(<VillageTabScreen />);
      fireEvent.press(await findByText('Ayuntamiento', undefined, { timeout: 5000 }));
      expect(router.push).toHaveBeenCalledWith('/villa/entidad/ayuntamiento_org1');
    });

    it('tapping a peña card pushes the org detail route', async () => {
      const { findByText } = render(<VillageTabScreen />);
      fireEvent.press(await findByText('Peña La Juerga', undefined, { timeout: 5000 }));
      expect(router.push).toHaveBeenCalledWith('/villa/entidad/pena-la-juerga_org2');
    });
  });

  describe('section order', () => {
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

    beforeEach(() => {
      (getMunicipality as jest.Mock).mockResolvedValue(activeMuni);
      (getEventsByMunicipality as jest.Mock).mockResolvedValue([event]);
      (getHomeFeed as jest.Mock).mockResolvedValue([post]);
    });

    // Both sections render only when non-empty, hence the fixtures.
    it('renders Artículos above Eventos', async () => {
      const { findByText, getAllByText } = render(<VillageTabScreen />);
      await findByText('Artículos', undefined, { timeout: 5000 });
      const titles = getAllByText(/^(Artículos|Eventos del pueblo)$/).map((n) => n.props.children);
      expect(titles).toEqual(['Artículos', 'Eventos del pueblo']);
    });
  });

  describe('festival posters section', () => {
    const poster = {
      ...buildFestivalPosterData({
        municipalityId: 'mun1',
        villageSlug: 'villa',
        year: 2024,
        title: 'San Roque',
        createdAt: new Date('2024-01-01'),
      }),
      id: 'poster1',
    };

    beforeEach(() => {
      (getMunicipality as jest.Mock).mockResolvedValue(activeMuni);
      (getFestivalPosters as jest.Mock).mockResolvedValue([poster]);
    });

    it('renders the carteles de fiestas section with the poster year', async () => {
      const { findByText } = render(<VillageTabScreen />);
      expect(
        await findByText('Carteles de fiestas', undefined, { timeout: 5000 }),
      ).toBeTruthy();
      expect(await findByText('2024')).toBeTruthy();
    });

    it('hides the section entirely when there are no posters', async () => {
      (getFestivalPosters as jest.Mock).mockResolvedValue([]);
      // Wait for the page to settle (the escudo/name renders regardless), then
      // assert the empty section is gone — content is created from the "Añadir
      // contenido" sheet, so an empty scroll no longer appears.
      const { findByText, queryByText } = render(<VillageTabScreen />);
      await findByText('Sotos de Mayorga', undefined, { timeout: 5000 });
      expect(queryByText('Carteles de fiestas')).toBeNull();
    });
  });
});

jest.mock('../../../lib/observability/screenWait', () => ({ useScreenWait: jest.fn(), noteScreenTap: jest.fn() }));
const screenWaitCalls = () =>
  jest.requireMock<{ useScreenWait: jest.Mock }>('../../../lib/observability/screenWait').useScreenWait.mock.calls;

describe('VillageTabScreen wait report', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
  });

  it('reports Mi pueblo as waiting until the village is on screen', async () => {
    (getMunicipality as jest.Mock).mockResolvedValue(activeMuni);
    const { findByText } = render(<VillageTabScreen />);
    expect(screenWaitCalls()[0]).toEqual(['mi_pueblo', false]);
    await findByText('Sotos de Mayorga', undefined, { timeout: 5000 });
    expect(screenWaitCalls().at(-1)).toEqual(['mi_pueblo', true]);
  });
});
