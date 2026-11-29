import { describe, expect, it } from 'vitest';
import {
  ageOnDay,
  buildEventData,
  buildEventPrices,
  buildRegistrationData,
  EventDataSchema,
  eventIncome,
  eventPriceLines,
  eventPriceTiers,
  madridYearBounds,
  EventPricesSchema,
  RegistrationDataSchema,
  resolveEventPrice,
  type EventPrices,
} from '../../../src/models/event';

const PRICES: EventPrices = { orgId: 'org1', socioCents: 0, adultCents: 1500, childCents: 800, childUpToAge: 12 };

describe('ageOnDay', () => {
  it('counts whole years on the day', () => {
    expect(ageOnDay({ year: 2014, month: 12, day: 12 }, '2026-12-12')).toBe(12);
    expect(ageOnDay({ year: 2014, month: 12, day: 13 }, '2026-12-12')).toBe(11);
    expect(ageOnDay({ year: 2014, month: 11, day: null }, '2026-12-12')).toBe(12);
  });

  it('reads an unknown month or day as already past — the older reading', () => {
    expect(ageOnDay({ year: 2014, month: null, day: null }, '2026-01-01')).toBe(12);
    expect(ageOnDay({ year: 2014, month: 1, day: null }, '2026-01-01')).toBe(12);
  });

  it('is null without a year', () => {
    expect(ageOnDay(null, '2026-12-12')).toBeNull();
    expect(ageOnDay({ year: null, month: 3, day: 4 }, '2026-12-12')).toBeNull();
  });
});

describe('resolveEventPrice', () => {
  it('a socio pays the socio price at any age', () => {
    expect(resolveEventPrice(PRICES, { isSocio: true, age: 40 })).toEqual({ tier: 'socio', cents: 0 });
    expect(resolveEventPrice(PRICES, { isSocio: true, age: 5 })).toEqual({ tier: 'socio', cents: 0 });
  });

  it('a non-socio child pays the child price up to and including the age', () => {
    expect(resolveEventPrice(PRICES, { isSocio: false, age: 12 })).toEqual({ tier: 'child', cents: 800 });
    expect(resolveEventPrice(PRICES, { isSocio: false, age: 13 })).toEqual({ tier: 'adult', cents: 1500 });
  });

  it('an unknown age never earns the child price', () => {
    expect(resolveEventPrice(PRICES, { isSocio: false, age: null })).toEqual({ tier: 'adult', cents: 1500 });
  });

  it('takes the cheapest tier: a reduced socio price above the child price leaves a socio child on the child price', () => {
    const prices = { ...PRICES, socioCents: 1000 };
    expect(resolveEventPrice(prices, { isSocio: true, age: 8 })).toEqual({ tier: 'child', cents: 800 });
    expect(resolveEventPrice(prices, { isSocio: true, age: 30 })).toEqual({ tier: 'socio', cents: 1000 });
  });

  it('breaks a tie towards socio, then child', () => {
    const prices = { ...PRICES, socioCents: 800 };
    expect(resolveEventPrice(prices, { isSocio: true, age: 8 })).toEqual({ tier: 'socio', cents: 800 });
  });

  it('a socio gets nothing special on an event with no socio price', () => {
    const prices = { ...PRICES, socioCents: null };
    expect(resolveEventPrice(prices, { isSocio: true, age: 40 })).toEqual({ tier: 'adult', cents: 1500 });
  });
});

describe('buildEventPrices', () => {
  it('drops a half child price and a socio price without a group', () => {
    expect(buildEventPrices({ adultCents: 500, childCents: 200 })).toEqual({
      orgId: null,
      socioCents: null,
      adultCents: 500,
      childCents: null,
      childUpToAge: null,
    });
    expect(buildEventPrices({ adultCents: 500, socioCents: 0 }).socioCents).toBeNull();
    expect(buildEventPrices({ ...PRICES })).toEqual(PRICES);
  });
});

