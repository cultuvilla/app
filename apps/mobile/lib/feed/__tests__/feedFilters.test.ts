import {
  filterFeedEvents,
  filterFeedNews,
  hasActiveFeedFilter,
  inDateWindow,
  type FeedFilterState,
} from '../feedFilters';

const none: FeedFilterState = { search: '', villageId: null, date: null, category: null };

describe('hasActiveFeedFilter', () => {
  it('is false with nothing set, on either tab', () => {
    expect(hasActiveFeedFilter('eventos', none)).toBe(false);
    expect(hasActiveFeedFilter('noticias', none)).toBe(false);
  });

  it('ignores a search of only spaces', () => {
    expect(hasActiveFeedFilter('eventos', { ...none, search: '   ' })).toBe(false);
  });

  it('counts the search and the village on both tabs', () => {
    expect(hasActiveFeedFilter('eventos', { ...none, search: 'fiesta' })).toBe(true);
    expect(hasActiveFeedFilter('noticias', { ...none, search: 'fiesta' })).toBe(true);
    expect(hasActiveFeedFilter('eventos', { ...none, villageId: 'mun1' })).toBe(true);
    expect(hasActiveFeedFilter('noticias', { ...none, villageId: 'mun1' })).toBe(true);
  });

  it('counts the date only on events, and the category only on news', () => {
    expect(hasActiveFeedFilter('eventos', { ...none, date: 'hoy' })).toBe(true);
    expect(hasActiveFeedFilter('noticias', { ...none, date: 'hoy' })).toBe(false);
    expect(hasActiveFeedFilter('noticias', { ...none, category: 'fiesta' })).toBe(true);
    expect(hasActiveFeedFilter('eventos', { ...none, category: 'fiesta' })).toBe(false);
  });
});

// 2026-06-20 is a Saturday. 23:30 UTC is already 2026-06-21 in Madrid (CEST, UTC+2).
const SAT_NOON = new Date('2026-06-20T10:00:00Z');

function ev(over: Partial<Parameters<typeof filterFeedEvents>[0][number]> & { id: string }) {
  return {
    municipalityId: 'mun1',
    title: 'Evento',
    description: '',
    startDate: new Date('2026-06-20T18:00:00Z'),
    endDate: null as Date | null,
    villageCoordinates: null as { lat: number; lng: number } | null,
    series: null as { id: string } | null,
    ...over,
  };
}

const noFilter = { search: '', villageId: null, date: null, sortByProximity: false };
const opts = { now: SAT_NOON, referenceCoords: null };
const ids = (list: { id: string }[]) => list.map((e) => e.id);

describe('inDateWindow', () => {
  it('keeps a fiesta that began on Thursday and runs to Sunday under «Hoy»', () => {
    const fiesta = ev({
      id: 'f',
      startDate: new Date('2026-06-18T18:00:00Z'),
      endDate: new Date('2026-06-21T20:00:00Z'),
    });
    expect(inDateWindow(fiesta, 'hoy', SAT_NOON)).toBe(true);
    expect(inDateWindow(fiesta, 'semana', SAT_NOON)).toBe(true);
    expect(inDateWindow(fiesta, 'mes', SAT_NOON)).toBe(true);
  });

  it('drops an event whose last day was yesterday', () => {
    const over = ev({
      id: 'o',
      startDate: new Date('2026-06-17T18:00:00Z'),
      endDate: new Date('2026-06-19T20:00:00Z'),
    });
    expect(inDateWindow(over, 'hoy', SAT_NOON)).toBe(false);
    expect(inDateWindow(over, 'mes', SAT_NOON)).toBe(false);
  });

  it('keeps a single-day event earlier today', () => {
    expect(inDateWindow(ev({ id: 's', startDate: new Date('2026-06-20T06:00:00Z') }), 'hoy', SAT_NOON)).toBe(true);
  });

  it('counts the Madrid day, not the UTC or device one', () => {
    // 2026-06-20T23:30Z is Sunday 01:30 in Madrid.
    const lateUtc = ev({ id: 'l', startDate: new Date('2026-06-20T23:30:00Z') });
    expect(inDateWindow(lateUtc, 'hoy', SAT_NOON)).toBe(false);
    // And "now" at 23:30Z Saturday is already Sunday in Madrid: Saturday's event is over.
    const sunInMadrid = new Date('2026-06-20T23:30:00Z');
    expect(inDateWindow(ev({ id: 'x', startDate: SAT_NOON }), 'hoy', sunInMadrid)).toBe(false);
    expect(inDateWindow(lateUtc, 'hoy', sunInMadrid)).toBe(true);
  });

  it('ends «Esta semana» after 7 Madrid days and «Este mes» after 30', () => {
    // Day 7 from Saturday 20th is Saturday 27th; day 30 is 20 July.
    const day6 = ev({ id: 'a', startDate: new Date('2026-06-26T20:00:00Z') });
    const day7 = ev({ id: 'b', startDate: new Date('2026-06-27T08:00:00Z') });
    expect(inDateWindow(day6, 'semana', SAT_NOON)).toBe(true);
    expect(inDateWindow(day7, 'semana', SAT_NOON)).toBe(false);
    const day29 = ev({ id: 'c', startDate: new Date('2026-07-19T20:00:00Z') });
    const day30 = ev({ id: 'd', startDate: new Date('2026-07-20T08:00:00Z') });
    expect(inDateWindow(day29, 'mes', SAT_NOON)).toBe(true);
    expect(inDateWindow(day30, 'mes', SAT_NOON)).toBe(false);
  });
});

