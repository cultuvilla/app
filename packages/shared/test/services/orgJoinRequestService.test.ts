/* eslint-disable @typescript-eslint/no-unsafe-argument,
                  @typescript-eslint/require-await */
// vi.mock factories legitimately fake the firebase SDK shape.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/firebase', () => ({ getDb: vi.fn(), getFirebaseFunctions: vi.fn() }));
const callableFn = vi.fn();
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn(() => callableFn) }));
vi.mock('firebase/firestore', async () => {
  const makeRef = (...args: unknown[]) => {
    const ref: { _path: unknown[]; withConverter: ReturnType<typeof vi.fn> } = {
      _path: args,
      withConverter: vi.fn(),
    };
    ref.withConverter.mockReturnValue(ref);
    return ref;
  };
  return {
    collection: vi.fn((...a) => makeRef(...a)),
    collectionGroup: vi.fn((...a) => makeRef(...a)),
    doc: vi.fn((...a) => makeRef(...a)),
    getDoc: vi.fn(),
    getDocs: vi.fn(),
    setDoc: vi.fn(),
    deleteDoc: vi.fn(),
    onSnapshot: vi.fn(),
    query: vi.fn((...args: unknown[]) => ({ args })),
    where: vi.fn((...a) => ({ where: a })),
    Timestamp: { fromDate: (d: Date) => ({ toDate: () => d }) },
  };
});

import { collectionGroup, getDocs, onSnapshot, setDoc, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  getMyPendingOrgJoinRequests,
  requestToJoinOrganization,
  respondToOrgJoinRequest,
  watchPendingOrgJoinRequests,
} from '../../src/services/orgJoinRequestService';
import { emitOnce, fakeQuerySnapshot } from '../helpers/sdkFakes';

beforeEach(() => vi.clearAllMocks());

describe('orgJoinRequestService', () => {
  it('files the request at organizations/{org}/joinRequests/{uid} with the rule-checked shape', async () => {
    vi.mocked(setDoc).mockResolvedValue(undefined);

    await requestToJoinOrganization('org-1', 'm-1', 'u-1');

    const [ref, payload] = vi.mocked(setDoc).mock.calls[0];
    expect(ref).toHaveProperty('_path', [undefined, 'organizations', 'org-1', 'joinRequests', 'u-1']);
    expect(Object.keys(payload).sort()).toEqual(['createdAt', 'municipalityId', 'orgId', 'userId']);
    expect(payload).toMatchObject({ userId: 'u-1', orgId: 'org-1', municipalityId: 'm-1' });
  });

  it("lists the requester's own requests with a userId-filtered collection-group query", async () => {
    vi.mocked(getDocs).mockResolvedValue(fakeQuerySnapshot([]));

    await getMyPendingOrgJoinRequests('u-1');

    expect(vi.mocked(collectionGroup).mock.calls[0]?.[1]).toBe('joinRequests');
    expect(where).toHaveBeenCalledWith('userId', '==', 'u-1');
  });

  it("watches the org's joinRequests and delivers them oldest first", () => {
    const at = (uid: string, iso: string) => ({ id: uid, data: () => ({ userId: uid, createdAt: new Date(iso) }) });
    vi.mocked(onSnapshot).mockImplementation(
      emitOnce(fakeQuerySnapshot([at('u-late', '2026-11-29T10:00:00Z'), at('u-early', '2026-11-28T10:00:00Z')])),
    );
    const onNext = vi.fn<(requests: { userId: string }[]) => void>();

    watchPendingOrgJoinRequests('org-1', onNext, vi.fn());

    expect(vi.mocked(onSnapshot).mock.calls[0]?.[0]).toHaveProperty('_path', [
      undefined,
      'organizations',
      'org-1',
      'joinRequests',
    ]);
    expect(onNext.mock.calls[0]?.[0].map((r) => r.userId)).toEqual(['u-early', 'u-late']);
  });

  it('resolves a request through the respondToOrgJoinRequest callable', async () => {
    callableFn.mockResolvedValue({ data: { ok: true } });

    await respondToOrgJoinRequest('org-1', 'u-1', 'approved');

    expect(vi.mocked(httpsCallable).mock.calls[0]?.[1]).toBe('respondToOrgJoinRequest');
    expect(callableFn).toHaveBeenCalledWith({ orgId: 'org-1', userId: 'u-1', decision: 'approved' });
  });
});
