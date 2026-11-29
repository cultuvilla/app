import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { respondToOrgPresenceRequest } from '@cultuvilla/shared/services/orgPresenceService';
import InboxScreen from '../index';

jest.mock('../../../lib/i18n', () => {
  const { createI18n } = jest.requireActual('../../../lib/i18n');
  const { getMessages } = jest.requireActual('@cultuvilla/i18n');
  const i18n = createI18n({ es: getMessages('es') }, 'es');
  return { useT: () => i18n };
});

let mockApprover = {
  loading: false,
  isSuperAdmin: false,
  adminVillageIds: ['m1'],
  adminOrgIds: [] as string[],
  canApprove: true,
};
jest.mock('../../../lib/auth/useApproverStatus', () => ({
  useApproverStatus: () => mockApprover,
}));
const mockUser = { uid: 'u1' };
jest.mock('../../../lib/auth/useAuth', () => ({
  useAuth: () => ({ user: mockUser }),
}));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    router: { push: jest.fn(), back: jest.fn() },
    useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
    // Runs once on mount here; a real focus also re-runs it on the way back.
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});

const mockGetOpenReports = jest.fn();
const mockGetReportsByMunicipality = jest.fn();
jest.mock('@cultuvilla/shared/services/contentReportService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/contentReportService')>(
      '@cultuvilla/shared/services/contentReportService',
      () => ({
        getOpenReports: () => mockGetOpenReports(),
        getReportsByMunicipality: (id: string, options: unknown) => mockGetReportsByMunicipality(id, options),
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/municipalityService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/municipalityService')>(
      '@cultuvilla/shared/services/municipalityService',
      () => ({
        getMunicipality: async (id: string) =>
          (({ m1: { name: 'Anaya', slug: 'anaya' }, m2: { name: 'Pedraza', slug: 'pedraza' } })[id] ?? null) as never,
      }),
    ),
);
let mockPendingOrganizer: unknown[] = [];
let mockPendingOrgs: unknown[] = [];
jest.mock('@cultuvilla/shared/services/organizerRequestService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/organizerRequestService')>(
      '@cultuvilla/shared/services/organizerRequestService',
      () => ({
        getPendingOrganizerRequests: async () => mockPendingOrganizer as never,
        respondToOrganizerRequest: jest.fn(),
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/personService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/personService')>(
      '@cultuvilla/shared/services/personService',
      () => ({ getPersonByUserId: async () => null }),
    ),
);
jest.mock('@cultuvilla/shared/services/organizationService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/organizationService')>(
      '@cultuvilla/shared/services/organizationService',
      () => ({
        getPendingOrganizations: async () => mockPendingOrgs as never,
        getOrganizationsByMunicipality: async () => [],
        getOrganization: async () => null,
        approveOrganization: jest.fn(),
        rejectOrganization: jest.fn(),
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/notificationService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/notificationService')>(
      '@cultuvilla/shared/services/notificationService',
      () => ({
        getNotifications: async () => [],
        markAllAsRead: async () => undefined,
      }),
    ),
);
let mockActivity: unknown[] = [];
// The actionable queues come from the real getActionableRequests, over the
// service mocks above and below.
jest.mock('@cultuvilla/shared/services/inboxService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/inboxService')>(
      '@cultuvilla/shared/services/inboxService',
      () => ({
        ...jest.requireActual('@cultuvilla/shared/services/inboxService'),
        getMyPendingRequests: async () => [],
        buildActivityFeed: () => mockActivity as never,
      }),
    ),
);
let mockGroups: { org: { id: string }; role: string }[] = [];
jest.mock('../../../lib/orgs/useMyGroups', () => ({ useMyGroups: () => ({ groups: mockGroups, status: 'ready' }) }));
let mockCosaRows: unknown[] = [];
const mockWatchCosaRequestsToAnswer = jest.fn();
jest.mock('@cultuvilla/shared/services/cosatecaService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/cosatecaService')>(
      '@cultuvilla/shared/services/cosatecaService',
      () => ({
        watchCosaRequestsToAnswer: (uid: string, orgIds: readonly string[], onNext: (rows: never[]) => void) => {
          mockWatchCosaRequestsToAnswer(uid, orgIds);
          onNext(mockCosaRows as never[]);
          return () => undefined;
        },
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/orgJoinRequestService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/orgJoinRequestService')>(
      '@cultuvilla/shared/services/orgJoinRequestService',
      () => ({
        getPendingOrgJoinRequests: async () => [],
        respondToOrgJoinRequest: jest.fn(),
      }),
    ),
);
let mockPendingPresence: (Record<string, unknown> & { municipalityId: string })[] = [];
jest.mock('@cultuvilla/shared/services/orgPresenceService', () =>
  jest.requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/orgPresenceService')>(
      '@cultuvilla/shared/services/orgPresenceService',
      () => ({
        getPendingOrgPresenceRequests: async (villages) =>
          (villages === 'all' ? mockPendingPresence : mockPendingPresence.filter((r) => villages.includes(r.municipalityId))) as never,
        getMyPendingOrgPresenceRequests: async () => [],
        respondToOrgPresenceRequest: async () => undefined,
      }),
    ),
);
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../../lib/notifications/openNotification', () => ({
  isOpenableNotification: () => false,
  openNotification: jest.fn(),
}));
jest.mock('../../../components/feature/OrgJoinRequests', () => ({
  OrgJoinRequestRow: () => null,
  resolveRequester: jest.fn(),
}));

