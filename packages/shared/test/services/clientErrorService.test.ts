import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/services/callableTransport', () => ({ getCallable: vi.fn() }));

import { getCallable } from '../../src/services/callableTransport';
import { getUserIdHash, logClientError } from '../../src/services/observability/clientErrorService';
import { fakeCallable } from '../helpers/sdkFakes';

describe('clientErrorService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends the payload through getCallable(logClientError)', async () => {
    const call = vi.fn().mockResolvedValue({ data: { ok: true } });
    vi.mocked(getCallable).mockReturnValue(fakeCallable(call));

    await logClientError({ message: 'boom', route: '/x' });

    expect(getCallable).toHaveBeenCalledWith('logClientError');
    expect(call).toHaveBeenCalledWith({ message: 'boom', route: '/x' });
  });

  it('rejects when logClientError fails', async () => {
    vi.mocked(getCallable).mockReturnValue(fakeCallable(vi.fn().mockRejectedValue(new Error('offline'))));
    await expect(logClientError({ message: 'boom' })).rejects.toThrow('offline');
  });

  it('reads the hash through getCallable(getUserIdHash)', async () => {
    const call = vi.fn().mockResolvedValue({ data: { hash: 'abc' } });
    vi.mocked(getCallable).mockReturnValue(fakeCallable(call));

    expect(await getUserIdHash()).toBe('abc');
    expect(getCallable).toHaveBeenCalledWith('getUserIdHash');
  });

  it('returns null when the server sends no hash', async () => {
    vi.mocked(getCallable).mockReturnValue(fakeCallable(vi.fn().mockResolvedValue({ data: null })));
    expect(await getUserIdHash()).toBeNull();
  });
});
