import { render, fireEvent, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { ScrollView } from 'react-native';
import { VillageHomeBody } from '../VillageHomeBody';
import type { VillageHomeState } from '../../../lib/useVillageHome';
import { buildNewsPostData } from '@cultuvilla/shared/models/news/NewsPostDataModel';
import { buildPlaceData } from '@cultuvilla/shared/models/municipality';
import { buildOrganizationData, type OrganizationType } from '@cultuvilla/shared/models/organization';
import type { RankedVillage } from '@cultuvilla/shared/models/municipality/VillageRankingDataModel';
import type { VillageWrapped } from '@cultuvilla/shared/services/villageWrappedService';
import { partialOf } from '../../../test/fakeModule';

const mockRefreshProfile = jest.fn(async () => undefined);
let mockUser: { uid: string } | null = { uid: 'u1' };
const mockOfferPush = jest.fn();
jest.mock('../../../lib/push/PushProvider', () => ({
  usePush: () => ({
    offerPush: mockOfferPush,
    permission: 'undetermined',
    refreshPermission: jest.fn(),
    requestPermission: jest.fn(),
  }),
}));
jest.mock('../../../lib/auth/useAuth', () => ({
  useAuth: () => ({
    user: mockUser,
    profile: null,
    profileChecked: true,
    refreshProfile: () => mockRefreshProfile(),
  }),
}));
const mockRequireAuth = jest.fn(() => false);
jest.mock('../../../lib/auth/RegisterGateContext', () => ({
  useRegisterGate: () => ({ requireAuth: mockRequireAuth, pendingIntent: null, clearPending: jest.fn() }),
}));
let mockIsAppAdmin = false;
jest.mock('../../../lib/auth/useIsAppAdmin', () => ({
  useIsAppAdmin: () => ({ isAppAdmin: mockIsAppAdmin }),
}));
jest.mock('../../../lib/deeplink/useShareDeepLink', () => ({ useShareDeepLink: () => jest.fn() }));
const mockShareWeek = jest.fn(async (..._a: unknown[]) => undefined);
jest.mock('../../../lib/deeplink/useShareWeekAgenda', () => ({
  useShareWeekAgenda: () => (...a: unknown[]) => mockShareWeek(...a),
}));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() } }));
jest.mock('@cultuvilla/shared/services/mapsService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/mapsService')>(
      '@cultuvilla/shared/services/mapsService',
      () => ({ staticMapUrl: jest.fn().mockReturnValue('https://maps.example.test/static') }),
    ),
);
jest.mock('@cultuvilla/shared/services/deepLinkService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/deepLinkService')>(
      '@cultuvilla/shared/services/deepLinkService',
      () => ({
        getVillageViewLink: jest.fn().mockReturnValue('https://example.test'),
        buildShareMessage: jest.fn().mockReturnValue('Mira Anaya en Cultuvilla: https://example.test'),
      }),
    ),
);
const mockJoinVillage = jest.fn(async (..._a: unknown[]) => undefined);
const mockEnsureVillageMembership = jest.fn(async (..._a: unknown[]) => undefined);
jest.mock('@cultuvilla/shared/services/villageMemberService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/villageMemberService')>(
      '@cultuvilla/shared/services/villageMemberService',
      () => ({
        joinVillage: (...a: unknown[]) => mockJoinVillage(...a),
        ensureVillageMembership: (...a: unknown[]) => mockEnsureVillageMembership(...a),
      }),
    ),
);
// JoinVillageModal's barrio picker fetches approved barrios; none here, so the
// picker hides itself and the modal shows only escudo + name + confirm.
jest.mock('@cultuvilla/shared/services/municipalityService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/municipalityService')>(
      '@cultuvilla/shared/services/municipalityService',
      () => ({
        getBarrios: jest.fn().mockResolvedValue([]),
      }),
    ),
);
// The prompt's own behaviour is covered in WrappedPrompt.test; here only who gets it.
jest.mock('../wrapped/WrappedPrompt', () => {
  const { Text } = jest.requireActual('react-native');
  return { WrappedPrompt: () => <Text testID="wrapped-prompt">prompt</Text> };
});
// The family ask watches the user's personas; its own tests cover what it shows.
jest.mock('../FamilyVillagePrompt', () => {
  const { Text } = jest.requireActual('react-native');
  return { FamilyVillagePrompt: () => <Text testID="family-village-prompt">ask</Text> };
});
// The fiestas card watches its own data; FiestasHomeCard's own tests cover it.
jest.mock('../fiestas/FiestasHomeCard', () => ({ FiestasHomeCard: () => null }));
const mockGetPublishedVillageWrapped = jest.fn(async (..._a: unknown[]) => [] as VillageWrapped[]);
let mockRankedVillages: RankedVillage[] = [];
jest.mock('@cultuvilla/shared/services/villageRankingService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/villageRankingService')>(
      '@cultuvilla/shared/services/villageRankingService',
      () => ({
        watchRankedVillages: (next) => {
          next(mockRankedVillages);
          return () => undefined;
        },
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/cosatecaService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/cosatecaService')>(
      '@cultuvilla/shared/services/cosatecaService',
      () => ({
        watchVillageCosas: (_m, onNext) => {
          onNext([]);
          return () => undefined;
        },
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/villageWrappedService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/villageWrappedService')>(
      '@cultuvilla/shared/services/villageWrappedService',
      () => ({
        getPublishedVillageWrapped: (...a) => mockGetPublishedVillageWrapped(...a),
      }),
    ),
);
// Real Spanish catalog so we can assert on the visible strings.
jest.mock('../../../lib/i18n', () => {
  const { getMessages, translate } = jest.requireActual('@cultuvilla/i18n');
  const es = getMessages('es');
  return {
    useT: () => ({
      locale: 'es',
      t: (k: string, vars?: Record<string, string | number>) => translate(es, k, vars),
    }),
  };
});

const village = {
  id: 'm1',
  name: 'Anaya',
  slug: 'anaya',
  province: 'Segovia',
  communityActive: true,
  community: { organizerId: null, description: null },
} as unknown as VillageHomeState['village'];

const base: VillageHomeState = {
  coreLoading: false,
  coreError: null,
  village,
  villageAdmin: false,
  isMember: true,
  membershipKnown: true,
  barrios: [],
  places: [],
  organizations: [],
  events: [],
  news: [],
  festivalPosters: [],
  history: [],
  wordOfTheDay: null,
  vocabularyCount: 0,
  peopleCount: 3,
  pendingOrganizerRequest: false,
  myCensoAnswers: {},
  sectionStatus: {
    events: 'ready',
    news: 'ready',
    festivalPosters: 'ready',
    barrios: 'ready',
    places: 'ready',
    organizations: 'ready',
    history: 'ready',
    vocabulary: 'ready',
  },
};

beforeEach(() => {
  mockJoinVillage.mockClear();
  mockEnsureVillageMembership.mockClear();
  mockRefreshProfile.mockClear();
  mockRequireAuth.mockClear();
  (router.push as jest.Mock).mockClear();
  mockUser = { uid: 'u1' };
  mockIsAppAdmin = false;
});

const aNewsPost = () => {
  const at = new Date(2026, 5, 15);
  return {
    id: 'n1',
    ...buildNewsPostData({
      municipalityId: 'm1',
      villageSlug: 'anaya',
      createdBy: 'u1',
      organizerUserIds: ['u1'],
      title: 'Fiesta',
      body: 'Programa',
      category: 'gastronomia',
      createdAt: at,
      publishedAt: at,
      updatedAt: at,
    }),
  };
};

const withAmbassador = (sex: 'male' | 'female' | null): VillageHomeState => ({
  ...base,
  village: {
    ...village,
    community: { organizerId: 'amb', organizerSex: sex, description: null },
  } as unknown as VillageHomeState['village'],
});

describe('VillageHomeBody — Embajador', () => {
  it('invites a vecino to become Embajador when the pueblo has none', () => {
    const { getByText, getByTestId } = render(<VillageHomeBody data={base} reload={jest.fn()} />);
    expect(getByTestId('village-ambassador-ask')).toBeTruthy();
    expect(getByText('Quiero ser embajador')).toBeTruthy();
  });

  it('waits for the first post or the third integrante before asking', () => {
    const { queryByText } = render(
      <VillageHomeBody data={{ ...base, peopleCount: 2 }} reload={jest.fn()} />,
    );
    expect(queryByText('Quiero ser embajador')).toBeNull();
  });

  it('asks once the village has its first post, even with one integrante', () => {
    const post = aNewsPost();
    const { getByText } = render(
      <VillageHomeBody data={{ ...base, peopleCount: 1, news: [post] }} reload={jest.fn()} />,
    );
    expect(getByText('Quiero ser embajador')).toBeTruthy();
  });

  it('shows a request already sent as pending, whatever the activity', () => {
    const { getByText } = render(
      <VillageHomeBody data={{ ...base, peopleCount: 1, pendingOrganizerRequest: true }} reload={jest.fn()} />,
    );
    expect(getByText('Solicitud pendiente')).toBeTruthy();
  });

  it('asks below the content, after the places', () => {
    const { toJSON } = render(<VillageHomeBody data={base} reload={jest.fn()} />);
    const texts: string[] = [];
    const walk = (node: unknown): void => {
      if (typeof node === 'string') texts.push(node);
      else if (Array.isArray(node)) node.forEach(walk);
      else if (node && typeof node === 'object' && 'children' in node) walk((node as { children: unknown }).children);
    };
    walk(toJSON());
    expect(texts.lastIndexOf('Lugares')).toBeLessThan(texts.indexOf('Quiero ser embajador'));
    expect(texts.indexOf('Artículos')).toBeLessThan(texts.indexOf('Quiero ser embajador'));
  });

  it('carries no Embajador card on the village home', () => {
    const { queryByText } = render(
      <VillageHomeBody data={withAmbassador('female')} reload={jest.fn()} />,
    );
    expect(queryByText('Embajadora')).toBeNull();
    expect(queryByText('Quiero ser embajador')).toBeNull();
  });
});

describe('VillageHomeBody — first steps', () => {
  it('leads an empty village with the first-post card, for an integrante', () => {
    const { getByTestId } = render(<VillageHomeBody data={base} reload={jest.fn()} />);
    expect(getByTestId('village-first-steps')).toBeTruthy();
    fireEvent.press(getByTestId('village-first-steps-event'));
    expect(router.push).toHaveBeenCalledWith('/crear/evento?villageId=m1');
    fireEvent.press(getByTestId('village-first-steps-news'));
    expect(router.push).toHaveBeenCalledWith('/crear/noticia?villageId=m1');
  });

  it('sends the village link to WhatsApp', () => {
    const { Linking } = jest.requireActual('react-native');
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const { getByTestId } = render(<VillageHomeBody data={base} reload={jest.fn()} />);
    fireEvent.press(getByTestId('village-first-steps-share'));
    expect(open).toHaveBeenCalledWith(
      `https://wa.me/?text=${encodeURIComponent('Mira Anaya en Cultuvilla: https://example.test')}`,
    );
    open.mockRestore();
  });

  it('is not shown to a non-member, who is offered to join instead', () => {
    const { queryByTestId } = render(
      <VillageHomeBody data={{ ...base, isMember: false }} reload={jest.fn()} />,
    );
    expect(queryByTestId('village-first-steps')).toBeNull();
  });

  it('waits for events and news to load, and goes once there is a post', () => {
    const loading = render(
      <VillageHomeBody data={{ ...base, sectionStatus: { ...base.sectionStatus, news: 'loading' } }} reload={jest.fn()} />,
    );
    expect(loading.queryByTestId('village-first-steps')).toBeNull();
    const post = aNewsPost();
    const withPost = render(<VillageHomeBody data={{ ...base, news: [post] }} reload={jest.fn()} />);
    expect(withPost.queryByTestId('village-first-steps')).toBeNull();
  });
});

describe('VillageHomeBody', () => {
  it('asks a member about their family, and not a guest passing through', () => {
    const member = render(<VillageHomeBody data={base} reload={jest.fn()} />);
    expect(member.queryByTestId('family-village-prompt')).not.toBeNull();
    member.unmount();
    const visitor = render(<VillageHomeBody data={{ ...base, isMember: false }} reload={jest.fn()} />);
    expect(visitor.queryByTestId('family-village-prompt')).toBeNull();
  });

  it('hides the join CTA for a member', () => {
    const { queryByText } = render(<VillageHomeBody data={base} reload={jest.fn()} />);
    expect(queryByText('Unirme a este pueblo')).toBeNull();
  });

  it('shows the join CTA for a non-member and joins on confirm', async () => {
    const reload = jest.fn();
    const { getByText } = render(
      <VillageHomeBody data={{ ...base, isMember: false }} reload={reload} />,
    );
    // Press the CTA → the shared JoinVillageModal opens (escudo + name + confirm).
    fireEvent.press(getByText('Unirme a este pueblo'));
    // Confirm inside the modal → joins with the chosen barrio (null = whole village).
    fireEvent.press(await waitFor(() => getByText('Unirme')));
    // joinVillage both creates the membership and sets the active village so the
    // Pueblo tab surfaces it immediately (the bug this guards against).
    await waitFor(() =>
      expect(mockJoinVillage).toHaveBeenCalledWith('m1', 'u1', null),
    );
    expect(reload).toHaveBeenCalled();
    // Refresh the in-memory auth profile so the Pueblo tab picks up the new
    // activeMunicipalityId immediately, not only after an app restart.
    await waitFor(() => expect(mockRefreshProfile).toHaveBeenCalled());
    expect(mockOfferPush).toHaveBeenCalledWith('village_join', { villageName: expect.any(String) });
  });

  it('offers neither join nor add-content until the membership read lands', () => {
    const { queryByTestId, getByTestId, getByText, rerender } = render(
      <VillageHomeBody data={{ ...base, isMember: false, membershipKnown: false }} reload={jest.fn()} />,
    );
    expect(queryByTestId('village-join-action')).toBeNull();
    expect(queryByTestId('village-add-content-action')).toBeNull();
    expect(getByText('Compartir pueblo')).toBeTruthy();
    rerender(<VillageHomeBody data={{ ...base, isMember: true, membershipKnown: true }} reload={jest.fn()} />);
    expect(getByTestId('village-add-content-action')).toBeTruthy();
    expect(queryByTestId('village-join-action')).toBeNull();
  });

  it('offers a guest «sign in to join» at once — a guest is never a member', () => {
    mockUser = null;
    const { getByTestId } = render(
      <VillageHomeBody data={{ ...base, isMember: false, membershipKnown: false }} reload={jest.fn()} />,
    );
    expect(getByTestId('village-join-action')).toBeTruthy();
  });

  it('logged-out "sign in to join" carries the village across auth', () => {
    // A guest sees "Inicia sesión para unirte"; tapping it must hand the village
    // id to the auth gate so onboarding can pre-select and join it afterwards —
    // the fix for a picked village never landing in the profile.
    mockUser = null;
    const { getByText } = render(
      <VillageHomeBody data={{ ...base, isMember: false }} reload={jest.fn()} />,
    );
    fireEvent.press(getByText('Inicia sesión para unirte'));
    expect(mockRequireAuth).toHaveBeenCalledWith('/anaya', expect.any(String), 'm1');
  });

  describe('dormant village (no separate start step)', () => {
    const dormant = {
      ...base,
      village: { ...village, communityActive: false } as VillageHomeState['village'],
    };

    it('joining a dormant village starts it in the same tap', async () => {
      const reload = jest.fn();
      const { getByText, getByTestId } = render(<VillageHomeBody data={dormant} reload={reload} />);
      expect(getByText(/Únete y sé el primero/)).toBeTruthy();
      fireEvent.press(getByTestId('village-join-dormant'));
      await waitFor(() => expect(reload).toHaveBeenCalled());
      expect(mockEnsureVillageMembership).toHaveBeenCalledWith('m1', 'u1');
      expect(mockOfferPush).toHaveBeenCalledWith('village_join', { villageName: 'Anaya' });
      expect(mockRefreshProfile).toHaveBeenCalled();
      expect(router.push).not.toHaveBeenCalled();
    });

    // The recommendations sit below the invitation, so the dormant view has to
    // scroll to reach them on a short screen.
    it('ends with other pueblos to discover, inside a scrollable view', () => {
      mockRankedVillages = [
        { id: 'm1', name: 'Anaya', slug: 'anaya', province: 'Segovia', escudoUrl: null, manualEscudo: false, score: 9 },
        { id: 'm2', name: 'Matabuena', slug: 'matabuena', province: 'Segovia', escudoUrl: null, manualEscudo: false, score: 8 },
      ];
      try {
        const { UNSAFE_getByType } = render(<VillageHomeBody data={dormant} reload={jest.fn()} />);
        const scroll = within(UNSAFE_getByType(ScrollView));
        expect(scroll.getByText('Descubre otros pueblos')).toBeTruthy();
        expect(scroll.getByText('Matabuena')).toBeTruthy();
        fireEvent.press(scroll.getByText('Matabuena'));
        expect(router.push).toHaveBeenCalledWith('/matabuena');
      } finally {
        mockRankedVillages = [];
      }
    });

    it('sends a guest through the register gate instead of joining', () => {
      mockUser = null;
      const { getByTestId } = render(<VillageHomeBody data={dormant} reload={jest.fn()} />);
      fireEvent.press(getByTestId('village-join-dormant'));
      expect(mockRequireAuth).toHaveBeenCalledWith(expect.any(String), expect.any(String), 'm1');
      expect(mockEnsureVillageMembership).not.toHaveBeenCalled();
    });
  });

  it('non-admin member sees "Añadir contenido" + "Compartir pueblo" (no Editar)', () => {
    const { getByText, queryByText } = render(<VillageHomeBody data={base} reload={jest.fn()} />);
    expect(getByText('Añadir contenido')).toBeTruthy();
    expect(getByText('Compartir pueblo')).toBeTruthy();
    expect(queryByText('Editar pueblo')).toBeNull();
  });

  it('no longer offers a separate invite action to members', () => {
    const { queryByText } = render(<VillageHomeBody data={base} reload={jest.fn()} />);
    expect(queryByText('Invitar vecino')).toBeNull();
  });

  it('does not offer "Añadir contenido" to non-members (they see the join CTA)', () => {
    const { getByText, queryByText } = render(
      <VillageHomeBody data={{ ...base, isMember: false }} reload={jest.fn()} />,
    );
    expect(queryByText('Añadir contenido')).toBeNull();
    expect(getByText('Unirme a este pueblo')).toBeTruthy();
  });

  it('app admin who has not joined sees the join CTA, not "Añadir contenido"', () => {
    // Adding content requires membership; an app admin who is not yet a member
    // of this village must join first, so the two CTAs are mutually exclusive.
    mockIsAppAdmin = true;
    const { getByText, queryByText } = render(
      <VillageHomeBody data={{ ...base, isMember: false }} reload={jest.fn()} />,
    );
    expect(getByText('Unirme a este pueblo')).toBeTruthy();
    expect(queryByText('Añadir contenido')).toBeNull();
  });

  it('shows cemetery cards with a buried-person count badge instead of comments', () => {
    const cemetery = {
      ...buildPlaceData({ name: 'Cementerio', kind: 'cemetery', municipalityId: 'm1' }),
      id: 'cemetery-1',
      commentCount: 9,
      burialCount: 4,
    };
    const { getByTestId, getByText, queryByTestId } = render(
      <VillageHomeBody data={{ ...base, places: [cemetery] }} reload={jest.fn()} />,
    );

    expect(getByTestId('entity-card-burial-count')).toBeTruthy();
    expect(getByText('4')).toBeTruthy();
    expect(queryByTestId('entity-card-comment-count')).toBeNull();
  });

  it('lists the comisión de festejos under Grupos, identified on its card', () => {
    const org = (id: string, name: string, type: OrganizationType) => ({
      ...buildOrganizationData({ name, type, status: 'approved', municipalityId: 'm1', villageSlug: 'villa', requestedBy: 'u2' }),
      id,
    });
    const { toJSON } = render(
      <VillageHomeBody
        data={{
          ...base,
          organizations: [
            org('c1', 'Comisión 2026', 'comisión'),
            org('p1', 'Peña El Frontón', 'peña'),
            org('a1', 'La Anduela', 'asociación'),
          ],
        }}
        reload={jest.fn()}
      />,
    );
    const texts: string[] = [];
    const walk = (node: unknown): void => {
      if (typeof node === 'string') texts.push(node);
      else if (Array.isArray(node)) node.forEach(walk);
      else if (node && typeof node === 'object' && 'children' in node) walk((node as { children: unknown }).children);
    };
    walk(toJSON());
    const order = ['Comisión 2026', 'Comisión de festejos', 'La Anduela', 'Peñas', 'Peña El Frontón'];
    expect(texts.filter((x) => order.includes(x))).toEqual(order);
  });

  it('shows event cards with a confirmed-attendee count badge', () => {
    const event: VillageHomeState['events'][number] = {
      id: 'event-1',
      title: 'Fiesta del pueblo',
      description: '',
      startDate: new Date('2026-07-01T18:00:00Z'),
      endDate: null,
      location: { coordinates: { lat: 40.4, lng: -3.7 }, displayName: 'Plaza Mayor' },
      imageURL: null,
      maxAttendees: null,
      telephoneRequired: false,
      requiresPayment: false,
      prices: null,
      signupFields: [],
    attendeesVisibility: 'members' as const,
    visibility: 'public' as const,
    visibilityOrgId: null,
    series: null,
    repeatsYearly: false,
    repeatsMonthly: false,
    repeatDateVaries: false,
    fiestaEditionId: null,
    signupGroupSize: 1,
    minBirthYear: null,
    maxBirthYear: null,
    signupEnabled: true,
    signupInfo: null,
      status: 'published',
      organizerUserIds: ['u1'],
      organizerOrgIds: [],
      createdBy: 'u1',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      municipalityId: 'm1',
      villageSlug: 'villa',
      villageName: 'Anaya',
      villageCoverImage: null,
      villageCoordinates: null,
      confirmedCount: 7,
      totalCount: 7,
      commentCount: 0,
      readCount: 0,
      endBoundary: new Date('2026-07-01T18:00:00Z'),
    };
    const { getByTestId, getByText } = render(
      <VillageHomeBody data={{ ...base, events: [event] }} reload={jest.fn()} />,
    );

    expect(getByTestId('entity-card-event-attendee-count')).toBeTruthy();
    expect(getByText('7')).toBeTruthy();
  });

  it('admin sees "Añadir contenido" + "Compartir pueblo" (no standalone Editar pill)', () => {
    const { getByText, queryByText } = render(
      <VillageHomeBody data={{ ...base, villageAdmin: true }} reload={jest.fn()} />,
    );
    expect(getByText('Añadir contenido')).toBeTruthy();
    expect(getByText('Compartir pueblo')).toBeTruthy();
    expect(queryByText('Editar pueblo')).toBeNull();
  });

  it('admin opens the sheet and "Detalles pueblo" routes to the community settings screen', () => {
    const { getByText } = render(
      <VillageHomeBody data={{ ...base, villageAdmin: true }} reload={jest.fn()} />,
    );
    fireEvent.press(getByText('Añadir contenido'));
    fireEvent.press(getByText('Detalles pueblo'));
    expect(router.push).toHaveBeenCalledWith('/anaya/comunidad');
  });

  it('shows the history and the word of the day — for non-members too, reading is open to everyone', () => {
    const history = [
      {
        id: 'h1',
        title: 'Llega la luz eléctrica',
        start: { year: 1956, month: null, day: null },
        end: null,
        approximate: false,
        body: { text: '', mentions: [], links: [], marks: [] },
        images: [],
      },
    ] as unknown as VillageHomeState['history'];
    const wordOfTheDay = {
      term: { id: 'm1__miaja', term: 'miaja', kind: 'palabra' },
      definition: null,
    } as unknown as VillageHomeState['wordOfTheDay'];
    const { getByText } = render(
      <VillageHomeBody
        data={{ ...base, isMember: false, history, wordOfTheDay, vocabularyCount: 12 }}
        reload={jest.fn()}
      />,
    );
    expect(getByText('Llega la luz eléctrica')).toBeTruthy();
    expect(getByText('Palabra del día')).toBeTruthy();
    fireEvent.press(getByText('Ver las 12'));
    expect(router.push).toHaveBeenCalledWith('/anaya/vocabulario');
  });

  it('non-admin members do not see the "Detalles pueblo" option in the sheet', () => {
    const { getByText, queryByText } = render(<VillageHomeBody data={base} reload={jest.fn()} />);
    fireEvent.press(getByText('Añadir contenido'));
    expect(queryByText('Detalles pueblo')).toBeNull();
  });

  it('opens the add-content sheet listing all seven entities and fans out on tap', () => {
    const { getByText, queryByText } = render(<VillageHomeBody data={base} reload={jest.fn()} />);
    expect(queryByText('¿Qué quieres añadir?')).toBeNull();
    fireEvent.press(getByText('Añadir contenido'));
    expect(getByText('¿Qué quieres añadir?')).toBeTruthy();
    ['Evento', 'Artículo', 'Grupo', 'Peña', 'Barrio', 'Lugar', 'Cartel de fiestas'].forEach(
      (label) => expect(getByText(label)).toBeTruthy(),
    );
    fireEvent.press(getByText('Evento'));
    expect(router.push).toHaveBeenCalledWith('/crear/evento?villageId=m1');
  });

  it('routes peña and agrupación to the org create screen with a preselected type', () => {
    const { getByText } = render(<VillageHomeBody data={base} reload={jest.fn()} />);
    fireEvent.press(getByText('Añadir contenido'));
    fireEvent.press(getByText('Peña'));
    expect(router.push).toHaveBeenCalledWith('/anaya/entidades?type=pena');
  });

  // The team writes the description in the app; every visitor reads it here,
  // members or not, as they do on the web village page.
  it('shows the village description under its name, to a non-member too', () => {
    const described = {
      ...village,
      community: {
        ...(village as unknown as { community: Record<string, unknown> }).community,
        description: 'Pueblo serrano junto al río.',
      },
    } as unknown as VillageHomeState['village'];
    const { getByTestId } = render(
      <VillageHomeBody data={{ ...base, village: described, isMember: false }} reload={jest.fn()} />,
    );
    expect(getByTestId('village-description')).toHaveTextContent('Pueblo serrano junto al río.');
  });

  it('shows no description block when the team has written none', () => {
    const blank = {
      ...village,
      community: { ...(village as unknown as { community: Record<string, unknown> }).community, description: '  ' },
    } as unknown as VillageHomeState['village'];
    const { queryByTestId } = render(<VillageHomeBody data={{ ...base, village: blank }} reload={jest.fn()} />);
    expect(queryByTestId('village-description')).toBeNull();
  });

  it('shows the censo fill CTA to a villager of a village with a configured censo', () => {
    const censoVillage = {
      ...village,
      community: {
        ...(village as unknown as { community: Record<string, unknown> }).community,
        profileForm: { fields: [{ key: 'age', label: 'Edad', type: 'number' }] },
      },
    } as unknown as VillageHomeState['village'];
    const { getByText } = render(
      <VillageHomeBody data={{ ...base, village: censoVillage }} reload={jest.fn()} />,
    );
    expect(getByText('Rellenar censo')).toBeTruthy();
  });

  it('hides the censo fill CTA when the village has no censo configured', () => {
    const { queryByText } = render(<VillageHomeBody data={base} reload={jest.fn()} />);
    expect(queryByText('Rellenar censo')).toBeNull();
  });

  it('hides the censo fill CTA from a non-member (registered but not a villager here)', () => {
    const { queryByText } = render(
      <VillageHomeBody data={{ ...base, isMember: false }} reload={jest.fn()} />,
    );
    expect(queryByText('Rellenar censo')).toBeNull();
    expect(queryByText('Editar censo')).toBeNull();
  });

  it('does not show the censo fill CTA to an admin who is not a member of this village', () => {
    const { queryByText } = render(
      <VillageHomeBody data={{ ...base, isMember: false, villageAdmin: true }} reload={jest.fn()} />,
    );
    // Admins still configure the censo, but filling requires being a villager.
    expect(queryByText('Rellenar censo')).toBeNull();
    expect(queryByText('Configurar censo')).toBeTruthy();
  });

  it('orders the page: map, groups and history first, then articles and events, then the place itself', () => {
    const { toJSON } = render(
      <VillageHomeBody
        data={{
          ...base,
          village: {
            ...village,
            coordinates: { lat: 40.4, lng: -3.7 },
            locationLabel: 'Mapa del pueblo',
          } as VillageHomeState['village'],
          sectionStatus: {
            events: 'loading',
            news: 'loading',
            festivalPosters: 'loading',
            barrios: 'loading',
            places: 'loading',
            organizations: 'loading',
            history: 'loading',
            vocabulary: 'loading',
          },
        }}
        reload={jest.fn()}
      />,
    );
    const texts: string[] = [];
    const walk = (node: unknown): void => {
      if (typeof node === 'string') texts.push(node);
      else if (Array.isArray(node)) node.forEach(walk);
      else if (node && typeof node === 'object' && 'children' in node) walk((node as { children: unknown }).children);
    };
    walk(toJSON());
    const order = [
      'Mapa del pueblo',
      'Grupos',
      'Peñas',
      'Historia',
      'Artículos',
      'Eventos',
      'Carteles de fiestas',
      'Barrios',
      'Lugares',
    ];
    // Past the stats row, which carries "Grupos" and "Lugares" too.
    const page = texts.slice(texts.indexOf('Mapa del pueblo'));
    expect(page.filter((x) => order.includes(x))).toEqual(order);
  });

  it('shows a skeleton row for a section whose fetch is still in flight', () => {
    const { getAllByTestId } = render(
      <VillageHomeBody
        data={{ ...base, sectionStatus: { ...base.sectionStatus, events: 'loading' } }}
        reload={jest.fn()}
      />,
    );
    expect(getAllByTestId('section-skeleton').length).toBeGreaterThan(0);
  });

  it('hides a failed section instead of blanking the whole tab', () => {
    const { queryByTestId, getByText } = render(
      <VillageHomeBody
        data={{ ...base, sectionStatus: { ...base.sectionStatus, events: 'error' } }}
        reload={jest.fn()}
      />,
    );
    // A section in error renders nothing (no skeleton), yet the tab chrome — the
    // village name — is still on screen: one failed fetch must not take it down.
    expect(queryByTestId('section-skeleton')).toBeNull();
    expect(getByText('Anaya')).toBeTruthy();
  });

  it('shows the article category instead of its publication date', () => {
    const publishedAt = new Date(2026, 5, 15);
    const post = {
      id: 'news-1',
      ...buildNewsPostData({
        municipalityId: 'm1',
        villageSlug: 'villa',
        createdBy: 'u1',
        organizerUserIds: ['u1'],
        title: 'Sabores de siempre',
        body: 'Recetas del pueblo',
        category: 'gastronomia',
        createdAt: publishedAt,
        publishedAt,
        updatedAt: publishedAt,
      }),
    };

    const { getByText, queryByText } = render(
      <VillageHomeBody data={{ ...base, news: [post] }} reload={jest.fn()} />,
    );

    expect(getByText('Gastronomía')).toBeTruthy();
    expect(queryByText('15/06/2026')).toBeNull();
  });
});

describe('subdivision sections', () => {
  const row = (id: string, name: string, kind: string, isSeat = false) =>
    ({
      id,
      name,
      kind,
      source: 'osm',
      isSeat,
      images: [],
      residentCount: 0,
      commentCount: 0,
      municipalityId: 'v1',
      villageSlug: 'villa',
    }) as unknown as VillageHomeState['barrios'][number];

  it('renders one section per kind, titled with that region\'s word', () => {
    const { getByText } = render(
      <VillageHomeBody
        data={{
          ...base,
          barrios: [
            row('b1', 'El Arrabal', 'barrio'),
            row('p1', 'Villarino de Manzanas', 'pedania'),
          ],
        }}
        reload={jest.fn()}
      />,
    );
    expect(getByText('Barrios')).toBeTruthy();
    expect(getByText('Localidades')).toBeTruthy();
    expect(getByText('El Arrabal')).toBeTruthy();
    expect(getByText('Villarino de Manzanas')).toBeTruthy();
  });

  it('labels the municipal seat "El pueblo" so it reads apart from its pedanías', () => {
    const { getByLabelText, getAllByText } = render(
      <VillageHomeBody
        data={{
          ...base,
          barrios: [row('s1', 'Matabuena', 'pedania', true), row('p1', 'Matamala', 'pedania')],
        }}
        reload={jest.fn()}
      />,
    );
    // Only the seat carries the label; its pedanías keep the bare count.
    expect(getAllByText(/^El pueblo · /)).toHaveLength(1);
    expect(getByLabelText(/^Matabuena, El pueblo · /)).toBeTruthy();
    expect(getByLabelText(/^Matamala, (?!El pueblo)/)).toBeTruthy();
  });

  it('mounts only a window of a Vilalba-sized kind, not every card', () => {
    // Vilalba carries 745 aldeas; rendering every card eagerly would mount 745
    // images on the home. The row is a horizontal FlatList that windows them.
    const aldeas = Array.from({ length: 745 }, (_, i) => row(`a${i}`, `Aldea ${i}`, 'aldea'));
    const { getByText, queryAllByText } = render(
      <VillageHomeBody data={{ ...base, barrios: aldeas }} reload={jest.fn()} />,
    );
    expect(getByText('Aldea 0')).toBeTruthy();
    const mounted = queryAllByText(/^Aldea \d+$/).length;
    expect(mounted).toBeGreaterThan(0);
    expect(mounted).toBeLessThan(745);
  });

  it('hides the sections a village has no rows for', () => {
    // Section returns null when empty, so a Castilian village with only
    // pedanías must not show an empty Parroquias or Aldeas header.
    const { queryByText } = render(
      <VillageHomeBody
        data={{ ...base, barrios: [row('p1', 'Matamala', 'pedania')] }}
        reload={jest.fn()}
      />,
    );
    expect(queryByText('Localidades')).toBeTruthy();
    expect(queryByText('Parroquias')).toBeNull();
    expect(queryByText('Aldeas')).toBeNull();
    expect(queryByText('Barrios')).toBeNull();
  });

  it('keeps Galician aldeas out of the Lugares section, which is places', () => {
    // "Lugares" is already the title of the places scroll (cementerios,
    // iglesias); Galician settlements are titled "Aldeas" so the two cannot
    // collide on the same screen.
    const { getByText, getAllByText } = render(
      <VillageHomeBody
        data={{
          ...base,
          barrios: [row('a1', 'Samarugo', 'parroquia'), row('a2', 'Ibarra', 'aldea')],
        }}
        reload={jest.fn()}
      />,
    );
    expect(getByText('Parroquias')).toBeTruthy();
    expect(getByText('Aldeas')).toBeTruthy();
    expect(getAllByText('Lugares').length).toBeLessThanOrEqual(1);
  });
});

describe('VillageHomeBody — resumen de fiestas', () => {
  it('invites only the village admins to make the resumen', () => {
    const member = render(<VillageHomeBody data={base} reload={jest.fn()} />);
    expect(member.queryByTestId('wrapped-prompt')).toBeNull();
    const admin = render(<VillageHomeBody data={{ ...base, villageAdmin: true }} reload={jest.fn()} />);
    expect(admin.getByTestId('wrapped-prompt')).toBeTruthy();
  });

  it('invites an app admin too', () => {
    mockIsAppAdmin = true;
    const { getByTestId } = render(<VillageHomeBody data={base} reload={jest.fn()} />);
    expect(getByTestId('wrapped-prompt')).toBeTruthy();
  });

  it('waits for the events before judging the movement', () => {
    const { queryByTestId } = render(
      <VillageHomeBody
        data={{ ...base, villageAdmin: true, sectionStatus: { ...base.sectionStatus, events: 'loading' } }}
        reload={jest.fn()}
      />,
    );
    expect(queryByTestId('wrapped-prompt')).toBeNull();
  });

  it('shows the published resumen to everyone', async () => {
    mockGetPublishedVillageWrapped.mockResolvedValueOnce([
      partialOf<VillageWrapped>({ id: 'm1_2026', year: 2026, images: { cover: 'https://x/c.png' } }),
    ]);
    const { findByTestId } = render(<VillageHomeBody data={{ ...base, isMember: false }} reload={jest.fn()} />);
    fireEvent.press(await findByTestId('village-wrapped-strip'));
    expect(router.push).toHaveBeenCalledWith('/anaya/fiestas/2026');
  });
});

describe('VillageHomeBody — Compartir la semana', () => {
  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000);
  const weekEvent = (id: string, startDate: Date, visibilityOrgId: string | null = null) =>
    ({
      id,
      title: `Evento ${id}`,
      startDate,
      endDate: null,
      status: 'published',
      visibility: visibilityOrgId ? 'organization' : 'public',
      visibilityOrgId,
      confirmedCount: 0,
      imageURL: null,
      villageCoverImage: null,
    }) as unknown as VillageHomeState['events'][number];

  beforeEach(() => mockShareWeek.mockClear());

  it('lets a member share the coming week, with only its public events', () => {
    const events = [weekEvent('pub', inDays(2)), weekEvent('priv', inDays(3), 'org1'), weekEvent('far', inDays(20))];
    const { getByTestId } = render(<VillageHomeBody data={{ ...base, events }} reload={jest.fn()} />);
    fireEvent.press(getByTestId('village-share-week-action'));
    expect(mockShareWeek).toHaveBeenCalledWith({ name: 'Anaya', slug: 'anaya' }, [events[0]]);
  });

  it('hides it when the week holds no public event', () => {
    const events = [weekEvent('priv', inDays(1), 'org1'), weekEvent('far', inDays(20))];
    const { queryByTestId } = render(<VillageHomeBody data={{ ...base, events }} reload={jest.fn()} />);
    expect(queryByTestId('village-share-week-action')).toBeNull();
  });

  it('hides it from a non-member', () => {
    const { queryByTestId } = render(
      <VillageHomeBody data={{ ...base, isMember: false, events: [weekEvent('pub', inDays(1))] }} reload={jest.fn()} />,
    );
    expect(queryByTestId('village-share-week-action')).toBeNull();
  });
});