describe('Buzón — open reports', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockApprover = {
      loading: false,
      isSuperAdmin: false,
      adminVillageIds: ['m1'],
      adminOrgIds: [],
      canApprove: true,
    };
    mockGetOpenReports.mockResolvedValue([]);
    mockGetReportsByMunicipality.mockResolvedValue([]);
  });

  it("shows a village admin their village's open reports and opens its Denuncias", async () => {
    mockGetReportsByMunicipality.mockResolvedValue([
      { id: 'r1', municipalityId: 'm1' },
      { id: 'r2', municipalityId: 'm1' },
    ]);
    const { findByTestId, getByText } = render(<InboxScreen />);

    fireEvent.press(await findByTestId('inbox-reports-m1'));

    expect(mockGetReportsByMunicipality).toHaveBeenCalledWith('m1', { status: 'open' });
    expect(mockGetOpenReports).not.toHaveBeenCalled();
    expect(getByText('Necesita tu acción')).toBeTruthy();
    expect(getByText('2 denuncias pendientes')).toBeTruthy();
    expect(router.push).toHaveBeenCalledWith('/anaya/denuncias');
  });

  it('gives an app admin one row per village, across all of them', async () => {
    mockApprover = { ...mockApprover, isSuperAdmin: true, adminVillageIds: [] };
    mockGetOpenReports.mockResolvedValue([
      { id: 'r1', municipalityId: 'm1' },
      { id: 'r2', municipalityId: 'm2' },
    ]);
    const { findByTestId, getAllByText } = render(<InboxScreen />);

    expect(await findByTestId('inbox-reports-m1')).toBeTruthy();
    expect(await findByTestId('inbox-reports-m2')).toBeTruthy();
    expect(getAllByText('1 denuncia pendiente')).toHaveLength(2);
    expect(mockGetReportsByMunicipality).not.toHaveBeenCalled();
  });

  it('reads no reports for someone who only administers a group', async () => {
    mockApprover = { ...mockApprover, adminVillageIds: [], adminOrgIds: ['o1'] };
    const { getByText } = render(<InboxScreen />);

    await waitFor(() => expect(getByText('No tienes nada nuevo')).toBeTruthy());
    expect(mockGetOpenReports).not.toHaveBeenCalled();
    expect(mockGetReportsByMunicipality).not.toHaveBeenCalled();
  });

  it('shows nothing for a village with an empty queue', async () => {
    const { getByText, queryByText } = render(<InboxScreen />);

    await waitFor(() => expect(getByText('No tienes nada nuevo')).toBeTruthy());
    expect(queryByText('Denuncias')).toBeNull();
  });
});

