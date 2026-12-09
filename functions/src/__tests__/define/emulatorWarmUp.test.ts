// The E2E runner's callable warm-up (scripts/lib/warm-callables.mjs) answers in
// place of a callable's handler. defineCallable ships to production, so the
// load-bearing promise here is the negative one: outside the Functions
// emulator the warm-up header changes nothing.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { get, limit, collection, doc } = vi.hoisted(() => {
  const get = vi.fn(() => Promise.resolve({ empty: true, docs: [] }));
  const limit = vi.fn(() => ({ get }));
  const collection = vi.fn(() => ({ limit }));
  const doc = vi.fn();
  return { get, limit, collection, doc };
});
vi.mock('firebase-admin/firestore', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getFirestore: () => ({ collection, doc }),
}));

import { HttpsError } from 'firebase-functions/v2/https';

import { getBusinessSnapshot } from '../../business/getBusinessSnapshot';
import { defineCallable } from '../../shared/define/defineCallable';
import { WARM_UP_COLLECTION, WARM_UP_HEADER } from '../../shared/define/emulatorWarmUp';
import { runCallable } from '../helpers/functionsTest';

const warmHeaders = { [WARM_UP_HEADER]: '1' };
const handler = vi.fn(() => ({ handled: true }));
const probe = defineCallable('emulatorWarmUpProbe', {}, handler);

const saved = process.env.FUNCTIONS_EMULATOR;
beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  if (saved === undefined) delete process.env.FUNCTIONS_EMULATOR;
  else process.env.FUNCTIONS_EMULATOR = saved;
});

describe('outside the Functions emulator', () => {
  beforeEach(() => {
    delete process.env.FUNCTIONS_EMULATOR;
  });

  it('runs the handler even with the warm-up header', async () => {
    await expect(runCallable(probe, { data: null, rawRequest: { headers: warmHeaders } })).resolves.toEqual({
      handled: true,
    });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(collection).not.toHaveBeenCalled();
  });

  it("keeps a guarded callable's auth check: no caller is still refused", async () => {
    const call = runCallable(getBusinessSnapshot, { data: null, rawRequest: { headers: warmHeaders } });
    await expect(call).rejects.toBeInstanceOf(HttpsError);
    await expect(call).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('ignores FUNCTIONS_EMULATOR set to anything but "true"', async () => {
    process.env.FUNCTIONS_EMULATOR = '1';
    await runCallable(probe, { data: null, rawRequest: { headers: warmHeaders } });
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe('inside the Functions emulator', () => {
  beforeEach(() => {
    process.env.FUNCTIONS_EMULATOR = 'true';
  });

  it('answers the warm-up with one read of an unused collection, and never runs the handler', async () => {
    await expect(runCallable(probe, { data: null, rawRequest: { headers: warmHeaders } })).resolves.toEqual({
      warmed: true,
    });
    expect(handler).not.toHaveBeenCalled();
    expect(collection).toHaveBeenCalledExactlyOnceWith(WARM_UP_COLLECTION);
    expect(limit).toHaveBeenCalledExactlyOnceWith(1);
    expect(get).toHaveBeenCalledTimes(1);
    expect(doc).not.toHaveBeenCalled();
  });

  it('runs the handler for every request without the header', async () => {
    await runCallable(probe, { data: null, rawRequest: { headers: {} } });
    await runCallable(probe, { data: null, rawRequest: { headers: { [WARM_UP_HEADER]: 'yes' } } });
    expect(handler).toHaveBeenCalledTimes(2);
    expect(collection).not.toHaveBeenCalled();
  });
});

it('warms through a collection nothing else in functions/ names', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const src = resolve(__dirname, '../..');
  const users = readdirSync(src, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.parentPath.includes('__tests__'))
    .filter((e) => readFileSync(resolve(e.parentPath, e.name), 'utf8').includes(`'${WARM_UP_COLLECTION}'`))
    .map((e) => e.name);
  expect(users).toEqual(['emulatorWarmUp.ts']);
});
