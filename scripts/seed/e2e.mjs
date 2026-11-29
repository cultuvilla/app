#!/usr/bin/env node
/**
 * Seed the Firebase emulator with the deterministic E2E fixture set.
 *
 * Standalone — it does NOT go through the demo-dataset domain seeders, so the
 * E2E substrate stays isolated from the dev-seed path. But it builds every doc
 * via the SAME production model builders (`@cultuvilla/shared/models`), so the
 * fixtures can't drift from the schema the strict converters enforce (D5).
 *
 * Refuses to run unless the emulator env vars are set (context.mjs will not
 * touch the real dev project). Run via `pnpm seed:e2e` after `pnpm shared:build`.
 */
import { db, auth, GeoPoint, EMULATOR } from './lib/context.mjs';
import {
  buildUserData,
  buildPersonData,
  buildAdminData,
  buildMunicipalityData,
  buildVillageCommunity,
  buildVillageMemberData,
  buildOrganizationData,
  buildOrgMemberData,
  buildEventData,
  buildLocationData,
  buildPlaceData,
  buildBarrioData,
  buildNewsPostData,
  buildCommentData,
  buildPrivacySettingsData,
} from '@cultuvilla/shared/models';
import {
  E2E_PASSWORD,
  users,
  village,
  joinVillage,
  organizerlessVillage,
  org,
  approvalOrg,
  groupOrg,
  switchOrg,
  pastYearlyEvent,
  event,
  capacityEvent,
  farEvent,
  groupEvent,
  signupEvent,
  privateEvent,
  otherUserComment,
  dependentPerson,
  place,
  cemetery,
  burialPersons,
  barrio,
  newsPost,
} from '../data/seed-fixtures/e2e/fixtures.mjs';

