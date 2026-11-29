// packages/shared/test/e2e/cuotaCustodyRules.test.ts
// Money members report themselves: "He pagado" by a socio, "He cobrado" by a
// member the junta enables, the admins' ticks on cash and reports, and the
// private receipts.
import { describe, it, beforeEach } from 'vitest';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, where, writeBatch } from 'firebase/firestore';
import { useRulesTestEnv } from '../helpers/rulesTestEnv';
import { asUser } from '../helpers/roles';

const getEnv = useRulesTestEnv();
const ORG = 'org1';

function socio(overrides: Record<string, unknown> = {}) {
  return {
    kind: 'member', socioNumber: null, displayName: 'Paco', uid: null, personId: null, responsibleUid: null, adminTitle: null,
    altaAt: new Date(), bajaAt: null, memberJoinedAt: null, createdBy: 'admin1', ...overrides,
  };
}

function payment(uid: string, overrides: Record<string, unknown> = {}) {
  return {
    socioId: 'm1', periodKey: '2026', kind: 'payment', reversesId: null, amountCents: 3000, method: 'bizum',
    paidOn: '2026-02-20', note: null, recordedBy: uid, recordedAt: serverTimestamp(),
    source: 'junta', heldBy: null, hasReceipt: false, ...overrides,
  };
}

const report = (uid: string, overrides: Record<string, unknown> = {}) => payment(uid, { source: 'socio', ...overrides });
const collected = (uid: string, overrides: Record<string, unknown> = {}) =>
  payment(uid, { source: 'cobrador', method: 'efectivo', heldBy: uid, socioId: 'm2', ...overrides });

async function seed() {
  await getEnv().withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `organizations/${ORG}`), { name: 'Asociación', type: 'asociación', status: 'approved', municipalityId: 'mun1' });
    for (const [uid, role] of [['admin1', 'admin'], ['member1', 'member'], ['member2', 'member'], ['cobra1', 'member']]) {
      await setDoc(doc(db, `organizations/${ORG}/members/${uid}`), { userId: uid, joinedAt: new Date(), role });
    }
    await setDoc(doc(db, `organizations/${ORG}/socios/m1`), socio({ uid: 'member1' }));
    await setDoc(doc(db, `organizations/${ORG}/socios/m2`), socio({ uid: 'member2' }));
    await setDoc(doc(db, `organizations/${ORG}/socios/p1`), socio({ kind: 'persona', personId: 'kid', responsibleUid: 'member1' }));
    await setDoc(doc(db, `organizations/${ORG}/socios/gone`), socio({ uid: 'member1', bajaAt: new Date() }));
    await setDoc(doc(db, `organizations/${ORG}/cuotaCollectors/cobra1`), { enabledBy: 'admin1', enabledAt: new Date() });
    await setDoc(doc(db, `organizations/${ORG}/cuotaPayments/cash1`), { ...collected('cobra1'), recordedAt: new Date() });
    await setDoc(doc(db, `organizations/${ORG}/cuotaPayments/rep1`), { ...report('member1'), recordedAt: new Date() });
    await setDoc(doc(db, `organizations/${ORG}/receipts/rep1`), { url: 'https://x.test/r.jpg', uploadedBy: 'member1', uploadedAt: new Date() });
  });
}

const paymentDoc = (uid: string, id: string) => doc(asUser(getEnv(), uid), `organizations/${ORG}/cuotaPayments/${id}`);

beforeEach(async () => {
  await seed();
});

