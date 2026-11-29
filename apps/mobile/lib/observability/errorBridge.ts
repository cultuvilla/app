import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getUserIdHash,
  logClientError,
  type ClientErrorPayload,
} from '@cultuvilla/shared/services/observability/clientErrorService';

export type { ClientErrorPayload };

const memHashCache = new Map<string, string>();

/** Test-only: clear the in-memory hash cache between cases. */
export function __resetHashCacheForTest(): void {
  memHashCache.clear();
}

export async function sendClientError(payload: ClientErrorPayload): Promise<void> {
  try {
    await logClientError(payload);
  } catch {
    // Fire-and-forget: observability must never break a user flow.
  }
}

export async function fetchUserIdHash(uid: string): Promise<string | null> {
  const key = `obs.userIdHash.${uid}`;
  const mem = memHashCache.get(uid);
  if (mem) return mem;
  try {
    const stored = await AsyncStorage.getItem(key);
    if (stored) {
      memHashCache.set(uid, stored);
      return stored;
    }
    const hash = await getUserIdHash();
    if (hash) {
      memHashCache.set(uid, hash);
      await AsyncStorage.setItem(key, hash);
      return hash;
    }
    return null;
  } catch {
    return null;
  }
}