if (!EMULATOR) {
  console.error(
    '[seed:e2e] Emulator env not detected. Set FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST\n' +
      '           (scripts/run-tests-with-emulators.mjs does this) — this seeder never targets the real project.',
  );
  process.exit(1);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Create the Auth user with a deterministic uid, or update it if it exists. */
async function upsertUser({ uid, email, displayName }) {
  try {
    await auth.getUser(uid);
    await auth.updateUser(uid, { email, password: E2E_PASSWORD, displayName, emailVerified: true });
  } catch (err) {
    if (err.code === 'auth/user-not-found') {
      await auth.createUser({ uid, email, password: E2E_PASSWORD, displayName, emailVerified: true });
    } else {
      throw err;
    }
  }
}

async function run() {
  // Altozano's villagers. A member's person carries the residence link that
  // joinVillage writes in the app — the syncMunicipalityPeople trigger projects
  // it into municipalityPeople, which the village's Personas list reads.
  const villageMembers = [
    { user: users.admin, role: 'admin' },
    { user: users.attendee, role: 'user' },
    // Joins joinVillage in flow 30, but is already "another villager" of
    // Altozano for flows 52, 53, 55, 70, 72 and 82.
    { user: users.joiner, role: 'user' },
  ];
  const villageMemberUids = new Set(villageMembers.map(({ user }) => user.uid));

  // Auth accounts + persons/{id} + users/{uid} profile docs. The person is
  // linked via personId so the app treats the user as onboarded (otherwise the
  // register FAB never renders — it diverts to complete-profile).
  const onboarded = [
    users.admin,
    users.attendee,
    users.superAdmin,
    users.joiner,
    users.throwaway,
    users.joinVillageAdmin,
  ];
  for (const u of onboarded) {
    await upsertUser(u);
    await db
      .collection('persons')
      .doc(u.personId)
      .set(
        buildPersonData({
          givenName: u.givenName,
          firstSurname: u.firstSurname,
          createdBy: u.uid,
          userId: u.uid,
          municipalityLinks: villageMemberUids.has(u.uid)
            ? [{ municipalityId: village.docId, barrioId: null }]
            : u === users.joinVillageAdmin
              ? [{ municipalityId: joinVillage.docId, barrioId: null }]
              : [],
        }),
        { merge: true },
      );
    await db
      .collection('users')
      .doc(u.uid)
      .set(
        buildUserData({
          displayName: u.displayName,
          email: u.email,
          personId: u.personId,
          telephone: u.telephone,
        }),
        { merge: true },
      );
    // Answered already, so the usage-analytics page never opens over a flow.
    // A "no": the suite must never feed the dev Analytics property.
    await db
      .collection('users')
      .doc(u.uid)
      .collection('privacySettings')
      .doc('account')
      .set(buildPrivacySettingsData({ usageAnalytics: false }));
  }

  await db
    .collection('persons')
    .doc(dependentPerson.docId)
    .set(
      buildPersonData({
        givenName: dependentPerson.givenName,
        firstSurname: dependentPerson.firstSurname,
        birthday: dependentPerson.birthday,
        createdBy: users.attendee.uid,
        userId: null,
        municipalityLinks: [{ municipalityId: village.docId, barrioId: null }],
      }),
      { merge: true },
    );

  // The "fresh" user is Auth-only: no persons/{id}, no users/{uid} profile. The
  // onboarding-profile flow signs it in and drives complete-profile from scratch.
  await upsertUser(users.fresh);
  // Its answer only, under no profile: the onboarding flow must not meet the
  // usage-analytics page afterwards (nor feed the dev Analytics property).
  await db
    .collection('users')
    .doc(users.fresh.uid)
    .collection('privacySettings')
    .doc('account')
    .set(buildPrivacySettingsData({ usageAnalytics: false }));

  // App super-admin grant. Presence of admins/{uid} is what isAppAdmin() tests;
  // it authorizes respondToOrganizerRequest in the organizer-request flow.
  await db.collection('admins').doc(users.superAdmin.uid).set(buildAdminData(), { merge: true });

  // Activated village = municipality doc + community overlay + members
  const coords = new GeoPoint(village.coordinates.lat, village.coordinates.lng);
  await db
    .collection('municipalities')
    .doc(village.docId)
    .set(
      {
        ...buildMunicipalityData({
          name: village.name,
          province: village.province,
          comunidadAutonoma: village.comunidadAutonoma,
          codigoINE: village.codigoINE,
          slug: village.slug,
          coordinates: coords,
        }),
        // Altozano has an Embajador, so a group proposed there waits for its
        // Equipo to approve it (flow 70): in a pueblo without one it would go
        // live at once (autoApproveWithoutAmbassador).
        community: buildVillageCommunity({
          description: village.description,
          organizerId: users.admin.uid,
        }),
        communityActive: true,
      },
      { merge: true },
    );
  const members = db.collection('municipalities').doc(village.docId).collection('members');
  for (const { user, role } of villageMembers) {
    await members.doc(user.uid).set(buildVillageMemberData({ userId: user.uid, role }), { merge: true });
  }

  const joinCoords = new GeoPoint(joinVillage.coordinates.lat, joinVillage.coordinates.lng);
  await db
    .collection('municipalities')
    .doc(joinVillage.docId)
    .set(
      {
        ...buildMunicipalityData({
          name: joinVillage.name,
          province: joinVillage.province,
          comunidadAutonoma: joinVillage.comunidadAutonoma,
          codigoINE: joinVillage.codigoINE,
          slug: joinVillage.slug,
          coordinates: joinCoords,
        }),
        community: buildVillageCommunity({
          description: joinVillage.description,
        }),
        communityActive: true,
      },
      { merge: true },
    );
  await db
    .collection('municipalities')
    .doc(joinVillage.docId)
    .collection('members')
    .doc(users.joinVillageAdmin.uid)
    .set(buildVillageMemberData({ userId: users.joinVillageAdmin.uid, role: 'admin' }), { merge: true });

  // Active village, started but organizer-less (community.organizerId === null).
  // The organizer-request flow requests to organize it; approval sets the
  // organizerId and promotes the requester to admin.
  const solanaCoords = new GeoPoint(
    organizerlessVillage.coordinates.lat,
    organizerlessVillage.coordinates.lng,
  );
  await db
    .collection('municipalities')
    .doc(organizerlessVillage.docId)
    .set(
      {
        ...buildMunicipalityData({
          name: organizerlessVillage.name,
          province: organizerlessVillage.province,
          comunidadAutonoma: organizerlessVillage.comunidadAutonoma,
          codigoINE: organizerlessVillage.codigoINE,
          slug: organizerlessVillage.slug,
          coordinates: solanaCoords,
        }),
        community: buildVillageCommunity({ description: organizerlessVillage.description }),
        communityActive: true,
      },
      { merge: true },
    );

  // Approved organization + founding admin member. approveOrganization writes
  // the member in prod; the demo org seeder omits it, so seed it here directly.
  await db
    .collection('organizations')
    .doc(org.docId)
    .set(
      buildOrganizationData({
        name: org.name,
        type: org.type,
        description: org.description,
        municipalityId: village.docId,
        villageSlug: village.slug,
        requestedBy: users.admin.uid,
        status: 'approved',
        reviewedBy: users.admin.uid,
        reviewedAt: new Date(),
      }),
      { merge: true },
    );
  await db
    .collection('organizations')
    .doc(org.docId)
    .collection('members')
    .doc(users.admin.uid)
    .set(buildOrgMemberData({ userId: users.admin.uid, role: 'admin' }), { merge: true });

  // Approved peña that admits members by request. Its only member is its admin,
  // who resolves the joiner's request in the org-join-request flow.
  await db
    .collection('organizations')
    .doc(approvalOrg.docId)
    .set(
      buildOrganizationData({
        name: approvalOrg.name,
        type: approvalOrg.type,
        description: approvalOrg.description,
        municipalityId: village.docId,
        villageSlug: village.slug,
        requestedBy: users.admin.uid,
        status: 'approved',
        reviewedBy: users.admin.uid,
        reviewedAt: new Date(),
        joinPolicy: 'approval',
      }),
      { merge: true },
    );
  await db
    .collection('organizations')
    .doc(approvalOrg.docId)
    .collection('members')
    .doc(users.admin.uid)
    .set(buildOrgMemberData({ userId: users.admin.uid, role: 'admin' }), { merge: true });

  // The Grupos flows' asociación: admin + one integrante (see fixtures.mjs).
  // The other two orgs only seed their admin; here the member matters.
  for (const [orgFixture, adminUid, memberUids] of [
    [groupOrg, users.admin.uid, [users.attendee.uid]],
    [switchOrg, users.attendee.uid, []],
  ]) {
    await db
      .collection('organizations')
      .doc(orgFixture.docId)
      .set(
        buildOrganizationData({
          name: orgFixture.name,
          type: orgFixture.type,
          description: orgFixture.description,
          municipalityId: village.docId,
          villageSlug: village.slug,
          requestedBy: adminUid,
          status: 'approved',
          reviewedBy: users.admin.uid,
          reviewedAt: new Date(),
        }),
        { merge: true },
      );
    const members = db.collection('organizations').doc(orgFixture.docId).collection('members');
    await members.doc(adminUid).set(buildOrgMemberData({ userId: adminUid, role: 'admin' }), { merge: true });
    for (const uid of memberUids) {
      await members.doc(uid).set(buildOrgMemberData({ userId: uid, role: 'member' }), { merge: true });
    }
  }

  await db
    .collection('events')
    .doc(pastYearlyEvent.docId)
    .set(
      buildEventData({
        title: pastYearlyEvent.title,
        description: pastYearlyEvent.description,
        startDate: new Date(Date.now() + pastYearlyEvent.startOffsetDays * DAY_MS),
        endDate: new Date(Date.now() + pastYearlyEvent.endOffsetDays * DAY_MS),
        location: buildLocationData({
          coordinates: village.coordinates,
          displayName: `Plaza Mayor, ${village.name}`,
        }),
        telephoneRequired: false,
        status: pastYearlyEvent.status,
        repeatsYearly: true,
        organizerUserIds: [users.admin.uid],
        organizerOrgIds: [org.docId],
        createdBy: users.admin.uid,
        municipalityId: village.docId,
        villageName: village.name,
        villageSlug: village.slug,
        villageCoordinates: coords,
      }),
      { merge: true },
    );

  // Upcoming published event in the village
  const startDate = new Date(Date.now() + event.startOffsetDays * DAY_MS);
  await db
    .collection('events')
    .doc(event.docId)
    .set(
      buildEventData({
        title: event.title,
        description: event.description,
        startDate,
        location: buildLocationData({
          coordinates: village.coordinates,
          displayName: `Plaza Mayor, ${village.name}`,
        }),
        maxAttendees: event.maxAttendees,
        telephoneRequired: false,
        status: event.status,
        organizerUserIds: [users.admin.uid],
        organizerOrgIds: [org.docId],
        createdBy: users.admin.uid,
        municipalityId: village.docId,
        villageName: village.name,
        villageSlug: village.slug,
        villageCoordinates: coords,
      }),
      { merge: true },
    );

  await db
    .collection('events')
    .doc(capacityEvent.docId)
    .set(
      buildEventData({
        title: capacityEvent.title,
        description: capacityEvent.description,
        startDate: new Date(Date.now() + capacityEvent.startOffsetDays * DAY_MS),
        location: buildLocationData({
          coordinates: village.coordinates,
          displayName: `Centro social, ${village.name}`,
        }),
        maxAttendees: capacityEvent.maxAttendees,
        telephoneRequired: false,
        status: capacityEvent.status,
        organizerUserIds: [users.admin.uid],
        organizerOrgIds: [org.docId],
        createdBy: users.admin.uid,
        municipalityId: village.docId,
        villageName: village.name,
        villageSlug: village.slug,
        villageCoordinates: coords,
      }),
      { merge: true },
    );

  await db
    .collection('events')
    .doc(farEvent.docId)
    .set(
      buildEventData({
        title: farEvent.title,
        description: farEvent.description,
        startDate: new Date(Date.now() + farEvent.startOffsetDays * DAY_MS),
        location: buildLocationData({
          coordinates: joinVillage.coordinates,
          displayName: `Plaza, ${joinVillage.name}`,
        }),
        maxAttendees: farEvent.maxAttendees,
        telephoneRequired: false,
        status: farEvent.status,
        organizerUserIds: [users.admin.uid],
        organizerOrgIds: [],
        createdBy: users.admin.uid,
        municipalityId: joinVillage.docId,
        villageName: joinVillage.name,
        villageSlug: joinVillage.slug,
        villageCoordinates: joinCoords,
      }),
      { merge: true },
    );

  await db
    .collection('events')
    .doc(signupEvent.docId)
    .set(
      buildEventData({
        title: signupEvent.title,
        description: signupEvent.description,
        startDate: new Date(Date.now() + signupEvent.startOffsetDays * DAY_MS),
        location: buildLocationData({
          coordinates: village.coordinates,
          displayName: `Polideportivo, ${village.name}`,
        }),
        maxAttendees: signupEvent.maxAttendees,
        telephoneRequired: signupEvent.telephoneRequired,
        requiresPayment: signupEvent.requiresPayment,
        minBirthYear: signupEvent.minBirthYear,
        maxBirthYear: signupEvent.maxBirthYear,
        attendeesVisibility: signupEvent.attendeesVisibility,
        signupFields: signupEvent.signupFields,
        status: signupEvent.status,
        organizerUserIds: [users.admin.uid],
        organizerOrgIds: [org.docId],
        createdBy: users.admin.uid,
        municipalityId: village.docId,
        villageName: village.name,
        villageSlug: village.slug,
        villageCoordinates: coords,
      }),
      { merge: true },
    );

  await db
    .collection('events')
    .doc(groupEvent.docId)
    .set(
      buildEventData({
        title: groupEvent.title,
        description: groupEvent.description,
        startDate: new Date(Date.now() + groupEvent.startOffsetDays * DAY_MS),
        location: buildLocationData({
          coordinates: village.coordinates,
          displayName: `Merendero, ${village.name}`,
        }),
        maxAttendees: groupEvent.maxAttendees,
        signupGroupSize: groupEvent.signupGroupSize,
        telephoneRequired: false,
        status: groupEvent.status,
        organizerUserIds: [users.admin.uid],
        organizerOrgIds: [org.docId],
        createdBy: users.admin.uid,
        municipalityId: village.docId,
        villageName: village.name,
        villageSlug: village.slug,
        villageCoordinates: coords,
      }),
      { merge: true },
    );

  await db
    .collection('events')
    .doc(privateEvent.docId)
    .set(
      buildEventData({
        title: privateEvent.title,
        description: privateEvent.description,
        startDate: new Date(Date.now() + privateEvent.startOffsetDays * DAY_MS),
        location: buildLocationData({
          coordinates: village.coordinates,
          displayName: `Local de la peña, ${village.name}`,
        }),
        maxAttendees: privateEvent.maxAttendees,
        telephoneRequired: false,
        status: privateEvent.status,
        visibility: 'organization',
        visibilityOrgId: approvalOrg.docId,
        // Not the admin: an organizer may read the event by that rule alone,
        // and flow 63 must prove the peña-member read path.
        organizerUserIds: [users.superAdmin.uid],
        organizerOrgIds: [approvalOrg.docId],
        createdBy: users.superAdmin.uid,
        municipalityId: village.docId,
        villageName: village.name,
        villageSlug: village.slug,
        villageCoordinates: coords,
      }),
      { merge: true },
    );

  await db
    .collection('comments')
    .doc(otherUserComment.docId)
    .set(
      buildCommentData({
        entityKind: otherUserComment.entityKind,
        entityId: otherUserComment.entityId,
        municipalityId: village.docId,
        authorUserId: users.admin.uid,
        body: otherUserComment.body,
        createdAt: new Date(),
      }),
      { merge: true },
    );

  await db
    .collection('municipalities')
    .doc(village.docId)
    .collection('places')
    .doc(place.docId)
    .set(
      buildPlaceData({
        name: place.name,
        kind: place.kind,
        description: place.description,
        municipalityId: village.docId,
        proposedBy: users.admin.uid,
      }),
      { merge: true },
    );

  await db
    .collection('municipalities')
    .doc(village.docId)
    .collection('barrios')
    .doc(barrio.docId)
    .set(
      buildBarrioData({
        name: barrio.name,
        municipalityId: village.docId,
        proposedBy: users.admin.uid,
      }),
      { merge: true },
    );

  const newsAt = new Date();
  await db
    .collection('news')
    .doc(newsPost.docId)
    .set(
      buildNewsPostData({
        municipalityId: village.docId,
        villageSlug: village.slug,
        createdBy: users.admin.uid,
        organizerUserIds: [users.admin.uid],
        title: newsPost.title,
        body: newsPost.body,
        category: newsPost.category,
        createdAt: newsAt,
        updatedAt: newsAt,
      }),
      { merge: true },
    );

  await db
    .collection('municipalities')
    .doc(village.docId)
    .collection('places')
    .doc(cemetery.docId)
    .set(
      buildPlaceData({
        name: cemetery.name,
        kind: cemetery.kind,
        description: cemetery.description,
        municipalityId: village.docId,
        proposedBy: users.admin.uid,
      }),
      { merge: true },
    );
  for (const p of burialPersons) {
    await db
      .collection('persons')
      .doc(p.docId)
      .set(
        buildPersonData({
          givenName: p.givenName,
          firstSurname: p.firstSurname,
          isPublic: p.isPublic,
          createdBy: users.attendee.uid,
          userId: null,
          municipalityLinks: [{ municipalityId: village.docId, barrioId: null }],
        }),
        { merge: true },
      );
  }

  console.log(
    `[seed:e2e] seeded emulator (users=${users.admin.uid},${users.attendee.uid},` +
      `${users.superAdmin.uid},${users.joiner.uid},${users.fresh.uid} ` +
      `village=${village.docId} organizerless=${organizerlessVillage.docId} ` +
      `joinVillage=${joinVillage.docId} org=${org.docId} approvalOrg=${approvalOrg.docId} ` +
      `event=${event.docId} ` +
      `capacityEvent=${capacityEvent.docId} groupEvent=${groupEvent.docId} signupEvent=${signupEvent.docId} ` +
      `privateEvent=${privateEvent.docId} ` +
      `comment=${otherUserComment.docId})`,
  );
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[seed:e2e] failed:', err);
    process.exit(1);
  });