describe('He pagado — a socio reports their own payment', () => {
  it('a member reports for their own row and for a persona they answer for', async () => {
    await assertSucceeds(setDoc(paymentDoc('member1', 'r1'), report('member1')));
    await assertSucceeds(setDoc(paymentDoc('member1', 'r2'), report('member1', { socioId: 'p1', method: 'transferencia' })));
  });

  it('not for another socio, not on a baja, not as the junta, not holding cash, never a reversal', async () => {
    await assertFails(setDoc(paymentDoc('member1', 'r1'), report('member1', { socioId: 'm2' })));
    await assertFails(setDoc(paymentDoc('member1', 'r2'), report('member1', { socioId: 'gone' })));
    await assertFails(setDoc(paymentDoc('member1', 'r3'), payment('member1')));
    await assertFails(setDoc(paymentDoc('member1', 'r4'), report('member1', { heldBy: 'member1' })));
    await assertFails(setDoc(paymentDoc('member1', 'rev_rep1'), report('member1', { kind: 'reversal', reversesId: 'rep1' })));
    await assertFails(setDoc(paymentDoc('member1', 'r5'), report('member2')));
    await assertFails(setDoc(paymentDoc('stranger', 'r6'), report('stranger')));
  });

  it('a receipt lands in the same batch as the report, and only its uploader and the admins read it', async () => {
    const db = asUser(getEnv(), 'member1');
    const batch = writeBatch(db);
    batch.set(doc(db, `organizations/${ORG}/cuotaPayments/r7`), report('member1', { hasReceipt: true }));
    batch.set(doc(db, `organizations/${ORG}/receipts/r7`), { url: 'https://x.test/a.jpg', uploadedBy: 'member1', uploadedAt: serverTimestamp() });
    await assertSucceeds(batch.commit());

    await assertSucceeds(getDoc(doc(asUser(getEnv(), 'admin1'), `organizations/${ORG}/receipts/rep1`)));
    await assertSucceeds(getDoc(doc(db, `organizations/${ORG}/receipts/rep1`)));
    await assertFails(getDoc(doc(asUser(getEnv(), 'cobra1'), `organizations/${ORG}/receipts/rep1`)));
    await assertFails(getDoc(doc(asUser(getEnv(), 'member2'), `organizations/${ORG}/receipts/rep1`)));
  });

  it('a receipt is never written for someone else’s payment, nor edited afterwards', async () => {
    const receipt = (uid: string) => ({ url: 'https://x.test/b.jpg', uploadedBy: uid, uploadedAt: serverTimestamp() });
    await assertFails(setDoc(doc(asUser(getEnv(), 'member2'), `organizations/${ORG}/receipts/cash1`), receipt('member2')));
    await assertFails(setDoc(doc(asUser(getEnv(), 'member1'), `organizations/${ORG}/receipts/rep1`), receipt('member1')));
    await assertFails(deleteDoc(doc(asUser(getEnv(), 'admin1'), `organizations/${ORG}/receipts/rep1`)));
  });
});

describe('He cobrado — cash a collector takes in hand', () => {
  it('an enabled member records cash, held by themself', async () => {
    await assertSucceeds(setDoc(paymentDoc('cobra1', 'c1'), collected('cobra1')));
  });

  it('only cash, only in their own custody, only while enabled', async () => {
    await assertFails(setDoc(paymentDoc('cobra1', 'c1'), collected('cobra1', { method: 'bizum' })));
    await assertFails(setDoc(paymentDoc('cobra1', 'c2'), collected('cobra1', { heldBy: 'member2' })));
    await assertFails(setDoc(paymentDoc('cobra1', 'c3'), collected('cobra1', { heldBy: null })));
    await assertFails(setDoc(paymentDoc('member2', 'c4'), collected('member2')));
  });

  it('the junta may hold the cash it takes at the desk', async () => {
    await assertSucceeds(setDoc(paymentDoc('admin1', 'd1'), payment('admin1', { method: 'efectivo', heldBy: 'admin1' })));
    await assertFails(setDoc(paymentDoc('admin1', 'd2'), payment('admin1', { method: 'efectivo', heldBy: 'cobra1' })));
  });

  it('an entry from an older binary, with none of the new fields, still saves', async () => {
    const legacy = { ...payment('admin1') } as Record<string, unknown>;
    delete legacy.source;
    delete legacy.heldBy;
    delete legacy.hasReceipt;
    await assertSucceeds(setDoc(paymentDoc('admin1', 'old1'), legacy));
  });

  it('a collector reads the socios, their assignments and the period, and their own cash', async () => {
    const db = asUser(getEnv(), 'cobra1');
    await assertSucceeds(getDocs(collection(db, `organizations/${ORG}/socios`)));
    await assertSucceeds(getDoc(doc(db, `organizations/${ORG}/cuotaAssignments/m1`)));
    await assertSucceeds(getDocs(query(collection(db, `organizations/${ORG}/cuotaPayments`), where('periodKey', '==', '2026'))));
    await assertSucceeds(getDocs(query(collection(db, `organizations/${ORG}/cuotaPayments`), where('heldBy', '==', 'cobra1'))));
    await assertFails(getDocs(collection(asUser(getEnv(), 'member2'), `organizations/${ORG}/socios`)));
  });
});

