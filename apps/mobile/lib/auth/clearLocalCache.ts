import { DevSettings, Platform } from 'react-native';
import { reloadAppAsync } from 'expo';
import * as Updates from 'expo-updates';
import { getDb } from '@cultuvilla/shared/firebase';
import { observability } from '@cultuvilla/shared';
import { clearIndexedDbPersistence, terminate } from '@cultuvilla/shared/firebase/sdk/firestore';
import { skipIntroOnNextLaunch } from '../intro/introSkip';
import { quiesceFetches, resumeFetches, trackInflightFetches } from './inflightFetches';

declare const __DEV__: boolean;

const CLEAR_TIMEOUT_MS = 5000;

// Every JS reload goes through this module, and AuthContext loads it at startup,
// before any screen can start a request.
trackInflightFetches();

function within(work: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Wipes Firestore's on-device cache, then restarts the JS app. Called on
 * sign-out.
 *
 * The cache holds member-only data (private events, censo answers) and a read
 * served from it is never checked against the security rules, so it must not
 * outlive the session on a shared phone. Clearing only works on a Firestore
 * that is not running, hence `terminate` first — which also kills every
 * mounted listener and drops the native emulator wiring. Restarting re-runs
 * the bootstrap, so the next session starts from a clean, correctly wired SDK.
 *
 * Open requests are aborted and settled before the reload: on iOS one still in
 * flight when the runtime goes away crashes the app (see `inflightFetches`).
 *
 * iOS restarts with expo's `reloadAppAsync`, not `Updates.reloadAsync`. On iOS
 * expo-updates (56.0.25–.28) resolves its own promise only after it has
 * triggered the reload, and the block holding that promise is released on the
 * main queue after the runtime is gone: destroying the promise's JS object
 * then segfaults (ios-e2e 48284279273, `RelaunchProcedure` → `JavaScriptPromise`
 * destroy). `reloadAppAsync` returns before it dispatches the reload, so its
 * promise is settled and freed while the runtime still lives. It reloads the
 * running bundle; a downloaded update still applies on the next cold start.
 */
export async function clearLocalCacheAndRestart(): Promise<void> {
  try {
    const db = getDb();
    await within(
      (async () => {
        await terminate(db);
        await clearIndexedDbPersistence(db);
      })(),
      CLEAR_TIMEOUT_MS,
    );
  } catch (error) {
    observability.captureError(error, { handler: 'clearLocalCacheAndRestart' });
  }
  await skipIntroOnNextLaunch().catch((error: unknown) => {
    observability.captureError(error, { handler: 'clearLocalCacheAndRestart' });
  });
  await quiesceFetches();
  try {
    if (__DEV__) {
      DevSettings.reload();
      return;
    }
    if (Platform.OS === 'ios') {
      await reloadAppAsync('sign-out');
      return;
    }
    await Updates.reloadAsync();
  } catch (error) {
    resumeFetches();
    throw error;
  }
}
