import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-constants', () => ({
  default: { expoConfig: { extra: { deepLinkHost: 'example.test.app' } } },
}));

import { selectWeekAgenda, WEEK_AGENDA_MAX_LINES } from '../../src/utils/weekAgenda';
import { buildWeekAgendaMessage } from '../../src/services/deepLinkService';
import { formatDate } from '../../src/utils/format';

type Ev = Parameters<typeof selectWeekAgenda>[0][number];

// 2026-11-28 is a Saturday; 10:00 in Madrid (CET, UTC+1).
const NOW = new Date('2026-11-28T09:00:00Z');

function ev(id: string, startIso: string, over: Partial<Ev> = {}): Ev {
  return {
    id,
    title: `Evento ${id}`,
    startDate: new Date(startIso),
    endDate: null,
    status: 'published',
    visibilityOrgId: null,
    ...over,
  };
}

describe('selectWeekAgenda', () => {
  it('keeps the next seven Madrid days, soonest first', () => {
    const picked = selectWeekAgenda(
      [
        ev('late', '2026-12-04T18:00:00Z'), // Fri 4, day 7 of 7
        ev('next-week', '2026-12-04T23:30:00Z'), // 00:30 Sat 5 in Madrid: out
        ev('today', '2026-11-28T17:00:00Z'),
        ev('yesterday', '2026-11-27T22:59:00Z'), // 23:59 Fri 27 in Madrid: out
        ev('midnight', '2026-11-27T23:00:00Z'), // 00:00 Sat 28 in Madrid: in
      ],
      NOW,
    );
    expect(picked.map((e) => e.id)).toEqual(['midnight', 'today', 'late']);
  });

  it('keeps an event that started before today and is still on', () => {
    const picked = selectWeekAgenda(
      [ev('fiesta', '2026-11-26T18:00:00Z', { endDate: new Date('2026-11-29T22:00:00Z') })],
      NOW,
    );
    expect(picked.map((e) => e.id)).toEqual(['fiesta']);
  });

  it('leaves out what the anonymous reader cannot see listed', () => {
    const picked = selectWeekAgenda(
      [
        ev('private', '2026-11-29T10:00:00Z', { visibilityOrgId: 'org1' }),
        ev('cancelled', '2026-11-29T11:00:00Z', { status: 'cancelled' }),
        ev('public', '2026-11-29T12:00:00Z'),
      ],
      NOW,
    );
    expect(picked.map((e) => e.id)).toEqual(['public']);
  });
});

describe('buildWeekAgendaMessage', () => {
  const t = (key: string, vars: Record<string, string | number> = {}) =>
    `${key}(${Object.entries(vars)
      .map(([k, v]) => `${k}=${String(v)}`)
      .join(',')})`;

  it('writes one line per event with its read-site link, then the village link', () => {
    const start = new Date('2026-11-29T17:00:00Z');
    const message = buildWeekAgendaMessage(
      { name: 'Matabuena', slug: 'matabuena' },
      [ev('abc', start.toISOString(), { title: 'Concierto en la plaza' })],
      t,
    );
    const when = `${formatDate(start, 'weekdayDay', 'Europe/Madrid')} · ${formatDate(start, 'time', 'Europe/Madrid')}`;
    expect(message.split('\n')).toEqual([
      'village.weekAgenda.message.title(name=Matabuena)',
      `village.weekAgenda.message.line(when=${when},title=Concierto en la plaza,url=https://example.test.app/matabuena/evento/concierto-en-la-plaza_abc)`,
      'village.weekAgenda.message.footer(name=Matabuena,url=https://example.test.app/matabuena)',
    ]);
  });

  it('caps the list and counts the rest', () => {
    const events = Array.from({ length: WEEK_AGENDA_MAX_LINES + 3 }, (_, i) =>
      ev(`e${String(i)}`, `2026-11-29T${String(8 + i).padStart(2, '0')}:00:00Z`),
    );
    const lines = buildWeekAgendaMessage({ name: 'Matabuena', slug: 'matabuena' }, events, t).split('\n');
    expect(lines.filter((l) => l.startsWith('village.weekAgenda.message.line('))).toHaveLength(
      WEEK_AGENDA_MAX_LINES,
    );
    expect(lines).toContain('village.weekAgenda.message.more(count=3)');
  });

  it('builds links from the slug, whatever the village name', () => {
    const message = buildWeekAgendaMessage(
      { name: 'Villanueva de la Cañada', slug: 'villanueva-de-la-canada' },
      [ev('x1', '2026-11-29T10:00:00Z', { title: 'Misa' })],
      t,
    );
    expect(message).toContain('https://example.test.app/villanueva-de-la-canada/evento/misa_x1');
    expect(message).toContain('url=https://example.test.app/villanueva-de-la-canada)');
  });
});

describe('formatDate weekdayDay', () => {
  it('reads as a capitalised short weekday and the day', () => {
    expect(formatDate(new Date('2026-11-29T17:00:00Z'), 'weekdayDay', 'Europe/Madrid')).toBe('Dom 29');
  });
});
