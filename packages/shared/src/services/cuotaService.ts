// packages/shared/src/services/cuotaService.ts
import { deleteDoc, doc, query, serverTimestamp, setDoc, where, writeBatch } from '../firebase/sdk/firestore';
import { getDb } from '../firebase';
import {
  organizationCuotaWriteDoc,
  organizationCuotaAssignmentDoc,
  organizationCuotaAssignmentsCollection,
  organizationCuotaPaymentsCollection,
  organizationCuotaRemindersCollection,
  organizationCuotaSettingsDoc,
  organizationCuotaCollectorDoc,
  organizationCuotaCollectorsCollection,
  organizationCuotaPaymentChecksCollection,
  organizationReceiptDoc,
} from '../firebase/refs/client';
import {
  CuotaCollectorDataSchema,
  CuotaPaymentCheckDataSchema,
  ReceiptDataSchema,
  type CuotaCollectorData,
  type CuotaPaymentCheckData,
  type ReceiptData,
} from '../models/organization/CuotaCustodyModel';
import { uploadReceiptImage, type UploadableImage } from './imageService';
import {
  buildCuotaAssignmentData,
  buildCuotaPaymentData,
  buildCuotaReversalData,
  buildCuotaSettingsData,
  CUOTA_SETTINGS_DOC_ID,
  CuotaAssignmentDataSchema,
  CuotaPaymentDataSchema,
  CuotaSettingsDataSchema,
  reversalIdFor,
  type CuotaAssignmentData,
  type CuotaPaymentData,
  type CuotaPaymentInput,
  type CuotaReminderData,
  type CuotaSettingsData,
  type CuotaSettingsInput,
} from '../models/organization/CuotaDataModel';
import { madridDayKey } from '../models/event/EventDataModel';
import { yearDayRange } from '../models/organization/recordsLogic';
import type { GetCuotaAgeTiersInput, GetCuotaAgeTiersResult } from '../models/organization/cuotaAgeTiers';
import { getCallable } from './callableTransport';
import { watchDoc, watchDocsByIds, watchMerged, watchQuery, type Unwatch, type WatchError } from './watch';

export type CuotaSettings = CuotaSettingsData & { id: string };
export type CuotaAssignment = CuotaAssignmentData & { id: string };
export type CuotaPayment = CuotaPaymentData & { id: string };
export type CuotaReminder = CuotaReminderData & { id: string };
export type CuotaCollector = CuotaCollectorData & { id: string };
export type CuotaPaymentCheck = CuotaPaymentCheckData & { id: string };
export type Receipt = ReceiptData & { id: string };

// Writes go through unconverted refs so the server stamps the time
// (`serverTimestamp()`, which rules check against `request.time`); the strict
// schema still validates each payload first, with a stand-in Date.
type CuotaWriteCollection = 'cuotaSettings' | 'cuotaAssignments' | 'cuotaPayments' | 'cuotaCollectors' | 'cuotaPaymentChecks' | 'receipts';
const rawDoc = (orgId: string, collection: CuotaWriteCollection, id: string) =>
  organizationCuotaWriteDoc(getDb(), orgId, collection, id);

// =============================================================================
// SETTINGS
// =============================================================================

/** The group's cuota, or null while no admin has configured one. Members and admins read it. */
export function watchCuotaSettings(
  orgId: string,
  onNext: (settings: CuotaSettings | null) => void,
  onError: WatchError,
): Unwatch {
  return watchDoc(organizationCuotaSettingsDoc(getDb(), orgId), onNext, onError);
}

/** Admin: create or replace the cuota settings. The saving admin becomes `configuredBy`. */
export async function saveCuotaSettings(
  orgId: string,
  input: Omit<CuotaSettingsInput, 'configuredBy' | 'updatedAt'>,
  adminUid: string,
): Promise<void> {
  const data = CuotaSettingsDataSchema.parse(buildCuotaSettingsData({ ...input, configuredBy: adminUid }));
  await setDoc(rawDoc(orgId, 'cuotaSettings', CUOTA_SETTINGS_DOC_ID), { ...data, updatedAt: serverTimestamp() });
}

// =============================================================================
// ASSIGNMENTS — tier, exemption or custom amount per socio
// =============================================================================

