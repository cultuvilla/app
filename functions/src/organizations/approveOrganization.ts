import { HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions/v2';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import {
  adminDoc,
  municipalityMemberDoc,
  organizationDoc,
  organizationMemberDoc,
} from '@cultuvilla/shared/firebase/refs/admin';
import { buildOrgMemberData } from '@cultuvilla/shared/models';
import { writeMembershipEvent } from '../helpers/membershipAudit';
import { defineCallable } from '../shared/define/defineCallable';
import type { Firestore, Transaction } from 'firebase-admin/firestore';

const db = getFirestore();

/**
 * The writes that make a pending group live: status, its home listing, and the
 * requester seeded as founding admin with its audit event. Shared by this
 * callable and the wiki-phase auto-approval in onOrganizationUpdated, so the
 * two can never seed a group differently. The caller has read the org inside
 * `tx` and checked it is still pending.
 */
export function writeOrganizationApproval(
  tx: Transaction,
  db: Firestore,
  a: { orgId: string; municipalityId: string; requestedBy: string; actorUserId: string; reviewedBy: string | null },
): void {
  // tx.update bypasses the converter — serverTimestamp() is fine.
  tx.update(organizationDoc(db, a.orgId), {
    status: 'approved',
    // Every group starts out requiring acceptance, and installed binaries
    // still create orgs as `open`.
    joinPolicy: 'approval',
    // Listed in its home pueblo from now on. A pending group is never
    // present elsewhere, and installed binaries create it without the field.
    municipalityIds: [a.municipalityId],
    reviewedBy: a.reviewedBy,
    reviewedAt: FieldValue.serverTimestamp(),
  });
  tx.set(
    organizationMemberDoc(db, a.orgId, a.requestedBy),
    buildOrgMemberData({ userId: a.requestedBy, role: 'admin' }),
  );
  writeMembershipEvent(tx, db, {
    scopeType: 'org',
    scopeId: a.orgId,
    municipalityId: a.municipalityId,
    actorUserId: a.actorUserId,
    targetUserId: a.requestedBy,
    action: 'added',
    toRole: 'admin',
  });
}

interface ApproveOrganizationData {
  orgId?: string;
}

interface ApproveOrganizationResult {
  ok: true;
}

/**
 * Approve a pending organization: flip its status and seed the requester
 * (`requestedBy`) as the founding admin — in one audited transaction. Approval
 * moved server-side (from the old client `approveOrganization`) so the admin
 * seed is function-owned and recorded in `membershipEvents`; firestore.rules
 * now forbids a client from setting `status: 'approved'` directly.
 *
 * Authority: a village admin of the org's municipality, or an app admin
 * (mirrors the old client rule). Rejection stays a client write (no membership
 * change to audit).
 */
export const approveOrganization = defineCallable<
  ApproveOrganizationData,
  Promise<ApproveOrganizationResult>
>(
  'approveOrganization',
  { cors: true },
  async (request) => {
    const handler = 'approveOrganization';
    const auth = request.auth;
    if (!auth) throw new HttpsError('unauthenticated', 'Debes iniciar sesión.');

    const { orgId } = request.data;
    if (!orgId) throw new HttpsError('invalid-argument', 'orgId requerido.');

    const callerUid = auth.uid;

    await db.runTransaction(async (tx) => {
      const orgRef = organizationDoc(db, orgId);
      const appAdminRef = adminDoc(db, callerUid);
      // All reads before any write.
      const [orgSnap, appAdminSnap] = await Promise.all([tx.get(orgRef), tx.get(appAdminRef)]);
      if (!orgSnap.exists) throw new HttpsError('not-found', 'Organización no encontrada.');
      const org = orgSnap.data();
      if (!org) throw new HttpsError('not-found', 'Organización no encontrada.');
      const { municipalityId, requestedBy } = org;
      if (!municipalityId || !requestedBy) {
        throw new HttpsError('failed-precondition', 'Organización incompleta.');
      }

      const isAppAdmin = appAdminSnap.exists;
      let isVillageAdmin = false;
      if (!isAppAdmin) {
        const callerVillageMember = await tx.get(municipalityMemberDoc(db, municipalityId, callerUid));
        isVillageAdmin = callerVillageMember.exists && callerVillageMember.data()?.role === 'admin';
      }
      if (!isAppAdmin && !isVillageAdmin) {
        throw new HttpsError('permission-denied', 'No autorizado.');
      }

      // Approved on creation in a pueblo with no Embajador (reviewedBy null):
      // an admin's installed binary still approves right after creating, and
      // losing that race to the trigger is the outcome it asked for.
      if (org.status === 'approved' && org.reviewedBy === null) return;
      if (org.status !== 'pending') {
        throw new HttpsError('failed-precondition', 'La organización ya fue revisada.');
      }

      writeOrganizationApproval(tx, db, { orgId, municipalityId, requestedBy, actorUserId: callerUid, reviewedBy: callerUid });
    });

    logger.info('organization approved', { handler, callerUid, orgId });
    return { ok: true };
  },
);
