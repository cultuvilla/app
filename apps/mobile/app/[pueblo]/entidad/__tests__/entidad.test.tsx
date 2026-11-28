import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import {
  addOrgMember,
  getOrgMembers,
  isOrgMember,
  removeOrgMember,
} from '@cultuvilla/shared/services/orgMemberService';
import {
  cancelOrgJoinRequest,
  hasPendingOrgJoinRequest,
  requestToJoinOrganization,
} from '@cultuvilla/shared/services/orgJoinRequestService';
import OrgDetailScreen from '../[entidad]/index';
import { emitWatched, resetWatchers, setWatched, watchersOf } from '../../../../test/watchers';

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ pueblo: 'villa', entidad: 'pena-la-union_o1' }),
  useFocusEffect: (cb: () => void) => {
    const React = require('react');
    React.useEffect(() => cb(), [cb]);
  },
  router: { back: jest.fn(), push: jest.fn(), canGoBack: () => true, replace: jest.fn() },
}));
jest.mock('../../../../lib/i18n', () => ({ useT: () => ({ locale: 'es', t: (k: string) => k }) }));
jest.mock('../../../../lib/auth/useAuth', () => {
  const value = { user: { uid: 'u2' } };
  return { useAuth: () => value };
});
jest.mock('../../../../lib/auth/RegisterGateContext', () => ({ useRegisterGate: () => ({ requireAuth: jest.fn() }) }));
jest.mock('../../../../lib/auth/useOrgCapabilities', () => ({ useOrgCapabilities: () => ({ canManage: false }) }));
jest.mock('../../../../lib/deeplink/useShareDeepLink', () => ({ useShareDeepLink: () => jest.fn() }));
jest.mock('@cultuvilla/shared/services/organizationService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/organizationService')>(
      '@cultuvilla/shared/services/organizationService',
      () => ({
        watchOrganization: jest.requireActual<typeof import('../../../../test/watchers')>('../../../../test/watchers').mockWatcher('org'),
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/orgMemberService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/orgMemberService')>(
      '@cultuvilla/shared/services/orgMemberService',
      () => ({
        isOrgMember: jest.fn().mockResolvedValue(false),
        addOrgMember: jest.fn().mockResolvedValue(undefined),
        removeOrgMember: jest.fn().mockResolvedValue(undefined),
        getOrgMembers: jest.fn().mockResolvedValue([]),
        getUserOrgIds: jest.fn().mockResolvedValue([]),
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/orgJoinRequestService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/orgJoinRequestService')>(
      '@cultuvilla/shared/services/orgJoinRequestService',
      () => ({
        hasPendingOrgJoinRequest: jest.fn().mockResolvedValue(false),
        requestToJoinOrganization: jest.fn().mockResolvedValue(undefined),
        cancelOrgJoinRequest: jest.fn().mockResolvedValue(undefined),
      }),
    ),
);
jest.mock('../../../../components/feature/OrgJoinRequests', () => ({ OrgJoinRequests: () => null }));
jest.mock('../../../../components/feature/OrgMembersList', () => ({ OrgMembersList: () => null }));
jest.mock('../../../../components/feature/groups/SocioConsentCard', () => ({
  SocioConsentCard: () => {
    const { Text: RNText } = jest.requireActual<typeof import('react-native')>('react-native');
    return <RNText testID="stub-socio-consent">consent</RNText>;
  },
}));
jest.mock('@cultuvilla/shared/services/deepLinkService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/deepLinkService')>(
      '@cultuvilla/shared/services/deepLinkService',
      () => ({
        getOrgViewLink: () => ({
          url: 'https://x/villa/entidad/pena-la-union_o1',
          path: '/villa/entidad/pena-la-union_o1',
          kind: 'content',
          resource: 'organization',
        }),
      }),
    ),
);
jest.mock('../../../../components/feature/EntityComments', () => ({ EntityComments: () => null }));
const mockOrgEventsSection = jest.fn((_props: { orgId: string; includePrivate: boolean }) => null);
jest.mock('../../../../components/feature/OrgEventsSection', () => ({
  OrgEventsSection: (props: { orgId: string; includePrivate: boolean }) => mockOrgEventsSection(props),
}));
jest.mock('@cultuvilla/shared/services/commentsService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/commentsService')>(
      '@cultuvilla/shared/services/commentsService',
      () => ({ recordEntityView: jest.fn().mockResolvedValue(undefined) }),
    ),
);

const OPEN_ORG = {
  id: 'o1',
  name: 'Peña La Unión',
  type: 'peña',
  images: [],
  description: 'd',
  municipalityId: 'm1',
  municipalityIds: ['m1'],
  villageSlug: 'villa',
};

beforeEach(() => {
  jest.clearAllMocks();
  (isOrgMember as jest.Mock).mockResolvedValue(false);
  resetWatchers();
  setWatched('org', OPEN_ORG);
});

describe('OrgDetailScreen', () => {
  it('offers to ask to join, never to join on the spot', async () => {
    const { getByText, getByTestId } = render(<OrgDetailScreen />);
    await waitFor(() => expect(getByText('Peña La Unión')).toBeTruthy());
    expect(getByTestId('join-org-fab')).toBeTruthy();
    expect(getByText('organization.requestToJoin')).toBeTruthy();
  });

  it('shows an update the moment the listener delivers it, without refetching membership', async () => {
    const { getByText, findByText } = render(<OrgDetailScreen />);
    await waitFor(() => getByText('Peña La Unión'));
    expect(isOrgMember).toHaveBeenCalledTimes(1);
    emitWatched('org', { ...OPEN_ORG, name: 'Peña El Roble' });
    expect(await findByText('Peña El Roble')).toBeTruthy();
    expect(watchersOf('org')).toHaveLength(1);
    expect(isOrgMember).toHaveBeenCalledTimes(1);
    expect(getOrgMembers).toHaveBeenCalledTimes(1);
  });

  it("lists the org's events, public only for a non-member", async () => {
    const { getByText } = render(<OrgDetailScreen />);
    await waitFor(() => getByText('Peña La Unión'));
    expect(mockOrgEventsSection).toHaveBeenLastCalledWith({ orgId: 'o1', includePrivate: false });
  });

  it('shows the not-found state once the org is gone', async () => {
    const { getByText, findByText } = render(<OrgDetailScreen />);
    await waitFor(() => getByText('Peña La Unión'));
    emitWatched('org', null);
    expect(await findByText('common.notFound')).toBeTruthy();
  });
});

describe('OrgDetailScreen — join policy', () => {
  const approvalOrg = {
    id: 'o1',
    name: 'Peña La Unión',
    type: 'peña',
    images: [],
    description: 'd',
    municipalityId: 'm1',
    municipalityIds: ['m1'],
    villageSlug: 'villa',
    joinPolicy: 'approval',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (hasPendingOrgJoinRequest as jest.Mock).mockResolvedValue(false);
  });

  it('asks to join the org instead of joining it', async () => {
    setWatched('org', approvalOrg);
    const { getByText, getByTestId } = render(<OrgDetailScreen />);
    await waitFor(() => getByText('organization.requestToJoin'));

    fireEvent.press(getByTestId('join-org-fab'));

    await waitFor(() => expect(requestToJoinOrganization).toHaveBeenCalledWith('o1', 'm1', 'u2'));
  });

  it("shows a member of an approval org its private events too", async () => {
    setWatched('org', approvalOrg);
    (isOrgMember as jest.Mock).mockResolvedValue(true);
    try {
      render(<OrgDetailScreen />);
      await waitFor(() =>
        expect(mockOrgEventsSection).toHaveBeenLastCalledWith({ orgId: 'o1', includePrivate: true }),
      );
    } finally {
      (isOrgMember as jest.Mock).mockResolvedValue(false);
    }
  });

  it('shows a request already sent as pending', async () => {
    setWatched('org', approvalOrg);
    (hasPendingOrgJoinRequest as jest.Mock).mockResolvedValue(true);
    const { getByText } = render(<OrgDetailScreen />);
    await waitFor(() => expect(getByText('organization.requestPending')).toBeTruthy());
  });

  it('joins an open org on the spot', async () => {
    setWatched('org', { ...approvalOrg, joinPolicy: 'open' });
    const { getByText, getByTestId } = render(<OrgDetailScreen />);
    await waitFor(() => getByText('organization.joinPeña'));

    fireEvent.press(getByTestId('join-org-fab'));

    await waitFor(() => expect(addOrgMember).toHaveBeenCalledWith('o1', 'u2'));
    expect(requestToJoinOrganization).not.toHaveBeenCalled();
    expect(cancelOrgJoinRequest).not.toHaveBeenCalled();
  });

  it('lets someone whose request predates the opening join, withdrawing it', async () => {
    setWatched('org', { ...approvalOrg, joinPolicy: 'open' });
    (hasPendingOrgJoinRequest as jest.Mock).mockResolvedValue(true);
    const { getByText, getByTestId, queryByText } = render(<OrgDetailScreen />);
    await waitFor(() => expect(hasPendingOrgJoinRequest).toHaveBeenCalled());
    await waitFor(() => getByText('organization.joinPeña'));
    expect(queryByText('organization.requestPending')).toBeNull();

    fireEvent.press(getByTestId('join-org-fab'));

    await waitFor(() => expect(cancelOrgJoinRequest).toHaveBeenCalledWith('o1', 'u2'));
    expect(addOrgMember).toHaveBeenCalledWith('o1', 'u2');
  });
});

