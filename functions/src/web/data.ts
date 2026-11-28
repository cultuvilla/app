import type { Firestore } from 'firebase-admin/firestore';
import {
  entityPath,
  festivalPosterLinkTarget,
  formatDate,
  formatFestivalPosterDates,
  formatHistoryEntryDate,
  historicalCentury,
  historicalCenturyLabel,
  pickWordOfTheDay,
  variantImageURL,
  villagePath,
  wordPath,
  type UrlEntityKind,
} from '@cultuvilla/shared/utils';
import {
  fiestaProgrammeDays,
  firstOfEachSeries,
  LISTED_EVENT_STATUSES,
  OTHER_VILLAGES_SHOWN,
  upcomingThenPast,
  VILLAGE_RANKING_DOC,
  WRAPPED_CARDS,
  wrappedId,
  type WrappedCard,
} from '@cultuvilla/shared/models';
import { isOrgPrivateEvent, isPublicDoc, isPubliclyListed, PUBLIC_STATUS } from '@cultuvilla/shared/policy';
import { arr, bool, date, num, obj, str, strArr, type Raw } from './read';
import type { RichTextInput } from './richText';
import { msg } from './copy';
import { EventPricesSchema, eventPriceLines } from '@cultuvilla/shared/models';

/**
 * Everything the read site reads, and the single place that decides what an
 * anonymous visitor may see. Each loader re-applies the visibility the app's
 * rules and screens apply — `status`, private events, approved orgs — because
 * the Admin SDK bypasses firestore.rules entirely. The answers come from
 * `@cultuvilla/shared/policy` (`isPublicDoc`, `isPubliclyListed`,
 * `isOrgPrivateEvent`, `PUBLIC_STATUS`), never a status or pointer check
 * written here.
 *
 * Queries copy the app's own shapes exactly, so they ride indexes that already
 * exist; a new shape would put `firestore.indexes.json` into this change.
 */

const TZ = 'Europe/Madrid';

export interface Card {
  href: string;
  title: string;
  subtitle: string | null;
  imageUrl: string | null;
  /** The upload itself, for when its `_card` variant was never generated. */
  originalUrl?: string | null;
}

export interface Village {
  id: string;
  name: string;
  slug: string;
  province: string | null;
  escudoUrl: string | null;
  /** The pueblo has a Cultuvilla community; an inactive one is a bare municipality. */
  active: boolean;
  description: string | null;
  lat: number | null;
  lng: number | null;
  locationLabel: string | null;
}

function toVillage(id: string, d: Raw): Village {
  const coords = obj(d['coordinates']);
  return {
    id,
    name: str(d['name']) ?? '',
    slug: str(d['slug']) ?? '',
    province: str(d['province']),
    escudoUrl: str(d['escudoManualUrl']) ?? str(d['escudoUrl']),
    active: bool(d['communityActive']),
    description: str(obj(d['community'])?.['description']),
    lat: num(coords?.['lat']),
    lng: num(coords?.['lng']),
    locationLabel: str(d['locationLabel']),
  };
}

export async function loadVillageBySlug(db: Firestore, slug: string): Promise<Village | null> {
  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const snap = await db.collection('municipalities').where('slug', '==', slug).limit(1).get();
  const [doc] = snap.docs;
  return snap.empty ? null : toVillage(doc.id, doc.data());
}

export async function loadVillageById(db: Firestore, id: string): Promise<Village | null> {
  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const snap = await db.collection('municipalities').doc(id).get();
  return snap.exists ? toVillage(snap.id, snap.data() ?? {}) : null;
}

/**
 * Every pueblo with an active community, by name. Same single-field shape as
 * the sitemap's query, uncapped: /pueblos promises all of them, and active
 * communities number in the tens, not the 8,000 municipalities.
 */
