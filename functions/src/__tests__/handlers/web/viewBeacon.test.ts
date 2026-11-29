// The read site's view beacon against the Firestore emulator: an entity page
// carries it, and loading it adds one shared-link visit to the doc's readCount —
// for a person, never for a crawler, a hidden doc or another pueblo's doc.

import { describe, it, expect, beforeEach } from 'vitest';
import * as admin from 'firebase-admin';
import { entityPath, wordPath } from '@cultuvilla/shared/utils';
import { resetEmulators } from '../../helpers/firestoreEmulator';
import { handle, type WebResponse } from '../../../web/handler';
import { renderDocument } from '../../../web/document';
import { resetViewThrottle, viewBeaconPath } from '../../../web/view';

const db = () => admin.firestore();
const NOW = new Date('2026-08-01T10:00:00Z');
const PHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const WHATSAPP = 'WhatsApp/2.23.20.0 A';

function get(pathname: string, opts: { userAgent?: string | null; ip?: string; method?: string } = {}): Promise<WebResponse> {
  return handle(
    { pathname, userAgent: opts.userAgent === undefined ? PHONE : opts.userAgent, ip: opts.ip ?? '203.0.113.7', method: opts.method },
    { db: db(), bucket: 'test-bucket', now: NOW },
  );
}

async function readCount(path: string): Promise<unknown> {
  return (await db().doc(path).get()).get('readCount');
}

beforeEach(async () => {
  await resetEmulators();
  resetViewThrottle();
  const d = db();
  await d.doc('municipalities/m1').set({ name: 'Matabuena', slug: 'matabuena', communityActive: true });
  await d.doc('events/e1').set({ municipalityId: 'm1', title: 'Fiestas', status: 'published', readCount: 3 });
  await d.doc('events/e2').set({ municipalityId: 'm1', title: 'Borrador', status: 'draft', readCount: 0 });
  await d.doc('news/n1').set({ municipalityId: 'm2', title: 'Otro pueblo', status: 'active', readCount: 0 });
  await d.doc('municipalities/m1/places/p1').set({ name: 'Ermita', status: 'active', images: [], readCount: 0 });
  await d.doc('vocabularyTerms/m1__garbanzo').set({ municipalityId: 'm1', term: 'garbanzo', status: 'active', readCount: 0 });
});

describe('the view beacon', () => {
  it('is carried by an entity page and a word page', async () => {
    const event = await get(entityPath('event', { id: 'e1', title: 'Fiestas', villageSlug: 'matabuena' }));
    if (event.kind !== 'page') throw new Error(`expected a page, got ${event.kind}`);
    expect(event.page.beacon).toBe(viewBeaconPath('event', 'm1', 'e1'));
    expect(renderDocument(event.page, { canonical: 'https://x/', appPath: '/' })).toContain(
      `<img class="beacon" src="/_v/event/m1/e1" alt="" width="1" height="1"/>`,
    );

    const word = await get(wordPath('matabuena', 'garbanzo'));
    if (word.kind !== 'page') throw new Error(`expected a page, got ${word.kind}`);
    expect(word.page.beacon).toBe('/_v/vocabularyTerm/m1/m1__garbanzo');
  });

  it('is left off a page that is not an entity', async () => {
    const village = await get('/matabuena');
    if (village.kind !== 'page') throw new Error(`expected a page, got ${village.kind}`);
    expect(village.page.beacon).toBeUndefined();
  });

  it('counts a visit from a phone', async () => {
    expect(await get('/_v/event/m1/e1')).toEqual({ kind: 'beacon' });
    expect(await readCount('events/e1')).toBe(4);
  });

  it('counts a place under its pueblo and a word', async () => {
    await get('/_v/place/m1/p1');
    await get('/_v/vocabularyTerm/m1/m1__garbanzo');
    expect(await readCount('municipalities/m1/places/p1')).toBe(1);
    expect(await readCount('vocabularyTerms/m1__garbanzo')).toBe(1);
  });

  it('skips a link-preview fetcher and a request with no user agent', async () => {
    await get('/_v/event/m1/e1', { userAgent: WHATSAPP });
    await get('/_v/event/m1/e1', { userAgent: null, ip: '203.0.113.8' });
    expect(await readCount('events/e1')).toBe(3);
  });

  it('skips a doc an anonymous visitor may not open, or one of another pueblo', async () => {
    await get('/_v/event/m1/e2');
    await get('/_v/news/m1/n1');
    await get('/_v/event/m1/missing');
    expect(await readCount('events/e2')).toBe(0);
    expect(await readCount('news/n1')).toBe(0);
    expect((await db().doc('events/missing').get()).exists).toBe(false);
  });

  it('counts one visit per visitor and doc an hour', async () => {
    await get('/_v/event/m1/e1');
    await get('/_v/event/m1/e1');
    await get('/_v/event/m1/e1', { ip: '198.51.100.1' });
    expect(await readCount('events/e1')).toBe(5);
  });

  it('answers a HEAD without counting', async () => {
    expect(await get('/_v/event/m1/e1', { method: 'HEAD' })).toEqual({ kind: 'beacon' });
    expect(await readCount('events/e1')).toBe(3);
  });
});
