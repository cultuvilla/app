// watchOwnerSummary against the in-memory fake: which doc each owner type
// reads, how its name and image are shaped, and that one owner shown N times
// shares one listener.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeFirestoreModule, fakeStore, resetFakeFirestore } from '../helpers/fakeFirestore';

const listen = vi.hoisted(() => ({ opened: [] as string[], refuse: new Map<string, Error>() }));

vi.mock('../../src/firebase', () => ({ getDb: () => ({}), getFirebaseFunctions: vi.fn(() => ({})) }));
vi.mock('firebase/firestore', () => {
  const fake = createFakeFirestoreModule();
  return {
    ...fake,
    onSnapshot: (target: { path?: string }, ...rest: unknown[]) => {
      if (target.path) listen.opened.push(target.path);
      const refusal = target.path ? listen.refuse.get(target.path) : undefined;
      if (refusal) {
        const onError = rest.filter((arg) => typeof arg === 'function')[1] as (e: Error) => void;
        onError(refusal);
        return () => undefined;
      }
      return (fake.onSnapshot as (...args: unknown[]) => () => void)(target, ...rest);
    },
  };
});

import { watchOwnerSummary, type OwnerSummary, type OwnerType } from '../../src/services/ownerSummaryService';
import { _resetCache } from '../../src/services/firestoreSubscriptionCache';

function collect(ownerType: OwnerType, ownerId: string, viewerUid: string | null = 'viewer') {
  const values: OwnerSummary[] = [];
  const errors: Error[] = [];
  const unwatch = watchOwnerSummary(
    ownerType,
    ownerId,
    viewerUid,
    (v) => values.push(v),
    (e) => errors.push(e),
  );
  return { values, errors, unwatch };
}

const person = {
  givenName: 'Ana',
  middleNames: ['María'],
  firstSurname: 'García',
  secondSurname: null,
  photoURL: 'https://img/ana.jpg',
};

beforeEach(() => {
  resetFakeFirestore();
  _resetCache();
  listen.opened.length = 0;
  listen.refuse.clear();
});

afterEach(() => {
  _resetCache();
});

describe('watchOwnerSummary', () => {
  it("shapes an organization from its name and first image", () => {
    fakeStore()['organizations/pena1'] = { name: 'Peña El Pilar', images: ['https://img/a.jpg', 'https://img/b.jpg'] };

    expect(collect('organization', 'pena1').values).toEqual([{ name: 'Peña El Pilar', imageUri: 'https://img/a.jpg' }]);
  });

  it("shapes a person from their full name and own photo", () => {
    fakeStore()['persons/p1'] = person;

    expect(collect('person', 'p1').values).toEqual([{ name: 'Ana María García', imageUri: 'https://img/ana.jpg' }]);
  });

  it('reads another user through publicProfiles, never the owner-only users doc', async () => {
    fakeStore()['publicProfiles/u1'] = { displayName: 'Ana García', activeMunicipalityId: null };
    fakeStore()['persons/p1'] = { ...person, userId: 'u1', createdBy: 'u1', isPublic: true };

    const { values } = collect('user', 'u1');

    expect(listen.opened).toEqual(['publicProfiles/u1']);
    expect(values[0]).toEqual({ name: 'Ana García', imageUri: null });
    // The avatar comes from the linked persona, read once.
    await vi.waitFor(() => { expect(values.at(-1)).toEqual({ name: 'Ana García', imageUri: 'https://img/ana.jpg' }); });
  });

  it("resolves the viewer's own private persona photo", async () => {
    fakeStore()['publicProfiles/u1'] = { displayName: 'Ana García', activeMunicipalityId: null };
    fakeStore()['persons/p1'] = { ...person, userId: 'u1', createdBy: 'u1', isPublic: false };

    const own = collect('user', 'u1', 'u1');
    await vi.waitFor(() => { expect(own.values.at(-1)?.imageUri).toBe('https://img/ana.jpg'); });
  });

  it('answers an empty summary for a missing owner', () => {
    expect(collect('person', 'nobody').values).toEqual([{ name: null, imageUri: null }]);
  });

  it('answers an empty summary when the rules refuse the read', () => {
    listen.refuse.set('persons/p1', Object.assign(new Error('denied'), { code: 'permission-denied' }));

    const { values, errors } = collect('person', 'p1');

    expect(values).toEqual([{ name: null, imageUri: null }]);
    expect(errors).toEqual([]);
  });

  it('reports any other error', () => {
    listen.refuse.set('persons/p1', Object.assign(new Error('boom'), { code: 'unavailable' }));

    expect(collect('person', 'p1').errors.map((e) => e.message)).toEqual(['boom']);
  });

  it('shares one listener between every summary of one owner', () => {
    fakeStore()['persons/p1'] = person;

    const first = collect('person', 'p1');
    const second = collect('person', 'p1');

    expect(listen.opened).toEqual(['persons/p1']);
    expect(second.values).toEqual(first.values);
  });
});
