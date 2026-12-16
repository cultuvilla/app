import { act, render, fireEvent, waitFor } from '@testing-library/react-native';
import { Alert, ScrollView } from 'react-native';
import { OrganizationsManager } from '../OrganizationsManager';
import {
  requestOrganization, approveOrganization, watchOrganizationsByMunicipality,
} from '@cultuvilla/shared/services/organizationService';
import { uploadOrganizationImage } from '@cultuvilla/shared/services/imageService';
import { pickImageAsBlob } from '../../../../lib/images';
import { useEntityCapabilities } from '../../../../lib/auth/useEntityCapabilities';
import { observability } from '@cultuvilla/shared';

jest.mock('@cultuvilla/shared', () => ({
  ...jest.requireActual('@cultuvilla/shared'),
  observability: { trackEvent: jest.fn(), captureError: jest.fn() },
}));
jest.mock('@cultuvilla/shared/services/organizationService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/organizationService')>(
      '@cultuvilla/shared/services/organizationService',
      () => ({
        requestOrganization: async () => 'new-org',
        newOrganizationId: () => 'new-org',
        approveOrganization: async () => undefined,
        watchOrganizationsByMunicipality: () => () => undefined,
      }),
    ),
);
jest.mock('@cultuvilla/shared/services/imageService', () =>
  jest
    .requireActual<typeof import('../../../../test/fakeModule')>('../../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/imageService')>(
      '@cultuvilla/shared/services/imageService',
      () => ({ uploadOrganizationImage: async () => 'https://example.com/org.jpg' }),
    ),
);
jest.mock('../../../../lib/images', () => ({ pickImageAsBlob: jest.fn() }));
jest.mock('../../../../lib/i18n', () => ({ useT: () => ({ locale: 'es', t: (k: string) => k }) }));
jest.mock('../../../../lib/auth/useEntityCapabilities', () => ({ useEntityCapabilities: jest.fn() }));

const mockCaps = useEntityCapabilities as jest.Mock;
const mockPick = pickImageAsBlob as jest.Mock;

const stubImage = { blob: {} as Blob, filename: 'org.jpg', contentType: 'image/jpeg', previewUri: 'file://org.jpg' };

beforeEach(() => {
  jest.clearAllMocks();
  mockPick.mockResolvedValue(stubImage);
  mockCaps.mockReturnValue({ canManage: false, canApprove: false, uid: 'alice', loading: false });
});

describe('<OrganizationsManager>', () => {
  it('a villager submitting requests a pending organization (no auto-approve)', async () => {
    const { getByTestId, getByText } = render(<OrganizationsManager villageId="m1" />);
    getByText('organization.submitRequest');
    fireEvent.changeText(getByTestId('org-name-input'), 'Peña El Pilar');
    fireEvent.press(getByTestId('org-submit'));
    await waitFor(() =>
      expect(requestOrganization).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Peña El Pilar', type: 'peña', municipalityId: 'm1', requestedBy: 'alice', status: 'pending', images: [],
        }),
      ),
    );
    expect(approveOrganization).not.toHaveBeenCalled();
    expect(observability.trackEvent).toHaveBeenCalledWith('org.create.success', { municipalityId: 'm1' });
  });

  it('an organizer submitting requests then auto-approves', async () => {
    mockCaps.mockReturnValue({ canManage: true, canApprove: true, uid: 'boss', loading: false });
    const { getByTestId } = render(<OrganizationsManager villageId="m1" />);
    fireEvent.changeText(getByTestId('org-name-input'), 'Peña Nueva');
    fireEvent.press(getByTestId('org-submit'));
    await waitFor(() => expect(requestOrganization).toHaveBeenCalled());
    await waitFor(() => expect(approveOrganization).toHaveBeenCalledWith('new-org'));
  });

  it('uploads a picked image to the minted org id and includes it in the request payload', async () => {
    const { getByTestId, getByLabelText } = render(<OrganizationsManager villageId="m1" />);
    fireEvent.press(getByLabelText('organization.addImage'));
    await waitFor(() => expect(mockPick).toHaveBeenCalled());
    fireEvent.changeText(getByTestId('org-name-input'), 'Peña El Pilar');
    fireEvent.press(getByTestId('org-submit'));

    expect(uploadOrganizationImage).toHaveBeenCalledWith('new-org', stubImage);
    await waitFor(() =>
      expect(requestOrganization).toHaveBeenCalledWith(
        expect.objectContaining({ images: ['https://example.com/org.jpg'] }),
      ),
    );
  });

  // On iOS the multiline description's keyboard covered the submit button and
  // nothing dismissed it: return adds a line, and a tap outside an input
  // dismisses nothing unless a ScrollView takes it (E2E flow 70).
  it('lays the form out in a scroll view that lets a tap outside close the keyboard', () => {
    const { UNSAFE_getAllByType, getByTestId } = render(<OrganizationsManager villageId="m1" />);
    const scrolls = UNSAFE_getAllByType(ScrollView);
    expect(scrolls.some((s) => s.props.keyboardShouldPersistTaps === 'handled')).toBe(true);
    expect(getByTestId('org-submit')).toBeTruthy();
  });
});