describe('cuotaCollectors', () => {
  const enable = (uid: string) => ({ enabledBy: uid, enabledAt: serverTimestamp() });

  it('an admin enables and stops an integrante; nobody else does', async () => {
    const db = asUser(getEnv(), 'admin1');
    await assertSucceeds(setDoc(doc(db, `organizations/${ORG}/cuotaCollectors/member2`), enable('admin1')));
    await assertFails(setDoc(doc(db, `organizations/${ORG}/cuotaCollectors/outsider`), enable('admin1')));
    await assertFails(deleteDoc(doc(asUser(getEnv(), 'cobra1'), `organizations/${ORG}/cuotaCollectors/cobra1`)));
    await assertSucceeds(deleteDoc(doc(db, `organizations/${ORG}/cuotaCollectors/member2`)));
    await assertFails(setDoc(doc(asUser(getEnv(), 'member2'), `organizations/${ORG}/cuotaCollectors/member2`), enable('member2')));
  });

  it('a member reads their own doc only', async () => {
    await assertSucceeds(getDoc(doc(asUser(getEnv(), 'cobra1'), `organizations/${ORG}/cuotaCollectors/cobra1`)));
    await assertFails(getDoc(doc(asUser(getEnv(), 'member2'), `organizations/${ORG}/cuotaCollectors/cobra1`)));
    await assertFails(getDocs(collection(asUser(getEnv(), 'cobra1'), `organizations/${ORG}/cuotaCollectors`)));
  });
});

describe('cuotaPaymentChecks', () => {
  const check = (heldBy: string | null) => ({ heldBy, checkedBy: 'admin1', checkedAt: serverTimestamp() });

  it('an admin ticks a payment, copying its custody, and may undo it', async () => {
    const db = asUser(getEnv(), 'admin1');
    await assertFails(setDoc(doc(db, `organizations/${ORG}/cuotaPaymentChecks/cash1`), check(null)));
    await assertSucceeds(setDoc(doc(db, `organizations/${ORG}/cuotaPaymentChecks/cash1`), check('cobra1')));
    await assertSucceeds(setDoc(doc(db, `organizations/${ORG}/cuotaPaymentChecks/rep1`), check(null)));
    await assertFails(setDoc(doc(db, `organizations/${ORG}/cuotaPaymentChecks/nothing`), check(null)));
    await assertSucceeds(deleteDoc(doc(db, `organizations/${ORG}/cuotaPaymentChecks/cash1`)));
  });

  it('a collector reads the ticks on their own cash and cannot tick', async () => {
    await getEnv().withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `organizations/${ORG}/cuotaPaymentChecks/cash1`), { heldBy: 'cobra1', checkedBy: 'admin1', checkedAt: new Date() });
    });
    const db = asUser(getEnv(), 'cobra1');
    await assertSucceeds(getDocs(query(collection(db, `organizations/${ORG}/cuotaPaymentChecks`), where('heldBy', '==', 'cobra1'))));
    await assertFails(getDocs(collection(db, `organizations/${ORG}/cuotaPaymentChecks`)));
    await assertFails(getDoc(doc(asUser(getEnv(), 'member2'), `organizations/${ORG}/cuotaPaymentChecks/cash1`)));
    await assertFails(deleteDoc(doc(db, `organizations/${ORG}/cuotaPaymentChecks/cash1`)));
    await assertFails(setDoc(doc(db, `organizations/${ORG}/cuotaPaymentChecks/rep1`), { heldBy: null, checkedBy: 'cobra1', checkedAt: serverTimestamp() }));
  });
});
