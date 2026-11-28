import { act, renderHook } from "@testing-library/react-native";
import { Linking } from "react-native";
import {
  signInWithEmailAndPassword,
  signOut as fbSignOut,
} from "@cultuvilla/shared/firebase/sdk/auth";
import * as listenerManager from "@cultuvilla/shared/services/listenerManager";
import { AuthProvider } from "../AuthContext";
import { useAuth } from "../useAuth";
import { clearLocalCacheAndRestart } from "../clearLocalCache";
import { unregisterPushForSignOut } from "../../push/pushSession";

// The Maestro fixture-login seam. A flow switches users through its sign-out
// link instead of `clearState`'s reinstall, so that link must leave the app
// exactly as a real sign-out does — or the next user inherits the last one's
// cache.

let mockUser: { uid: string; email: string; providerData: unknown[] } | null =
  null;
let mockHost: string | undefined = "10.0.2.2";

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { extra: { useEmulator: true } } },
}));

jest.mock("@cultuvilla/shared/firebase", () => ({
  getAuth: () => ({
    get currentUser() {
      return mockUser;
    },
    get emulatorConfig() {
      return mockHost ? { host: mockHost } : undefined;
    },
  }),
}));

jest.mock("@cultuvilla/shared/firebase/sdk/auth", () => ({
  onAuthStateChanged: (_auth: unknown, cb: (u: unknown) => void) => {
    cb(mockUser);
    return () => {};
  },
  isSignInWithEmailLink: jest.fn().mockReturnValue(false),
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
  signInWithEmailAndPassword: jest.fn().mockResolvedValue(undefined),
  signOut: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../clearLocalCache", () => ({
  clearLocalCacheAndRestart: jest.fn(async () => undefined),
}));
jest.mock("@cultuvilla/shared/services/userService", () =>
  jest
    .requireActual<typeof import("../../../test/fakeModule")>(
      "../../../test/fakeModule",
    )
    .fakeService<typeof import("@cultuvilla/shared/services/userService")>(
      "@cultuvilla/shared/services/userService",
      () => ({ getUserProfile: async () => null }),
    ),
);
jest.mock("@cultuvilla/shared/services/villageMemberService", () =>
  jest
    .requireActual<typeof import("../../../test/fakeModule")>(
      "../../../test/fakeModule",
    )
    .fakeService<
      typeof import("@cultuvilla/shared/services/villageMemberService")
    >("@cultuvilla/shared/services/villageMemberService", () => ({
      getUserMemberships: async () => [],
    })),
);
jest.mock("@cultuvilla/shared/services/authEmailService", () =>
  jest
    .requireActual<typeof import("../../../test/fakeModule")>(
      "../../../test/fakeModule",
    )
    .fakeService<typeof import("@cultuvilla/shared/services/authEmailService")>(
      "@cultuvilla/shared/services/authEmailService",
    ),
);
jest.mock("@cultuvilla/shared/services/listenerManager", () =>
  jest
    .requireActual<typeof import("../../../test/fakeModule")>(
      "../../../test/fakeModule",
    )
    .fakeService<typeof import("@cultuvilla/shared/services/listenerManager")>(
      "@cultuvilla/shared/services/listenerManager",
    ),
);
jest.mock("../../observability/errorBridge", () => ({
  fetchUserIdHash: jest.fn(),
}));
jest.mock("../../push/pushSession", () => ({
  unregisterPushForSignOut: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../legacySession", () => ({
  restoreLegacySession: jest.fn().mockResolvedValue(undefined),
  discardLegacySession: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../sessionMarker", () => ({
  markSessionOpen: jest.fn().mockResolvedValue(undefined),
  reportIfSessionLost: jest.fn().mockResolvedValue(undefined),
  clearSessionMarker: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../orphanedSession", () => ({
  checkRestoredSession: jest.fn().mockResolvedValue(null),
  rememberOrphanedNotice: jest.fn(),
}));
jest.mock("@cultuvilla/shared", () => ({
  observability: { setUserContext: jest.fn(), captureError: jest.fn() },
}));

let deliver: (url: string) => void = () => undefined;

async function mountWithLink(url: string | null) {
  jest.spyOn(Linking, "getInitialURL").mockResolvedValue(url);
  jest.spyOn(Linking, "addEventListener").mockImplementation(((
    _type: string,
    cb: (e: { url: string }) => void,
  ) => {
    deliver = (u) => cb({ url: u });
    return { remove: () => undefined };
  }) as unknown as typeof Linking.addEventListener);
  renderHook(() => useAuth(), { wrapper: AuthProvider });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe("e2e fixture-login seam", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUser = {
      uid: "e2e-admin",
      email: "e2e-admin@cultuvilla.test",
      providerData: [],
    };
    mockHost = "10.0.2.2";
  });

  it("signs out the way a user does: push row, listeners, then the cache wipe and restart", async () => {
    await mountWithLink(null);
    deliver("cultuvilla://perfil?e2eLogin=");
    await flush();

    expect(unregisterPushForSignOut).toHaveBeenCalledTimes(1);
    expect(listenerManager.clearAll).toHaveBeenCalledTimes(1);
    expect(fbSignOut).toHaveBeenCalledTimes(1);
    expect(clearLocalCacheAndRestart).toHaveBeenCalledTimes(1);
    const [signOutAt] = (fbSignOut as jest.Mock).mock.invocationCallOrder;
    const [clearAt] = (clearLocalCacheAndRestart as jest.Mock).mock
      .invocationCallOrder;
    expect(signOutAt).toBeLessThan(clearAt!);
  });

  // The restart can hand the sign-out link back as the initial URL. Signing out
  // again would restart again, forever.
  it("does nothing when nobody is signed in", async () => {
    mockUser = null;
    await mountWithLink("cultuvilla://perfil?e2eLogin=");
    deliver("cultuvilla://perfil?e2eLogin=");
    await flush();

    expect(fbSignOut).not.toHaveBeenCalled();
    expect(clearLocalCacheAndRestart).not.toHaveBeenCalled();
  });

  it("never signs out or in against a real backend", async () => {
    mockHost = "firestore.googleapis.com";
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    await mountWithLink(null);
    deliver("cultuvilla://perfil?e2eLogin=");
    deliver("cultuvilla://perfil?e2eLogin=a%40b.test%7Cpw");
    await flush();

    expect(fbSignOut).not.toHaveBeenCalled();
    expect(clearLocalCacheAndRestart).not.toHaveBeenCalled();
    expect(signInWithEmailAndPassword).not.toHaveBeenCalled();
  });

  it("signs in with the credentials on the link", async () => {
    mockUser = null;
    await mountWithLink(null);
    deliver("cultuvilla://perfil?e2eLogin=a%40b.test%7Cpw");
    await flush();

    expect(signInWithEmailAndPassword).toHaveBeenCalledWith(
      expect.anything(),
      "a@b.test",
      "pw",
    );
  });
});
