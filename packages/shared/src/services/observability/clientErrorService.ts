// The callable half of the app's observability adapter. `observabilityService`
// stays a platform-free port; this file is where the adapter reaches Firebase.
import { getCallable } from '../callableTransport';

export type ClientErrorPayload = {
  message?: string;
  name?: string;
  code?: string;
  stack?: string;
  route?: string;
  appVersion?: string;
  platform?: string;
  operation?: string;
  operation_id?: string;
  surface?: string;
};

/** Sends a client error to Cloud Logging. Rejects on failure; the caller decides whether to swallow it. */
export async function logClientError(payload: ClientErrorPayload): Promise<void> {
  await getCallable<ClientErrorPayload>('logClientError')(payload);
}

/** The signed-in user's salted id hash, or null when the server returned none. */
export async function getUserIdHash(): Promise<string | null> {
  const { data } = await getCallable<undefined, { hash?: string } | null>('getUserIdHash')();
  return data?.hash || null;
}
