import { getFirestore } from 'firebase-admin/firestore';
import type { CallableRequest } from 'firebase-functions/v2/https';

import { isFunctionsEmulator } from '../runtime';

/**
 * The header the native E2E runner sends (scripts/lib/warm-callables.mjs) to
 * load a callable's code path before a flow waits on it.
 */
export const WARM_UP_HEADER = 'x-cultuvilla-warm-up';

/**
 * A collection no code reads or writes, so the warm read never touches a user's
 * data. It is empty: the read returns nothing and costs one query.
 */
export const WARM_UP_COLLECTION = '_warmUp';

/**
 * True only inside the Functions emulator, and only for the runner's warm-up.
 * The emulator check comes first and alone decides: deployed, the header is
 * ignored and every request reaches its handler.
 */
export function isEmulatorWarmUp(request: Pick<CallableRequest, 'rawRequest'>): boolean {
  if (!isFunctionsEmulator()) return false;
  return request.rawRequest.headers[WARM_UP_HEADER] === '1';
}

/**
 * What a worker's first real call pays and a protocol-rejected warm call did
 * not: the request verification (already run by `onCall` before this) and the
 * Admin SDK's first Firestore round trip, which loads its gRPC stack. On
 * ios-e2e a worker's first real call took 5.4 s on average and up to 33 s,
 * every later one 1.5 s, though the worker had been "warmed" minutes before.
 * One read, no write.
 */
export async function runEmulatorWarmUp(): Promise<{ warmed: true }> {
  await getFirestore().collection(WARM_UP_COLLECTION).limit(1).get();
  return { warmed: true };
}
