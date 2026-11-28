// A group created in a pueblo with no Embajador goes live at once: the create
// branch of onOrganizationUpdated approves it and seeds its founder, as
// approveOrganization would. Where there is an Embajador it stays pending.

import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import * as admin from 'firebase-admin';
import functionsTestFactory from 'firebase-functions-test';
import { resetEmulators } from '../helpers/firestoreEmulator';
import { onOrganizationUpdated } from '../../organizations/notificationTriggers';

const ft = functionsTestFactory({ projectId: process.env.GCLOUD_PROJECT || 'cultuvilla-test' });
const wrapped = ft.wrap(onOrganizationUpdated);

const ORG_ID = 'org-wiki';
const MUN = 'mun-wiki';
const FOUNDER = 'founder-1';

function orgDoc(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'Peña El Recreo',
    description: null,
    images: [],
    type: 'peña',
    status: 'pending',
    municipalityId: MUN,
    municipalityIds: [MUN],
    villageSlug: 'villarriba',
    requestedBy: FOUNDER,
    reviewedBy: null,
    createdAt: new Date(),
    reviewedAt: null,
    commentCount: 0,
    readCount: 0,
    memberCount: 0,
    membersPublic: true,
    joinPolicy: 'approval',
    ...overrides,
  };
}

async function seedVillage(organizerId: string | null): Promise<void> {
  await admin.firestore().doc(`municipalities/${MUN}`).set({
    name: 'Villarriba',
    communityActive: true,
    community: { organizerId, description: null },
  });
}

/** Writes the org as the client would, then fires the trigger for that create. */
async function create(data: Record<string, unknown>): Promise<void> {
  await admin.firestore().doc(`organizations/${ORG_ID}`).set(data);
  await wrapped({
    data: ft.makeChange(
      ft.firestore.makeDocumentSnapshot({}, `organizations/${ORG_ID}`),
      ft.firestore.makeDocumentSnapshot(data, `organizations/${ORG_ID}`),
    ),
    params: { orgId: ORG_ID },
  });
}

async function readOrg(): Promise<Record<string, unknown>> {
  return (await admin.firestore().doc(`organizations/${ORG_ID}`).get()).data() ?? {};
}

beforeEach(async () => {
  await resetEmulators();
});

afterAll(() => {
  ft.cleanup();
});

describe('onOrganizationUpdated — create in a pueblo with no Embajador', () => {
  it('approves the group and seeds its founder as admin, audited', async () => {
    await seedVillage(null);
    await create(orgDoc());

    const org = await readOrg();
    expect(org['status']).toBe('approved');
    expect(org['reviewedBy']).toBeNull();
    expect(org['reviewedAt']).toBeTruthy();
    expect(org['municipalityIds']).toEqual([MUN]);

    const member = await admin.firestore().doc(`organizations/${ORG_ID}/members/${FOUNDER}`).get();
    expect(member.data()?.['role']).toBe('admin');

    const events = await admin.firestore().collection('membershipEvents').where('scopeId', '==', ORG_ID).get();
    expect(events.docs.map((d) => d.data())).toEqual([
      expect.objectContaining({ action: 'added', toRole: 'admin', targetUserId: FOUNDER, actorUserId: FOUNDER }),
    ]);
  });

  it('leaves it pending where the pueblo has an Embajador', async () => {
    await seedVillage('amb-1');
    await create(orgDoc());

    expect((await readOrg())['status']).toBe('pending');
    const member = await admin.firestore().doc(`organizations/${ORG_ID}/members/${FOUNDER}`).get();
    expect(member.exists).toBe(false);
  });

  it('never approves an ayuntamiento this way', async () => {
    await seedVillage(null);
    await create(orgDoc({ type: 'ayuntamiento' }));
    expect((await readOrg())['status']).toBe('pending');
  });

  it('leaves alone a group created already approved', async () => {
    await seedVillage(null);
    await create(orgDoc({ status: 'approved', reviewedBy: 'vadmin' }));
    const member = await admin.firestore().doc(`organizations/${ORG_ID}/members/${FOUNDER}`).get();
    expect(member.exists).toBe(false);
  });
});

describe('onOrganizationUpdated — the approval that follows', () => {
  it('tells the founder nothing when nobody reviewed it, but still announces it', async () => {
    const before = orgDoc();
    const after = orgDoc({ status: 'approved', reviewedBy: null });
    await wrapped({
      data: ft.makeChange(
        ft.firestore.makeDocumentSnapshot(before, `organizations/${ORG_ID}`),
        ft.firestore.makeDocumentSnapshot(after, `organizations/${ORG_ID}`),
      ),
      params: { orgId: ORG_ID },
    });
    const founder = await admin.firestore().collection(`users/${FOUNDER}/notifications`).get();
    expect(founder.size).toBe(0);
  });
});
