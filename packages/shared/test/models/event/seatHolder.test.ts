import { describe, expect, it } from 'vitest';
import { seatHolderUid, seatHolderUids } from '../../../src/models/event/seatHolder';

describe('seatHolderUid', () => {
  it('returns the account on a seat', () => {
    expect(seatHolderUid({ userId: 'u1' })).toBe('u1');
  });

  it('returns null for a walk-in, which has no account', () => {
    expect(seatHolderUid({ userId: '' })).toBeNull();
  });
});

describe('seatHolderUids', () => {
  it('dedupes holders and drops walk-ins', () => {
    expect(
      seatHolderUids([{ userId: 'u1' }, { userId: '' }, { userId: 'u1' }, { userId: 'u2' }]),
    ).toEqual(new Set(['u1', 'u2']));
  });

  it('is empty for a roster of walk-ins only', () => {
    expect(seatHolderUids([{ userId: '' }, { userId: '' }]).size).toBe(0);
  });
});
