import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import {
  buildOrgJoinRequestData,
  type OrgJoinRequestData,
} from '@cultuvilla/shared/models/organization/OrgJoinRequestDataModel';
import { OrgJoinRequests } from '../OrgJoinRequests';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockWatchPending = jest.fn();
const mockUnwatch = jest.fn();
const mockRespond = jest.fn();
jest.mock('@cultuvilla/shared/services/orgJoinRequestService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/orgJoinRequestService')>(
      '@cultuvilla/shared/services/orgJoinRequestService',
      () => ({
        watchPendingOrgJoinRequests: (...a: unknown[]) => mockWatchPending(...a),
        respondToOrgJoinRequest: (...a: unknown[]) => mockRespond(...a),
      }),
    ),
);

const mockGetPerson = jest.fn();
jest.mock('@cultuvilla/shared/services/personService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/personService')>(
      '@cultuvilla/shared/services/personService',
      () => ({
        getPersonByUserId: (...a: unknown[]) => mockGetPerson(...a),
      }),
    ),
);

const mockShowAlert = jest.fn();
jest.mock('../../../lib/dialogs', () => ({
  showAlert: (...a: unknown[]) => mockShowAlert(...a),
}));

jest.mock('../../../lib/i18n', () => ({
  useT: () => ({
    t: (key: string) =>
      ({
        'organization.joinRequests.title': 'Solicitudes para unirse',
        'organization.joinRequests.wantsToJoin': 'quiere unirse',
        'organization.joinRequests.approve': 'Aceptar',
        'organization.joinRequests.reject': 'Rechazar',
      })[key] ?? key,
  }),
}));

const ORG = 'org-1';
const request = (userId: string) => buildOrgJoinRequestData({ userId, orgId: ORG, municipalityId: 'm1' });

// The listener's latest callbacks, so a test can push a new snapshot or an error.
let emit: (requests: OrgJoinRequestData[]) => void = () => undefined;
let fail: (error: Error) => void = () => undefined;
const pendingIs = (requests: OrgJoinRequestData[]) => {
  mockWatchPending.mockImplementation(
    (_orgId: string, onNext: typeof emit, onError: typeof fail) => {
      emit = onNext;
      fail = onError;
      onNext(requests);
      return mockUnwatch;
    },
  );
};
/** What the listener delivers once the callable has written its change. */
const thenPending = (requests: OrgJoinRequestData[]) => () => {
  act(() => emit(requests));
  return Promise.resolve(undefined);
};

beforeEach(() => {
  jest.clearAllMocks();
  mockGetPerson.mockResolvedValue(null);
});

// The org-side half of the `approval` join policy (docs/decisions/org-join-policy.md):
// an admin sees who is waiting and admits or turns them away through the
// audited callable — never by writing the member doc.
describe('OrgJoinRequests', () => {
  it('renders nothing when nobody is waiting', async () => {
    pendingIs([]);
    render(<OrgJoinRequests orgId={ORG} />);
    await waitFor(() => expect(mockWatchPending).toHaveBeenCalledWith(ORG, expect.any(Function), expect.any(Function)));
    expect(screen.queryByText('Solicitudes para unirse')).toBeNull();
  });

  // ios-e2e flow 70: the one-shot read answered before the request it was
  // looking for, and the section stayed blank. The listener shows it when it lands.
  it('shows a request that arrives after the section first rendered empty', async () => {
    pendingIs([]);
    render(<OrgJoinRequests orgId={ORG} />);
    expect(screen.queryByText('Solicitudes para unirse')).toBeNull();

    act(() => emit([request('u-ana')]));

    expect(await screen.findByTestId(`approve-join-${ORG}-u-ana`)).toBeTruthy();
  });

  it('renders nothing when the listener fails, and stops listening on unmount', async () => {
    pendingIs([request('u-ana')]);
    const view = render(<OrgJoinRequests orgId={ORG} />);
    expect(await screen.findByTestId(`approve-join-${ORG}-u-ana`)).toBeTruthy();

    act(() => fail(new Error('permission-denied')));

    expect(screen.queryByTestId(`approve-join-${ORG}-u-ana`)).toBeNull();
    view.unmount();
    expect(mockUnwatch).toHaveBeenCalled();
  });

  it('lists each requester by their persona name, falling back to the uid for a private one', async () => {
    pendingIs([request('u-ana'), request('u-hidden')]);
    mockGetPerson.mockImplementation((uid: string) =>
      Promise.resolve(uid === 'u-ana' ? { givenName: 'Ana', middleNames: [], firstSurname: 'Ruiz', secondSurname: null, photoURL: null } : null),
    );
    render(<OrgJoinRequests orgId={ORG} />);
    expect(await screen.findByText('Solicitudes para unirse')).toBeTruthy();
    expect(await screen.findByText('Ana Ruiz')).toBeTruthy();
    expect(screen.getByText('u-hidden')).toBeTruthy();
  });

  it('admits through the callable, then drops the row and tells the screen', async () => {
    pendingIs([request('u-ana')]);
    mockRespond.mockImplementation(thenPending([]));
    const onResolved = jest.fn();
    render(<OrgJoinRequests orgId={ORG} onResolved={onResolved} />);

    fireEvent.press(await screen.findByTestId(`approve-join-${ORG}-u-ana`));

    await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(1));
    expect(mockRespond).toHaveBeenCalledWith(ORG, 'u-ana', 'approved');
    expect(screen.queryByText('Solicitudes para unirse')).toBeNull();
  });

  it('turns a requester away with the rejected decision', async () => {
    pendingIs([request('u-ana')]);
    mockRespond.mockImplementation(thenPending([]));
    render(<OrgJoinRequests orgId={ORG} />);

    fireEvent.press(await screen.findByText('Rechazar'));

    await waitFor(() => expect(mockRespond).toHaveBeenCalledWith(ORG, 'u-ana', 'rejected'));
  });

  it('keeps the request listed and says why when the callable refuses', async () => {
    pendingIs([request('u-ana')]);
    mockRespond.mockRejectedValue(new Error('Ya no administras esta entidad.'));
    const onResolved = jest.fn();
    render(<OrgJoinRequests orgId={ORG} onResolved={onResolved} />);

    fireEvent.press(await screen.findByTestId(`approve-join-${ORG}-u-ana`));

    await waitFor(() => expect(mockShowAlert).toHaveBeenCalledWith('Ya no administras esta entidad.'));
    expect(onResolved).not.toHaveBeenCalled();
    expect(screen.getByTestId(`approve-join-${ORG}-u-ana`)).toBeTruthy();
  });

  it('as a banner, counts who is waiting and opens them in a sheet to decide', async () => {
    pendingIs([request('u-ana'), request('u-bea')]);
    mockRespond.mockImplementation(thenPending([request('u-bea')]));
    render(<OrgJoinRequests orgId={ORG} banner />);
    expect(await screen.findByTestId('org-join-banner')).toBeTruthy();
    expect(screen.queryByTestId(`approve-join-${ORG}-u-ana`)).toBeNull();
    fireEvent.press(screen.getByTestId('org-join-review'));
    expect(screen.getByTestId('org-join-sheet')).toBeTruthy();
    fireEvent.press(screen.getByTestId(`approve-join-${ORG}-u-ana`));
    await waitFor(() => expect(mockRespond).toHaveBeenCalledWith(ORG, 'u-ana', 'approved'));
    await waitFor(() => expect(screen.queryByTestId(`approve-join-${ORG}-u-ana`)).toBeNull());
    expect(screen.getByTestId(`approve-join-${ORG}-u-bea`)).toBeTruthy();
  });
});
