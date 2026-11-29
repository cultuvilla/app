import type { RegistrationData } from './RegistrationDataModel';

/**
 * The account to tell about a seat, or `null` when nobody holds one.
 *
 * A walk-in (`addWalkInRegistration`) is stored with `userId: ''`: the person
 * was signed up at the door and has no account. An empty id is fatal in a
 * Firestore path (`users//notifications` throws), so every server path that
 * notifies or emails "the person on this seat" asks here first.
 */
export function seatHolderUid(reg: Pick<RegistrationData, 'userId'>): string | null {
  return reg.userId === '' ? null : reg.userId;
}

/** The distinct accounts holding these seats — one person may hold several. */
export function seatHolderUids(regs: Iterable<Pick<RegistrationData, 'userId'>>): Set<string> {
  const uids = new Set<string>();
  for (const reg of regs) {
    const uid = seatHolderUid(reg);
    if (uid !== null) uids.add(uid);
  }
  return uids;
}
