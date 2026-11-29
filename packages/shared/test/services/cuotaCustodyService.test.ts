// vi.mock factories fake the firebase/firestore SDK shape.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/firebase', () => ({ getDb: vi.fn(() => ({})) }));
vi.mock('../../src/firebase/refs/client', () => ({
  organizationCuotaSettingsDoc: vi.fn(),
  organizationCuotaAssignmentDoc: vi.fn(),
  organizationCuotaAssignmentsCollection: vi.fn(),
  organizationCuotaPaymentsCollection: vi.fn((_db, orgId: string) => ({ _coll: `organizations/${orgId}/cuotaPayments` })),
  organizationCuotaRemindersCollection: vi.fn(),
  organizationCuotaCollectorDoc: vi.fn((_db, orgId: string, uid: string) => ({ _path: `organizations/${orgId}/cuotaCollectors/${uid}` })),
  organizationCuotaCollectorsCollection: vi.fn((_db, orgId: string) => ({ _coll: `organizations/${orgId}/cuotaCollectors` })),
  organizationCuotaPaymentChecksCollection: vi.fn((_db, orgId: string) => ({ _coll: `organizations/${orgId}/cuotaPaymentChecks` })),
  organizationReceiptDoc: vi.fn((_db, orgId: string, id: string) => ({ _path: `organizations/${orgId}/receipts/${id}` })),
  organizationCuotaWriteDoc: vi.fn((_db, orgId: string, coll: string, id: string) => ({ _path: `organizations/${orgId}/${coll}/${id}` })),
}));
const batch = { set: vi.fn<(ref: unknown, data: unknown) => void>(), commit: vi.fn().mockResolvedValue(undefined) };
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(() => ({ id: 'new-payment' })),
  query: vi.fn((coll: unknown, ...clauses: unknown[]) => ({ coll, clauses })),
  where: vi.fn((field: string, op: string, value: unknown) => ({ field, op, value })),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
  setDoc: vi.fn(),
  deleteDoc: vi.fn(),
  writeBatch: vi.fn(() => batch),
  onSnapshot: vi.fn(),
}));
vi.mock('../../src/services/watch', () => ({
  watchQuery: vi.fn(() => () => undefined),
  watchDoc: vi.fn(() => () => undefined),
  watchDocsByIds: vi.fn(),
  watchMerged: vi.fn(),
}));
vi.mock('../../src/services/imageService', () => ({
  uploadReceiptImage: vi.fn().mockResolvedValue('https://example.test/receipt.png'),
}));

import { deleteDoc, setDoc } from 'firebase/firestore';
import { watchDoc, watchQuery } from '../../src/services/watch';
import { uploadReceiptImage, type UploadableImage } from '../../src/services/imageService';
import {
  checkCuotaPayments,
  collectCuotaPayment,
  reportCuotaPayment,
  setCuotaCollector,
  uncheckCuotaPayment,
  watchCuotaCollectors,
  watchCuotaHeldPayments,
  watchCuotaPaymentChecks,
  watchCuotaReportedPayments,
  watchCuotaReversals,
  watchMyCuotaCollector,
  watchReceipt,
  type CuotaPayment,
} from '../../src/services/cuotaService';
import { refPath } from '../helpers/sdkFakes';

const fields = { socioId: 's1', periodKey: '2026', amountCents: 3000, method: 'bizum' as const, paidOn: '2026-02-20', note: '' };
const image = { filename: 'r.png' } as UploadableImage;
const noop = () => undefined;

