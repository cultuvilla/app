// Handler test for the changeOrgMemberRole callable.

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import * as admin from 'firebase-admin';
import functionsTestFactory from 'firebase-functions-test';
import { wrapCallable } from '../helpers/functionsTest';
import { resetEmulators } from '../helpers/firestoreEmulator';
import { changeOrgMemberRole } from '../../organizations/changeOrgMemberRole';

const ft = functionsTestFactory({ projectId: process.env.GCLOUD_PROJECT || 'cultuvilla-test' });

const ORG_ID = 'org-1';
const MUNICIPALITY_ID = 'mun-1';
const ORG_ADMIN_ID = 'creator';
const APP_ADMIN_ID = 'super-1';
const TARGET_ID = 'bob';
const OUTSIDER_ID = 'eve';
const VILLAGE_ADMIN_ID = 'village-admin';

async function seedOrg(): Promise<void> {
  await admin.firestore().doc(`organizations/${ORG_ID}`).set({
    name: 'Peña',
    description: null,
    images: [],
    type: 'peña',
    status: 'approved',
    municipalityId: MUNICIPALITY_ID,
    requestedBy: ORG_ADMIN_ID,
    villageSlug: 'villarriba',
    reviewedBy: 'someone',
    createdAt: new Date(),
    reviewedAt: new Date(),
    commentCount: 0,
    readCount: 0,
    memberCount: 0,
    membersPublic: true,
  });
}

async function seedOrgMember(uid: string, role: 'admin' | 'member'): Promise<void> {
  await admin.firestore().doc(`organizations/${ORG_ID}/members/${uid}`).set({
    userId: uid,
    joinedAt: new Date(),
    role,
  });
}

async function seedVillageAdmin(uid: string): Promise<void> {
  await admin.firestore().doc(`municipalities/${MUNICIPALITY_ID}/members/${uid}`).set({
    userId: uid,
    role: 'admin',
    joinedAt: new Date(),
    profileAnswers: {},
    profileCompletedAt: null,
  });
}

async function seedAppAdmin(uid: string): Promise<void> {
  await admin.firestore().doc(`admins/${uid}`).set({ createdAt: new Date() });
}

interface CallableResult {
  ok: true;
}

async function callChange(opts: { uid: string | null; data: unknown }): Promise<CallableResult> {
  const wrapped = wrapCallable(ft, changeOrgMemberRole);
  return await wrapped({
    data: opts.data,
    auth: opts.uid ? { uid: opts.uid, token: {} } : undefined,
  });
}

async function orgMemberRole(uid: string): Promise<string | undefined> {
  const doc = await admin.firestore().doc(`organizations/${ORG_ID}/members/${uid}`).get();
  return doc.data()?.role;
}

async function membershipEvents(): Promise<admin.firestore.DocumentData[]> {
  const snap = await admin.firestore().collection('membershipEvents').get();
  return snap.docs.map((d) => d.data());
}

