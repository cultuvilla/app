import type { DocumentReference } from '../firebase/sdk/firestore';
import { firebaseErrorCode } from '../firebase/sdk/errors';
import { getDb } from '../firebase';
import { organizationDoc, personDoc, publicProfileDoc } from '../firebase/refs/client';
import { buildDisplayName } from '../models/person/PersonDataModel';
import { subscribe } from './firestoreSubscriptionCache';
import { getPersonByUserId } from './personService';
import { watchDoc, type Unwatch, type WatchError } from './watch';

/**
 * Owners whose document carries a name + image resolved live. `person` carries
 * its own avatar (`photoURL`); `organization`'s avatar is `images[0]` (the
 * hero/cover convention shared with places/barrios/festival posters). A `user`
 * resolves through `publicProfiles/{uid}`, never `users/{uid}`: the account doc
 * is readable only by its owner and app admins, so for anyone else the read is
 * denied and the chip loses its name. The projection has no photo, so a user's
 * avatar comes from their linked person doc.
 */
export type OwnerType = 'user' | 'person' | 'organization';

export interface OwnerSummary {
  name: string | null;
  imageUri: string | null;
}

const EMPTY: OwnerSummary = { name: null, imageUri: null };

/**
 * A doc through the path-keyed subscription cache, so N avatars of one owner
 * share one listener (docs/architecture/live-references.md). A refusal by the
 * rules answers `null`, as an unreadable owner simply shows no name.
 */
function watchSharedDoc<T>(
  ref: DocumentReference<T>,
  onNext: (row: T | null) => void,
  onError: WatchError,
): Unwatch {
  return subscribe<T | null>(
    `doc:${ref.path}`,
    (next, error) => watchDoc(ref, next, error),
    (value, error) => {
      if (!error) onNext(value ?? null);
      else if (firebaseErrorCode(error) === 'permission-denied') onNext(null);
      else onError(error);
    },
  );
}

/**
 * Live-resolve an owner reference (an id, not a copied value) to its current
 * name + image. `viewerUid` is the signed-in viewer, so a user's own avatar
 * still resolves when they marked their persona private.
 */
export function watchOwnerSummary(
  ownerType: OwnerType,
  ownerId: string,
  viewerUid: string | null,
  onNext: (summary: OwnerSummary) => void,
  onError: WatchError,
): Unwatch {
  const db = getDb();
  switch (ownerType) {
    case 'organization':
      return watchSharedDoc(
        organizationDoc(db, ownerId),
        (org) => {
          onNext(org ? { name: org.name, imageUri: org.images[0] ?? null } : EMPTY);
        },
        onError,
      );
    case 'person':
      return watchSharedDoc(
        personDoc(db, ownerId),
        (person) => {
          onNext(
            person
              ? { name: person.givenName ? buildDisplayName(person) : null, imageUri: person.photoURL }
              : EMPTY,
          );
        },
        onError,
      );
    case 'user':
      return watchUserSummary(ownerId, viewerUid, onNext, onError);
  }
}

/**
 * The name is live from `publicProfiles`; the avatar is read once per uid,
 * because the linked person is a query (persons.userId == uid), not a doc the
 * cache can share by path.
 */
function watchUserSummary(
  userId: string,
  viewerUid: string | null,
  onNext: (summary: OwnerSummary) => void,
  onError: WatchError,
): Unwatch {
  let closed = false;
  let name: string | null | undefined;
  let photo: string | null = null;
  const emit = () => {
    if (closed || name === undefined) return;
    onNext(name === null ? EMPTY : { name, imageUri: photo });
  };
  getPersonByUserId(userId, viewerUid)
    .then((person) => {
      photo = person?.photoURL ?? null;
      emit();
    })
    .catch(() => undefined);
  const unwatch = watchSharedDoc(
    publicProfileDoc(getDb(), userId),
    (profile) => {
      name = profile ? profile.displayName : null;
      emit();
    },
    onError,
  );
  return () => {
    closed = true;
    unwatch();
  };
}
