// firestore.rules — event prices (EventPricesModel).
//
// The load-bearing claims: only an admin of a group may make it an event's
// price group (its year summary counts the income, its admins read the
// sign-ups), that admin read is read-only, and a registrant cannot re-tier
// their own row.
import { describe, it, beforeEach, expect } from 'vitest';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { collection, doc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { useRulesTestEnv } from '../helpers/rulesTestEnv';
import { asUser, seed } from '../helpers/roles';

const getEnv = useRulesTestEnv();
const M = 'm1';
const ORG = 'org1';
const EVENT = 'ev1';

const PRICES = { orgId: ORG, socioCents: 0, adultCents: 1500, childCents: 800, childUpToAge: 12 };

function eventPayload(createdBy: string, over: Record<string, unknown> = {}) {
  return {
    title: 'Matanza',
    description: 'Comida de la asociación',
    startDate: new Date('2026-12-12'),
    endDate: null,
    endBoundary: new Date('2026-12-12'),
    location: { coordinates: { lat: 40.0, lng: -3.0 }, displayName: 'Local' },
    imageURL: null,
    maxAttendees: null,
    telephoneRequired: false,
    requiresPayment: true,
    signupFields: [],
    signupEnabled: true,
    signupInfo: null,
    attendeesVisibility: 'organizers',
    signupGroupSize: 1,
    minBirthYear: null,
    maxBirthYear: null,
    visibility: 'public',
    visibilityOrgId: null,
    status: 'published',
    organizerUserIds: [createdBy],
    organizerOrgIds: [ORG],
    createdBy,
    createdAt: new Date(),
    updatedAt: new Date(),
    municipalityId: M,
    villageName: 'Villa',
    villageSlug: 'villa',
    villageCoverImage: null,
    villageCoordinates: null,
    commentCount: 0,
    readCount: 0,
    ...over,
  };
}

function registration(userId: string) {
  return {
    userId,
    personId: `p-${userId}`,
    name: userId,
    status: 'confirmed',
    position: 1,
    registeredAt: new Date(),
    isMember: true,
    checkedInAt: null,
    paidAt: null,
    priceTier: 'adult',
    priceCents: 1500,
    photoURL: null,
    personUserId: userId,
    isPersonPublic: true,
    groupId: null,
    groupOwnerId: null,
    isOpenSeat: false,
  };
}

beforeEach(async () => {
  await seed(getEnv(), async (ctx) => {
    const db = ctx.firestore();
    for (const uid of ['treasurer', 'plainMember', 'organizer', 'attendee']) {
      await setDoc(doc(db, `municipalities/${M}/members/${uid}`), { role: 'user', joinedAt: new Date() });
    }
    await setDoc(doc(db, `organizations/${ORG}`), { name: 'La Asociación', municipalityId: M, status: 'approved' });
    await setDoc(doc(db, `organizations/${ORG}/members/treasurer`), { role: 'admin', joinedAt: new Date() });
    await setDoc(doc(db, `organizations/${ORG}/members/plainMember`), { role: 'member', joinedAt: new Date() });
    await setDoc(doc(db, `events/${EVENT}`), eventPayload('organizer', { prices: PRICES }));
    await setDoc(doc(db, `events/${EVENT}/registrations/r1`), registration('attendee'));
  });
});

describe('event prices — create', () => {
  it('a group admin may make their group the price group', async () => {
    const db = asUser(getEnv(), 'treasurer');
    await assertSucceeds(setDoc(doc(db, 'events/new'), eventPayload('treasurer', { prices: PRICES })));
  });

  it('a non-admin may not name a group as the price group', async () => {
    const db = asUser(getEnv(), 'plainMember');
    await assertFails(setDoc(doc(db, 'events/new'), eventPayload('plainMember', { prices: PRICES })));
  });

  it('anyone may price an event with no group', async () => {
    const db = asUser(getEnv(), 'plainMember');
    const prices = { orgId: null, socioCents: null, adultCents: 500, childCents: null, childUpToAge: null };
    await assertSucceeds(setDoc(doc(db, 'events/new'), eventPayload('plainMember', { prices })));
  });

  it('an event without prices still creates (binaries that predate them)', async () => {
    const db = asUser(getEnv(), 'plainMember');
    await assertSucceeds(setDoc(doc(db, 'events/new'), eventPayload('plainMember')));
  });

  it('refuses a socio price without a group, a lone child price, a price over the cap, or a group not organizing', async () => {
    const db = asUser(getEnv(), 'treasurer');
    const bad = [
      { ...PRICES, orgId: null },
      { ...PRICES, childUpToAge: null },
      { ...PRICES, adultCents: 100001 },
      { ...PRICES, adultCents: -1 },
      { ...PRICES, childUpToAge: 26 },
      { ...PRICES, extra: 1 },
    ];
    for (const prices of bad) {
      await assertFails(setDoc(doc(db, 'events/new'), eventPayload('treasurer', { prices })));
    }
    await assertFails(setDoc(doc(db, 'events/new'), eventPayload('treasurer', { prices: PRICES, organizerOrgIds: [] })));
  });
});

describe('event prices — update', () => {
  it('an organizer may change the amounts while the group stays', async () => {
    const db = asUser(getEnv(), 'organizer');
    await assertSucceeds(updateDoc(doc(db, `events/${EVENT}`), { prices: { ...PRICES, adultCents: 2000 } }));
  });

  it('an organizer who is not its admin may not move the price group in', async () => {
    await seed(getEnv(), async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'events/ev2'), eventPayload('organizer'));
    });
    const db = asUser(getEnv(), 'organizer');
    await assertFails(updateDoc(doc(db, 'events/ev2'), { prices: PRICES }));
  });

  it('may not drop the price group from the organizers while it holds the prices', async () => {
    const db = asUser(getEnv(), 'organizer');
    await assertFails(updateDoc(doc(db, `events/${EVENT}`), { organizerOrgIds: [] }));
  });
});

