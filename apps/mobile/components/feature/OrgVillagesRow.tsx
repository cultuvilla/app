import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import type { OrganizationData } from '@cultuvilla/shared/models/organization/OrganizationDataModel';
import { otherVillageIds } from '@cultuvilla/shared/models/organization/OrganizationDataModel';
import { removeOrgPresence } from '@cultuvilla/shared/services/orgPresenceService';
import { getVillageMemberRole } from '@cultuvilla/shared/services/villageMemberService';
import { Button, HStack, Pressable, Text, VStack } from '../primitives';
import { villageHref } from '../../lib/navigation/routes';
import { showAlert, showConfirm } from '../../lib/dialogs';
import { useT } from '../../lib/i18n';
import { useVillageRefs, type VillageRef } from '../../lib/orgs/useVillageRefs';

function VillageLink({ village, testID }: { village: VillageRef; testID: string }) {
  return (
    <Pressable
      onPress={() => router.push(villageHref(village.slug))}
      accessibilityRole="link"
      accessibilityLabel={village.name}
      testID={testID}
    >
      <Text variant="bodySm" tone="muted" style={{ textDecorationLine: 'underline' }}>
        {village.name}
      </Text>
    </Pressable>
  );
}

/** The other pueblos the viewer is the Equipo of: theirs to take the group out of. */
function useVillagesAdministered(villageIds: string[], viewerUid: string | null): string[] {
  const [ids, setIds] = useState<string[]>([]);
  const key = villageIds.join(',');
  useEffect(() => {
    const list = key === '' ? [] : key.split(',');
    if (!viewerUid || list.length === 0) {
      setIds([]);
      return;
    }
    let live = true;
    void Promise.all(
      list.map(async (id) => ((await getVillageMemberRole(id, viewerUid).catch(() => null)) === 'admin' ? id : null)),
    ).then((found) => {
      if (live) setIds(found.filter((id): id is string => id !== null));
    });
    return () => {
      live = false;
    };
  }, [key, viewerUid]);
  return ids;
}

/**
 * Where a group is: its home pueblo, and the others it is listed in. Shown only
 * for a group present in more than one (docs/decisions/multi-village-groups.md).
 * The Equipo of one of those others may take the group out of their pueblo here.
 */
export function OrgVillagesRow({
  org,
  viewerUid = null,
}: {
  org: Pick<OrganizationData, 'name' | 'municipalityId' | 'municipalityIds'> & { id: string };
  viewerUid?: string | null;
}) {
  const { t } = useT();
  const others = otherVillageIds(org);
  const refs = useVillageRefs(others.length > 0 ? [org.municipalityId, ...others] : []);
  const administered = useVillagesAdministered(others, viewerUid);
  const [removing, setRemoving] = useState<string | null>(null);
  const home = refs.find((v) => v.id === org.municipalityId);
  const elsewhere = refs.filter((v) => v.id !== org.municipalityId);
  if (!home || elsewhere.length === 0) return null;

  const remove = (village: VillageRef) =>
    showConfirm(
      t('organization.villages.leaveTitle', { village: village.name }),
      t('organization.villages.leaveBody', { org: org.name, village: village.name }),
      () => {
        setRemoving(village.id);
        removeOrgPresence(org.id, village.id)
          .catch(() => showAlert(t('organization.villages.error')))
          .finally(() => setRemoving(null));
      },
      { confirmText: t('organization.villages.leave'), cancelText: t('common.cancel') },
    );

  return (
    <VStack gap={1}>
      <HStack gap={1} className="flex-wrap items-center" testID="org-villages-row">
        <Text variant="bodySm" tone="muted">
          {t('organization.villages.homeLabel')}
        </Text>
        <VillageLink village={home} testID="org-villages-home" />
        <Text variant="bodySm" tone="muted">
          {t('organization.villages.alsoInLabel')}
        </Text>
        {elsewhere.map((v, i) => (
          <HStack key={v.id} gap={0} className="items-center">
            <VillageLink village={v} testID={`org-villages-${v.id}`} />
            {i < elsewhere.length - 1 ? (
              <Text variant="bodySm" tone="muted">
                ,
              </Text>
            ) : null}
          </HStack>
        ))}
      </HStack>
      {elsewhere
        .filter((v) => administered.includes(v.id))
        .map((v) => (
          <HStack key={v.id}>
            <Button
              variant="ghost"
              onPress={() => remove(v)}
              loading={removing === v.id}
              testID={`org-villages-remove-${v.id}`}
            >
              {t('organization.villages.removeHere', { village: v.name })}
            </Button>
          </HStack>
        ))}
    </VStack>
  );
}
