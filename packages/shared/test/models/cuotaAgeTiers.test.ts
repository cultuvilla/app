import { describe, it, expect } from 'vitest';
import {
  buildCuotaSettingsData,
  CuotaSettingsDataSchema,
  type CuotaAssignmentData,
  type CuotaSettingsData,
} from '../../src/models/organization/CuotaDataModel';
import {
  ageTierChanges,
  ageTierIdFor,
  cuotaAgeBandInvalid,
  effectiveTierId,
  hasAgeTiers,
  resolveAgeTiers,
} from '../../src/models/organization/cuotaAgeTiers';
import { computeCuotaStatuses, owedCents, type CuotaSocio } from '../../src/models/organization/cuotaStatus';

// La Anduela: 6 € until the year the socio turns 16, then the general 12 €.
const settings = (over: Partial<CuotaSettingsData> = {}): CuotaSettingsData =>
  buildCuotaSettingsData({
    amountCents: 1200,
    periodicity: 'yearly',
    dueMonth: 3,
    dueDay: 1,
    graceDays: 0,
    startPeriod: '2020',
    tiers: [
      { id: 'inf', name: 'Infantil', amountCents: 600, coversPersonas: false, ageFrom: null, ageUntil: 16 },
      { id: 'jub', name: 'Jubilados', amountCents: 800, coversPersonas: false, ageFrom: 65, ageUntil: null },
      { id: 'fam', name: 'Familiar', amountCents: 3000, coversPersonas: true },
    ],
    configuredBy: 'admin',
    ...over,
  });

const assignment = (over: Partial<CuotaAssignmentData>): CuotaAssignmentData => ({
  tierId: null,
  exempt: false,
  customAmountCents: null,
  updatedBy: 'admin',
  updatedAt: new Date(),
  ...over,
});

const socio = (id: string, over: Partial<CuotaSocio> = {}): CuotaSocio => ({
  id,
  kind: 'member',
  displayName: id,
  uid: id,
  responsibleUid: null,
  adminTitle: null,
  altaAt: new Date('2020-01-10T10:00:00Z'),
  bajaAt: null,
  ...over,
});

describe('age bands', () => {
  const { tiers } = settings();

  it('counts the age reached in the period year, with no proration', () => {
    expect(ageTierIdFor(tiers, 2011, '2026')).toBe('inf'); // turns 15
    expect(ageTierIdFor(tiers, 2010, '2026')).toBeNull(); // turns 16 this year: general
    expect(ageTierIdFor(tiers, 2010, '2026-01')).toBeNull(); // every month of that year
    expect(ageTierIdFor(tiers, 2010, '2025-12')).toBe('inf');
  });

  it('places a lower bound too, and nobody outside every band', () => {
    expect(ageTierIdFor(tiers, 1961, '2026')).toBe('jub'); // turns 65
    expect(ageTierIdFor(tiers, 1962, '2026')).toBeNull();
  });

  it('knows a cuota with no age rule', () => {
    expect(hasAgeTiers(settings())).toBe(true);
    expect(hasAgeTiers(settings({ tiers: [] }))).toBe(false);
  });

  it('reads a settings doc saved before age bands existed', () => {
    const raw = { ...settings(), tiers: [{ id: 'jub', name: 'Jubilados', amountCents: 800, yearAmounts: [], coversPersonas: false }] };
    const parsed = CuotaSettingsDataSchema.parse(raw);
    expect(parsed.tiers[0]).toMatchObject({ ageFrom: null, ageUntil: null });
  });

  it('refuses a band that ends before it starts', () => {
    expect(cuotaAgeBandInvalid(null, 16)).toBe(false);
    expect(cuotaAgeBandInvalid(65, null)).toBe(false);
    expect(cuotaAgeBandInvalid(16, 16)).toBe(true);
    expect(cuotaAgeBandInvalid(20, 10)).toBe(true);
  });
});

describe('a price set by hand wins', () => {
  const { tiers } = settings();

  it('the age decides between the age tiers and the general cuota', () => {
    expect(effectiveTierId(tiers, undefined, 'inf')).toBe('inf');
    expect(effectiveTierId(tiers, assignment({}), 'inf')).toBe('inf');
    // A hand pick of an age tier is only the fallback: the socio grows out of it.
    expect(effectiveTierId(tiers, assignment({ tierId: 'inf' }), null)).toBeNull();
  });

  it('a tier without an age rule stays', () => {
    expect(effectiveTierId(tiers, assignment({ tierId: 'fam' }), 'inf')).toBe('fam');
  });

  it('without a birth year the hand assignment is what counts', () => {
    expect(effectiveTierId(tiers, assignment({ tierId: 'inf' }), undefined)).toBe('inf');
    expect(effectiveTierId(tiers, undefined, undefined)).toBeNull();
  });

  it('an exemption and a custom amount never move', () => {
    const s = settings();
    expect(owedCents(s, assignment({ exempt: true }), '2026', 'inf')).toBe(0);
    expect(owedCents(s, assignment({ customAmountCents: 1000 }), '2026', 'inf')).toBe(1000);
    expect(owedCents(s, assignment({ tierId: 'inf' }), '2026', null)).toBe(1200);
    expect(owedCents(s, undefined, '2026', 'inf')).toBe(600);
  });
});

describe('resolving a roster', () => {
  const s = settings();

  it('resolves only socios with a birth year', () => {
    expect(resolveAgeTiers(s, { kid: 2015, teen: 2010, nobody: undefined }, '2026')).toEqual({ kid: 'inf', teen: null });
  });

  it('resolves nothing for a cuota without age bands', () => {
    expect(resolveAgeTiers(settings({ tiers: [] }), { kid: 2015 }, '2026')).toEqual({});
  });

  it('computes the statuses with the age tier', () => {
    const statuses = computeCuotaStatuses({
      settings: s,
      periodKey: '2026',
      today: '2026-02-01',
      socios: [socio('kid'), socio('teen'), socio('typed', { kind: 'typed', uid: null })],
      assignments: { typed: assignment({ tierId: 'inf' }) },
      payments: [],
      ageTierIds: { kid: 'inf', teen: null },
    });
    expect(Object.fromEntries(statuses.map((x) => [x.socioId, x.owedCents]))).toEqual({ kid: 600, teen: 1200, typed: 600 });
  });

  it('lists who changes price this year, never someone whose price is set by hand', () => {
    const years = { teen: 2010, kid: 2015, retiree: 1961, fam: 2010 };
    const assignments = { fam: assignment({ tierId: 'fam' }) };
    expect(ageTierChanges(s, years, assignments, '2026').sort()).toEqual(['retiree', 'teen']);
    expect(ageTierChanges(s, years, assignments, '2026-07').sort()).toEqual(['retiree', 'teen']);
  });
});
