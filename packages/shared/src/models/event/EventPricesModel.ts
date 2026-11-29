import { z } from 'zod';
import type { PartialDate } from '../person/PersonDataModel';
import { formatPrice } from '../../utils/format';

/**
 * Highest price an event may carry, in euro cents (1 000 €). A village meal or
 * an excursión never nears it; the cap is a typo brake, re-checked in
 * firestore.rules — keep the two in step.
 */
export const EVENT_PRICE_MAX_CENTS = 100_000;

/** Highest "hasta N años" a child price may name. Re-checked in firestore.rules. */
export const EVENT_CHILD_AGE_MAX = 25;

/**
 * What an event charges per head. Every amount is euro cents, and 0 is a real
 * price ("gratis"), not an absence:
 * - `adultCents` — anyone the other tiers do not cover.
 * - `childCents` + `childUpToAge` — a person aged `childUpToAge` or younger on
 *   the event's start day. Both set or both null.
 * - `socioCents` — a socio of `orgId` (on its roster, without a baja), at any
 *   age. Null when the event has no socio price; needs `orgId`.
 * - `orgId` — the group the event's money belongs to: whose socios get the
 *   socio price, whose year summary counts the income, and whose admins may
 *   read the sign-ups. Only an admin of that group may set it (firestore.rules),
 *   so no one can put income into another group's accounts.
 *
 * A registrant pays the cheapest tier they qualify for (`resolveEventPrice`).
 */
export const EventPricesSchema = z
  .object({
    orgId: z.string().nullable(),
    socioCents: z.number().int().min(0).max(EVENT_PRICE_MAX_CENTS).nullable(),
    adultCents: z.number().int().min(0).max(EVENT_PRICE_MAX_CENTS),
    childCents: z.number().int().min(0).max(EVENT_PRICE_MAX_CENTS).nullable(),
    childUpToAge: z.number().int().min(0).max(EVENT_CHILD_AGE_MAX).nullable(),
  })
  .refine((p) => (p.childCents === null) === (p.childUpToAge === null), {
    message: 'childCents and childUpToAge are set together',
  })
  .refine((p) => p.socioCents === null || p.orgId !== null, {
    message: 'a socio price needs the group whose socios it is for',
  });
export type EventPrices = z.infer<typeof EventPricesSchema>;

export const EventPriceTierSchema = z.enum(['socio', 'child', 'adult']);
export type EventPriceTier = z.infer<typeof EventPriceTierSchema>;

export interface EventPricesInput {
  orgId?: string | null;
  socioCents?: number | null;
  adultCents: number;
  childCents?: number | null;
  childUpToAge?: number | null;
}

/** Normalizes a form's prices: a child price without an age (or the reverse) is dropped, and so is a socio price without a group. */
export function buildEventPrices(input: EventPricesInput): EventPrices {
  const orgId = input.orgId ?? null;
  const child = input.childCents != null && input.childUpToAge != null;
  return {
    orgId,
    socioCents: orgId === null ? null : (input.socioCents ?? null),
    adultCents: input.adultCents,
    childCents: child ? (input.childCents ?? null) : null,
    childUpToAge: child ? (input.childUpToAge ?? null) : null,
  };
}

/**
 * Whole years of age on `dayKey` (`YYYY-MM-DD`), from a partial birthday. An
 * unknown month or day counts as already past — the older reading, so a
 * birthday we cannot place never earns a child price it may not be owed.
 * Null when the year is unknown.
 */
export function ageOnDay(birthday: PartialDate | null | undefined, dayKey: string): number | null {
  if (!birthday || birthday.year === null) return null;
  const [y, m, d] = dayKey.split('-').map(Number) as [number, number, number];
  let age = y - birthday.year;
  if (birthday.month !== null) {
    const notYet = m < birthday.month || (m === birthday.month && birthday.day !== null && d < birthday.day);
    if (notYet) age -= 1;
  }
  return age;
}

export interface ResolvedEventPrice {
  tier: EventPriceTier;
  cents: number;
}

const TIER_ORDER: readonly EventPriceTier[] = ['socio', 'child', 'adult'];

