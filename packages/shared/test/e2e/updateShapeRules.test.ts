// An update must leave a document the strict converter still reads. Each update
// rule re-checks the resulting document with the same shape function its create
// rule uses (isValid<Kind>Shape), so an editor can no longer add an unknown key,
// delete a required one, or change a field's type through an edit.
//
// The "installed binaries" cases replay the exact payloads the 1.10.0 edit
// screens send (prod config/appVersion minSupported), which must keep working:
// a place edit writes its pin as a plain {lat,lng} map, because updatePlace's
// raw updateDoc bypasses the converter.
import { describe, it } from 'vitest';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { deleteField, doc, setDoc, updateDoc, type DocumentData, type UpdateData } from 'firebase/firestore';
import { useRulesTestEnv } from '../helpers/rulesTestEnv';
import { asUser, firestoreOf, seed } from '../helpers/roles';
import { buildBarrioData, buildPlaceData } from '../../src/models/municipality/MunicipalityDataModel';
import { buildFestivalPosterData } from '../../src/models/festivalPoster/FestivalPosterDataModel';
import { buildNewsPostData } from '../../src/models/news/NewsPostDataModel';

const getEnv = useRulesTestEnv();

const M = 'm1';
const AUTHOR = 'author';

const hidden = { status: 'hidden', hiddenBy: 'boss', hiddenAt: new Date(), hiddenReason: 'spam' };

function newsDoc(extra: Record<string, unknown> = {}) {
  return {
    ...buildNewsPostData({
      municipalityId: M,
      villageSlug: 'villa',
      createdBy: AUTHOR,
      organizerUserIds: [AUTHOR],
      title: 'Bando',
      body: 'Texto',
      category: 'fiesta',
      createdAt: new Date(),
      publishedAt: new Date(),
      updatedAt: new Date(),
    }),
    ...extra,
  };
}

function placeDoc(extra: Record<string, unknown> = {}) {
  return {
    ...buildPlaceData({ name: 'Ermita', kind: 'hermitage', municipalityId: M, proposedBy: AUTHOR }),
    ...extra,
  };
}

function barrioDoc(extra: Record<string, unknown> = {}) {
  return { ...buildBarrioData({ name: 'El Arrabal', municipalityId: M, proposedBy: AUTHOR }), ...extra };
}

function posterDoc(extra: Record<string, unknown> = {}) {
  return {
    ...buildFestivalPosterData({
      municipalityId: M,
      villageSlug: 'villa',
      proposedBy: AUTHOR,
      year: 2026,
      images: ['https://x/cartel.jpg'],
      createdAt: new Date(),
    }),
    ...extra,
  };
}

interface Kind {
  name: string;
  path: string;
  make: (extra?: Record<string, unknown>) => Record<string, unknown>;
  /** A field of the create shape the edit screens may write, and a wrong type for it. */
  field: string;
  wrongType: string | number;
  /** A required field an edit must not delete. */
  required: string;
  /** What the 1.10.0 edit screen sends. */
  v110: UpdateData<DocumentData>[];
}

const KINDS: Kind[] = [
  {
    name: 'news',
    path: 'news/n1',
    make: newsDoc,
    field: 'title',
    wrongType: 42,
    required: 'body',
    v110: [
      {
        title: 'Bando nuevo',
        body: 'Otro texto',
        content: [{ type: 'text', text: 'Otro texto', mentions: [], links: [], marks: [] }],
        category: 'tradicion',
        coverImage: { storagePath: 'news/n1/cover.jpg', width: 800, height: 600 },
        organizerUserIds: [AUTHOR],
        organizerOrgIds: [],
        updatedAt: new Date(),
      },
    ],
  },
  {
    name: 'place',
    path: `municipalities/${M}/places/p1`,
    make: placeDoc,
    field: 'kind',
    wrongType: 'castle',
    required: 'description',
    v110: [
      { images: ['https://x/a.jpg'] },
      {
        name: 'Ermita de San Roque',
        kind: 'church',
        description: null,
        coordinates: { lat: 40.03, lng: -3.6 },
        locationLabel: 'Camino de la Ermita',
        contributorUserIds: [AUTHOR],
        contributorOrgIds: [],
      },
      {
        name: 'Ermita',
        kind: 'hermitage',
        description: 'Del siglo XVI',
        coordinates: null,
        locationLabel: null,
        contributorUserIds: [],
        contributorOrgIds: [],
      },
    ],
  },
  {
    name: 'barrio',
    path: `municipalities/${M}/barrios/b1`,
    make: barrioDoc,
    field: 'images',
    wrongType: 'https://x/a.jpg',
    required: 'images',
    v110: [{ name: 'Arrabal' }, { images: ['https://x/a.jpg'] }],
  },
  {
    name: 'festival poster',
    path: 'festivalPosters/f1',
    make: posterDoc,
    field: 'year',
    wrongType: '2026',
    required: 'title',
    v110: [
      {
        year: 2025,
        title: 'Fiestas de San Roque',
        images: ['https://x/cartel.jpg', 'https://x/b.jpg'],
        contributorUserIds: [AUTHOR],
        contributorOrgIds: [],
        datePrecision: 'day',
        startsAt: new Date('2025-08-14'),
        endsAt: new Date('2025-08-18'),
      },
    ],
  },
];

