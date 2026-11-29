import { act, renderHook, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { signOut as fbSignOut } from '@cultuvilla/shared/firebase/sdk/auth';
import * as AppleAuthentication from 'expo-apple-authentication';
import { AuthProvider, SIGN_OUT_CLEANUP_TIMEOUT_MS } from '../AuthContext';
import { useAuth } from '../useAuth';
import { observability } from '@cultuvilla/shared';
import { fetchUserIdHash } from '../../observability/errorBridge';
import { signInWithCredential, signInWithCustomToken } from '@cultuvilla/shared/firebase/sdk/auth';
import { verifyAuthOtpCode } from '@cultuvilla/shared/services/authEmailService';
import { clearPendingToken } from '../otpTokenCache';
import { unregisterPushForSignOut } from '../../push/pushSession';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { discardLegacySession, restoreLegacySession } from '../legacySession';
import { markSessionOpen } from '../sessionMarker';

const FAKE_UID = 'user-raw-uid-123';
const FAKE_HASH = 'a'.repeat(64);

interface MockAuthUser {
  uid: string;
  email: string | null;
  delete?: jest.Mock;
  getIdToken?: jest.Mock;
}

let mockAuthUser: MockAuthUser | null = { uid: FAKE_UID, email: 'a@b.com' };
// The provider's auth listener, so a test can deliver a later sign-in or sign-out.
let mockAuthListener: ((u: unknown) => void) | null = null;

jest.mock('@cultuvilla/shared/firebase', () => ({
  getAuth: () => ({
    // `getAuth().currentUser` — the live source of truth the raw-uid guard
    // re-checks against before applying the hashed user context.
    get currentUser() {
      return mockAuthUser;
    },
    onAuthStateChanged: (cb: (u: unknown) => void) => {
      cb(mockAuthUser);
      return () => {};
    },
  }),
}));

jest.mock('@cultuvilla/shared/firebase/sdk/auth', () => ({
  onAuthStateChanged: (_auth: unknown, cb: (u: unknown) => void) => {
    mockAuthListener = cb;
    cb(mockAuthUser);
    return () => {};
  },
  isSignInWithEmailLink: jest.fn().mockReturnValue(false),
  signInWithEmailLink: jest.fn(),
  GoogleAuthProvider: class {
    static credential() {
      return {};
    }
  },
  OAuthProvider: class {
    credential() {
      return {};
    }
  },
  signInWithCredential: jest.fn(),
  signInWithCustomToken: jest.fn(),
  signInWithPopup: jest.fn(),
  signOut: jest.fn(),
}));

import { getUserProfile, setActiveMunicipality } from '@cultuvilla/shared/services/userService';
import { clearLocalCacheAndRestart } from '../clearLocalCache';

jest.mock('../clearLocalCache', () => ({ clearLocalCacheAndRestart: jest.fn(async () => undefined) }));

jest.mock('@cultuvilla/shared/services/userService', () => {
  const { fakeService } = jest.requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule');
  return fakeService<typeof import('@cultuvilla/shared/services/userService')>(
    '@cultuvilla/shared/services/userService',
    () => ({
      getUserProfile: jest.fn().mockResolvedValue({ activeMunicipalityId: 'm1' }),
    }),
  );
});

jest.mock('@cultuvilla/shared/services/villageMemberService', () => {
  const { fakeService } = jest.requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule');
  return fakeService<typeof import('@cultuvilla/shared/services/villageMemberService')>(
    '@cultuvilla/shared/services/villageMemberService',
    () => ({
      getUserMemberships: jest.fn().mockResolvedValue([]),
    }),
  );
});

jest.mock('@cultuvilla/shared/services/authEmailService', () => {
  const { fakeService } = jest.requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule');
  return fakeService<typeof import('@cultuvilla/shared/services/authEmailService')>(
    '@cultuvilla/shared/services/authEmailService',
  );
});

jest.mock('@cultuvilla/shared/services/listenerManager', () => {
  const { fakeService } = jest.requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule');
  return fakeService<typeof import('@cultuvilla/shared/services/listenerManager')>(
    '@cultuvilla/shared/services/listenerManager',
  );
});

jest.mock('../../observability/errorBridge', () => ({
  fetchUserIdHash: jest.fn(),
}));

jest.mock('../legacySession', () => ({
  restoreLegacySession: jest.fn().mockResolvedValue(undefined),
  discardLegacySession: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../push/pushSession', () => ({
  unregisterPushForSignOut: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@cultuvilla/shared', () => ({
  observability: {
    setUserContext: jest.fn(),
    captureError: jest.fn(),
  },
}));

describe('AuthProvider', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthUser = { uid: FAKE_UID, email: 'a@b.com', delete: jest.fn().mockResolvedValue(undefined) };
    (getUserProfile as jest.Mock).mockResolvedValue({ activeMunicipalityId: 'm1' });
  });

  it('exposes a null user before sign-in', async () => {
    mockAuthUser = null;
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    expect(result.current.user).toBeNull();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.profileChecked).toBe(true);
  });

  it('holds the signed-out state until a pre-native session has had its chance', async () => {
    mockAuthUser = null;
    let finishRestore: () => void = () => undefined;
    (restoreLegacySession as jest.Mock).mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishRestore = resolve;
      }),
    );
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });

    expect(result.current.loading).toBe(true);
    expect(result.current.profileChecked).toBe(false);

    await act(async () => finishRestore());

    expect(result.current.loading).toBe(false);
    expect(result.current.profileChecked).toBe(true);
  });

  it('shows the app signed out when restoring a pre-native session fails', async () => {
    mockAuthUser = null;
    const failure = new Error('offline');
    (restoreLegacySession as jest.Mock).mockRejectedValueOnce(failure);
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(observability.captureError).toHaveBeenCalledWith(failure, {
      operation: 'auth:restoreLegacySession',
    });
  });

  it('drops a pre-native session, without using it, when the native SDK has a user', async () => {
    renderHook(() => useAuth(), { wrapper: AuthProvider });

    await waitFor(() => expect(discardLegacySession).toHaveBeenCalled());
    expect(restoreLegacySession).not.toHaveBeenCalled();
  });

  it('never forwards the raw uid to observability.setUserContext — only the resolved hash', async () => {
    (fetchUserIdHash as jest.Mock).mockResolvedValue(FAKE_HASH);
    renderHook(() => useAuth(), { wrapper: AuthProvider });

    await waitFor(() => {
      expect(observability.setUserContext).toHaveBeenCalledWith(
        expect.objectContaining({ uid: FAKE_HASH }),
      );
    });

    for (const call of (observability.setUserContext as jest.Mock).mock.calls) {
      const arg = call[0];
      if (arg !== null) {
        expect(arg.uid).not.toBe(FAKE_UID);
      }
    }
  });

  it('does not apply the resolved hash if the account changed mid-fetch', async () => {
    (fetchUserIdHash as jest.Mock).mockImplementation(async () => {
      // Simulate a sign-out/account-switch racing the hash fetch.
      mockAuthUser = { uid: 'a-different-uid', email: null };
      return FAKE_HASH;
    });
    renderHook(() => useAuth(), { wrapper: AuthProvider });

    await waitFor(() => {
      expect(fetchUserIdHash).toHaveBeenCalled();
    });

    // Give the microtask queue a chance to flush the .then().
    await new Promise((r) => setTimeout(r, 0));

    for (const call of (observability.setUserContext as jest.Mock).mock.calls) {
      const arg = call[0];
      if (arg !== null) {
        expect(arg.uid).not.toBe(FAKE_UID);
      }
    }
  });
});

