#!/usr/bin/env node
/**
 * Makes the E2E village a busy one, for `pnpm smooth:server` only: a long Explora
 * feed and news list, every one with a photo of the size the app uploads. The
 * E2E set stays small on purpose, so this runs after `seed:e2e`, never inside it.
 *
 * It only ever writes to the emulator.
 */
import sharp from 'sharp';
import { buildEventData, buildLocationData, buildNewsPostData } from '@cultuvilla/shared/models';

import { EMULATOR, GeoPoint, bucket, db } from './lib/context.mjs';
import { org, users, village } from '../data/seed-fixtures/e2e/fixtures.mjs';

if (!EMULATOR) {
  console.error('[seed:smooth] Emulator env not detected: this seeder never targets the real project.');
  process.exit(1);
}

/** More than the 50 Explora asks for at once. */
const EVENTS = 60;
const NEWS = 30;
/** What `apps/mobile/lib/downscale.ts` leaves of a phone's photo. */
const PHOTO = { width: 1600, height: 1200 };
const HOUR_MS = 60 * 60 * 1000;
/** The computer's Storage emulator, as an Android emulator reaches it. */
const STORAGE_FROM_DEVICE = 'http://10.0.2.2:9199';

const numbered = (count, make) => Promise.all(Array.from({ length: count }, (_, i) => make(i, String(i).padStart(2, '0'))));

/** A photo no other one shares a cache entry with. */
async function uploadPhoto(storagePath, seed) {
  const background = { r: (seed * 47) % 256, g: (seed * 89) % 256, b: (seed * 131) % 256 };
  const grain = await sharp({
    create: { width: 200, height: 150, channels: 3, background, noise: { type: 'gaussian', mean: 128, sigma: 40 } },
  }).png().toBuffer();
  const photo = await sharp(grain).tint(background).resize(PHOTO).jpeg({ quality: 80 }).toBuffer();
  await bucket.file(storagePath).save(photo, { contentType: 'image/jpeg', resumable: false });
  return storagePath;
}

const photoUrl = (storagePath) => `${STORAGE_FROM_DEVICE}/v0/b/${bucket.name}/o/${encodeURIComponent(storagePath)}?alt=media`;

const seedEvent = async (i, id) => {
  const docId = `smooth-event-${id}`;
  const photo = await uploadPhoto(`municipalities/${village.docId}/events/${docId}/image/photo.jpg`, i);
  await db.collection('events').doc(docId).set(
    buildEventData({
      title: `Actividad de prueba ${id}`,
      description: 'Una tarde en la plaza con música, juegos para los pequeños y merienda para todo el pueblo. '.repeat(4).trim(),
      startDate: new Date(Date.now() + (i + 1) * 12 * HOUR_MS),
      location: buildLocationData({ coordinates: village.coordinates, displayName: `Plaza Mayor, ${village.name}` }),
      imageURL: photoUrl(photo),
      telephoneRequired: false,
      status: 'published',
      organizerUserIds: [users.admin.uid],
      organizerOrgIds: [org.docId],
      createdBy: users.admin.uid,
      municipalityId: village.docId,
      villageName: village.name,
      villageSlug: village.slug,
      villageCoordinates: new GeoPoint(village.coordinates.lat, village.coordinates.lng),
    }),
  );
};

const seedNews = async (i, id) => {
  const docId = `smooth-news-${id}`;
  const image = { storagePath: await uploadPhoto(`news/${docId}/images/photo.jpg`, EVENTS + i), ...PHOTO };
  const at = new Date(Date.now() - i * 24 * HOUR_MS);
  await db.collection('news').doc(docId).set(
    buildNewsPostData({
      municipalityId: village.docId,
      villageSlug: village.slug,
      createdBy: users.admin.uid,
      organizerUserIds: [users.admin.uid],
      title: `Noticia de prueba ${id}`,
      body: 'El pueblo se reunió para recordar cómo se vivía antes. '.repeat(6).trim(),
      category: 'historia',
      images: [image],
      coverImage: image,
      createdAt: at,
      updatedAt: at,
    }),
  );
};

await numbered(EVENTS, seedEvent);
await numbered(NEWS, seedNews);
console.log(`[seed:smooth] ${village.name}: ${EVENTS} events and ${NEWS} news, each with its photo`);
process.exit(0);
