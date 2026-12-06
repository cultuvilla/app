// The group's year summary reads its priced events (two queries, since a list
// over `events` must pin visibility) and each event's sign-ups. These pin the
// query shapes, that a refused private part still answers, and that the
// income only emits once every event's sign-ups have answered.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = { next: (snap: unknown) => void; error: (err: unknown) => void; unsubscribed: boolean };
const listeners = vi.hoisted(() => [] as Listener[]);

vi.mock('../../src/firebase', () => ({ getDb: vi.fn() }));
vi.mock('../../src/firebase/refs/client', () => ({
  eventsCollection: vi.fn(() => ({})),
  eventDoc: vi.fn(() => ({})),
  eventRegistrationsCollection: vi.fn(() => ({})),
  eventRegistrationPrivateDoc: vi.fn(() => ({})),
  eventSeatTokensCollection: vi.fn(() => ({})),
  eventRegistrationEventsCollection: vi.fn(() => ({})),
}));
vi.mock('../../src/firebase/sdk/firestore', () => ({
  onSnapshot: (_q: unknown, _options: unknown, next: Listener['next'], error: Listener['error']) => {
    const listener: Listener = { next, error, unsubscribed: false };
    listeners.push(listener);
    return () => {
      listener.unsubscribed = true;
    };
  },
  query: vi.fn(() => ({})),
  where: vi.fn(() => ({})),
  orderBy: vi.fn(() => ({})),
  limit: vi.fn(() => ({})),
  collectionGroup: vi.fn(() => ({})),
  Timestamp: { fromDate: (d: Date) => d },
}));

import { where } from '../../src/firebase/sdk/firestore';
import { watchPricedEventsForYear } from '../../src/services/eventService';
import { watchEventIncomeForYear } from '../../src/services/registrationService';

const refused = Object.assign(new Error('denied'), { code: 'firestore/permission-denied' });

function snapshot(rows: Record<string, unknown>[]) {
  return { docs: rows.map((r) => ({ id: r.id as string, data: () => r })) };
}

const event = (id: string, day: string) => ({ id, title: id, startDate: new Date(`${day}T12:00:00Z`) });

beforeEach(() => {
  listeners.length = 0;
  vi.mocked(where).mockClear();
});

describe('watchPricedEventsForYear', () => {
  it("asks for the group's public priced events and those private to it, in the Madrid year", () => {
    const onNext = vi.fn();
    watchPricedEventsForYear('org1', '2026', onNext, vi.fn());

    const calls = vi.mocked(where).mock.calls;
    expect(calls).toContainEqual(['visibility', '==', 'public']);
    expect(calls).toContainEqual(['visibilityOrgId', '==', 'org1']);
    expect(calls).toContainEqual(['prices.orgId', '==', 'org1']);
    expect(calls).toContainEqual(['startDate', '>=', new Date('2025-12-31T23:00:00Z')]);
    expect(calls).toContainEqual(['startDate', '<', new Date('2026-12-31T23:00:00Z')]);

    listeners[0].next(snapshot([event('verano', '2026-08-15')]));
    listeners[1].error(refused);
    expect(onNext).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'verano' })]);
  });
});

describe('watchEventIncomeForYear', () => {
  it("adds each event's paid sign-ups, emitting only once every event has answered", () => {
    const onNext = vi.fn();
    const onError = vi.fn();
    const unwatch = watchEventIncomeForYear('org1', '2026', onNext, onError);

    listeners[0].next(snapshot([event('verano', '2026-08-15')]));
    listeners[1].next(snapshot([event('matanza', '2026-02-10')]));
    // One listener per event's sign-ups, opened once the events are known,
    // oldest event first.
    expect(listeners).toHaveLength(4);
    expect(onNext).not.toHaveBeenCalled();

    listeners[2].next(snapshot([{ id: 'r1', priceCents: 1500, paidAt: new Date(), status: 'confirmed' }]));
    expect(onNext).not.toHaveBeenCalled();
    listeners[3].next(snapshot([{ id: 'r2', priceCents: 800, paidAt: null, status: 'confirmed' }]));

    expect(onError).not.toHaveBeenCalled();
    const income = onNext.mock.lastCall?.[0] as { eventId: string; paidCents: number; unpaidCents: number }[];
    expect(income.map((e) => [e.eventId, e.paidCents, e.unpaidCents])).toEqual([
      ['matanza', 1500, 0],
      ['verano', 0, 800],
    ]);

    unwatch();
    expect(listeners.every((l) => l.unsubscribed)).toBe(true);
  });

  it('stops listening to an event that leaves the year', () => {
    const onNext = vi.fn();
    watchEventIncomeForYear('org1', '2026', onNext, vi.fn());
    listeners[0].next(snapshot([event('verano', '2026-08-15')]));
    listeners[1].next(snapshot([]));
    listeners[2].next(snapshot([]));
    expect(onNext).toHaveBeenLastCalledWith([expect.objectContaining({ eventId: 'verano' })]);

    listeners[0].next(snapshot([]));
    expect(listeners[2].unsubscribed).toBe(true);
    expect(onNext).toHaveBeenLastCalledWith([]);
  });

  it('reports a failed read once', () => {
    const onError = vi.fn();
    watchEventIncomeForYear('org1', '2026', vi.fn(), onError);
    listeners[0].next(snapshot([event('a', '2026-03-01'), event('b', '2026-04-01')]));
    listeners[1].next(snapshot([]));
    const boom = new Error('unavailable');
    listeners[2].error(boom);
    listeners[3].error(boom);
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