describe('abandonSignUp', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // An earlier test leaves fetchUserIdHash reassigning mockAuthUser mid-fetch.
    (fetchUserIdHash as jest.Mock).mockResolvedValue(FAKE_HASH);
    mockAuthUser = { uid: FAKE_UID, email: 'wrong@b.com', delete: jest.fn().mockResolvedValue(undefined) };
    (getUserProfile as jest.Mock).mockResolvedValue({ activeMunicipalityId: 'm1' });
  });

  it('deletes the account when no profile doc exists yet', async () => {
    // No profile == the Auth user was created by this very sign-in
    // (verifyAuthOtpCode), so nobody else owns that address.
    (getUserProfile as jest.Mock).mockResolvedValue(null);
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.profileChecked).toBe(true));

    const deleteFn = mockAuthUser!.delete!;
    await act(async () => {
      await result.current.abandonSignUp();
    });

    expect(deleteFn).toHaveBeenCalledTimes(1);
    expect(fbSignOut).not.toHaveBeenCalled();
  });

  it('only signs out when the account already has a profile', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.profile).not.toBeNull());

    const deleteFn = mockAuthUser!.delete!;
    await act(async () => {
      await result.current.abandonSignUp();
    });

    expect(deleteFn).not.toHaveBeenCalled();
    expect(fbSignOut).toHaveBeenCalledTimes(1);
  });

  it('falls back to a plain sign-out when the delete is refused', async () => {
    (getUserProfile as jest.Mock).mockResolvedValue(null);
    mockAuthUser!.delete = jest.fn().mockRejectedValue(new Error('auth/requires-recent-login'));
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.profileChecked).toBe(true));

    await act(async () => {
      await result.current.abandonSignUp();
    });

    expect(fbSignOut).toHaveBeenCalledTimes(1);
  });
});

