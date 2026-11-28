import { logger } from 'firebase-functions/v2';
import type { Firestore } from 'firebase-admin/firestore';
import { personDoc } from '@cultuvilla/shared/firebase/refs/admin';
import { hasAgeTiers, resolveAgeTiers, type CuotaSettingsData, type PeriodKey, type SocioData } from '@cultuvilla/shared/models';

type BirthYearSocio = Pick<SocioData, 'personId'> & { id: string };

/**
 * Each socio's birth year, from their `persons` doc (a member's own profile,
 * or the persona a cargo). Socios without a persona or a year are left out —
 * they pay as assigned. A birth year never leaves the server.
 */
export async function socioBirthYears(firestore: Firestore, socios: BirthYearSocio[]): Promise<Record<string, number>> {
  const personIds = [...new Set(socios.flatMap((s) => (s.personId ? [s.personId] : [])))];
  if (personIds.length === 0) return {};
  // Each typed ref's own get(): getAll() drops the converter's type.
  const snaps = await Promise.all(personIds.map((id) => personDoc(firestore, id).get()));
  const yearOf = new Map<string, number>();
  for (const snap of snaps) {
    try {
      const year = snap.data()?.birthday?.year;
      if (typeof year === 'number') yearOf.set(snap.id, year);
    } catch (error) {
      // One malformed persona must not stop a whole roster's cuota.
      logger.warn('Persona unreadable for the cuota age band', { handler: 'cuotaAgeTiers', personId: snap.id, error: String(error) });
    }
  }
  const out: Record<string, number> = {};
  for (const s of socios) {
    const year = s.personId ? yearOf.get(s.personId) : undefined;
    if (year !== undefined) out[s.id] = year;
  }
  return out;
}

/** The age-resolved tiers `computeCuotaStatuses` takes; reads nothing when the cuota has no age band. */
export async function loadAgeTierIds(
  firestore: Firestore,
  settings: Pick<CuotaSettingsData, 'tiers'>,
  socios: BirthYearSocio[],
  periodKey: PeriodKey,
): Promise<Record<string, string | null>> {
  if (!hasAgeTiers(settings)) return {};
  return resolveAgeTiers(settings, await socioBirthYears(firestore, socios), periodKey);
}
