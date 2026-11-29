import { describe, it, expect } from 'vitest';
import { buildCuotaPaymentData, buildCuotaReversalData } from '../../src/models/organization/CuotaDataModel';
import { cashByHolder, reportsToCheck } from '../../src/models/organization/CuotaCustodyModel';

const at = (n: number) => new Date(Date.UTC(2026, 1, n));
const entry = (id: string, over: Partial<Parameters<typeof buildCuotaPaymentData>[0]> = {}) => ({
  id,
  ...buildCuotaPaymentData({ socioId: 's', periodKey: '2026', amountCents: 3000, method: 'efectivo', paidOn: '2026-02-01', recordedBy: 'u', ...over }),
});

describe('cashByHolder', () => {
  it('sums the open cash per holder, largest first, leaving out reversed and ingresado entries', () => {
    const payments = [
      entry('a', { heldBy: 'ana', recordedAt: at(2) }),
      entry('b', { heldBy: 'ana', recordedAt: at(1), amountCents: 1000 }),
      entry('c', { heldBy: 'ben', amountCents: 5000 }),
      entry('d', { heldBy: 'ben' }),
      entry('e', { heldBy: 'ana' }),
      entry('f'),
    ];
    const holdings = cashByHolder(payments, new Set(['d']), new Set(['e']));
    expect(holdings.map((h) => [h.holderUid, h.cents])).toEqual([['ben', 5000], ['ana', 4000]]);
    expect(holdings[1].payments.map((p) => p.id)).toEqual(['b', 'a']);
  });

  it('never counts a reversal as cash', () => {
    const p = entry('a', { heldBy: 'ana' });
    const rev = { id: 'rev_a', ...buildCuotaReversalData(p, { paidOn: '2026-02-02', recordedBy: 'u' }) };
    expect(rev.heldBy).toBeNull();
    expect(cashByHolder([p, { ...rev, heldBy: 'ana' }], new Set(['a']), new Set())).toEqual([]);
  });
});

describe('reportsToCheck', () => {
  it('lists the socios’ own reports nobody ticked or reversed, oldest first', () => {
    const payments = [
      entry('x', { source: 'socio', recordedAt: at(3) }),
      entry('y', { source: 'socio', recordedAt: at(1) }),
      entry('z', { source: 'socio' }),
      entry('w', { source: 'socio' }),
      entry('j'),
    ];
    expect(reportsToCheck(payments, new Set(['z']), new Set(['w'])).map((p) => p.id)).toEqual(['y', 'x']);
  });
});

describe('payment defaults', () => {
  it('reads an entry saved before self-reporting as the junta’s, with no custody or receipt', async () => {
    const { CuotaPaymentDataSchema } = await import('../../src/models/organization/CuotaDataModel');
    const legacy = { socioId: 's', periodKey: '2026', kind: 'payment', reversesId: null, amountCents: 100, method: 'bizum', paidOn: '2026-01-01', note: null, recordedBy: 'u', recordedAt: new Date() };
    expect(CuotaPaymentDataSchema.parse(legacy)).toMatchObject({ source: 'junta', heldBy: null, hasReceipt: false });
  });
});