describe('OrgDetailScreen — junta contact consent', () => {
  afterEach(() => {
    (isOrgMember as jest.Mock).mockResolvedValue(false);
  });

  it('is not asked of a non-member', async () => {
    const { getByText, queryByTestId } = render(<OrgDetailScreen />);
    await waitFor(() => getByText('Peña La Unión'));
    expect(queryByTestId('stub-socio-consent')).toBeNull();
  });

  it('is asked of a member of a peña once they have joined', async () => {
    (isOrgMember as jest.Mock).mockResolvedValue(true);
    const { findByTestId } = render(<OrgDetailScreen />);
    expect(await findByTestId('stub-socio-consent')).toBeTruthy();
  });

  it('is never asked by an ayuntamiento, which keeps no socio roster', async () => {
    (isOrgMember as jest.Mock).mockResolvedValue(true);
    setWatched('org', { ...OPEN_ORG, name: 'Ayuntamiento', type: 'ayuntamiento' });
    const { findByTestId, queryByTestId } = render(<OrgDetailScreen />);
    await findByTestId('org-leave-action');
    expect(queryByTestId('stub-socio-consent')).toBeNull();
  });
});

describe('OrgDetailScreen — leaving', () => {
  const pressConfirm = () => {
    const buttons = (Alert.alert as jest.Mock).mock.calls.at(-1)?.[2] as { text: string; onPress?: () => void }[];
    buttons.find((b) => b.text === 'organization.leave.confirm')?.onPress?.();
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    setWatched('org', OPEN_ORG);
  });

  afterEach(() => {
    (isOrgMember as jest.Mock).mockResolvedValue(false);
    (getOrgMembers as jest.Mock).mockResolvedValue([]);
  });

  it('offers no leave action to a non-member', async () => {
    const { getByText, queryByTestId } = render(<OrgDetailScreen />);
    await waitFor(() => getByText('Peña La Unión'));
    expect(queryByTestId('org-leave-action')).toBeNull();
  });

  it('lets a member leave the group after confirming', async () => {
    (isOrgMember as jest.Mock).mockResolvedValue(true);
    (getOrgMembers as jest.Mock).mockResolvedValue([
      { id: 'u1', userId: 'u1', role: 'admin', joinedAt: new Date() },
      { id: 'u2', userId: 'u2', role: 'member', joinedAt: new Date() },
    ]);
    const { findByTestId } = render(<OrgDetailScreen />);
    fireEvent.press(await findByTestId('org-leave-action'));

    expect(removeOrgMember).not.toHaveBeenCalled();
    pressConfirm();
    await waitFor(() => expect(removeOrgMember).toHaveBeenCalledWith('o1', 'u2'));
  });

  it('warns a member that coming back takes a new request', async () => {
    (isOrgMember as jest.Mock).mockResolvedValue(true);
    const { findByTestId } = render(<OrgDetailScreen />);
    fireEvent.press(await findByTestId('org-leave-action'));

    expect(Alert.alert).toHaveBeenCalledWith(
      'organization.leave.title',
      'organization.leave.bodyApproval',
      expect.any(Array),
    );
  });

  it('tells the member when leaving fails', async () => {
    (isOrgMember as jest.Mock).mockResolvedValue(true);
    (removeOrgMember as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    const { findByTestId } = render(<OrgDetailScreen />);
    fireEvent.press(await findByTestId('org-leave-action'));
    pressConfirm();

    await waitFor(() => expect(Alert.alert).toHaveBeenLastCalledWith('organization.leave.error'));
  });

  it('holds back the only admin while others remain', async () => {
    (isOrgMember as jest.Mock).mockResolvedValue(true);
    (getOrgMembers as jest.Mock).mockResolvedValue([
      { id: 'u2', userId: 'u2', role: 'admin', joinedAt: new Date() },
      { id: 'u3', userId: 'u3', role: 'member', joinedAt: new Date() },
    ]);
    const { findByTestId } = render(<OrgDetailScreen />);
    fireEvent.press(await findByTestId('org-leave-action'));

    expect(Alert.alert).toHaveBeenCalledWith('organization.leave.title', 'organization.leave.soleAdminBody');
    expect(removeOrgMember).not.toHaveBeenCalled();
  });
});
