import { useMemo } from 'react';
import {
  watchOwnerSummary,
  type OwnerSummary as ResolvedOwner,
  type OwnerType,
} from '@cultuvilla/shared/services/ownerSummaryService';
import { DELETED_USER_UID } from '@cultuvilla/shared/models/user';
import { useWatch } from './hooks/useWatch';
import { useT } from './i18n';
import { useAuth } from './auth/useAuth';

export type { OwnerType };

export interface OwnerSummary {
  name: string | null;
  imageUri: string | null;
  loading: boolean;
}

/**
 * Live-resolve an owner reference (an id, not a copied value) to its current
 * name + image. Backs both `LiveAvatar` (image only) and `LiveOwnerChip`
 * (image + name). See docs/architecture/live-references.md for why these are
 * read live rather than denormalised onto every referencing doc.
 */
export function useOwnerSummary(
  ownerId: string | null | undefined,
  ownerType: OwnerType,
): OwnerSummary {
  const { t } = useT();
  const { user } = useAuth();
  const viewerUid = user?.uid ?? null;
  const isDeletedUser = ownerType === 'user' && ownerId === DELETED_USER_UID;
  const key = ownerId && !isDeletedUser ? `${ownerType}:${ownerId}:${viewerUid ?? ''}` : null;

  const { data, status } = useWatch<ResolvedOwner>(
    'ownerSummary',
    key,
    ownerId && key
      ? (onNext, onError) => watchOwnerSummary(ownerType, ownerId, viewerUid, onNext, onError)
      : null,
  );

  return useMemo(() => {
    if (isDeletedUser) return { name: t('settings.deletedUser'), imageUri: null, loading: false };
    return { name: data?.name ?? null, imageUri: data?.imageUri ?? null, loading: status === 'loading' };
  }, [isDeletedUser, data, status, t]);
}