describe('event prices — the roster', () => {
  it('the price group admins read the sign-ups', async () => {
    const db = asUser(getEnv(), 'treasurer');
    await assertSucceeds(getDocs(collection(db, `events/${EVENT}/registrations`)));
  });

  it('a plain integrante of the group does not', async () => {
    const db = asUser(getEnv(), 'plainMember');
    await assertFails(getDocs(collection(db, `events/${EVENT}/registrations`)));
  });

  it('the group admin read grants no organizer powers', async () => {
    const db = asUser(getEnv(), 'treasurer');
    await assertFails(updateDoc(doc(db, `events/${EVENT}/registrations/r1`), { paidAt: new Date() }));
  });

  it('a registrant may not re-tier their own row', async () => {
    const db = asUser(getEnv(), 'attendee');
    await assertFails(updateDoc(doc(db, `events/${EVENT}/registrations/r1`), { priceTier: 'socio', priceCents: 0 }));
  });

  it('an organizer may change a row’s price', async () => {
    const db = asUser(getEnv(), 'organizer');
    await assertSucceeds(updateDoc(doc(db, `events/${EVENT}/registrations/r1`), { priceTier: 'child', priceCents: 800 }));
  });
});

describe("event prices — the group's year summary queries", () => {
  const inYear = [
    where('prices.orgId', '==', ORG),
    where('startDate', '>=', new Date('2026-01-01')),
    where('startDate', '<', new Date('2027-01-01')),
  ];

  it("a group admin lists the group's public priced events, and those private to the group", async () => {
    await seed(getEnv(), async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), 'events/private1'),
        eventPayload('organizer', { prices: PRICES, visibility: 'organization', visibilityOrgId: ORG }),
      );
    });
    const db = asUser(getEnv(), 'treasurer');
    const pub = await assertSucceeds(getDocs(query(collection(db, 'events'), where('visibility', '==', 'public'), ...inYear)));
    const priv = await assertSucceeds(getDocs(query(collection(db, 'events'), where('visibilityOrgId', '==', ORG), ...inYear)));
    expect(pub.docs.map((d) => d.id)).toEqual([EVENT]);
    expect(priv.docs.map((d) => d.id)).toEqual(['private1']);
  });
});
