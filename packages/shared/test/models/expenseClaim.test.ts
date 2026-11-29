import { describe, it, expect } from 'vitest';
import {
  buildExpenseClaimData,
  ExpenseClaimDataSchema,
  expenseClaimLedgerConcept,
  owedByClaimant,
} from '../../src/models/organization/ExpenseClaimModel';

describe('expense claims', () => {
  it('builds a pending claim with nothing decided', () => {
    const c = buildExpenseClaimData({ claimantUid: 'u', amountCents: 100, concept: '  Pan ', on: '2026-11-20' });
    expect(ExpenseClaimDataSchema.parse(c)).toMatchObject({ concept: 'Pan', status: 'pending', ledgerEntryId: null, hasReceipt: false });
  });

  it('books the concept with who advanced it, within the ledger limit', () => {
    expect(expenseClaimLedgerConcept('Leña', 'Ana')).toBe('Leña (adelantado por Ana)');
    expect(expenseClaimLedgerConcept('x'.repeat(200), 'Ana')).toHaveLength(200);
  });

  it('owes each member their approved claims only, largest first', () => {
    const c = (claimantUid: string, amountCents: number, status: 'pending' | 'approved' | 'repaid' | 'rejected') => ({ claimantUid, amountCents, status });
    const owed = owedByClaimant([c('ana', 100, 'approved'), c('ana', 50, 'approved'), c('ben', 500, 'approved'), c('ben', 9, 'repaid'), c('cai', 7, 'pending'), c('dan', 3, 'rejected')]);
    expect(owed.map((o) => [o.claimantUid, o.cents])).toEqual([['ben', 500], ['ana', 150]]);
  });
});
