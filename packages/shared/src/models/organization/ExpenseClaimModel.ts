import { z } from 'zod';
import { DayKeySchema } from '../municipality/FiestaBlockModel';
import { MAX_LEDGER_CENTS } from './RecordsDataModel';

/**
 * A "gasto adelantado": something an integrante paid for the group out of
 * their own pocket, at `organizations/{orgId}/expenseClaims/{claimId}`. It
 * spends the group's money, so it counts only once an admin approves it
 * (decided 2026-11-28, user): approval writes the `ledgerEntries` expense in
 * the same batch and records its id here, and the claim then stays owed to the
 * member until an admin marks it repaid. The receipt photo, if any, is
 * `receipts/{claimId}`, readable by the admins and the member.
 *
 *   pending → approved → repaid
 *   pending → rejected
 */
export const ExpenseClaimStatusSchema = z.enum(['pending', 'approved', 'rejected', 'repaid']);
export type ExpenseClaimStatus = z.infer<typeof ExpenseClaimStatusSchema>;

export const ExpenseClaimDataSchema = z.object({
  claimantUid: z.string(),
  amountCents: z.number().int().min(1).max(MAX_LEDGER_CENTS),
  /** What was bought. */
  concept: z.string().min(1).max(200),
  /** The day it was paid (Madrid). */
  on: DayKeySchema,
  hasReceipt: z.boolean(),
  status: ExpenseClaimStatusSchema,
  /** The ledger expense the approval wrote. */
  ledgerEntryId: z.string().nullable(),
  decidedBy: z.string().nullable(),
  decidedAt: z.date().nullable(),
  repaidBy: z.string().nullable(),
  repaidAt: z.date().nullable(),
  createdAt: z.date(),
});
export type ExpenseClaimData = z.infer<typeof ExpenseClaimDataSchema>;

export interface ExpenseClaimInput {
  claimantUid: string;
  amountCents: number;
  concept: string;
  on: string;
  hasReceipt?: boolean;
  createdAt?: Date;
}

export function buildExpenseClaimData(input: ExpenseClaimInput): ExpenseClaimData {
  return {
    claimantUid: input.claimantUid,
    amountCents: input.amountCents,
    concept: input.concept.trim(),
    on: input.on,
    hasReceipt: input.hasReceipt ?? false,
    status: 'pending',
    ledgerEntryId: null,
    decidedBy: null,
    decidedAt: null,
    repaidBy: null,
    repaidAt: null,
    createdAt: input.createdAt ?? new Date(),
  };
}

/** The ledger concept an approved claim books: what was bought and who advanced it. */
export function expenseClaimLedgerConcept(concept: string, claimantName: string): string {
  return `${concept} (adelantado por ${claimantName})`.slice(0, 200);
}

/** What the group still owes each member: approved claims not yet repaid, largest first. */
export function owedByClaimant<T extends Pick<ExpenseClaimData, 'claimantUid' | 'amountCents' | 'status'>>(
  claims: readonly T[],
): { claimantUid: string; cents: number; claims: T[] }[] {
  const by = new Map<string, { claimantUid: string; cents: number; claims: T[] }>();
  for (const c of claims) {
    if (c.status !== 'approved') continue;
    const row = by.get(c.claimantUid) ?? { claimantUid: c.claimantUid, cents: 0, claims: [] };
    row.cents += c.amountCents;
    row.claims.push(c);
    by.set(c.claimantUid, row);
  }
  return [...by.values()].sort((a, b) => b.cents - a.cents || a.claimantUid.localeCompare(b.claimantUid));
}
