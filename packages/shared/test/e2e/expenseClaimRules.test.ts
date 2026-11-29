// packages/shared/test/e2e/expenseClaimRules.test.ts
// Gastos adelantados: a member sends one, an admin approves it with the ledger
// expense in the same batch (or rejects it), then marks it repaid.
import { describe, it, beforeEach } from 'vitest';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import { useRulesTestEnv } from '../helpers/rulesTestEnv';
import { asUser } from '../helpers/roles';

const getEnv = useRulesTestEnv();
const ORG = 'org1';
const AYTO = 'ayto1';

function claim(uid: string, overrides: Record<string, unknown> = {}) {
  return {
    claimantUid: uid, amountCents: 2450, concept: 'Pan para la matanza', on: '2026-11-20', hasReceipt: false, status: 'pending',
    ledgerEntryId: null, decidedBy: null, decidedAt: null, repaidBy: null, repaidAt: null, createdAt: serverTimestamp(), ...overrides,
  };
}

function ledger(uid: string, overrides: Record<string, unknown> = {}) {
  return {
    kind: 'expense', amountCents: 2450, on: '2026-11-20', concept: 'Pan para la matanza (adelantado por Ana)', category: null,
    reversesId: null, recordedBy: uid, recordedAt: serverTimestamp(), ...overrides,
  };
}

async function seed() {
  await getEnv().withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const org = { name: 'Asociación', type: 'asociación', status: 'approved', municipalityId: 'mun1' };
    await setDoc(doc(db, `organizations/${ORG}`), org);
    await setDoc(doc(db, `organizations/${AYTO}`), { ...org, type: 'ayuntamiento' });
    for (const [uid, role] of [['admin1', 'admin'], ['member1', 'member'], ['member2', 'member']]) {
      await setDoc(doc(db, `organizations/${ORG}/members/${uid}`), { userId: uid, joinedAt: new Date(), role });
    }
    await setDoc(doc(db, `organizations/${AYTO}/members/member1`), { userId: 'member1', joinedAt: new Date(), role: 'member' });
    await setDoc(doc(db, `organizations/${ORG}/expenseClaims/g1`), { ...claim('member1'), createdAt: new Date() });
    await setDoc(doc(db, `organizations/${ORG}/expenseClaims/g2`), {
      ...claim('member1', { status: 'approved', ledgerEntryId: 'l0', decidedBy: 'admin1', decidedAt: new Date() }), createdAt: new Date(),
    });
  });
}

const claimDoc = (uid: string, id: string) => doc(asUser(getEnv(), uid), `organizations/${ORG}/expenseClaims/${id}`);

beforeEach(async () => {
  await seed();
});

describe('expenseClaims', () => {
  it('an integrante sends a pending claim of their own', async () => {
    await assertSucceeds(setDoc(claimDoc('member1', 'n1'), claim('member1')));
    await assertFails(setDoc(claimDoc('member1', 'n2'), claim('member2')));
    await assertFails(setDoc(claimDoc('member1', 'n3'), claim('member1', { status: 'approved' })));
    await assertFails(setDoc(claimDoc('member1', 'n4'), claim('member1', { amountCents: 0 })));
    await assertFails(setDoc(claimDoc('member1', 'n5'), claim('member1', { concept: '' })));
    await assertFails(setDoc(claimDoc('member1', 'n6'), claim('member1', { createdAt: new Date(2020, 0, 1) })));
    await assertFails(setDoc(claimDoc('stranger', 'n7'), claim('stranger')));
    await assertFails(setDoc(doc(asUser(getEnv(), 'member1'), `organizations/${AYTO}/expenseClaims/n8`), claim('member1')));
  });

  it('a ticket photo lands with the claim and only the member and the admins read it', async () => {
    const db = asUser(getEnv(), 'member1');
    const batch = writeBatch(db);
    batch.set(doc(db, `organizations/${ORG}/expenseClaims/n9`), claim('member1', { hasReceipt: true }));
    batch.set(doc(db, `organizations/${ORG}/receipts/n9`), { url: 'https://x.test/t.jpg', uploadedBy: 'member1', uploadedAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
    await assertSucceeds(getDoc(doc(asUser(getEnv(), 'admin1'), `organizations/${ORG}/receipts/n9`)));
    await assertFails(getDoc(doc(asUser(getEnv(), 'member2'), `organizations/${ORG}/receipts/n9`)));
    await assertFails(setDoc(doc(asUser(getEnv(), 'member2'), `organizations/${ORG}/receipts/g1`), { url: 'https://x.test/t.jpg', uploadedBy: 'member2', uploadedAt: serverTimestamp() }));
  });

  it('the member and the admins read a claim; other integrantes do not', async () => {
    await assertSucceeds(getDoc(claimDoc('member1', 'g1')));
    await assertSucceeds(getDocs(query(collection(asUser(getEnv(), 'member1'), `organizations/${ORG}/expenseClaims`), where('claimantUid', '==', 'member1'))));
    await assertSucceeds(getDocs(collection(asUser(getEnv(), 'admin1'), `organizations/${ORG}/expenseClaims`)));
    await assertFails(getDoc(claimDoc('member2', 'g1')));
  });

  it('an admin approves with the ledger expense in the same batch, for the claim’s amount and day', async () => {
    const db = asUser(getEnv(), 'admin1');
    const approve = (entryOverrides: Record<string, unknown>) => {
      const batch = writeBatch(db);
      batch.set(doc(db, `organizations/${ORG}/ledgerEntries/l1`), ledger('admin1', entryOverrides));
      batch.update(doc(db, `organizations/${ORG}/expenseClaims/g1`), { status: 'approved', ledgerEntryId: 'l1', decidedBy: 'admin1', decidedAt: serverTimestamp() });
      return batch.commit();
    };
    await assertFails(approve({ amountCents: 100 }));
    await assertFails(approve({ kind: 'income' }));
    await assertFails(updateDoc(claimDoc('admin1', 'g1'), { status: 'approved', ledgerEntryId: 'nothing', decidedBy: 'admin1', decidedAt: serverTimestamp() }));
    await assertSucceeds(approve({}));
  });

  it('an admin rejects a pending claim and marks an approved one repaid; nobody else moves it', async () => {
    await assertFails(updateDoc(claimDoc('member1', 'g1'), { status: 'rejected', decidedBy: 'member1', decidedAt: serverTimestamp() }));
    await assertFails(updateDoc(claimDoc('admin1', 'g1'), { status: 'repaid', repaidBy: 'admin1', repaidAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(claimDoc('admin1', 'g1'), { status: 'rejected', decidedBy: 'admin1', decidedAt: serverTimestamp() }));
    await assertFails(updateDoc(claimDoc('admin1', 'g2'), { status: 'repaid', repaidBy: 'admin1', repaidAt: new Date(2020, 0, 1) }));
    await assertSucceeds(updateDoc(claimDoc('admin1', 'g2'), { status: 'repaid', repaidBy: 'admin1', repaidAt: serverTimestamp() }));
    await assertFails(updateDoc(claimDoc('admin1', 'g2'), { amountCents: 1 }));
    await assertFails(deleteDoc(claimDoc('admin1', 'g1')));
  });
});