describe('changeOrgMemberRole (callable)', () => {
  beforeAll(async () => {
    await resetEmulators();
  });
  beforeEach(async () => {
    await resetEmulators();
  });
  afterAll(() => {
    ft.cleanup();
  });

  it('throws unauthenticated when no auth context', async () => {
    await expect(
      callChange({ uid: null, data: { orgId: ORG_ID, targetUserId: TARGET_ID, role: 'admin' } }),
    ).rejects.toThrow(/unauthenticated|inici/i);
  });

  it('an org admin promotes a member to admin and writes an org role_changed event', async () => {
    await seedOrg();
    await seedOrgMember(ORG_ADMIN_ID, 'admin');
    await seedOrgMember(TARGET_ID, 'member');

    const result = await callChange({
      uid: ORG_ADMIN_ID,
      data: { orgId: ORG_ID, targetUserId: TARGET_ID, role: 'admin' },
    });
    expect(result.ok).toBe(true);
    expect(await orgMemberRole(TARGET_ID)).toBe('admin');

    const events = await membershipEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      scopeType: 'org',
      scopeId: ORG_ID,
      municipalityId: MUNICIPALITY_ID,
      actorUserId: ORG_ADMIN_ID,
      targetUserId: TARGET_ID,
      action: 'role_changed',
      fromRole: 'member',
      toRole: 'admin',
    });
  });

  it('an app admin can demote an org admin to member', async () => {
    await seedOrg();
    await seedAppAdmin(APP_ADMIN_ID);
    await seedOrgMember(ORG_ADMIN_ID, 'admin');
    await seedOrgMember(TARGET_ID, 'admin');
    await callChange({
      uid: APP_ADMIN_ID,
      data: { orgId: ORG_ID, targetUserId: TARGET_ID, role: 'member' },
    });
    expect(await orgMemberRole(TARGET_ID)).toBe('member');
  });

  it('throws permission-denied when the caller is not an org admin', async () => {
    await seedOrg();
    await seedOrgMember(OUTSIDER_ID, 'member');
    await seedOrgMember(TARGET_ID, 'member');
    await expect(
      callChange({ uid: OUTSIDER_ID, data: { orgId: ORG_ID, targetUserId: TARGET_ID, role: 'admin' } }),
    ).rejects.toThrow(/no autorizado|permission-denied/i);
  });

  it('throws not-found when the target is not a member', async () => {
    await seedOrg();
    await seedOrgMember(ORG_ADMIN_ID, 'admin');
    await expect(
      callChange({ uid: ORG_ADMIN_ID, data: { orgId: ORG_ID, targetUserId: 'ghost', role: 'admin' } }),
    ).rejects.toThrow(/no es integrante|not.?found/i);
  });

  it('refuses to demote the last admin of the group', async () => {
    await seedOrg();
    await seedAppAdmin(APP_ADMIN_ID);
    await seedOrgMember(ORG_ADMIN_ID, 'admin');
    await seedOrgMember(TARGET_ID, 'member');
    for (const uid of [ORG_ADMIN_ID, APP_ADMIN_ID]) {
      await expect(
        callChange({ uid, data: { orgId: ORG_ID, targetUserId: ORG_ADMIN_ID, role: 'member' } }),
      ).rejects.toThrow(/sin admin|failed-precondition/i);
    }
    expect(await orgMemberRole(ORG_ADMIN_ID)).toBe('admin');
    expect(await membershipEvents()).toHaveLength(0);
  });

  it('an admin of the home village can change roles in its groups', async () => {
    await seedOrg();
    await seedVillageAdmin(VILLAGE_ADMIN_ID);
    await seedOrgMember(ORG_ADMIN_ID, 'admin');
    await seedOrgMember(TARGET_ID, 'member');
    await callChange({
      uid: VILLAGE_ADMIN_ID,
      data: { orgId: ORG_ID, targetUserId: TARGET_ID, role: 'admin' },
    });
    expect(await orgMemberRole(TARGET_ID)).toBe('admin');
    expect((await membershipEvents())[0]).toMatchObject({ actorUserId: VILLAGE_ADMIN_ID });
  });

  it("a plain member of the home village cannot act on its groups", async () => {
    await seedOrg();
    await admin.firestore().doc(`municipalities/${MUNICIPALITY_ID}/members/${OUTSIDER_ID}`).set({
      userId: OUTSIDER_ID,
      role: 'user',
      joinedAt: new Date(),
      profileAnswers: {},
      profileCompletedAt: null,
    });
    await seedOrgMember(TARGET_ID, 'member');
    await expect(
      callChange({ uid: OUTSIDER_ID, data: { orgId: ORG_ID, targetUserId: TARGET_ID, role: 'admin' } }),
    ).rejects.toThrow(/no autorizado|permission-denied/i);
  });

  it('throws invalid-argument when asked to both change a role and remove', async () => {
    await expect(
      callChange({
        uid: ORG_ADMIN_ID,
        data: { orgId: ORG_ID, targetUserId: TARGET_ID, role: 'member', remove: true },
      }),
    ).rejects.toThrow(/inv/i);
  });

  describe('remove', () => {
    it('an org admin removes an integrante and writes a removed event', async () => {
      await seedOrg();
      await seedOrgMember(ORG_ADMIN_ID, 'admin');
      await seedOrgMember(TARGET_ID, 'member');
      const result = await callChange({
        uid: ORG_ADMIN_ID,
        data: { orgId: ORG_ID, targetUserId: TARGET_ID, remove: true },
      });
      expect(result.ok).toBe(true);
      expect(await orgMemberRole(TARGET_ID)).toBeUndefined();
      const events = await membershipEvents();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        scopeType: 'org',
        scopeId: ORG_ID,
        municipalityId: MUNICIPALITY_ID,
        actorUserId: ORG_ADMIN_ID,
        targetUserId: TARGET_ID,
        action: 'removed',
        fromRole: 'member',
        toRole: null,
      });
    });

    it('an admin of the home village removes another admin of the group', async () => {
      await seedOrg();
      await seedVillageAdmin(VILLAGE_ADMIN_ID);
      await seedOrgMember(ORG_ADMIN_ID, 'admin');
      await seedOrgMember(TARGET_ID, 'admin');
      await callChange({
        uid: VILLAGE_ADMIN_ID,
        data: { orgId: ORG_ID, targetUserId: TARGET_ID, remove: true },
      });
      expect(await orgMemberRole(TARGET_ID)).toBeUndefined();
      expect((await membershipEvents())[0]).toMatchObject({ action: 'removed', fromRole: 'admin' });
    });

    it('refuses to remove the last admin of the group', async () => {
      await seedOrg();
      await seedAppAdmin(APP_ADMIN_ID);
      await seedOrgMember(TARGET_ID, 'admin');
      await expect(
        callChange({ uid: APP_ADMIN_ID, data: { orgId: ORG_ID, targetUserId: TARGET_ID, remove: true } }),
      ).rejects.toThrow(/sin admin|failed-precondition/i);
      expect(await orgMemberRole(TARGET_ID)).toBe('admin');
    });

    it('throws permission-denied when a plain integrante removes someone', async () => {
      await seedOrg();
      await seedOrgMember(OUTSIDER_ID, 'member');
      await seedOrgMember(TARGET_ID, 'member');
      await expect(
        callChange({ uid: OUTSIDER_ID, data: { orgId: ORG_ID, targetUserId: TARGET_ID, remove: true } }),
      ).rejects.toThrow(/no autorizado|permission-denied/i);
      expect(await orgMemberRole(TARGET_ID)).toBe('member');
    });
  });
});