describe('Buzón — the cosateca', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockApprover = { loading: false, isSuperAdmin: false, adminVillageIds: [], adminOrgIds: [], canApprove: false };
    mockGroups = [];
    mockCosaRows = [];
    mockActivity = [];
  });

  it('asks anyone who offered something to answer, approver or not, and opens the request', async () => {
    mockGroups = [{ org: { id: 'pena' }, role: 'admin' }, { org: { id: 'ayto' }, role: 'member' }];
    mockCosaRows = [
      {
        id: 'r1', orgId: 'pena', cosaId: 'c1', cosaTitle: 'Taladro', cosaKind: 'prestamo', requesterName: 'Luis', status: 'pending',
        fromOn: null, untilOn: null, createdAt: new Date(),
      },
    ];
    const { findByTestId, getByText, queryByText } = render(<InboxScreen />);
    fireEvent.press(await findByTestId('cosa-request-row-r1'));
    expect(mockWatchCosaRequestsToAnswer).toHaveBeenCalledWith('u1', ['pena']);
    expect(getByText('Necesita tu acción')).toBeTruthy();
    expect(getByText('Luis pide «Taladro»')).toBeTruthy();
    expect(await findByTestId('inbox-cosateca')).toBeTruthy();
    expect(queryByText('No tienes nada nuevo')).toBeNull();
    expect(router.push).toHaveBeenCalledWith('/grupos/pena/prestamo/r1');
  });

  it('lists what I asked for while it waits', async () => {
    mockActivity = [{ kind: 'pending-sent', id: 'r2', requestType: 'cosa', label: 'Carpa', createdAt: new Date() }];
    const { findByText } = render(<InboxScreen />);
    expect(await findByText('Pediste «Carpa»')).toBeTruthy();
  });
});

describe('Buzón — requests an app admin approves', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockApprover = { loading: false, isSuperAdmin: true, adminVillageIds: [], adminOrgIds: [], canApprove: true };
    mockGetOpenReports.mockResolvedValue([]);
    mockActivity = [];
    mockCosaRows = [];
    mockPendingOrganizer = [{ id: 'req1', userId: 'u7', municipalityId: 'm2', motivation: '' }];
    mockPendingOrgs = [{ id: 'org1', name: 'Peña El Trago', type: 'peña', municipalityId: 'm1' }];
  });

  afterEach(() => {
    mockPendingOrganizer = [];
    mockPendingOrgs = [];
  });

  it('lists an organizer request and an org to approve, with their village names', async () => {
    const { findByTestId, getByText } = render(<InboxScreen />);

    expect(await findByTestId('approve-organizer-req1')).toBeTruthy();
    expect(await findByTestId('approve-org-org1')).toBeTruthy();
    await waitFor(() => expect(getByText('Pedraza')).toBeTruthy());
    expect(getByText('Anaya')).toBeTruthy();
  });
});

describe('Buzón — a group from another pueblo', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockApprover = { loading: false, isSuperAdmin: false, adminVillageIds: ['m1'], adminOrgIds: [], canApprove: true };
    mockGetReportsByMunicipality.mockResolvedValue([]);
    mockActivity = [];
    mockCosaRows = [];
    mockPendingPresence = [
      { orgId: 'o9', municipalityId: 'm1', homeMunicipalityId: 'm2', orgName: 'Banda Comarcal', requestedBy: 'u7', createdAt: new Date() },
    ];
  });

  afterEach(() => {
    mockPendingPresence = [];
  });

  it("asks the pueblo's Equipo, names both pueblos, and accepts it", async () => {
    const { findByTestId, getByText, queryByTestId } = render(<InboxScreen />);

    expect(await findByTestId('inbox-presence-o9-m1')).toBeTruthy();
    await waitFor(() => expect(getByText('Banda Comarcal, de Pedraza, quiere aparecer en Anaya')).toBeTruthy());
    fireEvent.press(await findByTestId('approve-presence-o9-m1'));
    await waitFor(() => expect(jest.mocked(respondToOrgPresenceRequest)).toHaveBeenCalledWith('o9', 'm1', 'approved'));
    await waitFor(() => expect(queryByTestId('inbox-presence-o9-m1')).toBeNull());
  });

  it('turns it away', async () => {
    const { findByTestId } = render(<InboxScreen />);
    fireEvent.press(await findByTestId('reject-presence-o9-m1'));
    await waitFor(() => expect(jest.mocked(respondToOrgPresenceRequest)).toHaveBeenCalledWith('o9', 'm1', 'rejected'));
  });

  it('lists the request I sent while it waits', async () => {
    mockPendingPresence = [];
    mockActivity = [
      { kind: 'pending-sent', id: 'o9_m1', requestType: 'orgPresence', label: 'Banda Comarcal', municipalityId: 'm1', createdAt: new Date() },
    ];
    const { findByText } = render(<InboxScreen />);
    expect(await findByText('Quieres que Banda Comarcal aparezca en Anaya')).toBeTruthy();
  });
});
