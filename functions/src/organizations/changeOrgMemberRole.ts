import { HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions/v2';
import { getFirestore } from 'firebase-admin/firestore';
import {
  adminDoc,
  municipalityMemberDoc,
  organizationDoc,
  organizationMemberDoc,
  organizationMembersCollection,
} from '@cultuvilla/shared/firebase/refs/admin';
import { writeMembershipEvent } from '../helpers/membershipAudit';
import { defineCallable } from '../shared/define/defineCallable';

const db = getFirestore();

interface ChangeOrgMemberRoleData {
  orgId?: string;
  targetUserId?: string;
  role?: 'admin' | 'member';
  remove?: boolean;
}

interface ChangeOrgMemberRoleResult {
  ok: true;
}

/**
 * Promote/demote an organization member's role, or remove them (`remove: true`)
 * — the single audited path for making (or unmaking) an org admin and for
 * removing someone else from a group. Clients can no longer write `role`
 * directly (firestore.rules makes it function-owned). Leaving a group yourself
 * stays a client delete.
 *
 * Authority: an org admin of `orgId`, an admin of the group's home village
 * (the village/app admins are the backstop, AGENTS.md §Membership roles), or an
 * app admin. The change and its `membershipEvents` audit record commit in one
 * transaction. The event is scoped to the org's `municipalityId` so the
 * village-admin activity feed picks it up alongside village events.
 *
 * Guard: never leaves the group without an admin — demoting or removing its
 * last admin is refused, whoever asks. Promote someone else first.
 */
export const changeOrgMemberRole = defineCallable<
  ChangeOrgMemberRoleData,
  Promise<ChangeOrgMemberRoleResult>
>(
  'changeOrgMemberRole',
  { cors: true },
  async (request) => {
    const handler = 'changeOrgMemberRole';
    const auth = request.auth;
    if (!auth) throw new HttpsError('unauthenticated', 'Debes iniciar sesión.');

    const { orgId, targetUserId, role, remove } = request.data;
    const validRole = role === 'admin' || role === 'member';
    if (!orgId || !targetUserId || (remove === true ? role !== undefined : !validRole)) {
      throw new HttpsError('invalid-argument', 'Argumentos inválidos.');
    }
    const nextRole = remove === true ? null : (role ?? null);

    const callerUid = auth.uid;

    await db.runTransaction(async (tx) => {
      const callerMemberRef = organizationMemberDoc(db, orgId, callerUid);
      const targetMemberRef = organizationMemberDoc(db, orgId, targetUserId);
      const appAdminRef = adminDoc(db, callerUid);
      const orgRef = organizationDoc(db, orgId);
      const [callerSnap, targetSnap, appAdminSnap, orgSnap] = await Promise.all([
        tx.get(callerMemberRef),
        tx.get(targetMemberRef),
        tx.get(appAdminRef),
        tx.get(orgRef),
      ]);

      const municipalityId = orgSnap.exists ? orgSnap.data()?.municipalityId : undefined;
      const [villageCallerSnap, adminsSnap] = await Promise.all([
        municipalityId ? tx.get(municipalityMemberDoc(db, municipalityId, callerUid)) : null,
        tx.get(organizationMembersCollection(db, orgId).where('role', '==', 'admin').limit(2)),
      ]);

      const isAppAdmin = appAdminSnap.exists;
      const isOrgAdmin = callerSnap.exists && callerSnap.data()?.role === 'admin';
      const isVillageAdmin = villageCallerSnap?.exists === true && villageCallerSnap.data()?.role === 'admin';
      if (!isAppAdmin && !isOrgAdmin && !isVillageAdmin) {
        throw new HttpsError('permission-denied', 'No autorizado.');
      }
      if (!orgSnap.exists) {
        throw new HttpsError('not-found', 'Organización no encontrada.');
      }
      if (!targetSnap.exists) {
        throw new HttpsError('not-found', 'El usuario no es integrante de esta organización.');
      }

      const currentRole = targetSnap.data()?.role ?? null;
      if (currentRole === nextRole) {
        return;
      }

      if (!municipalityId) {
        throw new HttpsError('failed-precondition', 'La organización no tiene municipio.');
      }

      if (currentRole === 'admin' && adminsSnap.size <= 1) {
        throw new HttpsError(
          'failed-precondition',
          'El grupo se quedaría sin admin. Haz admin antes a otro integrante.',
        );
      }

      if (nextRole === null) {
        tx.delete(targetMemberRef);
      } else {
        // tx.update bypasses the converter — a single-field patch is fine.
        tx.update(targetMemberRef, { role: nextRole });
      }
      writeMembershipEvent(tx, db, {
        scopeType: 'org',
        scopeId: orgId,
        municipalityId,
        actorUserId: callerUid,
        targetUserId,
        action: nextRole === null ? 'removed' : 'role_changed',
        fromRole: currentRole,
        toRole: nextRole,
      });
    });

    logger.info(nextRole === null ? 'org member removed' : 'org member role changed', {
      handler,
      callerUid,
      orgId,
      targetUserId,
      role: nextRole,
    });
    return { ok: true };
  },
);
