import type { Firestore } from 'firebase-admin/firestore';
import { municipalityDoc, organizationDoc } from '@cultuvilla/shared/firebase/refs/admin';
import { writeOrganizationApproval } from './approveOrganization';

/**
 * A pueblo with no Embajador has nobody to approve a new peña or asociación
 * but a super admin, so a group created there goes live at once and is seeded
 * like an approved one — the same optimistic visibility events and news have,
 * with reporting as the backstop. Where there is an Embajador, its Equipo still
 * approves. The ayuntamiento keeps its own callable-gated path.
 *
 * Returns whether it approved. `reviewedBy` stays null, which is what tells the
 * status-change branch of onOrganizationUpdated that nobody reviewed it.
 */
export async function autoApproveWithoutAmbassador(db: Firestore, orgId: string): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const orgSnap = await tx.get(organizationDoc(db, orgId).withConverter(null));
    const org = orgSnap.data();
    if (!org || org['status'] !== 'pending' || org['type'] === 'ayuntamiento') return false;
    const municipalityId: unknown = org['municipalityId'];
    const requestedBy: unknown = org['requestedBy'];
    if (typeof municipalityId !== 'string' || typeof requestedBy !== 'string') return false;

    // Raw read: a trigger must not fail on a village doc its converter rejects.
    const muniSnap = await tx.get(municipalityDoc(db, municipalityId).withConverter(null));
    const community = muniSnap.data()?.['community'] as { organizerId?: unknown } | null | undefined;
    if (!community || community.organizerId != null) return false;

    writeOrganizationApproval(tx, db, { orgId, municipalityId, requestedBy, actorUserId: requestedBy, reviewedBy: null });
    return true;
  });
}
