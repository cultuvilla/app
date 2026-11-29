import { logger } from 'firebase-functions/v2';
import { getFirestore } from 'firebase-admin/firestore';
import { userNotificationsCollection } from '@cultuvilla/shared/firebase/refs/admin';
import { buildNotificationData } from '@cultuvilla/shared/models';
import { broadcastToVillage } from '../village/entityPublishedTriggers';
import { syncCosaAudience } from './syncCosaAudience';
import { cascadeDeletedOrganization } from './cascadeDeletedOrganization';
import { autoApproveWithoutAmbassador } from './autoApproveWithoutAmbassador';
import { defineDocumentTrigger } from '../shared/define/defineDocumentTrigger';

const db = getFirestore();

// Fires on every write to a group, so its delete runs the cascade
// (cascadeDeletedOrganization) here rather than in a second trigger on the same
// document. A create in a pueblo with no Embajador is approved on the spot
// (autoApproveWithoutAmbassador); the update that writes then lands here again.
//
// Also keeps the group's cosas on its cosateca audience (syncCosaAudience) —
// folded in here rather than a second trigger on the same document.
//
// Fires for BOTH approval (callable) and rejection (client write) so the
// org_approved/org_rejected notifications land uniformly regardless of which
// path flipped the status. Snapshots are raw DocumentData (not converter-wrapped).
export const onOrganizationUpdated = defineDocumentTrigger(
  'onOrganizationUpdated',
  { kind: 'writtenWithAuth', document: 'organizations/{orgId}' },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (before && !after) {
      const { orgId } = event.params;
      const municipalityId = typeof before['municipalityId'] === 'string' ? before['municipalityId'] : '';
      // Eventarc sends 'app_user' (authId = the Firebase uid) for a signed-in
      // client; firebase-functions' AuthType union leaves that value out.
      const authType: string = event.authType;
      const actorUserId = authType === 'app_user' ? (event.authId ?? '') : '';
      const counts = await cascadeDeletedOrganization(db, orgId, municipalityId, actorUserId);
      logger.info('Deleted group cascaded', { handler: 'onOrganizationUpdated', orgId, cascaded: counts !== null, ...counts });
      return;
    }
    if (!before && after) {
      const { orgId } = event.params;
      const approved = await autoApproveWithoutAmbassador(db, orgId);
      if (approved) logger.info('Group approved without an Embajador', { handler: 'onOrganizationUpdated', orgId });
      return;
    }
    if (!before || !after) return;

    // Isolated: a failed sync must not cost the founder their approval notice.
    try {
      const rewritten = await syncCosaAudience(db, event.params.orgId, before, after);
      if (rewritten > 0) {
        logger.info('Cosa audience synced', { handler: 'onOrganizationUpdated', orgId: event.params.orgId, rewritten });
      }
    } catch (err) {
      logger.error('Cosa audience sync failed', {
        handler: 'onOrganizationUpdated',
        orgId: event.params.orgId,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    const beforeStatus = before['status'] as string | undefined;
    const afterStatus = after['status'] as string | undefined;
    const requestedBy = after['requestedBy'] as string | undefined;
    const municipalityId = (after['municipalityId'] as string | undefined) ?? null;
    const orgName = (after['name'] as string | undefined) ?? '';
    if (!requestedBy) return;
    if (beforeStatus !== 'pending') return;

    let type: 'org_approved' | 'org_rejected';
    let title: string;
    let body: string;
    if (afterStatus === 'approved') {
      type = 'org_approved';
      title = 'Grupo aprobado';
      body = `Tu grupo "${orgName}" fue aprobado.`;
    } else if (afterStatus === 'rejected') {
      type = 'org_rejected';
      title = 'Grupo rechazado';
      body = `Tu grupo "${orgName}" fue rechazado.`;
    } else {
      return;
    }

    // Approved with nobody reviewing (a pueblo with no Embajador): the founder
    // made it a moment ago and is told nothing; the village still hears of it.
    const reviewed = !(type === 'org_approved' && after['reviewedBy'] === null);
    if (reviewed) {
      const ref = userNotificationsCollection(db, requestedBy).doc();
      // An approved group carries its id so the tap opens it. A rejected one has
      // no page to open, so it carries none and the route lands on the village.
      const entity =
        type === 'org_approved' ? { entityKind: 'organization' as const, entityId: event.params.orgId } : {};
      await ref.set(buildNotificationData({ type, title, body, municipalityId, ...entity }));
    }

    // Approval is also the moment the org becomes visible to the village —
    // creation was only a request. Broadcast here rather than from a second
    // trigger on the same transition (see docs/decisions/unified-inbox.md:
    // org lifecycle outcomes extend this handler). The founder is excluded;
    // they just got their own org_approved above.
    if (type === 'org_approved' && municipalityId) {
      await broadcastToVillage({
        kind: 'organization',
        entityId: event.params.orgId,
        municipalityId,
        entityLabel: orgName || null,
        actorUid: requestedBy,
        handler: 'onOrganizationUpdated',
      });
    }
  },
);
