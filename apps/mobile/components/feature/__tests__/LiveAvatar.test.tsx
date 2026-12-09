import { render } from '@testing-library/react-native';
import { LiveAvatar } from '../LiveAvatar';
import { latestWatcher, resetWatchers, setWatched, watchersOf } from '../../../test/watchers';

jest.mock('@cultuvilla/shared/services/ownerSummaryService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/ownerSummaryService')>(
      '@cultuvilla/shared/services/ownerSummaryService',
      () => ({
        watchOwnerSummary: jest
          .requireActual<typeof import('../../../test/watchers')>('../../../test/watchers')
          .mockWatcher('owner'),
      }),
    ),
);
jest.mock('../../../lib/i18n', () => ({
  useT: () => ({ locale: 'es', t: (key: string) => key }),
}));
// LiveAvatar renders through useOwnerSummary, which passes the signed-in viewer
// to the service so the owner's own private persona photo still resolves.
jest.mock('../../../lib/auth/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'viewer-9' } }),
}));

beforeEach(() => {
  resetWatchers();
});

describe('<LiveAvatar>', () => {
  it("renders the owner's resolved image", () => {
    setWatched('owner', { name: 'Alice', imageUri: 'https://img/alice.jpg' });

    const { getByTestId } = render(<LiveAvatar ownerId="alice" ownerType="user" />);

    expect(latestWatcher('owner').args).toEqual(['user', 'alice', 'viewer-9']);
    expect(getByTestId('avatar-image').props.source).toEqual([{ uri: 'https://img/alice.jpg' }]);
  });

  it('watches the owner type it is given', () => {
    render(<LiveAvatar ownerId="pena1" ownerType="organization" />);
    expect(latestWatcher('owner').args).toEqual(['organization', 'pena1', 'viewer-9']);
  });

  it('falls back to initials when the owner has no image', () => {
    setWatched('owner', { name: 'Alice', imageUri: null });

    const { getByText } = render(<LiveAvatar ownerId="alice" ownerType="user" initials="A" />);

    expect(getByText('A')).toBeTruthy();
  });

  it('watches nothing when ownerId is missing', () => {
    render(<LiveAvatar ownerId={null} ownerType="user" initials="?" />);
    expect(watchersOf('owner')).toHaveLength(0);
  });
});