describe('<OrganizationsManager> ayuntamiento', () => {
  type Orgs = Parameters<Parameters<typeof watchOrganizationsByMunicipality>[2]>[0];
  const villageHas = (orgs: { type: string; status: string; municipalityId: string }[]) =>
    (watchOrganizationsByMunicipality as jest.Mock).mockImplementation(
      (_id: string, _status: undefined, next: (o: Orgs) => void) => {
        next(orgs as Orgs);
        return () => undefined;
      },
    );

  it('is offered, and sent as a request, while the pueblo has none', async () => {
    villageHas([{ type: 'peña', status: 'approved', municipalityId: 'm1' }]);
    const { findByTestId, getByTestId } = render(<OrganizationsManager villageId="m1" />);
    fireEvent.press(await findByTestId('org-type-ayuntamiento'));
    fireEvent.changeText(getByTestId('org-name-input'), 'Ayuntamiento de Villarriba');
    fireEvent.press(getByTestId('org-submit'));
    await waitFor(() =>
      expect(requestOrganization).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'new-org', type: 'ayuntamiento', municipalityId: 'm1' }),
      ),
    );
  });

  it.each(['pending', 'approved'])('is not offered when the pueblo has one %s', async (status) => {
    villageHas([{ type: 'ayuntamiento', status, municipalityId: 'm1' }]);
    const { queryByTestId, findByTestId } = render(<OrganizationsManager villageId="m1" />);
    await findByTestId('org-type-peña');
    expect(queryByTestId('org-type-ayuntamiento')).toBeNull();
  });

  it('is not offered before the groups have loaded', () => {
    (watchOrganizationsByMunicipality as jest.Mock).mockImplementation(() => () => undefined);
    const { queryByTestId } = render(<OrganizationsManager villageId="m1" />);
    expect(queryByTestId('org-type-ayuntamiento')).toBeNull();
  });

  it('waits for approval even when an organizer sends it', async () => {
    mockCaps.mockReturnValue({ canManage: true, canApprove: true, uid: 'boss', loading: false });
    villageHas([]);
    const onCreated = jest.fn();
    const { findByTestId, getByTestId, getByText } = render(<OrganizationsManager villageId="m1" onCreated={onCreated} />);
    fireEvent.press(await findByTestId('org-type-ayuntamiento'));
    getByText('organization.submitRequest');
    fireEvent.changeText(getByTestId('org-name-input'), 'Ayuntamiento');
    fireEvent.press(getByTestId('org-submit'));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(approveOrganization).not.toHaveBeenCalled();
  });

  it('says the pueblo already has one when the server refuses it, and stays on the form', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    villageHas([]);
    (requestOrganization as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error('Ya existe un ayuntamiento'), { code: 'functions/already-exists' }),
    );
    const onCreated = jest.fn();
    const { findByTestId, getByTestId } = render(<OrganizationsManager villageId="m1" onCreated={onCreated} />);
    fireEvent.press(await findByTestId('org-type-ayuntamiento'));
    fireEvent.changeText(getByTestId('org-name-input'), 'Ayuntamiento');
    fireEvent.press(getByTestId('org-submit'));
    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(expect.any(String), 'organization.ayuntamientoTaken', expect.any(Array), expect.anything()),
    );
    expect(onCreated).not.toHaveBeenCalled();
    alert.mockRestore();
  });

  it('asks for another type when someone else requests it first', async () => {
    let emit: (o: Orgs) => void = () => undefined;
    (watchOrganizationsByMunicipality as jest.Mock).mockImplementation(
      (_id: string, _status: undefined, next: (o: Orgs) => void) => {
        emit = next;
        next([]);
        return () => undefined;
      },
    );
    const { findByTestId, getByTestId } = render(<OrganizationsManager villageId="m1" />);
    fireEvent.press(await findByTestId('org-type-ayuntamiento'));
    fireEvent.changeText(getByTestId('org-name-input'), 'Ayuntamiento');
    act(() => emit([{ type: 'ayuntamiento', status: 'pending', municipalityId: 'm1' }] as Orgs));
    fireEvent.press(getByTestId('org-submit'));
    expect(requestOrganization).not.toHaveBeenCalled();
    fireEvent.press(getByTestId('org-type-otros'));
    fireEvent.press(getByTestId('org-submit'));
    await waitFor(() => expect(requestOrganization).toHaveBeenCalledWith(expect.objectContaining({ type: 'otros' })));
  });
});

// A failed upload used to vanish: the spinner stopped and the photo was gone,
// with only an unhandled rejection that a release build shows nobody.
describe('<OrganizationsManager> photo upload', () => {
  it('says so when the upload fails, and adds no photo', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    (uploadOrganizationImage as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error('User does not have permission'), { code: 'storage/unauthorized' }),
    );
    const { getByTestId, queryByTestId } = render(<OrganizationsManager villageId="m1" />);
    fireEvent.press(getByTestId('org-images-add'));
    await waitFor(() => expect(alert).toHaveBeenCalledWith('No puedes hacer eso', expect.any(String), expect.any(Array), expect.anything()));
    expect(queryByTestId('org-images-remove-0')).toBeNull();
    alert.mockRestore();
  });
});