/**
 * The tier a registrant pays: the cheapest one they qualify for, a tie going
 * to the earlier of socio, child, adult. `age` is their age on the event's
 * start day (`ageOnDay`), null when unknown — which never qualifies for the
 * child price.
 */
export function resolveEventPrice(
  prices: EventPrices,
  who: { isSocio: boolean; age: number | null },
): ResolvedEventPrice {
  const adult: ResolvedEventPrice = { tier: 'adult', cents: prices.adultCents };
  const options: ResolvedEventPrice[] = [];
  if (who.isSocio && prices.socioCents !== null) options.push({ tier: 'socio', cents: prices.socioCents });
  if (
    prices.childCents !== null &&
    prices.childUpToAge !== null &&
    who.age !== null &&
    who.age >= 0 &&
    who.age <= prices.childUpToAge
  ) {
    options.push({ tier: 'child', cents: prices.childCents });
  }
  const cheaper = (a: ResolvedEventPrice, b: ResolvedEventPrice) =>
    a.cents < b.cents || (a.cents === b.cents && TIER_ORDER.indexOf(a.tier) < TIER_ORDER.indexOf(b.tier));
  return options.reduce((best, option) => (cheaper(option, best) ? option : best), adult);
}

/** The tiers an event offers, in display order, each with its price. */
export function eventPriceTiers(prices: EventPrices): { tier: EventPriceTier; cents: number; upToAge?: number }[] {
  const rows: { tier: EventPriceTier; cents: number; upToAge?: number }[] = [];
  if (prices.socioCents !== null) rows.push({ tier: 'socio', cents: prices.socioCents });
  rows.push({ tier: 'adult', cents: prices.adultCents });
  if (prices.childCents !== null && prices.childUpToAge !== null) {
    rows.push({ tier: 'child', cents: prices.childCents, upToAge: prices.childUpToAge });
  }
  return rows;
}

/** What one priced event brought its group: the money marked paid, and what is still owed. */
export interface EventIncome {
  eventId: string;
  title: string;
  startDate: Date;
  /** Sign-ups marked paid that carry a price. */
  paidCount: number;
  paidCents: number;
  /** Confirmed sign-ups that carry a price and are not marked paid yet. */
  unpaidCount: number;
  unpaidCents: number;
}

/**
 * Adds up one event's sign-ups. Only rows carrying a price count: a row
 * signed up before the event had prices was never priced, and guessing its
 * tier now would put a made-up number in the group's accounts. A paid row
 * counts whatever its status; an unpaid one only once confirmed (the
 * waitlist owes nothing yet). An open seat counts: its owner pays for it.
 */
export function eventIncome(
  event: { id: string; title: string; startDate: Date },
  registrations: readonly { priceCents?: number | null; paidAt?: Date | null; status: 'confirmed' | 'waitlisted' }[],
): EventIncome {
  const out: EventIncome = {
    eventId: event.id,
    title: event.title,
    startDate: event.startDate,
    paidCount: 0,
    paidCents: 0,
    unpaidCount: 0,
    unpaidCents: 0,
  };
  for (const r of registrations) {
    if (r.priceCents == null) continue;
    if (r.paidAt != null) {
      out.paidCount += 1;
      out.paidCents += r.priceCents;
    } else if (r.status === 'confirmed') {
      out.unpaidCount += 1;
      out.unpaidCents += r.priceCents;
    }
  }
  return out;
}

/**
 * The event's prices as lines of text, cheapest-first in the order the
 * tiers are listed ("General: 15,00 €", "Socios: gratis", "Niños hasta 12
 * años: 8,00 €"). `t` is the caller's catalog lookup — `useT()` in the app,
 * `msg()` on the read site — over the `event.prices` keys.
 */
export function eventPriceLines(
  prices: EventPrices,
  t: (key: string, vars?: Record<string, string>) => string,
): string[] {
  return eventPriceTiers(prices).map((row) =>
    t(`event.prices.line.${row.tier}`, {
      amount: row.cents === 0 ? t('event.prices.free') : formatPrice(row.cents / 100),
      age: String(row.upToAge ?? ''),
    }),
  );
}
