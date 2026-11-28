import { describe, it, expect, vi } from 'vitest';

const callable = vi.fn((input: unknown) => Promise.resolve({ data: { echo: input } }));
vi.mock('../../src/firebase', () => ({ getFirebaseFunctions: vi.fn(() => ({})) }));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn(() => callable) }));

import { httpsCallable } from 'firebase/functions';
import { fetchCuotaAgeTiers } from '../../src/services/cuotaService';
import { GetCuotaAgeTiersInputSchema } from '../../src/models/organization/cuotaAgeTiers';

describe('fetchCuotaAgeTiers', () => {
  it('asks getCuotaAgeTiers for one period', async () => {
    await fetchCuotaAgeTiers('o1', '2026');
    expect(httpsCallable).toHaveBeenCalledWith({}, 'getCuotaAgeTiers');
    expect(callable).toHaveBeenCalledWith({ orgId: 'o1', periodKey: '2026' });
    expect(GetCuotaAgeTiersInputSchema.safeParse(callable.mock.calls[0]?.[0]).success).toBe(true);
  });
});