/** Admin: every socio's assignment. */
export function watchCuotaAssignments(
  orgId: string,
  onNext: (rows: CuotaAssignment[]) => void,
  onError: WatchError,
): Unwatch {
  return watchQuery(organizationCuotaAssignmentsCollection(getDb(), orgId), onNext, onError);
}

/** The assignments of the given socio rows — a member's own and their personas'. */
export function watchCuotaAssignmentsOf(
  orgId: string,
  socioIds: string[],
  onNext: (rows: CuotaAssignment[]) => void,
  onError: WatchError,
): Unwatch {
  return watchDocsByIds(
    socioIds,
    (id, next, error) => watchDoc(organizationCuotaAssignmentDoc(getDb(), orgId, id), next, error),
    onNext,
    onError,
  );
}

/** Admin: put a socio on a tier, exempt them, or give them a custom amount. All null/false = the base cuota. */
export async function setCuotaAssignment(
  orgId: string,
  socioId: string,
  input: { tierId: string | null; exempt: boolean; customAmountCents: number | null },
  adminUid: string,
): Promise<void> {
  const data = CuotaAssignmentDataSchema.parse(buildCuotaAssignmentData({ ...input, updatedBy: adminUid }));
  await setDoc(rawDoc(orgId, 'cuotaAssignments', socioId), { ...data, updatedAt: serverTimestamp() });
}

// =============================================================================
// PAYMENTS — append-only ledger
// =============================================================================

/** Admin: every entry of one period (payments and reversals). */
export function watchCuotaPeriodPayments(
  orgId: string,
  periodKey: string,
  onNext: (rows: CuotaPayment[]) => void,
  onError: WatchError,
): Unwatch {
  return watchQuery(query(organizationCuotaPaymentsCollection(getDb(), orgId), where('periodKey', '==', periodKey)), onNext, onError);
}

/**
 * Every entry, all periods, of the given socio rows — a member's history. One
 * query per socio: rules let a member read the entries of the rows they are
 * or answer for, which they can only prove one `socioId` at a time.
 */
export function watchSocioCuotaPayments(
  orgId: string,
  socioIds: string[],
  onNext: (rows: CuotaPayment[]) => void,
  onError: WatchError,
): Unwatch {
  const coll = organizationCuotaPaymentsCollection(getDb(), orgId);
  return watchMerged<CuotaPayment>(
    socioIds.map((id) => (next, error) => watchQuery(query(coll, where('socioId', '==', id)), next, error)),
    (rows) => [...rows].sort((a, b) => b.recordedAt.getTime() - a.recordedAt.getTime()),
    onNext,
    onError,
  );
}

/**
 * Admin: the payments paid in one calendar year (by `paidOn`), plus every
 * reversal — a reversal is dated the day it was recorded, which can be a later
 * year than the payment it cancels. Feeds the yearly summary.
 */
export function watchCuotaPaymentsForYear(
  orgId: string,
  year: string,
  onNext: (rows: CuotaPayment[]) => void,
  onError: WatchError,
): Unwatch {
  const coll = organizationCuotaPaymentsCollection(getDb(), orgId);
  const { from, to } = yearDayRange(year);
  return watchMerged<CuotaPayment>(
    [
      (next, error) => watchQuery(query(coll, where('paidOn', '>=', from), where('paidOn', '<=', to)), next, error),
      (next, error) => watchQuery(query(coll, where('kind', '==', 'reversal')), next, error),
    ],
    (rows) => [...new Map(rows.map((r) => [r.id, r])).values()],
    onNext,
    onError,
  );
}

type PaymentFields = Omit<CuotaPaymentInput, 'recordedBy' | 'recordedAt' | 'source' | 'heldBy' | 'hasReceipt'>;

/**
 * Admin: record a payment. Returns the entry id. Entries are never edited —
 * see `reverseCuotaPayment`. `holdsCash` puts cash the admin took in hand (the
 * cash desk) in their custody until it is ticked off as ingresado.
 */
export async function recordCuotaPayment(
  orgId: string,
  input: PaymentFields,
  adminUid: string,
  options: { holdsCash?: boolean } = {},
): Promise<string> {
  const heldBy = options.holdsCash && input.method === 'efectivo' ? adminUid : null;
  const data = CuotaPaymentDataSchema.parse(buildCuotaPaymentData({ ...input, recordedBy: adminUid, source: 'junta', heldBy }));
  const ref = doc(organizationCuotaPaymentsCollection(getDb(), orgId));
  await setDoc(rawDoc(orgId, 'cuotaPayments', ref.id), { ...data, recordedAt: serverTimestamp() });
  return ref.id;
}