export async function loadActiveVillages(db: Firestore): Promise<Village[]> {
  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const snap = await db.collection('municipalities').where('communityActive', '==', true).get();
  return snap.docs
    .map((d) => toVillage(d.id, d.data()))
    .filter((v) => v.slug && v.name)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export interface AmbassadorView {
  name: string;
  photoUrl: string | null;
  /** The upload itself, for when its `_thumb` variant was never generated. */
  originalPhotoUrl: string | null;
  female: boolean;
  village: Village;
}

/**
 * The Embajadores the /embajadores wall shows: each active pueblo's
 * `community.organizerId`, through their account to the person doc, which is
 * the profile of record. Only a public, living person appears: the Admin SDK
 * bypasses the rule that enforces `isPublic` in the app, so it is re-checked
 * here. Two batched reads, however many pueblos there are.
 */
export async function loadAmbassadors(db: Firestore): Promise<AmbassadorView[]> {
  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const snap = await db.collection('municipalities').where('communityActive', '==', true).get();
  const held = snap.docs.flatMap((d) => {
    const raw = d.data();
    const uid = str(obj(raw['community'])?.['organizerId']);
    const village = toVillage(d.id, raw);
    return uid && village.slug && village.name ? [{ uid, village }] : [];
  });
  if (held.length === 0) return [];

  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const users = await db.getAll(...held.map((h) => db.collection('users').doc(h.uid)));
  const personIds = users.map((u) => (u.exists ? str(u.get('personId')) : null));
  const wanted = [...new Set(personIds.filter((id): id is string => id !== null))];
  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const persons = wanted.length > 0 ? await db.getAll(...wanted.map((id) => db.collection('persons').doc(id))) : [];
  const byId = new Map(persons.filter((p) => p.exists).map((p) => [p.id, p.data() ?? {}]));

  return held
    .flatMap(({ village }, i) => {
      const id = personIds[i];
      const p = id ? byId.get(id) : undefined;
      if (!p || !bool(p['isPublic'])) return [];
      if (p['deathDate'] != null || p['burialPlace'] != null) return [];
      const name = [str(p['givenName']), str(p['firstSurname'])].filter(Boolean).join(' ');
      if (!name) return [];
      const photo = str(p['photoURL']);
      return [{ name, photoUrl: variantImageURL(photo, 'thumb'), originalPhotoUrl: photo, female: p['sex'] === 'female', village }];
    })
    .sort((a, b) => a.village.name.localeCompare(b.village.name, 'es'));
}

/**
 * The best-ranked other pueblos, from the nightly `refreshVillageRanking` doc —
 * empty until it has run once. The ranking only holds active pueblos.
 */
export async function loadOtherVillages(db: Firestore, excludeId: string): Promise<Card[]> {
  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const snap = await db.collection('villageRankings').doc(VILLAGE_RANKING_DOC).get();
  return arr(snap.get('villages'))
    .map((raw) => obj(raw) ?? {})
    .filter((v) => str(v['id']) !== excludeId && str(v['slug']) && str(v['name']))
    .slice(0, OTHER_VILLAGES_SHOWN)
    .map((v) => ({
      href: villagePath(str(v['slug']) ?? ''),
      title: str(v['name']) ?? '',
      subtitle: str(v['province']),
      imageUrl: str(v['escudoUrl']),
    }));
}

/** Card-sized image; the app writes `_card` variants for its own uploads. */
export function cardImage(url: string | null): string | null {
  return variantImageURL(url, 'card');
}

function cardImages(url: string | null): Pick<Card, 'imageUrl' | 'originalUrl'> {
  return { imageUrl: cardImage(url), originalUrl: url };
}

// ── Events ──────────────────────────────────────────────────────────────────

export interface EventView {
  id: string;
  title: string;
  description: string | null;
  start: Date | null;
  end: Date | null;
  locationName: string | null;
  imageUrl: string | null;
  cancelled: boolean;
  /** Org-only event: the page withholds everything but the fact it exists. */
  private: boolean;
  /** The org it is private to, as stored; null when public. */
  visibilityOrgId: string | null;
  municipalityId: string | null;
  /** The weekly series this occurrence belongs to, or null when standalone. */
  seriesId: string | null;
  /** What it charges, as text lines ("General: 15,00 €"); empty when it names no price. */
  priceLines: string[];
}


export function toEvent(id: string, d: Raw): EventView {
  return {
    id,
    title: str(d['title']) ?? '',
    description: str(d['description']),
    start: date(d['startDate']),
    end: date(d['endDate']),
    locationName: str(obj(d['location'])?.['displayName']),
    imageUrl: str(d['imageURL']) ?? str(d['villageCoverImage']),
    cancelled: d['status'] === 'cancelled',
    private: isOrgPrivateEvent(d),
    visibilityOrgId: isOrgPrivateEvent(d) ? String(d['visibilityOrgId']) : null,
    municipalityId: str(d['municipalityId']),
    seriesId: str(obj(d['series'])?.['id']),
    priceLines: priceLinesOf(d['prices']),
  };
}

// A stored map that no longer parses shows no price rather than a wrong one.
function priceLinesOf(raw: unknown): string[] {
  const parsed = EventPricesSchema.nullable().safeParse(raw ?? null);
  return parsed.success && parsed.data ? eventPriceLines(parsed.data, msg) : [];
}

export async function loadEvent(db: Firestore, id: string): Promise<EventView | null> {
  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const snap = await db.collection('events').doc(id).get();
  if (!snap.exists) return null;
  const d = snap.data() ?? {};
  if (!isPublicDoc('event', d)) return null;
  return toEvent(snap.id, d);
}

export function eventWhen(e: Pick<EventView, 'start' | 'end'>): string | null {
  if (!e.start) return null;
  const start = `${formatDate(e.start, 'long', TZ)}, ${formatDate(e.start, 'time', TZ)}`;
  if (!e.end || formatDate(e.end, 'short', TZ) === formatDate(e.start, 'short', TZ)) return start;
  return `${start} – ${formatDate(e.end, 'long', TZ)}`;
}

function eventCard(e: EventView, villageSlug: string): Card {
  return {
    href: entityPath('event', { id: e.id, title: e.title, villageSlug }),
    title: e.title,
    subtitle: e.start ? formatDate(e.start, 'dayMonth', TZ) : null,
    ...cardImages(e.imageUrl),
  };
}

// ── News ────────────────────────────────────────────────────────────────────

export type NewsBlockView =
  | { type: 'text'; style: 'paragraph' | 'section' | 'subsection'; rich: RichTextInput }
  | { type: 'image'; url: string; caption: RichTextInput | null };

export interface NewsView {
  id: string;
  title: string;
  category: string | null;
  publishedAt: Date | null;
  coverUrl: string | null;
  blocks: NewsBlockView[];
  municipalityId: string | null;
}

/**
 * News images are stored by path, not URL. `news/{postId}/images/*` is public
 * in storage.rules, so the plain media URL needs no token or signature.
 */
export function storageMediaUrl(bucket: string, path: string): string {
  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media`;
}

function toNews(id: string, d: Raw, bucket: string): NewsView {
  const imagePath = (value: unknown) => str(obj(value)?.['storagePath']);
  const cover = imagePath(d['coverImage']) ?? imagePath(arr(d['images'])[0]);
  const blocks: NewsBlockView[] = arr(d['content']).flatMap((raw): NewsBlockView[] => {
    const b = obj(raw);
    if (!b) return [];
    if (b['type'] === 'text') {
      const text = str(b['text']);
      if (!text) return [];
      const style = b['style'] === 'section' || b['style'] === 'subsection' ? b['style'] : 'paragraph';
      return [{ type: 'text', style, rich: { text, mentions: b['mentions'], links: b['links'], marks: b['marks'] } }];
    }
    if (b['type'] === 'image') {
      const path = str(b['storagePath']);
      if (!path) return [];
      const caption = str(b['caption']);
      return [
        {
          type: 'image',
          url: storageMediaUrl(bucket, path),
          caption: caption
            ? { text: caption, mentions: b['captionMentions'], links: b['captionLinks'], marks: b['captionMarks'] }
            : null,
        },
      ];
    }
    return [];
  });
  // Posts written before block content carry a plain `body`.
  const legacy = str(d['body']);
  if (blocks.length === 0 && legacy) blocks.push({ type: 'text', style: 'paragraph', rich: { text: legacy } });
  return {
    id,
    title: str(d['title']) ?? '',
    category: str(d['category']),
    publishedAt: date(d['publishedAt']) ?? date(d['createdAt']),
    coverUrl: cover ? storageMediaUrl(bucket, cover) : null,
    blocks,
    municipalityId: str(d['municipalityId']),
  };
}

export async function loadNews(db: Firestore, bucket: string, id: string): Promise<NewsView | null> {
  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const snap = await db.collection('news').doc(id).get();
  if (!snap.exists || !isPublicDoc('news', snap.data() ?? {})) return null;
  return toNews(snap.id, snap.data() ?? {}, bucket);
}

function newsCard(n: NewsView, villageSlug: string): Card {
  return {
    href: entityPath('news', { id: n.id, title: n.title, villageSlug }),
    title: n.title,
    subtitle: n.publishedAt ? formatDate(n.publishedAt, 'dayMonth', TZ) : null,
    imageUrl: n.coverUrl,
  };
}

// ── Organizations ───────────────────────────────────────────────────────────

export interface OrgView {
  id: string;
  name: string;
  description: string | null;
  images: string[];
  type: string | null;
  memberCount: number | null;
  /** The home pueblo; the group's page lives under it. */
  municipalityId: string | null;
  villageSlug: string | null;
  /** The other pueblos the group is listed in. */
  otherMunicipalityIds: string[];
}

function toOrg(id: string, d: Raw): OrgView {
  return {
    id,
    name: str(d['name']) ?? '',
    description: str(d['description']),
    images: strArr(d['images']),
    type: str(d['type']),
    memberCount: num(d['memberCount']),
    municipalityId: str(d['municipalityId']),
    villageSlug: str(d['villageSlug']),
    otherMunicipalityIds: strArr(d['municipalityIds']).filter((m) => m !== d['municipalityId']),
  };
}

export async function loadOrg(db: Firestore, id: string): Promise<OrgView | null> {
  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const snap = await db.collection('organizations').doc(id).get();
  // Pending and rejected orgs are readable by id in the app; the web shows only approved ones.
  if (!snap.exists || !isPublicDoc('organization', snap.data() ?? {})) return null;
  return toOrg(snap.id, snap.data() ?? {});
}

export const COMISION_LABEL = 'Comisión de festejos';

/** A group listed in a pueblo; one from another pueblo links to its home page. */
export function orgCard(o: OrgView, villageSlug: string): Card {
  return {
    href: entityPath('organization', { id: o.id, title: o.name, villageSlug: o.villageSlug ?? villageSlug }),
    title: o.name,
    subtitle:
      o.type === 'comisión'
        ? COMISION_LABEL
        : o.memberCount
          ? msg('organization.membersCount', { count: o.memberCount })
          : null,
    ...cardImages(o.images[0] ?? null),
  };
}

// ── Places & barrios (subcollections of the municipality) ──────────────────

export interface PlaceView {
  id: string;
  name: string;
  kind: string | null;
  description: string | null;
  images: string[];
  locationLabel: string | null;
}

export interface BarrioView {
  id: string;
  name: string;
  kind: string | null;
  images: string[];
  residentCount: number | null;
}

function toPlace(id: string, d: Raw): PlaceView {
  return {
    id,
    name: str(d['name']) ?? '',
    kind: str(d['kind']),
    description: str(d['description']),
    images: strArr(d['images']),
    locationLabel: str(d['locationLabel']),
  };
}

function toBarrio(id: string, d: Raw): BarrioView {
  return {
    id,
    name: str(d['name']) ?? '',
    kind: str(d['kind']),
    images: strArr(d['images']),
    residentCount: num(d['residentCount']),
  };
}

const SUB_KIND = { places: 'place', barrios: 'barrio' } as const;

async function loadActiveSubdoc<T>(
  db: Firestore,
  municipalityId: string,
  collection: 'places' | 'barrios',
  id: string,
  map: (id: string, d: Raw) => T,
): Promise<T | null> {
  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const snap = await db.collection('municipalities').doc(municipalityId).collection(collection).doc(id).get();
  // Readable by anyone in the rules, so the status gate is ours to apply.
  if (!snap.exists || !isPublicDoc(SUB_KIND[collection], snap.data() ?? {})) return null;
  return map(snap.id, snap.data() ?? {});
}

export const loadPlace = (db: Firestore, municipalityId: string, id: string) =>
  loadActiveSubdoc(db, municipalityId, 'places', id, toPlace);

export const loadBarrio = (db: Firestore, municipalityId: string, id: string) =>
  loadActiveSubdoc(db, municipalityId, 'barrios', id, toBarrio);

// ── Festival posters ────────────────────────────────────────────────────────

export interface PosterView {
  id: string;
  title: string | null;
  year: number;
  datesLabel: string | null;
  images: string[];
  municipalityId: string | null;
}

function toPoster(id: string, d: Raw): PosterView {
  const year = num(d['year']) ?? 0;
  const precision = d['datePrecision'] === 'month' || d['datePrecision'] === 'day' ? d['datePrecision'] : 'year';
  return {
    id,
    title: str(d['title']),
    year,
    datesLabel: formatFestivalPosterDates({
      year,
      datePrecision: precision,
      startsAt: date(d['startsAt']),
      endsAt: date(d['endsAt']),
    }),
    images: strArr(d['images']),
    municipalityId: str(d['municipalityId']),
  };
}

export async function loadPoster(db: Firestore, id: string): Promise<PosterView | null> {
  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const snap = await db.collection('festivalPosters').doc(id).get();
  if (!snap.exists || !isPublicDoc('festivalPoster', snap.data() ?? {})) return null;
  return toPoster(snap.id, snap.data() ?? {});
}

export function posterTitle(p: Pick<PosterView, 'title' | 'year'>): string {
  return p.title ?? `Cartel de fiestas ${String(p.year)}`;
}

function posterCard(p: PosterView, villageSlug: string): Card {
  return {
    href: entityPath('festivalPoster', festivalPosterLinkTarget({ ...p, villageSlug })),
    title: posterTitle(p),
    subtitle: p.datesLabel ?? String(p.year),
    ...cardImages(p.images[0] ?? null),
  };
}

// ── History ─────────────────────────────────────────────────────────────────

export interface HistoryView {
  id: string;
  title: string;
  dateLabel: string;
  century: string | null;
  images: { url: string; caption: string | null }[];
  body: RichTextInput | null;
  sources: string | null;
  municipalityId: string | null;
}

interface HistoricalDate {
  year: number;
  month: number | null;
  day: number | null;
}

function historicalDate(value: unknown): HistoricalDate | null {
  const d = obj(value);
  const year = num(d?.['year']);
  return year === null ? null : { year, month: num(d?.['month']), day: num(d?.['day']) };
}

function toHistory(id: string, d: Raw): HistoryView {
  const start = historicalDate(d['start']);
  const body = obj(d['body']);
  const text = str(body?.['text']);
  return {
    id,
    title: str(d['title']) ?? '',
    dateLabel: start
      ? formatHistoryEntryDate({ start, end: historicalDate(d['end']), approximate: bool(d['approximate']) })
      : '',
    century: start ? historicalCenturyLabel(historicalCentury(start.year)) : null,
    images: arr(d['images']).flatMap((raw) => {
      const url = str(obj(raw)?.['url']);
      return url ? [{ url, caption: str(obj(raw)?.['caption']) }] : [];
    }),
    body: text ? { text, mentions: body?.['mentions'], links: body?.['links'], marks: body?.['marks'] } : null,
    sources: str(d['sources']),
    municipalityId: str(d['municipalityId']),
  };
}

export async function loadHistoryEntry(db: Firestore, id: string): Promise<HistoryView | null> {
  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const snap = await db.collection('historyEntries').doc(id).get();
  if (!snap.exists || !isPublicDoc('historyEntry', snap.data() ?? {})) return null;
  return toHistory(snap.id, snap.data() ?? {});
}

// ── Vocabulary ──────────────────────────────────────────────────────────────

export interface TermView {
  id: string;
  slug: string;
  term: string;
  kind: string | null;
}

export interface DefinitionView {
  definition: string;
  example: string | null;
  castellano: string | null;
}

function toTerm(id: string, d: Raw): TermView {
  return { id, slug: id.slice(id.lastIndexOf('__') + 2), term: str(d['term']) ?? '', kind: str(d['kind']) };
}

export async function loadTerm(
  db: Firestore,
  municipalityId: string,
  slug: string,
): Promise<{ term: TermView; definitions: DefinitionView[] } | null> {
  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const snap = await db.collection('vocabularyTerms').doc(`${municipalityId}__${slug}`).get();
  if (!snap.exists || !isPublicDoc('vocabularyTerm', snap.data() ?? {})) return null;
  return { term: toTerm(snap.id, snap.data() ?? {}), definitions: await loadDefinitions(db, snap.id) };
}

async function loadDefinitions(db: Firestore, termId: string): Promise<DefinitionView[]> {
  const snap = await db
    .collection('vocabularyDefinitions')
    .where('termId', '==', termId)
    .where('status', '==', PUBLIC_STATUS.vocabularyDefinition)
    .orderBy('createdAt', 'asc')
    .get();
  return snap.docs.flatMap((doc) => {
    const definition = str(doc.get('definition'));
    return definition
      ? [{ definition, example: str(doc.get('example')), castellano: str(doc.get('castellano')) }]
      : [];
  });
}

// ── Fiestas Wrapped ─────────────────────────────────────────────────────────

export interface WrappedView {
  year: number;
  /** The rendered cards in display order, cover first. */
  images: string[];
  /** The same cards, named, so a page can pick which to show. */
  cards: { card: WrappedCard; url: string }[];
  eventCount: number | null;
  personCount: number | null;
}

/** Only a published Wrapped: a draft is its village admins' to release. */
export async function loadWrapped(db: Firestore, municipalityId: string, year: number): Promise<WrappedView | null> {
  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const snap = await db.collection('villageWrapped').doc(wrappedId(municipalityId, year)).get();
  if (!snap.exists || !isPublicDoc('wrapped', snap.data() ?? {})) return null;
  const images = obj(snap.get('images')) ?? {};
  const stats = obj(snap.get('stats')) ?? {};
  const cards = WRAPPED_CARDS.flatMap((card) => {
    const url = str(images[card]);
    return url ? [{ card, url }] : [];
  });
  return {
    year,
    images: cards.map((c) => c.url),
    cards,
    eventCount: num(stats['eventCount']),
    personCount: num(stats['uniquePersonCount']),
  };
}

// ── Programa de fiestas ─────────────────────────────────────────────────────

export interface ProgrammeEditionView {
  /** The block's name as the profile has it today. */
  name: string;
  startDay: string;
  endDay: string;
  /** The edition's public events by the Madrid day they start on, in order. */
  days: { day: string; events: EventView[] }[];
}

export interface ProgrammeView {
  year: number;
  editions: ProgrammeEditionView[];
  /** The year's cartel, for the link preview. */
  posterUrl: string | null;
}

/**
 * The year's programa de fiestas: every dated edition whose block still
 * exists, each with its public, listed events by day — the app's own reads
 * (editions by village and start day, events by edition and visibility), so
 * they ride the indexes the app declared. Null when the year has no edition
 * with a block to name it.
 */
export async function loadFiestaProgramme(db: Firestore, municipalityId: string, year: number): Promise<ProgrammeView | null> {
  const editionSnap = await byMunicipality(db, 'fiestaEditions', municipalityId).orderBy('startDay', 'asc').get();
  const dated = editionSnap.docs.filter((d) => num(d.get('year')) === year);
  if (dated.length === 0) return null;
  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const village = await db.collection('municipalities').doc(municipalityId).get();
  const blocks = arr(obj(village.get('community'))?.['fiestas']);
  const blockName = (id: string | null) => {
    const block = blocks.map((b) => obj(b)).find((b) => b !== null && str(b['id']) === id);
    return block ? str(block['name']) : null;
  };
  const editions = await Promise.all(
    dated.map(async (doc): Promise<ProgrammeEditionView | null> => {
      const name = blockName(str(doc.get('blockId')));
      const startDay = str(doc.get('startDay'));
      const endDay = str(doc.get('endDay'));
      if (!name || !startDay || !endDay) return null;
      const events = await db
        .collection('events')
        .where('fiestaEditionId', '==', doc.id)
        .where('visibility', '==', 'public')
        .orderBy('startDate', 'asc')
        .get();
      const listed = events.docs.filter((d) => isPubliclyListed('event', d.data())).map((d) => toEvent(d.id, d.data()));
      return { name, startDay, endDay, days: programmeDays(listed) };
    }),
  );
  const named = editions.filter((e): e is ProgrammeEditionView => e !== null);
  if (named.length === 0) return null;
  const posters = await byMunicipality(db, 'festivalPosters', municipalityId).where('status', '==', PUBLIC_STATUS.festivalPoster).orderBy('year', 'desc').get();
  const poster = posters.docs.map((d) => toPoster(d.id, d.data())).find((p) => p.year === year && p.images.length > 0);
  return { year, editions: named, posterUrl: poster?.images[0] ?? null };
}

function programmeDays(events: EventView[]): ProgrammeEditionView['days'] {
  const rows = events.flatMap((event) => (event.start ? [{ event, startDate: event.start }] : []));
  return fiestaProgrammeDays(rows).map(({ day, events: list }) => ({ day, events: list.map((r) => r.event) }));
}

// ── Village-wide lists ──────────────────────────────────────────────────────

const byMunicipality = (db: Firestore, collection: string, municipalityId: string) =>
  db.collection(collection).where('municipalityId', '==', municipalityId);

async function listEvents(db: Firestore, m: string): Promise<EventView[]> {
  const snap = await byMunicipality(db, 'events', m)
    .where('visibility', '==', 'public')
    .where('status', 'in', LISTED_EVENT_STATUSES)
    .orderBy('startDate', 'asc')
    .get();
  return snap.docs.map((d) => toEvent(d.id, d.data()));
}

const HOME_LIMIT = 12;

/**
 * An organization's public events as cards, in the app's order. Status is
 * filtered in memory: the query rides the visibility + organizerOrgIds +
 * startDate index, and a status filter would need another.
 */
export async function loadOrgEventCards(db: Firestore, orgId: string, villageSlug: string, now: Date): Promise<Card[]> {
  const snap = await db
    .collection('events')
    .where('visibility', '==', 'public')
    .where('organizerOrgIds', 'array-contains', orgId)
    .orderBy('startDate', 'asc')
    .get();
  const events = snap.docs
    .filter((d) => isPubliclyListed('event', d.data()))
    .map((d) => toEvent(d.id, d.data()));
  return inListOrder(events, now).slice(0, HOME_LIMIT).map((e) => eventCard(e, villageSlug));
}

async function listNews(db: Firestore, bucket: string, m: string, limit: number): Promise<NewsView[]> {
  const snap = await byMunicipality(db, 'news', m)
    .where('status', '==', PUBLIC_STATUS.news)
    .orderBy('publishedAt', 'desc')
    .limit(limit)
    .get();
  return snap.docs.map((d) => toNews(d.id, d.data(), bucket));
}

async function listPosters(db: Firestore, m: string): Promise<PosterView[]> {
  const snap = await byMunicipality(db, 'festivalPosters', m).where('status', '==', PUBLIC_STATUS.festivalPoster).orderBy('year', 'desc').get();
  return snap.docs.map((d) => toPoster(d.id, d.data()));
}

// Every group present in the pueblo, its own and those from other pueblos it accepted.
async function listOrgs(db: Firestore, m: string): Promise<OrgView[]> {
  // typed-refs: allowed — converter-less read; see the header of data.ts.
  const snap = await db
    .collection('organizations')
    .where('municipalityIds', 'array-contains', m)
    .where('status', '==', PUBLIC_STATUS.organization)
    .orderBy('name', 'asc')
    .get();
  return snap.docs.map((d) => toOrg(d.id, d.data())).sort((a, b) => (b.memberCount ?? 0) - (a.memberCount ?? 0));
}

async function listSub<T>(db: Firestore, m: string, collection: 'places' | 'barrios', map: (id: string, d: Raw) => T) {
  const snap = await db
    .collection('municipalities')
    .doc(m)
    .collection(collection)
    .where('status', '==', PUBLIC_STATUS[SUB_KIND[collection]])
    .orderBy('name', 'asc')
    .get();
  return snap.docs.map((d) => map(d.id, d.data()));
}

async function listHistory(db: Firestore, m: string): Promise<HistoryView[]> {
  const snap = await byMunicipality(db, 'historyEntries', m).where('status', '==', PUBLIC_STATUS.historyEntry).orderBy('sortKey', 'desc').get();
  return snap.docs.map((d) => toHistory(d.id, d.data()));
}

async function listTerms(db: Firestore, m: string): Promise<TermView[]> {
  const snap = await byMunicipality(db, 'vocabularyTerms', m).where('status', '==', PUBLIC_STATUS.vocabularyTerm).orderBy('normalized', 'asc').get();
  return snap.docs.map((d) => toTerm(d.id, d.data()));
}

/**
 * The app's list order — `upcomingThenPast`, then `firstOfEachSeries` — so an
 * event stays upcoming until its Madrid day ends, and a weekly series shows
 * once, at its next date. A row with no start date is never listed: it does
 * not parse under the app's converter either.
 */
export function inListOrder(events: readonly EventView[], now: Date): EventView[] {
  const rows = events.flatMap((event) =>
    event.start
      ? [{ event, startDate: event.start, endDate: event.end, series: event.seriesId ? { id: event.seriesId } : null }]
      : [],
  );
  return firstOfEachSeries(upcomingThenPast(rows, now)).map((r) => r.event);
}

export interface VillageHome {
  events: Card[];
  news: Card[];
  posters: Card[];
  orgs: Card[];
  places: Card[];
  barrios: Card[];
  history: Card[];
  word: { term: TermView; definition: DefinitionView | null; href: string } | null;
}

export async function loadVillageHome(db: Firestore, bucket: string, v: Village, now: Date): Promise<VillageHome> {
  const [events, news, posters, orgs, places, barrios, history, terms] = await Promise.all([
    listEvents(db, v.id),
    listNews(db, bucket, v.id, 10),
    listPosters(db, v.id),
    listOrgs(db, v.id),
    listSub(db, v.id, 'places', toPlace),
    listSub(db, v.id, 'barrios', toBarrio),
    listHistory(db, v.id),
    listTerms(db, v.id),
  ]);
  const picked = pickWordOfTheDay(terms, v.id, now);
  const word = picked
    ? {
        term: picked,
        definition: (await loadDefinitions(db, picked.id))[0] ?? null,
        href: wordPath(v.slug, picked.slug),
      }
    : null;
  const slug = v.slug;
  return {
    events: inListOrder(events, now).slice(0, HOME_LIMIT).map((e) => eventCard(e, slug)),
    news: news.map((n) => newsCard(n, slug)),
    posters: posters.slice(0, HOME_LIMIT).map((p) => posterCard(p, slug)),
    orgs: orgs.slice(0, HOME_LIMIT).map((o) => orgCard(o, slug)),
    places: places.slice(0, HOME_LIMIT).map((p) => placeCard(p, slug)),
    barrios: barrios.slice(0, HOME_LIMIT).map((b) => barrioCard(b, slug)),
    history: history.slice(0, HOME_LIMIT).map((h) => historyCard(h, slug)),
    word,
  };
}

function placeCard(p: PlaceView, villageSlug: string): Card {
  return {
    href: entityPath('place', { id: p.id, title: p.name, villageSlug }),
    title: p.name,
    subtitle: null,
    ...cardImages(p.images[0] ?? null),
  };
}

function barrioCard(b: BarrioView, villageSlug: string): Card {
  return {
    href: entityPath('barrio', { id: b.id, title: b.name, villageSlug }),
    title: b.name,
    subtitle: b.residentCount ? msg('village.admin.barrios.residentCount', { count: b.residentCount }) : null,
    ...cardImages(b.images[0] ?? null),
  };
}

function historyCard(h: HistoryView, villageSlug: string): Card {
  return {
    href: entityPath('historyEntry', { id: h.id, title: h.title, villageSlug }),
    title: h.title,
    subtitle: h.dateLabel || null,
    ...cardImages(h.images[0]?.url ?? null),
  };
}

export type SectionData =
  | { section: 'carteles'; cards: Card[] }
  | { section: 'lugares'; cards: Card[] }
  | { section: 'entidades'; cards: Card[] }
  | { section: 'barrios'; cards: Card[] }
  | { section: 'historia'; groups: { label: string; cards: Card[] }[] }
  | { section: 'vocabulario'; terms: { term: string; kind: string | null; href: string }[] };

export async function loadSection(db: Firestore, v: Village, section: SectionData['section']): Promise<SectionData> {
  switch (section) {
    case 'carteles':
      return { section, cards: (await listPosters(db, v.id)).map((p) => posterCard(p, v.slug)) };
    case 'lugares':
      return { section, cards: (await listSub(db, v.id, 'places', toPlace)).map((p) => placeCard(p, v.slug)) };
    case 'entidades':
      return { section, cards: (await listOrgs(db, v.id)).map((o) => orgCard(o, v.slug)) };
    case 'barrios':
      return { section, cards: (await listSub(db, v.id, 'barrios', toBarrio)).map((b) => barrioCard(b, v.slug)) };
    case 'historia': {
      const groups: { label: string; cards: Card[] }[] = [];
      for (const h of await listHistory(db, v.id)) {
        const label = h.century ?? '';
        const last = groups[groups.length - 1];
        if (groups.length > 0 && last.label === label) last.cards.push(historyCard(h, v.slug));
        else groups.push({ label, cards: [historyCard(h, v.slug)] });
      }
      return { section, groups };
    }
    case 'vocabulario':
      return {
        section,
        terms: (await listTerms(db, v.id)).map((t) => ({ term: t.term, kind: t.kind, href: wordPath(v.slug, t.slug) })),
      };
  }
}

/** The path each entity lives at today — a stale slug or wrong pueblo is redirected here. */
export function canonicalEntityPath(kind: UrlEntityKind, id: string, title: string, villageSlug: string): string {
  return entityPath(kind, { id, title, villageSlug });
}
