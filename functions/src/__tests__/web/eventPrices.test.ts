import { describe, it, expect } from 'vitest';
import type { Village } from '../../web/data';
import { toEvent } from '../../web/data';
import { render } from '../../web/html';
import { eventPage } from '../../web/pages';

const village: Village = {
  id: 'v1',
  name: 'Matabuena',
  slug: 'matabuena',
  province: 'Segovia',
  escudoUrl: null,
  active: true,
  description: null,
  lat: null,
  lng: null,
  locationLabel: null,
};

const stored = (prices: unknown) => ({
  title: 'Matanza',
  description: 'Comida de la asociación',
  startDate: new Date('2026-12-12T13:00:00Z'),
  endDate: null,
  status: 'published',
  visibilityOrgId: null,
  municipalityId: 'v1',
  prices,
});

// Decided 2026-11-28: on the read site the price is text only.
describe('event prices on the read site', () => {
  it('lists every tier as text', () => {
    const e = toEvent('e1', stored({ orgId: 'o1', socioCents: 0, adultCents: 1500, childCents: 800, childUpToAge: 12 }));
    const body = render(eventPage(village, e, '/x').body);
    expect(body).toMatch(/Socios: gratis · General: 15,00\s€ · Niños hasta 12 años: 8,00\s€/);
  });

  it('shows nothing for an event without prices, or with a map that no longer parses', () => {
    for (const prices of [null, undefined, { adultCents: 'quince' }]) {
      const e = toEvent('e1', stored(prices));
      expect(e.priceLines).toEqual([]);
      expect(render(eventPage(village, e, '/x').body)).not.toContain('💶');
    }
  });
});