/**
 * A member says they paid ("He pagado") the cuota of a row they are or answer
 * for. It counts at once; an admin reverses it if the money never arrived.
 * The receipt photo, if any, uploads first and lands with the entry.
 */
export async function reportCuotaPayment(
  orgId: string,
  input: PaymentFields,
  uid: string,
  receipt: UploadableImage | null = null,
): Promise<string> {
  const data = CuotaPaymentDataSchema.parse(
    buildCuotaPaymentData({ ...input, recordedBy: uid, source: 'socio', heldBy: null, hasReceipt: receipt !== null }),
  );
  const ref = doc(organizationCuotaPaymentsCollection(getDb(), orgId));
  const url = receipt ? await uploadReceiptImage(orgId, uid, receipt) : null;
  const batch = writeBatch(getDb());
  batch.set(rawDoc(orgId, 'cuotaPayments', ref.id), { ...data, recordedAt: serverTimestamp() });
  if (url) {
    const receiptData = ReceiptDataSchema.parse({ url, uploadedBy: uid, uploadedAt: new Date() });
    batch.set(rawDoc(orgId, 'receipts', ref.id), { ...receiptData, uploadedAt: serverTimestamp() });
  }
  await batch.commit();
  return ref.id;
}

/**
 * A member the junta lets collect ("He cobrado"): cash taken in hand for a
 * socio, which stays in the collector's custody until an admin ticks it off.
 */
export async function collectCuotaPayment(
  orgId: string,
  input: Omit<PaymentFields, 'method'>,
  collectorUid: string,
): Promise<string> {
  const data = CuotaPaymentDataSchema.parse(
    buildCuotaPaymentData({ ...input, method: 'efectivo', recordedBy: collectorUid, source: 'cobrador', heldBy: collectorUid }),
  );
  const ref = doc(organizationCuotaPaymentsCollection(getDb(), orgId));
  await setDoc(rawDoc(orgId, 'cuotaPayments', ref.id), { ...data, recordedAt: serverTimestamp() });
  return ref.id;
}

/**
 * Admin: cancel a wrongly recorded payment with a reversing entry, dated today.
 * Its id is fixed by the payment's, so a payment can be reversed only once.
 */
export async function reverseCuotaPayment(
  orgId: string,
  payment: CuotaPayment,
  note: string | null,
  adminUid: string,
): Promise<void> {
  if (payment.kind !== 'payment') throw new Error('Only a payment can be reversed');
  const data = CuotaPaymentDataSchema.parse(
    buildCuotaReversalData(payment, { paidOn: madridDayKey(new Date()), note, recordedBy: adminUid }),
  );
  await setDoc(rawDoc(orgId, 'cuotaPayments', reversalIdFor(payment.id)), { ...data, recordedAt: serverTimestamp() });
}

// =============================================================================
// CUSTODY — cash in hand, reports to check, who may collect, receipts
// =============================================================================

/**
 * Every entry that holds cash, all periods (`heldBy` set) — custody runs
 * across periods until it is banked. An admin reads all of them; a collector
 * passes their own uid and reads only theirs.
 */
export function watchCuotaHeldPayments(
  orgId: string,
  holderUid: string | null,
  onNext: (rows: CuotaPayment[]) => void,
  onError: WatchError,
): Unwatch {
  const coll = organizationCuotaPaymentsCollection(getDb(), orgId);
  return watchQuery(query(coll, holderUid ? where('heldBy', '==', holderUid) : where('heldBy', '!=', null)), onNext, onError);
}

/** Admin: every payment a socio reported themself, all periods. */
export function watchCuotaReportedPayments(
  orgId: string,
  onNext: (rows: CuotaPayment[]) => void,
  onError: WatchError,
): Unwatch {
  return watchQuery(query(organizationCuotaPaymentsCollection(getDb(), orgId), where('source', '==', 'socio')), onNext, onError);
}

