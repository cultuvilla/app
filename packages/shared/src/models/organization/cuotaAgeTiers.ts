/**
 * Cuota prices by age band. A tier with `ageFrom` / `ageUntil` is an age band,
 * and the age that counts is the one a socio reaches in the period's calendar
 * year — "6 € hasta el año en que cumple 16": no proration, so the birth year
 * alone decides it and the rest of a birthday is never needed.
 *
 * Birth years come from `persons.birthday` (the member's own profile, or the
 * persona a cargo). The junta never reads them: the server resolves the tier
 * (`getCuotaAgeTiers`) and only the resulting price reaches it.
 *
 * A price set by hand wins: an exemption, a custom amount, or a tier without an
 * age rule. A hand pick of the general cuota or of an age tier is only the
 * fallback for a socio whose birth year is unknown — otherwise a child put on
 * «Infantil» by hand would stay there for life.
 */
import { z } from 'zod';
import { PeriodKeySchema, type CuotaAssignmentData, type CuotaSettingsData, type CuotaTier, type PeriodKey } from './CuotaDataModel';

type AgeBand = Pick<CuotaTier, 'ageFrom' | 'ageUntil'>;

/** `typeof`, not `!== null`: a tier read without its converter (a test double, a raw read) lacks both fields. */
export function isAgeTier(tier: AgeBand): boolean {
  return typeof tier.ageFrom === 'number' || typeof tier.ageUntil === 'number';
}

export function hasAgeTiers(settings: Pick<CuotaSettingsData, 'tiers'>): boolean {
  return settings.tiers.some(isAgeTier);
}

/** A band whose end is not after its start can hold nobody. */
export function cuotaAgeBandInvalid(ageFrom: number | null, ageUntil: number | null): boolean {
  return ageFrom !== null && ageUntil !== null && ageUntil <= ageFrom;
}

/** The age a socio born in `birthYear` reaches in the period's year. */
export function ageInPeriod(birthYear: number, key: PeriodKey): number {
  return Number(key.slice(0, 4)) - birthYear;
}

/** The first age band the birth year falls in for the period; null when none (the general cuota). */
export function ageTierIdFor(
  tiers: readonly (AgeBand & Pick<CuotaTier, 'id'>)[],
  birthYear: number,
  key: PeriodKey,
): string | null {
  const age = ageInPeriod(birthYear, key);
  const band = tiers.find(
    (t) => isAgeTier(t) && (typeof t.ageFrom !== 'number' || age >= t.ageFrom) && (typeof t.ageUntil !== 'number' || age < t.ageUntil),
  );
  return band?.id ?? null;
}

/**
 * The tier a socio pays on, before exemptions and custom amounts.
 * `ageTierId`: the age-resolved tier (null: the general cuota), or undefined
 * when the socio's birth year is unknown or the cuota has no age band.
 */
export function effectiveTierId(
  tiers: readonly (AgeBand & Pick<CuotaTier, 'id'>)[],
  assignment: Pick<CuotaAssignmentData, 'tierId'> | undefined,
  ageTierId: string | null | undefined,
): string | null {
  const handTier = assignment?.tierId ? tiers.find((t) => t.id === assignment.tierId) : undefined;
  if (handTier && !isAgeTier(handTier)) return handTier.id;
  if (ageTierId !== undefined) return ageTierId;
  return assignment?.tierId ?? null;
}

/** Age-resolved tier per socio for one period: only socios with a known birth year. */
export function resolveAgeTiers(
  settings: Pick<CuotaSettingsData, 'tiers'>,
  birthYears: Partial<Record<string, number>>,
  key: PeriodKey,
): Record<string, string | null> {
  if (!hasAgeTiers(settings)) return {};
  const out: Record<string, string | null> = {};
  for (const [socioId, year] of Object.entries(birthYears)) {
    if (year !== undefined) out[socioId] = ageTierIdFor(settings.tiers, year, key);
  }
  return out;
}

/**
 * Socios whose price changes this year because of their age («cambian de tramo
 * este año»): their tier this year differs from last year's, and no price set
 * by hand overrides it.
 */
export function ageTierChanges(
  settings: Pick<CuotaSettingsData, 'tiers'>,
  birthYears: Partial<Record<string, number>>,
  assignments: Partial<Record<string, Pick<CuotaAssignmentData, 'tierId' | 'exempt' | 'customAmountCents'>>>,
  key: PeriodKey,
): string[] {
  if (!hasAgeTiers(settings)) return [];
  const lastYear = String(Number(key.slice(0, 4)) - 1);
  return Object.entries(birthYears).flatMap(([socioId, year]) => {
    if (year === undefined) return [];
    const a = assignments[socioId];
    if (a?.exempt || (a && a.customAmountCents !== null)) return [];
    const now = effectiveTierId(settings.tiers, a, ageTierIdFor(settings.tiers, year, key));
    const before = effectiveTierId(settings.tiers, a, ageTierIdFor(settings.tiers, year, lastYear));
    return now !== before ? [socioId] : [];
  });
}

/** `getCuotaAgeTiers`: the junta asks for one period's age-resolved tiers. */
export const GetCuotaAgeTiersInputSchema = z.object({ orgId: z.string().min(1), periodKey: PeriodKeySchema });
export type GetCuotaAgeTiersInput = z.infer<typeof GetCuotaAgeTiersInputSchema>;

/** Tiers only — never a birth year. */
export interface GetCuotaAgeTiersResult {
  periodKey: PeriodKey;
  /** Socio id → age tier (null: the general cuota); only socios whose birth year is known. */
  ageTierIds: Record<string, string | null>;
  /** `ageTierChanges` for the period's year. */
  changedThisYear: string[];
}