// A profile read that FAILS is not a profile that is missing. Read as missing,
// it sent a signed-in user to "Completa tu perfil", whose abandon button then
// deleted their account as a fresh sign-up (seen under a loaded emulator,
// 2026-10-10).
describe('a failed profile read', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (fetchUserIdHash as jest.Mock).mockResolvedValue(FAKE_HASH);
    mockAuthUser = { uid: FAKE_UID, email: 'a@b.com', delete: jest.fn().mockResolvedValue(undefined) };
  });

  it('leaves the profile unchecked, so nothing routes to onboarding', async () => {
    (getUserProfile as jest.Mock).mockRejectedValue(new Error('unavailable'));
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(getUserProfile).toHaveBeenCalled());
    await act(async () => {});
    expect(result.current.profileChecked).toBe(false);
  });

  it('never deletes the account from abandonSignUp', async () => {
    (getUserProfile as jest.Mock).mockRejectedValue(new Error('unavailable'));
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(getUserProfile).toHaveBeenCalled());
    const deleteFn = mockAuthUser!.delete!;
    await act(async () => {
      await result.current.abandonSignUp();
    });
    expect(deleteFn).not.toHaveBeenCalled();
    expect(fbSignOut).toHaveBeenCalledTimes(1);
  });

  // An account switch while the first read is in flight: the old account's
  // late "no profile" must not land in the new account's state, where
  // abandonSignUp would take it for a fresh sign-up and delete the new account.
  it('ignores a read that answers after its account is no longer signed in', async () => {
    let answerFirst: (v: unknown) => void = () => {};
    (getUserProfile as jest.Mock).mockReturnValueOnce(new Promise((r) => { answerFirst = r; }));
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(getUserProfile).toHaveBeenCalledWith(FAKE_UID));

    const deleteB = jest.fn().mockResolvedValue(undefined);
    mockAuthUser = { uid: 'other-uid', email: 'b@b.com', delete: deleteB };
    await act(async () => {
      answerFirst(null);
    });

    expect(result.current.profileChecked).toBe(false);
    await act(async () => {
      await result.current.abandonSignUp();
    });
    expect(deleteB).not.toHaveBeenCalled();
  });

  it('tries again and loads the profile once the read succeeds', async () => {
    (getUserProfile as jest.Mock)
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValue({ activeMunicipalityId: 'm1' });
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.profile).not.toBeNull(), { timeout: 5000 });
    expect(result.current.profileChecked).toBe(true);
  });
});

