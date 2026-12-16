import { HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions/v2';
import { getFirestore } from 'firebase-admin/firestore';
import {
  municipalityDoc,
  organizationsCollection,
  municipalityMemberDoc,
  adminDoc,
} from '@cultuvilla/shared/firebase/refs/admin';
import { buildOrganizationData } from '@cultuvilla/shared/models';
import { defineCallable } from '../shared/define/defineCallable';

const db = getFirestore();

// The same cap firestore.rules puts on a client-created group.
const MAX_IMAGES = 5;
// The shape of a Firestore auto-id, which is what the app mints.
const AUTO_ID = /^[A-Za-z0-9]{20}$/;

interface RequestAyuntamientoData {
  /** The id the app minted to upload the images under. Older binaries omit it. */
  orgId?: string;
  images?: string[];
  membersPublic?: boolean;
  name?: string;
  description?: string | null;
  municipalityId?: string;
}

interface RequestAyuntamientoResult {
  ok: true;
  orgId: string;
}

// An `ayuntamiento` is a singleton per village (business-rules.md §6). Firestore
// rules can't express "no existing ayuntamiento" — they can't query a collection
// at create time — so ayuntamiento creation is denied to clients in
// firestore.rules and owned here, where a transaction enforces the cap. Other
// org types (peña, asociación) are unlimited and stay client-side creates.
export const requestAyuntamiento = defineCallable<
  RequestAyuntamientoData,
  Promise<RequestAyuntamientoResult>
>(
  'requestAyuntamiento',
  { cors: true },
  async (request) => {
    const handler = 'requestAyuntamiento';
    const auth = request.auth;
    if (!auth) throw new HttpsError('unauthenticated', 'Debes iniciar sesión.');

    const uid = auth.uid;
    const name = request.data.name?.trim();
    const municipalityId = request.data.municipalityId;
    const description = request.data.description ?? null;
    if (!name) throw new HttpsError('invalid-argument', 'Nombre requerido.');
    if (!municipalityId) {
      throw new HttpsError('invalid-argument', 'municipalityId requerido.');
    }

    const { orgId, images = [], membersPublic = true } = request.data;
    if (orgId !== undefined && (typeof orgId !== 'string' || !AUTO_ID.test(orgId))) {
      throw new HttpsError('invalid-argument', 'orgId no válido.');
    }
    if (!Array.isArray(images) || images.length > MAX_IMAGES || images.some((i) => typeof i !== 'string')) {
      throw new HttpsError('invalid-argument', 'Imágenes no válidas.');
    }
    if (typeof membersPublic !== 'boolean') {
      throw new HttpsError('invalid-argument', 'membersPublic no válido.');
    }

    // Mirror the rules' create gate: village member of that municipality, or app admin.
    const [memberSnap, adminSnap, municipalitySnap] = await Promise.all([
      municipalityMemberDoc(db, municipalityId, uid).get(),
      adminDoc(db, uid).get(),
      municipalityDoc(db, municipalityId).get(),
    ]);
    if (!memberSnap.exists && !adminSnap.exists) {
      throw new HttpsError('permission-denied', 'No perteneces a este pueblo.');
    }
    const villageSlug = municipalitySnap.data()?.slug;
    if (!villageSlug) throw new HttpsError('not-found', 'Pueblo no encontrado.');

    const orgsCol = organizationsCollection(db);
    const existingAyuntamientos = orgsCol
      .where('municipalityId', '==', municipalityId)
      .where('type', '==', 'ayuntamiento');
    const newRef = orgId ? orgsCol.doc(orgId) : orgsCol.doc();

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(existingAyuntamientos);
      const taken = snap.docs.some((d) =>
        d.data().status === 'pending' || d.data().status === 'approved',
      );
      if (taken) {
        throw new HttpsError(
          'already-exists',
          'Ya existe un ayuntamiento (o una solicitud pendiente) en este pueblo.',
        );
      }
      const data = buildOrganizationData({
        name,
        description,
        images,
        membersPublic,
        type: 'ayuntamiento',
        status: 'pending',
        municipalityId,
        villageSlug,
        requestedBy: uid,
      });
      // `create`, never `set`: a caller-chosen id must not overwrite a group.
      tx.create(newRef, data);
    });

    logger.info('ayuntamiento requested', { handler, uid, municipalityId, orgId: newRef.id });
    return { ok: true, orgId: newRef.id };
  },
);
