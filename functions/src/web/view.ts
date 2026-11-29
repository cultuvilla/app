import { FieldValue, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { isPublicDoc } from '@cultuvilla/shared/policy';
import { VIEW_BEACON_SEGMENT } from '@cultuvilla/shared/utils';
import { str } from './read';
import type { ViewKind } from './routes';
import { classifyDevice } from './visit';

/**
 * The read site's view beacon: every entity page loads `/_v/<kind>/<pueblo>/<id>`
 * as a 1×1 image, and that request adds one to the doc's `readCount`, the same
 * counter the app's `recordEntityView` callable feeds. So the number an author
 * sees counts the WhatsApp link recipient too.
 *
 * Why a beacon and not a write on the page render: Hosting caches a page for an
 * hour at the edge, so a render-time write would count one visit an hour. The
 * beacon is answered uncached, so every load reaches the function.
 *
 * A link-preview fetcher never loads an image from the page, and a crawler that
 * does is dropped by its user agent (`classifyDevice`). The second write the read
 * site takes (docs/decisions/web-is-a-read-site.md § The view beacon).
 */

export function viewBeaconPath(kind: ViewKind, municipalityId: string, id: string): string {
  return `/${VIEW_BEACON_SEGMENT}/${kind}/${encodeURIComponent(municipalityId)}/${encodeURIComponent(id)}`;
}

const TOP_LEVEL: Record<Exclude<ViewKind, 'place' | 'barrio'>, string> = {
  event: 'events',
  news: 'news',
  organization: 'organizations',
  festivalPoster: 'festivalPosters',
  historyEntry: 'historyEntries',
  vocabularyTerm: 'vocabularyTerms',
};

function docFor(db: Firestore, kind: ViewKind, municipalityId: string, id: string): DocumentReference {
  // typed-refs: allowed — converter-less, like every read-site read (data.ts).
  if (kind === 'place') return db.collection('municipalities').doc(municipalityId).collection('places').doc(id);
  // typed-refs: allowed — as above.
  if (kind === 'barrio') return db.collection('municipalities').doc(municipalityId).collection('barrios').doc(id);
  return db.collection(TOP_LEVEL[kind]).doc(id);
}

/** One count per visitor and doc an hour, in this instance's memory: best-effort, not a guarantee. */
const THROTTLE_MS = 60 * 60 * 1000;
const MAX_TRACKED = 10_000;
const recent = new Map<string, number>();

/** Whether this visit counts; records it when it does. Exported for tests. */
export function admitView(key: string, now: number): boolean {
  const last = recent.get(key);
  if (last !== undefined && now - last < THROTTLE_MS) return false;
  if (recent.size >= MAX_TRACKED) {
    for (const [k, at] of recent) if (now - at >= THROTTLE_MS) recent.delete(k);
    if (recent.size >= MAX_TRACKED) recent.clear();
  }
  recent.set(key, now);
  return true;
}

export function resetViewThrottle(): void {
  recent.clear();
}

export type ViewOutcome = 'counted' | 'bot' | 'throttled' | 'not-public';

export interface ViewRequest {
  kind: ViewKind;
  municipalityId: string;
  id: string;
  userAgent: string | null;
  ip: string;
}

export async function recordReadSiteView(db: Firestore, req: ViewRequest, now: Date): Promise<ViewOutcome> {
  if (classifyDevice(req.userAgent).device === 'bot') return 'bot';
  // Before the read, so a reload costs nothing at all.
  if (!admitView(`${req.ip}|${req.kind}|${req.id}`, now.getTime())) return 'throttled';
  const ref = docFor(db, req.kind, req.municipalityId, req.id);
  // The page a hidden doc would have is a 404 without a beacon, so a beacon for
  // one is a hand-made request: it must not count.
  const snap = await ref.get();
  const d = snap.data() ?? {};
  const inPueblo = req.kind === 'place' || req.kind === 'barrio' || str(d['municipalityId']) === req.municipalityId;
  if (!snap.exists || !inPueblo || !isPublicDoc(req.kind, d)) return 'not-public';
  try {
    await ref.update('readCount', FieldValue.increment(1));
  } catch (err) {
    // Deleted between the read and the write: nothing left to count.
    logger.warn('readSite view not counted', {
      handler: 'readSite',
      entityKind: req.kind,
      err: err instanceof Error ? err.message : String(err),
    });
    return 'not-public';
  }
  return 'counted';
}