async function seedDoc(path: string, data: Record<string, unknown>) {
  await seed(getEnv(), async (ctx) => {
    const db = firestoreOf(ctx);
    await setDoc(doc(db, `municipalities/${M}/members/${AUTHOR}`), {
      role: 'user',
      joinedAt: new Date(),
      profileAnswers: {},
      profileCompletedAt: null,
    });
    await setDoc(doc(db, path), data);
  });
}

describe('update rules validate the resulting shape', () => {
  for (const k of KINDS) {
    describe(k.name, () => {
      it('accepts every payload the 1.10.0 edit screen sends', async () => {
        for (const patch of k.v110) {
          await seedDoc(k.path, k.make());
          await assertSucceeds(updateDoc(doc(asUser(getEnv(), AUTHOR), k.path), patch));
        }
      });

      it('accepts an edit to a hidden doc whose counters have moved', async () => {
        await seedDoc(k.path, k.make({ ...hidden, commentCount: 3, readCount: 12 }));
        await assertSucceeds(updateDoc(doc(asUser(getEnv(), AUTHOR), k.path), k.v110[0]));
      });

      it('rejects an unknown key', async () => {
        await seedDoc(k.path, k.make());
        await assertFails(updateDoc(doc(asUser(getEnv(), AUTHOR), k.path), { junk: true }));
      });

      it('rejects deleting a required key', async () => {
        await seedDoc(k.path, k.make());
        await assertFails(updateDoc(doc(asUser(getEnv(), AUTHOR), k.path), { [k.required]: deleteField() }));
      });

      it(`rejects a wrong type on ${k.field}`, async () => {
        await seedDoc(k.path, k.make());
        await assertFails(updateDoc(doc(asUser(getEnv(), AUTHOR), k.path), { [k.field]: k.wrongType }));
      });
    });
  }

  it('place: rejects a location name without a pin', async () => {
    await seedDoc(KINDS[1].path, placeDoc());
    await assertFails(
      updateDoc(doc(asUser(getEnv(), AUTHOR), KINDS[1].path), { locationLabel: 'Camino de la Ermita' }),
    );
  });

  it('place: rejects a sixth image', async () => {
    await seedDoc(KINDS[1].path, placeDoc());
    await assertFails(
      updateDoc(doc(asUser(getEnv(), AUTHOR), KINDS[1].path), { images: ['1', '2', '3', '4', '5', '6'] }),
    );
  });

  it('news: rejects a category outside the catalogue', async () => {
    await seedDoc(KINDS[0].path, newsDoc());
    await assertFails(updateDoc(doc(asUser(getEnv(), AUTHOR), KINDS[0].path), { category: 'deportes' }));
  });

  it('barrio: a seeded pedanía (osm, seat) can still be renamed', async () => {
    await seedDoc(KINDS[2].path, barrioDoc({ kind: 'pedania', source: 'osm', isSeat: true, proposedBy: AUTHOR }));
    await assertSucceeds(updateDoc(doc(asUser(getEnv(), AUTHOR), KINDS[2].path), { name: 'Ibarra' }));
  });
});