// Device QA, offline: switching village hung. On the native SDK an offline
// write resolves only on the server's ack, though the cache holds it at once,
// so the switch must move the profile without waiting for it.
describe('switchActiveVillage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (fetchUserIdHash as jest.Mock).mockResolvedValue(FAKE_HASH);
    mockAuthUser = { uid: FAKE_UID, email: 'a@b.com', delete: jest.fn().mockResolvedValue(undefined) };
    (getUserProfile as jest.Mock).mockResolvedValue({ email: 'a@b.com', activeMunicipalityId: 'm1' });
  });

  it('moves the active village at once, while the write is still unacknowledged', async () => {
    (setActiveMunicipality as jest.Mock).mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.profile?.activeMunicipalityId).toBe('m1'));
    const reads = (getUserProfile as jest.Mock).mock.calls.length;

    act(() => result.current.switchActiveVillage('m2'));

    expect(result.current.profile?.activeMunicipalityId).toBe('m2');
    expect(setActiveMunicipality).toHaveBeenCalledWith(FAKE_UID, 'm2');
    expect(getUserProfile).toHaveBeenCalledTimes(reads);
  });

  it('reports a refused write and re-reads the profile', async () => {
    const refused = new Error('permission-denied');
    (setActiveMunicipality as jest.Mock).mockRejectedValue(refused);
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.profile?.activeMunicipalityId).toBe('m1'));

    await act(async () => result.current.switchActiveVillage('m2'));

    await waitFor(() => expect(result.current.profile?.activeMunicipalityId).toBe('m1'));
    expect(observability.captureError).toHaveBeenCalledWith(refused, { operation: 'auth:switchActiveVillage' });
  });
});

// A guest who signs in, or a sign-in after abandonSignUp (which does not reload
// the app the way signOut does), follows a sign-out in the same JS session. The
// sign-out marked the profile checked; the new account must not inherit that
// flag for even one render, or AuthGate reads "signed in, checked, no profile"
// as a fresh sign-up and routes a returning user to onboarding.
describe('a sign-in after a sign-out in the same session', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (fetchUserIdHash as jest.Mock).mockResolvedValue(FAKE_HASH);
    mockAuthUser = { uid: FAKE_UID, email: 'a@b.com', delete: jest.fn().mockResolvedValue(undefined) };
    (getUserProfile as jest.Mock).mockResolvedValue({ activeMunicipalityId: 'm1' });
  });

  it('never shows the new account a checked, empty profile before its read answers', async () => {
    const seen: { uid: string | null; checked: boolean; profile: unknown }[] = [];
    const { result } = renderHook(
      () => {
        const auth = useAuth();
        seen.push({ uid: auth.user?.uid ?? null, checked: auth.profileChecked, profile: auth.profile });
        return auth;
      },
      { wrapper: AuthProvider },
    );
    await waitFor(() => expect(result.current.profile).not.toBeNull());

    mockAuthUser = null;
    await act(async () => mockAuthListener?.(null));
    expect(result.current.user).toBeNull();
    expect(result.current.profileChecked).toBe(true);

    let answerB: (v: unknown) => void = () => {};
    (getUserProfile as jest.Mock).mockReturnValueOnce(new Promise((r) => { answerB = r; }));
    const userB = { uid: 'returning-uid', email: 'b@b.com', delete: jest.fn().mockResolvedValue(undefined) };
    seen.length = 0;
    mockAuthUser = userB;
    await act(async () => mockAuthListener?.(userB));

    expect(seen.filter((s) => s.uid === userB.uid && s.checked && s.profile === null)).toEqual([]);
    expect(result.current.profileChecked).toBe(false);

    await act(async () => answerB({ activeMunicipalityId: 'm1', personId: 'p1' }));
    expect(result.current.profileChecked).toBe(true);
    expect(result.current.profile).not.toBeNull();
  });
});

