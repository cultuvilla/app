// vi.mock factories fake the firebase/firestore SDK shape.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/firebase', () => ({ getDb: vi.fn(() => ({})) }));
vi.mock('../../src/firebase/refs/client', () => ({
  organizationExpenseClaimsCollection: vi.fn((_db, orgId: string) => ({ _coll: `organizations/${orgId}/expenseClaims` })),
  organizationLedgerEntriesCollection: vi.fn((_db, orgId: string) => ({ _coll: `organizations/${orgId}/ledgerEntries` })),
  organizationRecordsWriteDoc: vi.fn((_db, orgId: string, coll: string, id: string) => ({ _path: `organizations/${orgId}/${coll}/${id}` })),
}));
const batch = {
  set: vi.fn<(ref: unknown, data: unknown) => void>(),
  update: vi.fn<(ref: unknown, data: unknown) => void>(),
  commit: vi.fn().mockResolvedValue(undefined),
};
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((coll: { _coll: string }) => ({ id: coll._coll.endsWith('ledgerEntries') ? 'entry1' : 'claim1' })),
  query: vi.fn((coll: unknown, ...clauses: unknown[]) => ({ coll, clauses })),
  where: vi.fn((field: string, op: string, value: unknown) => ({ field, op, value })),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
  writeBatch: vi.fn(() => batch),
}));
vi.mock('../../src/services/watch', () => ({ watchQuery: vi.fn(() => () => undefined) }));
vi.mock('../../src/services/imageService', () => ({
  uploadReceiptImage: vi.fn().mockResolvedValue('https://example.test/ticket.png'),
}));

import { watchQuery } from '../../src/services/watch';
import { uploadReceiptImage, type UploadableImage } from '../../src/services/imageService';
import {
  approveExpenseClaim,
  markExpenseClaimRepaid,
  rejectExpenseClaim,
  submitExpenseClaim,
  watchExpenseClaims,
  watchMyExpenseClaims,
  type ExpenseClaim,
} from '../../src/services/expenseClaimService';
import { refPath } from '../helpers/sdkFakes';

const call = (fn: typeof batch.set, i = 0) => {
  const [ref, data] = fn.mock.calls[i];
  return { path: refPath(ref), data: data as Record<string, unknown> };
};
const noop = () => undefined;
const input = { amountCents: 1250, concept: 'Hielo para la merienda', on: '2026-08-14' };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('expenseClaimService', () => {
  it('watchExpenseClaims reads every claim; watchMyExpenseClaims only the member\'s own', () => {
    watchExpenseClaims('org1', noop, noop);
    expect(vi.mocked(watchQuery).mock.calls[0][0]).toEqual({ _coll: 'organizations/org1/expenseClaims' });
    watchMyExpenseClaims('org1', 'u1', noop, noop);
    expect((vi.mocked(watchQuery).mock.calls[1][0] as unknown as { clauses: unknown[] }).clauses).toEqual([
      { field: 'claimantUid', op: '==', value: 'u1' },
    ]);
  });

  it('submitExpenseClaim writes a pending claim, with no receipt when none is given', async () => {
    await expect(submitExpenseClaim('org1', input, 'u1')).resolves.toBe('claim1');
    expect(uploadReceiptImage).not.toHaveBeenCalled();
    expect(batch.set).toHaveBeenCalledTimes(1);
    const { path, data } = call(batch.set);
    expect(path).toBe('organizations/org1/expenseClaims/claim1');
    expect(data).toMatchObject({ claimantUid: 'u1', status: 'pending', hasReceipt: false, amountCents: 1250, createdAt: 'SERVER_TS' });
  });

  it('submitExpenseClaim uploads the ticket and keeps its URL on the private receipt doc', async () => {
    const image = { filename: 't.png' } as UploadableImage;
    await submitExpenseClaim('org1', input, 'u1', image);
    expect(uploadReceiptImage).toHaveBeenCalledWith('org1', 'u1', image);
    expect(call(batch.set, 0).data).toMatchObject({ hasReceipt: true });
    expect(call(batch.set, 1)).toMatchObject({
      path: 'organizations/org1/receipts/claim1',
      data: { url: 'https://example.test/ticket.png', uploadedBy: 'u1', uploadedAt: 'SERVER_TS' },
    });
  });

  it('approveExpenseClaim books the expense and approves the claim in one batch', async () => {
    const claim = { id: 'claim1', status: 'pending', ...input } as ExpenseClaim;
    await approveExpenseClaim('org1', claim, 'Ana', 'admin1');
    const entry = call(batch.set);
    expect(entry.path).toBe('organizations/org1/ledgerEntries/entry1');
    expect(entry.data).toMatchObject({ kind: 'expense', amountCents: 1250, on: '2026-08-14', recordedBy: 'admin1' });
    expect(String(entry.data.concept)).toContain('Ana');
    expect(call(batch.update)).toEqual({
      path: 'organizations/org1/expenseClaims/claim1',
      data: { status: 'approved', ledgerEntryId: 'entry1', decidedBy: 'admin1', decidedAt: 'SERVER_TS' },
    });
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });

  it('approveExpenseClaim refuses a claim that is no longer pending', async () => {
    await expect(approveExpenseClaim('org1', { id: 'c', status: 'approved' } as ExpenseClaim, 'Ana', 'a')).rejects.toThrow();
    expect(batch.commit).not.toHaveBeenCalled();
  });

  it('rejectExpenseClaim and markExpenseClaimRepaid move the claim on', async () => {
    await rejectExpenseClaim('org1', 'c1', 'admin1');
    expect(call(batch.update, 0).data).toEqual({ status: 'rejected', decidedBy: 'admin1', decidedAt: 'SERVER_TS' });
    await markExpenseClaimRepaid('org1', 'c2', 'admin1');
    expect(call(batch.update, 1)).toEqual({
      path: 'organizations/org1/expenseClaims/c2',
      data: { status: 'repaid', repaidBy: 'admin1', repaidAt: 'SERVER_TS' },
    });
  });
});