/** Admin: every reversal, all periods — what cancels a payment held or reported in another period. */
export function watchCuotaReversals(
  orgId: string,
  onNext: (rows: CuotaPayment[]) => void,
  onError: WatchError,
): Unwatch {
  return watchQuery(query(organizationCuotaPaymentsCollection(getDb(), orgId), where('kind', '==', 'reversal')), onNext, onError);
}

/** The admins' ticks: all of them for an admin, a collector's own cash for a collector. */
export function watchCuotaPaymentChecks(
  orgId: string,
  holderUid: string | null,
  onNext: (rows: CuotaPaymentCheck[]) => void,
  onError: WatchError,
): Unwatch {
  const coll = organizationCuotaPaymentChecksCollection(getDb(), orgId);
  return watchQuery(holderUid ? query(coll, where('heldBy', '==', holderUid)) : coll, onNext, onError);
}

/** Admin: tick payments off — cash ingresado, or a reported payment seen in the bank. */
export async function checkCuotaPayments(orgId: string, payments: readonly CuotaPayment[], adminUid: string): Promise<void> {
  const batch = writeBatch(getDb());
  for (const p of payments) {
    const data = CuotaPaymentCheckDataSchema.parse({ heldBy: p.heldBy, checkedBy: adminUid, checkedAt: new Date() });
    batch.set(rawDoc(orgId, 'cuotaPaymentChecks', p.id), { ...data, checkedAt: serverTimestamp() });
  }
  await batch.commit();
}

/** Admin: undo a tick. */
export async function uncheckCuotaPayment(orgId: string, paymentId: string): Promise<void> {
  await deleteDoc(rawDoc(orgId, 'cuotaPaymentChecks', paymentId));
}

/** Admin: the integrantes who may collect cash besides the junta. */
export function watchCuotaCollectors(
  orgId: string,
  onNext: (rows: CuotaCollector[]) => void,
  onError: WatchError,
): Unwatch {
  return watchQuery(organizationCuotaCollectorsCollection(getDb(), orgId), onNext, onError);
}

/** Whether this member may collect cash: their own doc, null when they may not. */
export function watchMyCuotaCollector(
  orgId: string,
  uid: string,
  onNext: (row: CuotaCollector | null) => void,
  onError: WatchError,
): Unwatch {
  return watchDoc(organizationCuotaCollectorDoc(getDb(), orgId, uid), onNext, onError);
}

/** Admin: let an integrante collect cash, or stop them. Cash they already hold stays theirs until ticked off. */
export async function setCuotaCollector(orgId: string, uid: string, enabled: boolean, adminUid: string): Promise<void> {
  if (!enabled) {
    await deleteDoc(rawDoc(orgId, 'cuotaCollectors', uid));
    return;
  }
  const data = CuotaCollectorDataSchema.parse({ enabledBy: adminUid, enabledAt: new Date() });
  await setDoc(rawDoc(orgId, 'cuotaCollectors', uid), { ...data, enabledAt: serverTimestamp() });
}

/** A payment's receipt photo — the admins and its uploader read it. */
export function watchReceipt(
  orgId: string,
  id: string,
  onNext: (row: Receipt | null) => void,
  onError: WatchError,
): Unwatch {
  return watchDoc(organizationReceiptDoc(getDb(), orgId, id), onNext, onError);
}

// =============================================================================
// REMINDERS — written by the sendCuotaReminders job
// =============================================================================

/** Admin: the reminders sent for one period. */
export function watchCuotaPeriodReminders(
  orgId: string,
  periodKey: string,
  onNext: (rows: CuotaReminder[]) => void,
  onError: WatchError,
): Unwatch {
  return watchQuery(query(organizationCuotaRemindersCollection(getDb(), orgId), where('periodKey', '==', periodKey)), onNext, onError);
}

/**
 * The junta's view of the cuota's age bands for one period: each socio's
 * age-resolved tier and who changes band this year, from the
 * `getCuotaAgeTiers` callable. Birth years stay on the server.
 */
export async function fetchCuotaAgeTiers(orgId: string, periodKey: string): Promise<GetCuotaAgeTiersResult> {
  const fn = getCallable<GetCuotaAgeTiersInput, GetCuotaAgeTiersResult>('getCuotaAgeTiers');
  return (await fn({ orgId, periodKey })).data;
}
