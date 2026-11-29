// Handler tests for getCuotaAgeTiers, against the Firestore emulator: the
// junta gets each socio's age band and who changes band — never a birth year.
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import * as admin from 'firebase-admin';
import functionsTestFactory from 'firebase-functions-test';
import { buildPersonData } from '@cultuvilla/shared/models';
import { resetEmulators } from '../../helpers/firestoreEmulator';
import { runGetCuotaAgeTiers } from '../../../organizations/getCuotaAgeTiers';
import { runGetGroupTransparency } from '../../../organizations/getGroupTransparency';

const ft = functionsTestFactory({ projectId: process.env.GCLOUD_PROJECT || 'cultuvilla-test' });
const ORG_ID = 'org-1';
const db = () => admin.firestore();
const INFANTIL = { id: 'inf', name: 'Infantil', amountCents: 600, yearAmounts: [], coversPersonas: false, ageFrom: null, ageUntil: 16 };

async function seedSocio(id: string, overrides: Record<string, unknown> = {}) {
  await db().doc(`organizations/${ORG_ID}/socios/${id}`).set({
    kind: 'member', socioNumber: null, displayName: id, uid: null, personId: null, responsibleUid: null, adminTitle: null,
    altaAt: new Date('2025-01-01T10:00:00Z'), bajaAt: null, memberJoinedAt: null, createdBy: 'x', ...overrides,
  });
}

async function seedPerson(id: string, year: number | null) {
  await db().doc(`persons/${id}`).set(
    buildPersonData({ givenName: id, birthday: year === null ? null : { year, month: 5, day: 14 }, createdBy: 'x' }),
  );
}

async function seedSettings(tiers: unknown[]) {
  await db().doc(`organizations/${ORG_ID}/cuotaSettings/current`).set({
    amountCents: 1200, periodicity: 'yearly', dueMonth: 3, dueDay: 1, graceDays: 0, startPeriod: '2020', tiers,
    bizum: null, iban: null, payInstructions: null, remindersEnabled: false, configuredBy: 'u-luis', updatedAt: new Date(),
  });
}

beforeEach(async () => {
  await resetEmulators();
  await db().doc(`organizations/${ORG_ID}`).set({
    name: 'La Anduela', description: null, images: [], type: 'asociación', status: 'approved', municipalityId: 'mun-1',
    villageSlug: 'villa', requestedBy: 'founder', reviewedBy: null, createdAt: new Date(), reviewedAt: null,
    commentCount: 0, readCount: 0, memberCount: 0, membersPublic: true, joinPolicy: 'approval', sociosListVisible: false,
    transparency: { cuota: true, avisos: false, cuentas: false },
  });
  await db().doc(`organizations/${ORG_ID}/members/u-luis`).set({ userId: 'u-luis', joinedAt: new Date('2025-01-01'), role: 'admin' });
  await db().doc(`organizations/${ORG_ID}/members/u-ana`).set({ userId: 'u-ana', joinedAt: new Date('2025-01-01'), role: 'member' });
  await seedSocio('Luis', { uid: 'u-luis', personId: 'p-luis' });
  await seedSocio('Ana', { uid: 'u-ana', personId: 'p-ana' });
  await seedSocio('Nico', { kind: 'persona', personId: 'p-nico', responsibleUid: 'u-ana' });
  await seedSocio('Lola', { kind: 'persona', personId: 'p-lola', responsibleUid: 'u-ana' });
  await seedSocio('Typed', { kind: 'typed' });
  await seedPerson('p-luis', 1970);
  await seedPerson('p-ana', null);
  await seedPerson('p-nico', 2015);
  await seedPerson('p-lola', 2010);
  await seedSettings([INFANTIL]);
});

afterAll(() => {
  ft.cleanup();
});

describe('getCuotaAgeTiers', () => {
  it('resolves the band of every socio with a birth year, and who changes band', async () => {
    const result = await runGetCuotaAgeTiers(db(), 'u-luis', { orgId: ORG_ID, periodKey: '2026' });
    expect(result).toEqual({
      periodKey: '2026',
      ageTierIds: { Luis: null, Nico: 'inf', Lola: null },
      // Lola turns 16 in 2026.
      changedThisYear: ['Lola'],
    });
    const raw = JSON.stringify(result);
    for (const secret of ['1970', '2015', '2010', '14']) expect(raw).not.toContain(secret);
  });

  it('answers nothing for a cuota without age bands', async () => {
    await seedSettings([]);
    expect(await runGetCuotaAgeTiers(db(), 'u-luis', { orgId: ORG_ID, periodKey: '2026' })).toEqual({
      periodKey: '2026',
      ageTierIds: {},
      changedThisYear: [],
    });
  });

  it('is the junta’s only', async () => {
    await expect(runGetCuotaAgeTiers(db(), 'u-ana', { orgId: ORG_ID, periodKey: '2026' })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(runGetCuotaAgeTiers(db(), 'u-nobody', { orgId: ORG_ID, periodKey: '2026' })).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('is what the other server reads charge too', async () => {
    // Nico owes 6 €; paying it puts him al día on the public list.
    await db().doc(`organizations/${ORG_ID}/cuotaPayments/p1`).set({
      socioId: 'Nico', periodKey: '2026', kind: 'payment', reversesId: null, amountCents: 600, method: 'bizum',
      paidOn: '2026-01-10', note: null, recordedBy: 'u-luis', recordedAt: new Date(),
    });
    const result = await runGetGroupTransparency(db(), 'u-ana', { orgId: ORG_ID, view: 'cuota' }, new Date('2026-04-01T08:00:00Z'));
    expect(result.view === 'cuota' && result.socios.find((s) => s.socioId === 'Nico')?.status).toBe('al_dia');
  });
});
