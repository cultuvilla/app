import { haversineKm } from '@cultuvilla/shared/services/feedService';
import {
  addDaysToDayKey,
  eventEndBoundary,
  madridDayKey,
  type EventData,
} from '@cultuvilla/shared/models/event/EventDataModel';
import { firstOfEachSeries, type EventSeries } from '@cultuvilla/shared/models/event/EventSeriesModel';
import type { NewsPostData } from '@cultuvilla/shared/models/news/NewsPostDataModel';
import type { LatLng } from '@cultuvilla/shared/models/core/LocationDataModel';

export type FeedTab = 'eventos' | 'noticias';
export type DatePreset = 'hoy' | 'semana' | 'mes';

/** Explora's filters. null/'' = unset. */
export interface FeedFilterState {
  search: string;
  villageId: string | null;
  date: DatePreset | null;
  category: string | null;
}

/**
 * True when a filter that can hide rows applies to `tab`'s feed — so an empty
 * feed means "nothing matches", not "nothing exists". The date filter only
 * narrows events and the category only news; the proximity sort hides nothing.
 */
export function hasActiveFeedFilter(tab: FeedTab, f: FeedFilterState): boolean {
  if (f.search.trim().length > 0 || f.villageId !== null) return true;
  return tab === 'eventos' ? f.date !== null : f.category !== null;
}

const PRESET_DAYS: Record<DatePreset, number> = { hoy: 1, semana: 7, mes: 30 };

/**
 * True when any Europe/Madrid day of `event` (start day to end day) falls in
 * the window `preset` names, starting today. Overlap, not the start alone: the
 * feed lists an event until its last day is over, so a fiesta that began
 * yesterday is still «Hoy». Day keys only, so the device's clock zone cannot
 * move the window (see docs/decisions/event-news-ownership-and-single-date.md).
 */
export function inDateWindow(
  event: Pick<EventData, 'startDate' | 'endDate'>,
  preset: DatePreset,
  now: Date,
): boolean {
  const today = madridDayKey(now);
  const windowEnd = addDaysToDayKey(today, PRESET_DAYS[preset]);
  return madridDayKey(eventEndBoundary(event)) >= today && madridDayKey(event.startDate) < windowEnd;
}

type FilterableEvent = Pick<
  EventData,
  'municipalityId' | 'title' | 'description' | 'startDate' | 'endDate' | 'villageCoordinates'
> & { series: Pick<EventSeries, 'id'> | null };
type FilterableNews = Pick<NewsPostData, 'municipalityId' | 'category' | 'title' | 'body'>;

/**
 * Explora's events under its filters: village, date, search, then the
 * proximity sort when asked and a reference point exists — and one card per
 * series last, so a date filter still finds the matching occurrence of a
 * weekly series.
 */
export function filterFeedEvents<E extends FilterableEvent>(
  events: readonly E[],
  filters: Pick<FeedFilterState, 'search' | 'villageId' | 'date'> & { sortByProximity: boolean },
  { now, referenceCoords }: { now: Date; referenceCoords: LatLng | null },
): E[] {
  const query = filters.search.trim().toLowerCase();
  let list: E[] = [...events];
  if (filters.villageId) list = list.filter((e) => e.municipalityId === filters.villageId);
  const date = filters.date;
  if (date) list = list.filter((e) => inDateWindow(e, date, now));
  if (query) {
    list = list.filter(
      (e) => e.title.toLowerCase().includes(query) || e.description.toLowerCase().includes(query),
    );
  }
  if (filters.sortByProximity && referenceCoords) {
    const dist = (e: E) =>
      e.villageCoordinates ? haversineKm(referenceCoords, e.villageCoordinates) : Number.POSITIVE_INFINITY;
    list.sort((a, b) => dist(a) - dist(b));
  }
  return firstOfEachSeries(list);
}

/** Explora's news under its filters: village, category, search. */
export function filterFeedNews<N extends FilterableNews>(
  news: readonly N[],
  filters: Pick<FeedFilterState, 'search' | 'villageId' | 'category'>,
): N[] {
  const query = filters.search.trim().toLowerCase();
  let list: N[] = [...news];
  if (filters.villageId) list = list.filter((n) => n.municipalityId === filters.villageId);
  if (filters.category) list = list.filter((n) => n.category === filters.category);
  if (query) {
    list = list.filter(
      (n) => n.title.toLowerCase().includes(query) || n.body.toLowerCase().includes(query),
    );
  }
  return list;
}
