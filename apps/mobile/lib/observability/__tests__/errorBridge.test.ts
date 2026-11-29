import { getUserIdHash, logClientError } from '@cultuvilla/shared/services/observability/clientErrorService';
import { fetchUserIdHash, sendClientError, __resetHashCacheForTest } from '../errorBridge';

jest.mock('@cultuvilla/shared/services/observability/clientErrorService', () =>
  jest
    .requireActual<typeof import('../../../test/fakeModule')>('../../../test/fakeModule')
    .fakeService<typeof import('@cultuvilla/shared/services/observability/clientErrorService')>(
      '@cultuvilla/shared/services/observability/clientErrorService',
    ),
);
jest.mock('@react-native-async-storage/async-storage', () => {
  const store: Record<string, string> = {};
  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async (k: string) => store[k] ?? null),
      setItem: jest.fn(async (k: string, v: string) => { store[k] = v; }),
    },
  };
});

const mockGetUserIdHash = jest.mocked(getUserIdHash);
const mockLogClientError = jest.mocked(logClientError);

describe('fetchUserIdHash', () => {
  beforeEach(() => { mockGetUserIdHash.mockReset(); __resetHashCacheForTest(); });

  it('asks the service once then serves from cache', async () => {
    mockGetUserIdHash.mockResolvedValue('abc123');
    expect(await fetchUserIdHash('u1')).toBe('abc123');
    expect(await fetchUserIdHash('u1')).toBe('abc123');
    expect(mockGetUserIdHash).toHaveBeenCalledTimes(1);
  });

  it('returns null (never throws) when the service rejects', async () => {
    mockGetUserIdHash.mockRejectedValue(new Error('offline'));
    expect(await fetchUserIdHash('u2')).toBeNull();
  });

  it('returns null when the server sends no hash', async () => {
    mockGetUserIdHash.mockResolvedValue(null);
    expect(await fetchUserIdHash('u3')).toBeNull();
  });
});

describe('sendClientError', () => {
  beforeEach(() => mockLogClientError.mockReset());

  it('passes the payload to the service', async () => {
    mockLogClientError.mockResolvedValue(undefined);
    await sendClientError({ message: 'boom' });
    expect(mockLogClientError).toHaveBeenCalledWith({ message: 'boom' });
  });

  it('swallows a failure', async () => {
    mockLogClientError.mockRejectedValue(new Error('offline'));
    await expect(sendClientError({ message: 'boom' })).resolves.toBeUndefined();
  });
});
