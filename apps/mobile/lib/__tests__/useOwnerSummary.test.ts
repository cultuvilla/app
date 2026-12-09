import { renderHook } from '@testing-library/react-native';
import { useOwnerSummary } from '../useOwnerSummary';
import { DELETED_USER_UID } from '@cultuvilla/shared/models/user';
import { emitWatched, latestWatcher, resetWatchers, setWatched, watchersOf } from '../../test/watchers';

jest.mock('../i18n', () => ({
  useT: () => ({ locale: 'es', t: (key: string) => (key === 'settings.deletedUser' ? 'Usuario eliminado' : key) }),
}));

// The service takes the signed-in viewer so a caller's own private persona
// still resolves.
jest.mock('../auth/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'viewer-9' } }),
}));

jest.mock('@cultuvilla/shared/services/ownerSummaryService', () =>
  jest
    .requireActual<typeof import('../../test/fakeModule')>('../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/ownerSummaryService')>(
      '@cultuvilla/shared/services/ownerSummaryService',
      () => ({
        watchOwnerSummary: jest
          .requireActual<typeof import('../../test/watchers')>('../../test/watchers')
          .mockWatcher('owner'),
      }),
    ),
);

describe('useOwnerSummary', () => {
  beforeEach(() => {
    resetWatchers();
  });

  it('short-circuits the deleted-user sentinel to the localized label with no avatar', () => {
    const { result } = renderHook(() => useOwnerSummary(DELETED_USER_UID, 'user'));

    expect(result.current).toEqual({ name: 'Usuario eliminado', imageUri: null, loading: false });
    // Never subscribes to the (nonexistent) deleted-user profile.
    expect(watchersOf('owner')).toHaveLength(0);
  });

  it('watches the owner with the signed-in viewer', () => {
    renderHook(() => useOwnerSummary('user-1', 'user'));

    expect(latestWatcher('owner').args).toEqual(['user', 'user-1', 'viewer-9']);
  });

  it('is loading until the service answers, then shows its name and image', () => {
    const { result } = renderHook(() => useOwnerSummary('user-1', 'user'));
    expect(result.current).toEqual({ name: null, imageUri: null, loading: true });

    emitWatched('owner', { name: 'Ana García', imageUri: 'https://img/ana.jpg' });

    expect(result.current).toEqual({ name: 'Ana García', imageUri: 'https://img/ana.jpg', loading: false });
  });

  it('shows nothing, not loading, when the read fails', () => {
    setWatched('owner', new Error('boom'));

    const { result } = renderHook(() => useOwnerSummary('p1', 'person'));

    expect(result.current).toEqual({ name: null, imageUri: null, loading: false });
  });

  it('watches nothing without an owner id', () => {
    const { result } = renderHook(() => useOwnerSummary(null, 'user'));

    expect(watchersOf('owner')).toHaveLength(0);
    expect(result.current.loading).toBe(false);
  });
});