// The signup bug: `verifyAuthOtpCode` deletes the OTP inside the transaction
// that validates it, then creates the user and mints a token. So when the
// sign-in that follows dies on a flaky connection, the code is already spent
// and the account already exists — the user saw an error but was in fact
// registered, which is why signing in again worked.
describe('verifyOtpCode on a flaky connection', () => {
  const EMAIL = 'nueva@example.com';
  const networkError = () =>
    Object.assign(new Error('Firebase: Error (auth/network-request-failed).'), {
      code: 'auth/network-request-failed',
    });

  function renderAuth() {
    return renderHook(() => useAuth(), { wrapper: AuthProvider });
  }

  beforeEach(() => {
    jest.clearAllMocks();
    clearPendingToken();
    mockAuthUser = null;
    (verifyAuthOtpCode as jest.Mock).mockResolvedValue('custom-token-1');
  });

  it('does not spend a second code when sign-in fails on the network', async () => {
    (signInWithCustomToken as jest.Mock).mockRejectedValueOnce(networkError());
    const { result } = renderAuth();

    await expect(result.current.verifyOtpCode(EMAIL, '123456')).rejects.toThrow();
    expect(verifyAuthOtpCode).toHaveBeenCalledTimes(1);

    // The retry reuses the token already minted rather than demanding a fresh
    // code the user does not have.
    (signInWithCustomToken as jest.Mock).mockResolvedValueOnce(undefined);
    await result.current.verifyOtpCode(EMAIL, '123456');

    expect(verifyAuthOtpCode).toHaveBeenCalledTimes(1);
    expect(signInWithCustomToken).toHaveBeenCalledTimes(2);
    expect((signInWithCustomToken as jest.Mock).mock.calls[1][1]).toBe('custom-token-1');
  });

  it('discards a token the server rejected, so the retry asks for a new code', async () => {
    (signInWithCustomToken as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error('bad token'), { code: 'auth/invalid-custom-token' }),
    );
    const { result } = renderAuth();

    await expect(result.current.verifyOtpCode(EMAIL, '123456')).rejects.toThrow();

    (signInWithCustomToken as jest.Mock).mockResolvedValueOnce(undefined);
    (verifyAuthOtpCode as jest.Mock).mockResolvedValueOnce('custom-token-2');
    await result.current.verifyOtpCode(EMAIL, '654321');

    expect(verifyAuthOtpCode).toHaveBeenCalledTimes(2);
    expect((signInWithCustomToken as jest.Mock).mock.calls[1][1]).toBe('custom-token-2');
  });

  it('clears the token once sign-in succeeds', async () => {
    (signInWithCustomToken as jest.Mock).mockResolvedValue(undefined);
    const { result } = renderAuth();

    await result.current.verifyOtpCode(EMAIL, '123456');
    await result.current.verifyOtpCode(EMAIL, '999999');

    // A second sign-in is a genuinely new attempt, not a retry of the first.
    expect(verifyAuthOtpCode).toHaveBeenCalledTimes(2);
  });

  it('never hands one account\'s token to a different email', async () => {
    (signInWithCustomToken as jest.Mock).mockRejectedValueOnce(networkError());
    const { result } = renderAuth();

    await expect(result.current.verifyOtpCode(EMAIL, '123456')).rejects.toThrow();

    (signInWithCustomToken as jest.Mock).mockResolvedValueOnce(undefined);
    (verifyAuthOtpCode as jest.Mock).mockResolvedValueOnce('custom-token-other');
    await result.current.verifyOtpCode('otro@example.com', '123456');

    expect(verifyAuthOtpCode).toHaveBeenCalledTimes(2);
    expect((signInWithCustomToken as jest.Mock).mock.calls[1][1]).toBe('custom-token-other');
  });
});

