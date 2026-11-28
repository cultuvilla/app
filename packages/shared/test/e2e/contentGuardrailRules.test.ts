// Firestore Rules e2e tests for the content guardrail audit (2026-11-28):
// fields that are function-owned or derived, and that a rule (or a trigger)
// relies on, must not be rewritable by the client that is allowed to edit the
// rest of the document.
import { describe, it, beforeEach } from 'vitest';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { useRulesTestEnv } from '../helpers/rulesTestEnv';
import { asUser, seed } from '../helpers/roles';

const getEnv = useRulesTestEnv();
const M = 'm1';
const ORGANIZER = 'organizer';
const VILLAGE_ADMIN = 'villageboss';
const OWNER = 'owner';
const VICTIM = 'victim';

function fullEvent(createdBy: string) {
  return {
    title: 'Fiesta', description: 'desc', startDate: new Date('2026-07-01'), endDate: null,
    location: { coordinates: { lat: 40.0, lng: -3.0 }, displayName: 'Plaza Mayor' },
    imageURL: null, maxAttendees: null, telephoneRequired: false, requiresPayment: false,
    signupFields: [], attendeesVisibility: 'members', signupGroupSize: 1,
    minBirthYear: null, maxBirthYear: null, signupEnabled: true, signupInfo: null,
    visibility: 'public', visibilityOrgId: null,
    status: 'published', organizerUserIds: [createdBy], organizerOrgIds: [],
    createdBy, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    municipalityId: M, villageName: 'Villa', villageSlug: 'villa',
    villageCoverImage: null, villageCoordinates: null,
    confirmedCount: 0, totalCount: 0,
    commentCount: 0, readCount: 0,
    endBoundary: new Date('2026-07-01'),
  };
}

async function seedEvent(overrides: Record<string, unknown> = {}) {
  await seed(getEnv(), async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `municipalities/${M}/members/${ORGANIZER}`), { role: 'user', joinedAt: new Date() });
    await setDoc(doc(db, `municipalities/${M}/members/${VILLAGE_ADMIN}`), { role: 'admin', joinedAt: new Date() });
    await setDoc(doc(db, 'events/e1'), {
      ...fullEvent(ORGANIZER),
      createdAt: new Date(),
      updatedAt: new Date(),
      confirmedCount: 3,
      totalCount: 3,
      ...overrides,
    });
  });
}

describe('firestore.rules — event sign-up counters are function-owned', () => {
  beforeEach(async () => { await seedEvent(); });

  it('rejects an organizer resetting totalCount', async () => {
    const db = asUser(getEnv(), ORGANIZER);
    await assertFails(updateDoc(doc(db, 'events/e1'), { totalCount: 0 }));
  });

  it('rejects a village admin rewriting confirmedCount', async () => {
    const db = asUser(getEnv(), VILLAGE_ADMIN);
    await assertFails(updateDoc(doc(db, 'events/e1'), { confirmedCount: 0 }));
  });

  it('still lets the organizer edit the rest of the event', async () => {
    const db = asUser(getEnv(), ORGANIZER);
    await assertSucceeds(updateDoc(doc(db, 'events/e1'), { title: 'Fiesta mayor' }));
  });

  it('rejects creating an event with non-zero counters', async () => {
    const db = asUser(getEnv(), ORGANIZER);
    await assertFails(setDoc(doc(db, 'events/e2'), { ...fullEvent(ORGANIZER), totalCount: 5 }));
    await assertFails(setDoc(doc(db, 'events/e3'), { ...fullEvent(ORGANIZER), confirmedCount: 5 }));
  });

  it('accepts creating an event with zeroed counters', async () => {
    const db = asUser(getEnv(), ORGANIZER);
    await assertSucceeds(setDoc(doc(db, 'events/e4'), fullEvent(ORGANIZER)));
  });
});

describe('firestore.rules — event endBoundary follows its dates on update', () => {
  beforeEach(async () => { await seedEvent(); });

  it('rejects an endBoundary that disagrees with the dates', async () => {
    const db = asUser(getEnv(), ORGANIZER);
    await assertFails(updateDoc(doc(db, 'events/e1'), { endBoundary: new Date('2030-01-01') }));
  });

  it('rejects moving the dates without moving endBoundary', async () => {
    const db = asUser(getEnv(), ORGANIZER);
    await assertFails(updateDoc(doc(db, 'events/e1'), { startDate: new Date('2026-08-01') }));
  });

  it('accepts a date change that carries the derived endBoundary', async () => {
    const db = asUser(getEnv(), ORGANIZER);
    await assertSucceeds(updateDoc(doc(db, 'events/e1'), {
      startDate: new Date('2026-08-01'),
      endDate: new Date('2026-08-03'),
      endBoundary: new Date('2026-08-03'),
    }));
  });

  it('does not re-check endBoundary when the dates are untouched', async () => {
    await seedEvent({ endBoundary: new Date('2020-01-01') });
    const db = asUser(getEnv(), ORGANIZER);
    await assertSucceeds(updateDoc(doc(db, 'events/e1'), { imageURL: 'https://x/y.jpg' }));
  });
});

describe('firestore.rules — persons.createdBy is fixed once written', () => {
  const person = (userId: string | null, createdBy: string) => ({
    givenName: 'Ana', middleNames: [], firstSurname: 'García', secondSurname: null,
    nickname: null, sex: null, birthday: null, deathDate: null, birthPlace: null,
    burialPlace: null, municipalityLinks: [], occupations: [], biography: null,
    photoURL: null, userId, isPublic: true, createdBy, createdAt: new Date('2026-01-01'),
  });

  beforeEach(async () => {
    await seed(getEnv(), async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'persons/dependent'), person(null, OWNER));
      await setDoc(doc(ctx.firestore(), 'persons/self'), person(OWNER, OWNER));
      await setDoc(doc(ctx.firestore(), 'admins/appadmin'), { createdAt: new Date() });
    });
  });

  it('rejects handing a dependent persona to another user', async () => {
    const db = asUser(getEnv(), OWNER);
    await assertFails(updateDoc(doc(db, 'persons/dependent'), { createdBy: VICTIM }));
  });

  it('rejects rewriting createdBy on a claimed persona', async () => {
    const db = asUser(getEnv(), OWNER);
    await assertFails(updateDoc(doc(db, 'persons/self'), { userId: null, createdBy: VICTIM }));
  });

  it('rejects rewriting createdAt', async () => {
    const db = asUser(getEnv(), OWNER);
    await assertFails(updateDoc(doc(db, 'persons/dependent'), { createdAt: new Date('2020-01-01') }));
  });

  it('still lets the owner edit the persona', async () => {
    const db = asUser(getEnv(), OWNER);
    await assertSucceeds(updateDoc(doc(db, 'persons/dependent'), { nickname: 'Anita' }));
  });

  it('lets an app admin repair createdBy', async () => {
    const db = asUser(getEnv(), 'appadmin');
    await assertSucceeds(updateDoc(doc(db, 'persons/dependent'), { createdBy: VICTIM }));
  });
});