describe('filterFeedEvents', () => {
  it('returns everything, one card per series, with no filter', () => {
    const list = [ev({ id: 'a', series: { id: 's1' } }), ev({ id: 'b', series: { id: 's1' } }), ev({ id: 'c' })];
    expect(ids(filterFeedEvents(list, noFilter, opts))).toEqual(['a', 'c']);
  });

  it('combines village, date and search', () => {
    const list = [
      ev({ id: 'hit', title: 'Verbena', municipalityId: 'mun1' }),
      ev({ id: 'otherVillage', title: 'Verbena', municipalityId: 'mun2' }),
      ev({ id: 'nextWeek', title: 'Verbena', startDate: new Date('2026-06-24T18:00:00Z') }),
      ev({ id: 'otherText', title: 'Misa', description: 'Iglesia' }),
    ];
    const result = filterFeedEvents(list, { search: ' verbena ', villageId: 'mun1', date: 'hoy', sortByProximity: false }, opts);
    expect(ids(result)).toEqual(['hit']);
  });

  it('finds an accented title from a search typed without the accent', () => {
    const list = [ev({ id: 'musica', title: 'Concierto de Música' }), ev({ id: 'misa', title: 'Misa' })];
    expect(ids(filterFeedEvents(list, { ...noFilter, search: 'MUSICA' }, opts))).toEqual(['musica']);
  });

  it('applies the date filter before collapsing a series', () => {
    // The series' first occurrence is next week; its second, today. «Hoy» shows today's.
    const list = [
      ev({ id: 'later', series: { id: 's1' }, startDate: new Date('2026-06-27T18:00:00Z') }),
      ev({ id: 'today', series: { id: 's1' } }),
    ];
    expect(ids(filterFeedEvents(list, { ...noFilter, date: 'hoy' }, opts))).toEqual(['today']);
  });

  it('sorts by proximity only with a reference point, unlocated last', () => {
    const list = [
      ev({ id: 'far', villageCoordinates: { lat: 10, lng: 0 } }),
      ev({ id: 'none' }),
      ev({ id: 'near', villageCoordinates: { lat: 1, lng: 0 } }),
    ];
    const sorted = filterFeedEvents(list, { ...noFilter, sortByProximity: true }, { now: SAT_NOON, referenceCoords: { lat: 0, lng: 0 } });
    expect(ids(sorted)).toEqual(['near', 'far', 'none']);
    expect(ids(filterFeedEvents(list, { ...noFilter, sortByProximity: true }, opts))).toEqual(['far', 'none', 'near']);
  });
});

describe('filterFeedNews', () => {
  const news = [
    { id: 'a', municipalityId: 'mun1', category: 'fiesta' as const, title: 'Corte de agua', body: '' },
    { id: 'b', municipalityId: 'mun2', category: 'fiesta' as const, title: 'Pregón', body: 'Corte de cinta' },
    { id: 'c', municipalityId: 'mun1', category: 'tradicion' as const, title: 'Bando', body: '' },
  ];
  it('filters by village, category and search', () => {
    expect(ids(filterFeedNews(news, { search: '', villageId: 'mun1', category: null }))).toEqual(['a', 'c']);
    expect(ids(filterFeedNews(news, { search: '', villageId: null, category: 'fiesta' }))).toEqual(['a', 'b']);
    expect(ids(filterFeedNews(news, { search: 'CORTE', villageId: null, category: null }))).toEqual(['a', 'b']);
    expect(ids(filterFeedNews(news, { search: 'pregon', villageId: null, category: null }))).toEqual(['b']);
  });
});