describe('signInWithApple', () => {
  const originalPlatformOS = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthUser = { uid: FAKE_UID, email: 'a@b.com' };
    Platform.OS = 'ios';
  });

  afterEach(() => {
    Platform.OS = originalPlatformOS;
  });

  it('rejects on any platform other than iOS', async () => {
    Platform.OS = 'android';
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });

    await expect(result.current.signInWithApple()).rejects.toThrow(/iOS/);
    expect(AppleAuthentication.signInAsync).not.toHaveBeenCalled();
  });

  it('signs in with the returned identityToken on iOS', async () => {
    (AppleAuthentication.signInAsync as jest.Mock).mockResolvedValueOnce({
      identityToken: 'apple-identity-token',
    });
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });

    await result.current.signInWithApple();

    expect(signInWithCredential).toHaveBeenCalledTimes(1);
  });

  it('maps a cancelled Apple sheet to a friendly error', async () => {
    (AppleAuthentication.signInAsync as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error('canceled'), { code: 'ERR_REQUEST_CANCELED' }),
    );
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });

    await expect(result.current.signInWithApple()).rejects.toThrow(/cancelled/);
  });

  it('maps a cancel that arrives with no code, as prod iOS reports it', async () => {
    (AppleAuthentication.signInAsync as jest.Mock).mockRejectedValueOnce(
      new Error('The user canceled the authorization attempt'),
    );
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });

    await expect(result.current.signInWithApple()).rejects.toMatchObject({ code: 'auth/cancelled' });
  });

  it('passes a real Apple failure through untouched', async () => {
    const failure = new Error('The authorization attempt failed for an unknown reason');
    (AppleAuthentication.signInAsync as jest.Mock).mockRejectedValueOnce(failure);
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });

    await expect(result.current.signInWithApple()).rejects.toBe(failure);
  });

  it('rejects when Apple returns no identityToken', async () => {
    (AppleAuthentication.signInAsync as jest.Mock).mockResolvedValueOnce({ identityToken: null });
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });

    await expect(result.current.signInWithApple()).rejects.toThrow(/identityToken/);
    expect(signInWithCredential).not.toHaveBeenCalled();
  });
});

describe('signOut', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (fetchUserIdHash as jest.Mock).mockResolvedValue(FAKE_HASH);
    mockAuthUser = { uid: FAKE_UID, email: 'a@b.com' };
    (getUserProfile as jest.Mock).mockResolvedValue({ activeMunicipalityId: 'm1' });
    (unregisterPushForSignOut as jest.Mock).mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('signs out of Firebase even when the push-row delete never settles', async () => {
    // The device row is deleted with a Firestore write that only resolves on a
    // backend ack. A phone whose Firestore connection has stalled must still be
    // able to sign out — the delete is best-effort, the sign-out is not.
    jest.useFakeTimers();
    (unregisterPushForSignOut as jest.Mock).mockReturnValue(new Promise<void>(() => {}));
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.profile).not.toBeNull());

    let settled = false;
    const signingOut = result.current.signOut().then(() => {
      settled = true;
    });
    await act(async () => {
      jest.advanceTimersByTime(SIGN_OUT_CLEANUP_TIMEOUT_MS);
    });

    await waitFor(() => expect(fbSignOut).toHaveBeenCalledTimes(1));
    await signingOut;
    expect(settled).toBe(true);
  });

  it('marks the session as ended on purpose, so it is not reported as lost', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.profile).not.toBeNull());
    await markSessionOpen(['google.com']);

    await act(async () => result.current.signOut());

    expect(await AsyncStorage.getItem('cultuvilla.sessionMarker')).toBeNull();
  });

  it('waits for the push-row delete when it settles promptly', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.profile).not.toBeNull());

    await act(async () => {
      await result.current.signOut();
    });

    expect(unregisterPushForSignOut).toHaveBeenCalledTimes(1);
    expect(fbSignOut).toHaveBeenCalledTimes(1);
    const [unregisterOrder] = (unregisterPushForSignOut as jest.Mock).mock.invocationCallOrder;
    const [signOutOrder] = (fbSignOut as jest.Mock).mock.invocationCallOrder;
    expect(unregisterOrder).toBeLessThan(signOutOrder ?? -1);
  });

  // Member-only data must not outlive the session in the on-device cache.
  it('clears the local cache only after auth has signed out', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.profile).not.toBeNull());

    await act(async () => {
      await result.current.signOut();
    });

    const [signOutOrder] = (fbSignOut as jest.Mock).mock.invocationCallOrder;
    const [clearOrder] = (clearLocalCacheAndRestart as jest.Mock).mock.invocationCallOrder;
    expect(signOutOrder).toBeLessThan(clearOrder ?? -1);
  });
});

