// The only place a callable is defined: `onCall` is restricted to this
// directory by functions/eslint.config.mjs.
import { onCall } from 'firebase-functions/v2/https';
import type { CallableFunction, CallableOptions, CallableRequest } from 'firebase-functions/v2/https';

import { isEmulatorWarmUp, runEmulatorWarmUp } from './emulatorWarmUp';
import { DEFAULT_FUNCTIONS_REGION } from './region';
import { register } from './registry';

/** `name` is the export name in `index.ts` — the name clients call it by. */
export function defineCallable<Data = unknown, Return = unknown>(
  name: string,
  options: CallableOptions<Data>,
  handler: (request: CallableRequest<Data>) => Return,
): CallableFunction<Data, Return extends Promise<unknown> ? Return : Promise<Return>> {
  // The E2E runner's warm-up answers in place of the handler, and only in the
  // emulator (emulatorWarmUp.ts); the shape it returns is the runner's, not the
  // callable's, hence the cast.
  const withWarmUp = (request: CallableRequest<Data>): Return =>
    isEmulatorWarmUp(request) ? (runEmulatorWarmUp() as unknown as Return) : handler(request);
  return register(name, 'callable', onCall<Data, Return>({ region: DEFAULT_FUNCTIONS_REGION, ...options }, withWarmUp));
}