const batchSet = (i: number) => {
  const [ref, data] = batch.set.mock.calls[i];
  return { path: refPath(ref), data: data as Record<string, unknown> };
};
const watchedQuery = () => vi.mocked(watchQuery).mock.calls[0][0] as unknown as { coll: { _coll: string }; clauses: unknown[] };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('cuotaService custody writes', () => {
  it('reportCuotaPayment writes a socio entry, with no receipt when none is given', async () => {
    const id = await reportCuotaPayment('org1', fields, 'u1');
    expect(id).toBe('new-payment');
    expect(uploadReceiptImage).not.toHaveBeenCalled();
    expect(batch.set).toHaveBeenCalledTimes(1);
    const { path, data } = batchSet(0);
    expect(path).toBe('organizations/org1/cuotaPayments/new-payment');
    expect(data).toMatchObject({ source: 'socio', heldBy: null, hasReceipt: false, recordedBy: 'u1', recordedAt: 'SERVER_TS' });
    expect(batch.commit).toHaveBeenCalled();
  });

  it('reportCuotaPayment uploads the receipt first and keeps its URL on a private doc in the same batch', async () => {
    await reportCuotaPayment('org1', fields, 'u1', image);
    expect(uploadReceiptImage).toHaveBeenCalledWith('org1', 'u1', image);
    expect(batchSet(0).data).toMatchObject({ hasReceipt: true });
    const receipt = batchSet(1);
    expect(receipt.path).toBe('organizations/org1/receipts/new-payment');
    expect(receipt.data).toMatchObject({ url: 'https://example.test/receipt.png', uploadedBy: 'u1', uploadedAt: 'SERVER_TS' });
  });

  it('collectCuotaPayment records cash held by the collector', async () => {
    await collectCuotaPayment('org1', { socioId: 's1', periodKey: '2026', amountCents: 3000, paidOn: '2026-02-20', note: '' }, 'c1');
    const [ref, data] = vi.mocked(setDoc).mock.calls[0];
    expect(refPath(ref)).toBe('organizations/org1/cuotaPayments/new-payment');
    expect(data).toMatchObject({ method: 'efectivo', source: 'cobrador', heldBy: 'c1', hasReceipt: false, recordedBy: 'c1' });
  });

  it('checkCuotaPayments ticks each payment off, copying who held the cash', async () => {
    const p = (id: string, heldBy: string | null) => ({ id, heldBy }) as CuotaPayment;
    await checkCuotaPayments('org1', [p('a', 'c1'), p('b', null)], 'admin1');
    expect(batchSet(0)).toEqual({ path: 'organizations/org1/cuotaPaymentChecks/a', data: { heldBy: 'c1', checkedBy: 'admin1', checkedAt: 'SERVER_TS' } });
    expect(batchSet(1).data).toMatchObject({ heldBy: null });
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });

  it('uncheckCuotaPayment deletes the tick', async () => {
    await uncheckCuotaPayment('org1', 'a');
    expect(refPath(vi.mocked(deleteDoc).mock.calls[0][0])).toBe('organizations/org1/cuotaPaymentChecks/a');
  });

  it('setCuotaCollector writes the collector doc on, deletes it off', async () => {
    await setCuotaCollector('org1', 'm1', true, 'admin1');
    const [ref, data] = vi.mocked(setDoc).mock.calls[0];
    expect(refPath(ref)).toBe('organizations/org1/cuotaCollectors/m1');
    expect(data).toEqual({ enabledBy: 'admin1', enabledAt: 'SERVER_TS' });
    await setCuotaCollector('org1', 'm1', false, 'admin1');
    expect(refPath(vi.mocked(deleteDoc).mock.calls[0][0])).toBe('organizations/org1/cuotaCollectors/m1');
  });
});

describe('cuotaService custody reads', () => {
  it('watchCuotaHeldPayments reads all held cash for an admin', () => {
    watchCuotaHeldPayments('org1', null, noop, noop);
    expect(watchedQuery().clauses).toEqual([{ field: 'heldBy', op: '!=', value: null }]);
  });

  it('watchCuotaHeldPayments reads only their own cash for a collector', () => {
    watchCuotaHeldPayments('org1', 'c1', noop, noop);
    expect(watchedQuery().clauses).toEqual([{ field: 'heldBy', op: '==', value: 'c1' }]);
  });

  it('watchCuotaReportedPayments and watchCuotaReversals filter the ledger', () => {
    watchCuotaReportedPayments('org1', noop, noop);
    watchCuotaReversals('org1', noop, noop);
    const calls = vi.mocked(watchQuery).mock.calls.map((c) => (c[0] as unknown as { clauses: unknown[] }).clauses);
    expect(calls).toEqual([[{ field: 'source', op: '==', value: 'socio' }], [{ field: 'kind', op: '==', value: 'reversal' }]]);
  });

  it('watchCuotaPaymentChecks reads every tick for an admin, a holder\'s own for a collector', () => {
    watchCuotaPaymentChecks('org1', null, noop, noop);
    expect(vi.mocked(watchQuery).mock.calls[0][0]).toEqual({ _coll: 'organizations/org1/cuotaPaymentChecks' });
    watchCuotaPaymentChecks('org1', 'c1', noop, noop);
    expect((vi.mocked(watchQuery).mock.calls[1][0] as unknown as { clauses: unknown[] }).clauses).toEqual([
      { field: 'heldBy', op: '==', value: 'c1' },
    ]);
  });

  it('watchCuotaCollectors, watchMyCuotaCollector and watchReceipt read their docs', () => {
    watchCuotaCollectors('org1', noop, noop);
    expect(vi.mocked(watchQuery).mock.calls[0][0]).toEqual({ _coll: 'organizations/org1/cuotaCollectors' });
    watchMyCuotaCollector('org1', 'm1', noop, noop);
    watchReceipt('org1', 'p1', noop, noop);
    expect(vi.mocked(watchDoc).mock.calls.map((c) => refPath(c[0]))).toEqual([
      'organizations/org1/cuotaCollectors/m1',
      'organizations/org1/receipts/p1',
    ]);
  });
});
