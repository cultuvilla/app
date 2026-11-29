import { HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions/v2';
import { getFirestore } from 'firebase-admin/firestore';
import {
  adminDoc,
  municipalityDoc,
  municipalityMemberDoc,
  municipalityMembersCollection,
} from '@cultuvilla/shared/firebase/refs/admin';
import { writeMembershipEvent } from '../helpers/membershipAudit';
import { defineCallable } from '../shared/define/defineCallable';

const db = getFirestore();

interface ChangeVillageMemberRoleData {
  municipalityId?: string;
  targetUserId?: string;
  role?: 'admin' | 'user';
  remove?: boolean;
}

interface ChangeVillageMemberRoleResult {
  ok: true;
}

/**
 * Promote/demote a village member's role, or remove them (`remove: true`). The
 * single audited path for creating (or removing) a village admin, and for
 * removing a member of the equipo (firestore.rules lets only the member
 * themselves or an app admin delete an admin's member doc) — clients can no longer write `role` directly
 * (firestore.rules pins client-created members to `role:'user'` and forbids
 * client `role` updates).
 *
 * Authority: a village admin of the municipality, or an app admin. The change
 * and its `membershipEvents` audit record commit in one transaction.
 *
 * Guards: refuses to demote or remove the current organizer — the organizer
 * pointer would then dangle on a non-admin. Move the title first with
 * transferVillageAmbassador. And never leaves the village without an admin:
 * demoting or removing its last admin is refused, whoever asks (the wiki phase,
 * with no organizer, is where this bites).
 */
export const changeVillageMemberRole = defineCallable<
  ChangeVillageMemberRoleData,
  Promise<ChangeVillageMemberRoleResult>
>(
  'changeVillageMemberRole',
  { cors: true },
  async (request) => {
    const handler = 'changeVillageMemberRole';
    const auth = request.auth;
    if (!auth) throw new HttpsError('unauthenticated', 'Debes iniciar sesión.');

    const { municipalityId, targetUserId, role, remove } = request.data;
    const validRole = role === 'admin' || role === 'user';
    if (!municipalityId || !targetUserId || (remove === true ? role !== undefined : !validRole)) {
      throw new HttpsError('invalid-argument', 'Argumentos inválidos.');
    }
    const nextRole = remove === true ? null : (role ?? null);

    const callerUid = auth.uid;

    await db.runTransaction(async (tx) => {
      const callerMemberRef = municipalityMemberDoc(db, municipalityId, callerUid);
      const targetMemberRef = municipalityMemberDoc(db, municipalityId, targetUserId);
      const appAdminRef = adminDoc(db, callerUid);
      const muniRef = municipalityDoc(db, municipalityId);
      // All reads before any write (transaction requirement).
      const [callerSnap, targetSnap, appAdminSnap, muniSnap, adminsSnap] = await Promise.all([
        tx.get(callerMemberRef),
        tx.get(targetMemberRef),
        tx.get(appAdminRef),
        tx.get(muniRef),
        tx.get(municipalityMembersCollection(db, municipalityId).where('role', '==', 'admin').limit(2)),
      ]);

      const isAppAdmin = appAdminSnap.exists;
      const isVillageAdmin = callerSnap.exists && callerSnap.data()?.role === 'admin';
      if (!isAppAdmin && !isVillageAdmin) {
        throw new HttpsError('permission-denied', 'No autorizado.');
      }
      if (!targetSnap.exists) {
        throw new HttpsError('not-found', 'El usuario no es miembro de este pueblo.');
      }

      const currentRole = targetSnap.data()?.role ?? null;
      if (currentRole === nextRole) {
        // No change — nothing to update or record.
        return;
      }

      // Converter-wrapped read: typed MunicipalityData.
      const organizerId = muniSnap.data()?.community?.organizerId ?? null;
      if (nextRole !== 'admin' && organizerId === targetUserId) {
        throw new HttpsError(
          'failed-precondition',
          'No puedes quitar al embajador del equipo. Cede primero el título de embajador a otra persona.',
        );
      }
      if (currentRole === 'admin' && adminsSnap.size <= 1) {
        throw new HttpsError(
          'failed-precondition',
          'El pueblo se quedaría sin equipo. Añade antes a otra persona al equipo del pueblo.',
        );
      }

      if (nextRole === null) {
        tx.delete(targetMemberRef);
      } else {
        // tx.update bypasses the converter — a single-field patch is fine.
        tx.update(targetMemberRef, { role: nextRole });
      }
      writeMembershipEvent(tx, db, {
        scopeType: 'village',
        scopeId: municipalityId,
        municipalityId,
        actorUserId: callerUid,
        targetUserId,
        action: nextRole === null ? 'removed' : 'role_changed',
        fromRole: currentRole,
        toRole: nextRole,
      });
    });

    logger.info(nextRole === null ? 'village member removed' : 'village member role changed', {
      handler,
      callerUid,
      municipalityId,
      targetUserId,
      role: nextRole,
    });
    return { ok: true };
  },
);
