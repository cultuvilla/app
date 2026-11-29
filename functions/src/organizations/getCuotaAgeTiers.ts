import { HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions/v2';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import {
  organizationCuotaAssignmentsCollection,
  organizationCuotaSettingsDoc,
  organizationDoc,
  organizationMemberDoc,
  organizationSociosCollection,
} from '@cultuvilla/shared/firebase/refs/admin';
import {
  ageTierChanges,
  GetCuotaAgeTiersInputSchema,
  hasAgeTiers,
  hasSocioRoster,
  resolveAgeTiers,
  type CuotaAssignmentData,
  type GetCuotaAgeTiersInput,
  type GetCuotaAgeTiersResult,
} from '@cultuvilla/shared/models';
import { defineCallable } from '../shared/define/defineCallable';
import { socioBirthYears } from './cuotaAgeTiers';

const db = getFirestore();
const handler = 'getCuotaAgeTiers';

/** Exported for the handler tests; the callable below is the only production caller. */
export async function runGetCuotaAgeTiers(
  firestore: Firestore,
  callerUid: string,
  input: GetCuotaAgeTiersInput,
): Promise<GetCuotaAgeTiersResult> {
  const { orgId, periodKey } = input;
  const [org, caller, settings] = await Promise.all([
    organizationDoc(firestore, orgId).get().then((s) => s.data()),
    organizationMemberDoc(firestore, orgId, callerUid).get().then((s) => s.data()),
    organizationCuotaSettingsDoc(firestore, orgId).get().then((s) => s.data()),
  ]);
  if (!org) throw new HttpsError('not-found', 'El grupo no existe.');
  if (caller?.role !== 'admin') throw new HttpsError('permission-denied', 'No autorizado.');
  if (!hasSocioRoster(org.type)) throw new HttpsError('failed-precondition', 'Este grupo no tiene socios.');
  if (!settings || !hasAgeTiers(settings)) return { periodKey, ageTierIds: {}, changedThisYear: [] };

  const [sociosSnap, assignmentsSnap] = await Promise.all([
    organizationSociosCollection(firestore, orgId).get(),
    organizationCuotaAssignmentsCollection(firestore, orgId).get(),
  ]);
  const socios = sociosSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const assignments: Record<string, CuotaAssignmentData> = Object.fromEntries(assignmentsSnap.docs.map((d) => [d.id, d.data()]));
  const years = await socioBirthYears(firestore, socios);
  const active = new Set(socios.filter((s) => s.bajaAt === null).map((s) => s.id));
  const activeYears = Object.fromEntries(Object.entries(years).filter(([id]) => active.has(id)));
  return {
    periodKey,
    ageTierIds: resolveAgeTiers(settings, years, periodKey),
    changedThisYear: ageTierChanges(settings, activeYears, assignments, periodKey),
  };
}

/**
 * A group's cuota tiers by age, for its junta: which age band each socio is on
 * this period, and who changes band this year. The junta cannot read most
 * personas' birthdays and is not meant to see them, so the birth years are
 * read here and only the resulting tier goes back. Org admins only.
 */
export const getCuotaAgeTiers = defineCallable<unknown, Promise<GetCuotaAgeTiersResult>>(
  'getCuotaAgeTiers',
  { cors: true },
  async (request) => {
    const callerUid = request.auth?.uid;
    if (!callerUid) throw new HttpsError('unauthenticated', 'Debes iniciar sesión.');
    const parsed = GetCuotaAgeTiersInputSchema.safeParse(request.data);
    if (!parsed.success) throw new HttpsError('invalid-argument', 'Argumentos inválidos.');
    const result = await runGetCuotaAgeTiers(db, callerUid, parsed.data);
    logger.info('Cuota age tiers read', {
      handler,
      orgId: parsed.data.orgId,
      periodKey: parsed.data.periodKey,
      resolved: Object.keys(result.ageTierIds).length,
      changed: result.changedThisYear.length,
    });
    return result;
  },
);
