// packages/shared/src/services/expenseClaimService.ts
import { doc, query, serverTimestamp, where, writeBatch } from '../firebase/sdk/firestore';
import { getDb } from '../firebase';
import {
  organizationExpenseClaimsCollection,
  organizationLedgerEntriesCollection,
  organizationRecordsWriteDoc,
} from '../firebase/refs/client';
import { ReceiptDataSchema } from '../models/organization/CuotaCustodyModel';
import {
  buildExpenseClaimData,
  expenseClaimLedgerConcept,
  ExpenseClaimDataSchema,
  type ExpenseClaimData,
  type ExpenseClaimInput,
} from '../models/organization/ExpenseClaimModel';
import { buildLedgerEntryData, LedgerEntryDataSchema } from '../models/organization/RecordsDataModel';
import { uploadReceiptImage, type UploadableImage } from './imageService';
import { watchQuery, type Unwatch, type WatchError } from './watch';

export type ExpenseClaim = ExpenseClaimData & { id: string };

// Unconverted refs, so the server stamps the times the rules check.
const rawDoc = (orgId: string, collection: 'expenseClaims' | 'ledgerEntries' | 'receipts', id: string) =>
  organizationRecordsWriteDoc(getDb(), orgId, collection, id);

/** Admin: every claim of the group. */
export function watchExpenseClaims(orgId: string, onNext: (rows: ExpenseClaim[]) => void, onError: WatchError): Unwatch {
  return watchQuery(organizationExpenseClaimsCollection(getDb(), orgId), onNext, onError);
}

/** A member's own claims. */
export function watchMyExpenseClaims(
  orgId: string,
  uid: string,
  onNext: (rows: ExpenseClaim[]) => void,
  onError: WatchError,
): Unwatch {
  return watchQuery(query(organizationExpenseClaimsCollection(getDb(), orgId), where('claimantUid', '==', uid)), onNext, onError);
}

/**
 * A member sends a gasto adelantado to the junta. The ticket photo, if any,
 * uploads first and lands with the claim.
 */
export async function submitExpenseClaim(
  orgId: string,
  input: Omit<ExpenseClaimInput, 'claimantUid' | 'hasReceipt' | 'createdAt'>,
  uid: string,
  receipt: UploadableImage | null = null,
): Promise<string> {
  const data = ExpenseClaimDataSchema.parse(buildExpenseClaimData({ ...input, claimantUid: uid, hasReceipt: receipt !== null }));
  const id = doc(organizationExpenseClaimsCollection(getDb(), orgId)).id;
  const url = receipt ? await uploadReceiptImage(orgId, uid, receipt) : null;
  const batch = writeBatch(getDb());
  batch.set(rawDoc(orgId, 'expenseClaims', id), { ...data, createdAt: serverTimestamp() });
  if (url) {
    const receiptData = ReceiptDataSchema.parse({ url, uploadedBy: uid, uploadedAt: new Date() });
    batch.set(rawDoc(orgId, 'receipts', id), { ...receiptData, uploadedAt: serverTimestamp() });
  }
  await batch.commit();
  return id;
}

/** Admin: approve a pending claim — books the expense in the ledger and owes it to the member, in one write. */
export async function approveExpenseClaim(orgId: string, claim: ExpenseClaim, claimantName: string, adminUid: string): Promise<void> {
  if (claim.status !== 'pending') throw new Error('Only a pending claim can be approved');
  const entry = LedgerEntryDataSchema.parse(
    buildLedgerEntryData({
      kind: 'expense',
      amountCents: claim.amountCents,
      on: claim.on,
      concept: expenseClaimLedgerConcept(claim.concept, claimantName),
      recordedBy: adminUid,
    }),
  );
  const entryId = doc(organizationLedgerEntriesCollection(getDb(), orgId)).id;
  const batch = writeBatch(getDb());
  batch.set(rawDoc(orgId, 'ledgerEntries', entryId), { ...entry, recordedAt: serverTimestamp() });
  batch.update(rawDoc(orgId, 'expenseClaims', claim.id), {
    status: 'approved',
    ledgerEntryId: entryId,
    decidedBy: adminUid,
    decidedAt: serverTimestamp(),
  });
  await batch.commit();
}

/** Admin: turn down a pending claim. Nothing reaches the ledger. */
export async function rejectExpenseClaim(orgId: string, claimId: string, adminUid: string): Promise<void> {
  const batch = writeBatch(getDb());
  batch.update(rawDoc(orgId, 'expenseClaims', claimId), { status: 'rejected', decidedBy: adminUid, decidedAt: serverTimestamp() });
  await batch.commit();
}

/** Admin: the member has been paid back. */
export async function markExpenseClaimRepaid(orgId: string, claimId: string, adminUid: string): Promise<void> {
  const batch = writeBatch(getDb());
  batch.update(rawDoc(orgId, 'expenseClaims', claimId), { status: 'repaid', repaidBy: adminUid, repaidAt: serverTimestamp() });
  await batch.commit();
}
