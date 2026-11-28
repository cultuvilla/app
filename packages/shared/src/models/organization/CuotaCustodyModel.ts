import { z } from 'zod';
import type { CuotaPaymentData } from './CuotaDataModel';

/**
 * A member the junta lets collect cuotas in cash, at `cuotaCollectors/{uid}`.
 * Admins always can; a doc here extends it to one more integrante.
 */
export const CuotaCollectorDataSchema = z.object({
  enabledBy: z.string(),
  enabledAt: z.date(),
});
export type CuotaCollectorData = z.infer<typeof CuotaCollectorDataSchema>;

/**
 * An admin's tick on a payment, at `cuotaPaymentChecks/{paymentId}`: for cash
 * in someone's custody it means *ingresado* (the custody ends); for a payment
 * a socio reported it means *seen in the bank*. `heldBy` copies the payment's
 * so a collector can read the ticks on their own cash. Deleting it undoes it.
 */
export const CuotaPaymentCheckDataSchema = z.object({
  heldBy: z.string().nullable(),
  checkedBy: z.string(),
  checkedAt: z.date(),
});
export type CuotaPaymentCheckData = z.infer<typeof CuotaPaymentCheckDataSchema>;


/**
 * A receipt photo, at `organizations/{orgId}/receipts/{id}` — the id is the
 * payment's (or, later, the expense's) it backs. Its download URL lives here
 * and not on the payment, so a collector who reads the period's payments
 * never sees someone else's Bizum screenshot: admins and the uploader only.
 */
export const ReceiptDataSchema = z.object({
  url: z.string().url().max(2000),
  uploadedBy: z.string(),
  uploadedAt: z.date(),
});
export type ReceiptData = z.infer<typeof ReceiptDataSchema>;

type Payment = CuotaPaymentData & { id: string };

export interface CashHolding {
  holderUid: string;
  cents: number;
  /** Oldest first. */
  payments: Payment[];
}

function isOpen(p: Payment, reversedIds: ReadonlySet<string>, checkedIds: ReadonlySet<string>): boolean {
  return p.kind === 'payment' && !reversedIds.has(p.id) && !checkedIds.has(p.id);
}

/**
 * The cash each member holds: every payment in their custody that was neither
 * reversed nor ticked off as ingresado. Largest balance first.
 */
export function cashByHolder(
  payments: readonly Payment[],
  reversedIds: ReadonlySet<string>,
  checkedIds: ReadonlySet<string>,
): CashHolding[] {
  const byHolder = new Map<string, CashHolding>();
  for (const p of payments) {
    if (!p.heldBy || !isOpen(p, reversedIds, checkedIds)) continue;
    const h = byHolder.get(p.heldBy) ?? { holderUid: p.heldBy, cents: 0, payments: [] };
    h.cents += p.amountCents;
    h.payments.push(p);
    byHolder.set(p.heldBy, h);
  }
  const holdings = [...byHolder.values()];
  for (const h of holdings) h.payments.sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());
  return holdings.sort((a, b) => b.cents - a.cents || a.holderUid.localeCompare(b.holderUid));
}

/** The payments socios reported themselves that no admin has ticked or reversed yet. Oldest first. */
export function reportsToCheck(
  payments: readonly Payment[],
  reversedIds: ReadonlySet<string>,
  checkedIds: ReadonlySet<string>,
): Payment[] {
  return payments
    .filter((p) => p.source === 'socio' && isOpen(p, reversedIds, checkedIds))
    .sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());
}
