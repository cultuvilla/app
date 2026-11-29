import { useEffect, useMemo, useState } from 'react';
import { hasAgeTiers, resolveAgeTiers, type GetCuotaAgeTiersResult } from '@cultuvilla/shared/models/organization';
import { fetchCuotaAgeTiers, type CuotaAssignment, type CuotaSettings } from '@cultuvilla/shared/services/cuotaService';
import { getPerson } from '@cultuvilla/shared/services/personService';
import type { Socio } from '@cultuvilla/shared/services/socioService';
import { useGroupTransparency } from './useGroupTransparency';

export type AgeTiersState =
  | { status: 'none' | 'loading' | 'error'; ageTierIds: undefined; changedThisYear: readonly string[] }
  | { status: 'ready'; ageTierIds: Record<string, string | null>; changedThisYear: readonly string[] };

const NONE: AgeTiersState = { status: 'none', ageTierIds: undefined, changedThisYear: [] };

/**
 * The junta's age-resolved tiers for a period, from the server: the birthdays
 * behind them are not the junta's to read. Asked again whenever the settings,
 * the roster or an assignment changes. `none` for a cuota with no age band.
 */
export function useCuotaAgeTiers(
  orgId: string,
  cuota: CuotaSettings | null,
  periodKey: string | null,
  socios: readonly Socio[],
  assignments: readonly CuotaAssignment[],
): AgeTiersState {
  const aged = !!cuota && !!periodKey && hasAgeTiers(cuota);
  const assignmentsKey = assignments.map((a) => `${a.id}:${String(a.updatedAt.getTime())}`).join(',');
  const sociosKey = socios.map((s) => `${s.id}:${s.personId ?? ''}:${s.bajaAt ? 'b' : ''}`).join(',');
  const key = aged
    ? `${orgId}|${periodKey}|${String(cuota.updatedAt.getTime())}|${sociosKey}|${assignmentsKey}`
    : null;
  const read = useGroupTransparency<GetCuotaAgeTiersResult>(key, () => fetchCuotaAgeTiers(orgId, periodKey ?? ''));
  if (!aged) return NONE;
  if (read.status === 'ready') {
    return { status: 'ready', ageTierIds: read.data.ageTierIds, changedThisYear: read.data.changedThisYear };
  }
  return { status: read.status === 'error' ? 'error' : 'loading', ageTierIds: undefined, changedThisYear: [] };
}

/**
 * A member's own rows' age tiers, read on the device: their own profile and the
 * personas a cargo they created are theirs to read. A persona the app cannot
 * read pays as assigned.
 */
export function useOwnAgeTierIds(
  cuota: CuotaSettings | null | undefined,
  periodKey: string | null,
  rows: readonly Socio[],
): { ageTierIds: Record<string, string | null> | undefined; ready: boolean } {
  const aged = !!cuota && !!periodKey && hasAgeTiers(cuota);
  const personKey = aged ? rows.map((r) => `${r.id}=${r.personId ?? ''}`).join(',') : '';
  const [years, setYears] = useState<{ key: string; byRow: Record<string, number> } | null>(null);

  useEffect(() => {
    if (!personKey) return;
    let cancelled = false;
    const pairs = personKey.split(',').map((p) => p.split('=') as [string, string]);
    Promise.all(
      pairs.map(async ([rowId, personId]) => {
        if (!personId) return null;
        const person = await getPerson(personId).catch(() => null);
        const year = person?.birthday?.year;
        return typeof year === 'number' ? ([rowId, year] as const) : null;
      }),
    )
      .then((found) => {
        if (!cancelled) setYears({ key: personKey, byRow: Object.fromEntries(found.filter((f) => f !== null)) });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [personKey]);

  return useMemo(() => {
    if (!aged || !cuota || !periodKey) return { ageTierIds: undefined, ready: true };
    if (!personKey) return { ageTierIds: {}, ready: true };
    if (years?.key !== personKey) return { ageTierIds: undefined, ready: false };
    return { ageTierIds: resolveAgeTiers(cuota, years.byRow, periodKey), ready: true };
  }, [aged, cuota, periodKey, years, personKey]);
}
