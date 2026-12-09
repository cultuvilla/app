import { useEffect, type ReactNode } from "react";
import { act, render } from "@testing-library/react-native";
import { Linking } from "react-native";
import { signOut as fbSignOut } from "@cultuvilla/shared/firebase/sdk/auth";
import { AuthProvider } from "../AuthContext";
import { useAuth } from "../useAuth";
import type { AuthContextValue } from "../AuthContext";
import { clearLocalCacheAndRestart } from "../clearLocalCache";

// Sign-out ends in Firestore's `terminate`, and on Android a listener opened
// after it throws natively — fatal, leaving a blank screen instead of the
// restart. The auth flip is what makes screens open listeners again, so the
// screens must be gone before it.

let mockUser: { uid: string; email: string; providerData: unknown[] } | null =
  null;
const mockHost: string | undefined = "10.0.2.2";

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

const events: string[] = [];
let signOut: () => Promise<void> = async () => undefined;

function Screen(): null {
  const auth = useAuth();
  signOut = auth.signOut;
  useEffect(() => {
    events.push("mount");
    return () => {
      events.push("unmount");
    };
  }, []);
  return null;
}

// React commits a state update only when the act() scope that made it ends, so
// the sign-out is started in one scope and awaited in the next.
async function runSignOut(): Promise<void> {
  let pending: Promise<void> = Promise.resolve();
  await act(async () => {
    pending = signOut();
    // Awaited below; this only keeps a rejection from counting as unhandled first.
    pending.catch(() => undefined);
    await new Promise((r) => setTimeout(r, 0));
  });
  await act(async () => {
    await pending;
  });
}

async function mount(children: ReactNode) {
  jest.spyOn(Linking, "getInitialURL").mockResolvedValue(null);
  jest.spyOn(Linking, "addEventListener").mockImplementation((() => ({
    remove: () => undefined,
  })) as unknown as typeof Linking.addEventListener);
  render(<AuthProvider>{children}</AuthProvider>);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

beforeEach(() => {
  events.length = 0;
  mockUser = { uid: "u1", email: "a@example.com", providerData: [] };
  jest.mocked(fbSignOut).mockImplementation(async () => {
    events.push("authSignOut");
  });
  jest.mocked(clearLocalCacheAndRestart).mockImplementation(async () => {
    events.push("terminate");
  });
});

it("unmounts every screen before auth flips and Firestore terminates", async () => {
  await mount(<Screen />);
  await runSignOut();
  expect(events).toEqual(["mount", "unmount", "authSignOut", "terminate"]);
});

it("brings the screens back when the restart fails", async () => {
  jest.mocked(clearLocalCacheAndRestart).mockRejectedValueOnce(new Error("no reload"));
  await mount(<Screen />);
  let failure: unknown;
  await runSignOut().catch((e: unknown) => {
    failure = e;
  });
  expect(failure).toEqual(new Error("no reload"));
  expect(events).toEqual(["mount", "unmount", "authSignOut", "mount"]);
});