describe('EventPricesSchema', () => {
  it('refuses a lone child price and a socio price without a group', () => {
    expect(EventPricesSchema.safeParse({ ...PRICES, childUpToAge: null }).success).toBe(false);
    expect(EventPricesSchema.safeParse({ ...PRICES, orgId: null }).success).toBe(false);
    expect(EventPricesSchema.safeParse(PRICES).success).toBe(true);
  });
});

describe('eventPriceTiers', () => {
  it('lists socio, adult, then child', () => {
    expect(eventPriceTiers(PRICES)).toEqual([
      { tier: 'socio', cents: 0 },
      { tier: 'adult', cents: 1500 },
      { tier: 'child', cents: 800, upToAge: 12 },
    ]);
    expect(eventPriceTiers({ ...PRICES, socioCents: null, childCents: null, childUpToAge: null })).toEqual([
      { tier: 'adult', cents: 1500 },
    ]);
  });
});

describe('stored shapes', () => {
  it('an event and a registration that predate prices parse to null', () => {
    const event = buildEventData({
      title: 't',
      description: 'd',
      startDate: new Date('2026-12-12'),
      location: { coordinates: { lat: 0, lng: 0 }, displayName: 'x' },
      organizerUserIds: ['u'],
      organizerOrgIds: [],
      createdBy: 'u',
      municipalityId: 'm',
      villageName: 'v',
      villageSlug: 'v',
      villageCoordinates: null,
    });
    expect(event.prices).toBeNull();
    const { prices: _prices, ...legacyEvent } = event;
    expect(EventDataSchema.parse(legacyEvent).prices).toBeNull();

    const reg = buildRegistrationData({ userId: 'u', personId: 'p', name: 'n', status: 'confirmed', position: 1 });
    expect(reg.priceTier).toBeNull();
    const { priceTier: _t, priceCents: _c, ...legacyReg } = reg;
    expect(RegistrationDataSchema.parse(legacyReg)).toMatchObject({ priceTier: null, priceCents: null });
  });
});

describe('eventIncome', () => {
  const ev = { id: 'e1', title: 'Matanza', startDate: new Date('2026-12-12') };
  const row = (priceCents: number | null, paid: boolean, status: 'confirmed' | 'waitlisted' = 'confirmed') => ({
    priceCents,
    paidAt: paid ? new Date() : null,
    status,
  });

  it('adds what was marked paid, and what confirmed sign-ups still owe', () => {
    expect(eventIncome(ev, [row(1500, true), row(800, true), row(0, true), row(1500, false), row(1500, false, 'waitlisted')])).toEqual({
      eventId: 'e1',
      title: 'Matanza',
      startDate: ev.startDate,
      paidCount: 3,
      paidCents: 2300,
      unpaidCount: 1,
      unpaidCents: 1500,
    });
  });

  it('never counts a row that carries no price', () => {
    expect(eventIncome(ev, [row(null, true), row(null, false)])).toMatchObject({ paidCount: 0, unpaidCount: 0 });
  });
});

describe('eventPriceLines', () => {
  it('reads every tier through the catalog, 0 as free', () => {
    const t = (key: string, vars?: Record<string, string>) => `${key}${vars ? `|${vars['amount'] ?? ''}|${vars['age'] ?? ''}` : ''}`;
    // Intl puts a no-break space before the euro sign.
    expect(eventPriceLines(PRICES, t).map((l) => l.replace(/\s/g, ' '))).toEqual([
      'event.prices.line.socio|event.prices.free|',
      'event.prices.line.adult|15,00 €|',
      'event.prices.line.child|8,00 €|12',
    ]);
  });
});

describe('madridYearBounds', () => {
  it('runs from Madrid midnight on 1 January to the next one', () => {
    const { from, to } = madridYearBounds('2026');
    expect(from.toISOString()).toBe('2025-12-31T23:00:00.000Z');
    expect(to.toISOString()).toBe('2026-12-31T23:00:00.000Z');
  });
});