describe('a session restored for an account gone elsewhere', () => {
  const restoredWith = (refresh: jest.Mock): MockAuthUser => ({
    uid: FAKE_UID,
    email: 'a@b.com',
    getIdToken: refresh,
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    (getUserProfile as jest.Mock).mockResolvedValue({ activeMunicipalityId: 'm1' });
  });

  it.each([
    ['auth/user-not-found', 'accountGone'],
    ['auth/user-disabled', 'accountGone'],
    ['auth/user-token-expired', 'sessionExpired'],
  ])('signs the device out on %s and leaves the %s notice', async (code, reason) => {
    const refresh = jest.fn().mockRejectedValue(Object.assign(new Error(code), { code }));
    mockAuthUser = restoredWith(refresh);
    renderHook(() => useAuth(), { wrapper: AuthProvider });

    await waitFor(() => expect(clearLocalCacheAndRestart).toHaveBeenCalledTimes(1));
    expect(refresh).toHaveBeenCalledWith(true);
    expect(fbSignOut).toHaveBeenCalledTimes(1);
    expect(await AsyncStorage.getItem('cultuvilla.orphanedSessionNotice')).toBe(reason);
    expect(observability.captureError).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'OrphanedSession' }),
      { operation: 'auth:orphanedSession' },
    );
  });

  it('still closes it when the native SDK already signed out by itself', async () => {
    const refresh = jest.fn().mockImplementation(async () => {
      mockAuthUser = null;
      throw Object.assign(new Error('gone'), { code: 'auth/user-not-found' });
    });
    mockAuthUser = restoredWith(refresh);
    renderHook(() => useAuth(), { wrapper: AuthProvider });

    await waitFor(() => expect(clearLocalCacheAndRestart).toHaveBeenCalledTimes(1));
    expect(await AsyncStorage.getItem('cultuvilla.orphanedSessionNotice')).toBe('accountGone');
  });

  it('keeps the session of someone who opened the app offline', async () => {
    const refresh = jest
      .fn()
      .mockRejectedValue(Object.assign(new Error('offline'), { code: 'auth/network-request-failed' }));
    mockAuthUser = restoredWith(refresh);
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });

    await waitFor(() => expect(result.current.profile).not.toBeNull());
    await act(async () => undefined);
    expect(refresh).toHaveBeenCalled();
    expect(fbSignOut).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem('cultuvilla.orphanedSessionNotice')).toBeNull();
  });

  it('keeps a session that refreshes', async () => {
    const refresh = jest.fn().mockResolvedValue('token');
    mockAuthUser = restoredWith(refresh);
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });

    await waitFor(() => expect(result.current.profile).not.toBeNull());
    await act(async () => undefined);
    expect(refresh).toHaveBeenCalledWith(true);
    expect(fbSignOut).not.toHaveBeenCalled();
  });

  it('leaves alone an account that signed in while the check was in flight', async () => {
    const refresh = jest.fn().mockImplementation(async () => {
      mockAuthUser = { uid: 'someone-else', email: 'c@d.com' };
      throw Object.assign(new Error('gone'), { code: 'auth/user-not-found' });
    });
    mockAuthUser = restoredWith(refresh);
    renderHook(() => useAuth(), { wrapper: AuthProvider });

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    await act(async () => undefined);
    expect(fbSignOut).not.toHaveBeenCalled();
  });

  it('does not check a sign-in made on this device', async () => {
    mockAuthUser = null;
    renderHook(() => useAuth(), { wrapper: AuthProvider });
    const refresh = jest.fn().mockRejectedValue(Object.assign(new Error('x'), { code: 'auth/user-not-found' }));

    await act(async () => mockAuthListener?.(restoredWith(refresh)));

    expect(refresh).not.toHaveBeenCalled();
  });
});
