import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { organizationSociosCollection } from '@cultuvilla/shared/firebase/refs/admin';
import {
  ageOnDay,
  madridDayKey,
  resolveEventPrice,
  type EventData,
  type PartialDate,
  type ResolvedEventPrice,
} from '@cultuvilla/shared/models';

/** Who is signing up, as far as the price cares. */
export interface PricedRegistrant {
  personId: string | null;
  /** The persona's own account, when it has one. */
  personUserId: string | null;
  birthday: PartialDate | null;
}

/**
 * The price each registrant pays, in order, or all null on an event without
 * prices. Server-side on purpose: the registration doc is callable-written, and
 * a tier the client chose would let anyone sign up as a socio for free.
 *
 * A socio is a live row (no `bajaAt`) on the price group's roster that names
 * the persona (`personId`) or its account (`uid`). Every read is issued before
 * the caller's first write, as a transaction requires.
 */
export async function resolveRegistrantPrices(
  db: Firestore,
  tx: Transaction,
  event: Pick<EventData, 'prices' | 'startDate'>,
  registrants: readonly PricedRegistrant[],
): Promise<(ResolvedEventPrice | null)[]> {
  const prices = event.prices;
  if (prices === null) return registrants.map(() => null);

  const socioPersonIds = new Set<string>();
  const socioUids = new Set<string>();
  if (prices.orgId !== null && prices.socioCents !== null) {
    // The raw roster rows: only `bajaAt` is read, and a row that no longer
    // parses must not fail a sign-up — it just earns no socio price.
    const socios = organizationSociosCollection(db, prices.orgId).withConverter(null);
    const personIds = [...new Set(registrants.map((r) => r.personId).filter((id): id is string => !!id))];
    const uids = [...new Set(registrants.map((r) => r.personUserId).filter((id): id is string => !!id))];
    const [byPerson, byUid] = await Promise.all([
      personIds.length > 0 ? tx.get(socios.where('personId', 'in', personIds.slice(0, 30))) : null,
      uids.length > 0 ? tx.get(socios.where('uid', 'in', uids.slice(0, 30))) : null,
    ]);
    for (const doc of byPerson?.docs ?? []) {
      const row = doc.data();
      if (row.bajaAt == null && typeof row.personId === 'string') socioPersonIds.add(row.personId);
    }
    for (const doc of byUid?.docs ?? []) {
      const row = doc.data();
      if (row.bajaAt == null && typeof row.uid === 'string') socioUids.add(row.uid);
    }
  }

  const day = madridDayKey(event.startDate);
  return registrants.map((r) =>
    resolveEventPrice(prices, {
      isSocio:
        (r.personId !== null && socioPersonIds.has(r.personId)) ||
        (r.personUserId !== null && socioUids.has(r.personUserId)),
      age: ageOnDay(r.birthday, day),
    }),
  );
}

/** The registration fields a resolved price writes. */
export function priceFields(price: ResolvedEventPrice | null): { priceTier: ResolvedEventPrice['tier'] | null; priceCents: number | null } {
  return { priceTier: price?.tier ?? null, priceCents: price?.cents ?? null };
}
