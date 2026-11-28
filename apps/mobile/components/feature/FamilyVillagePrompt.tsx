import { useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { colors, iconSizes } from '@cultuvilla/shared/design-system';
import { isDependentWithoutVillage, type PersonData } from '@cultuvilla/shared/models/person';
import { setPersonsVillage, watchPersonsByCreator } from '@cultuvilla/shared/services/personService';
import { Button, HStack, Text, VStack } from '../primitives';
import { useWatch } from '../../lib/hooks/useWatch';
import { useCallableErrorHandler } from '../../lib/callableError';
import { dismissFamilyVillageAsk, isFamilyVillageAskDismissed, joinFamilyNames } from '../../lib/village/familyVillage';
import { useT } from '../../lib/i18n';

type PersonDoc = PersonData & { id: string };

type Props = {
  uid: string;
  municipalityId: string;
  villageName: string;
};

/**
 * Asks a parent whether the personas they added with no village are from this
 * one. Such a persona can sign up for events, but the people wall and the
 * fiestas Wrapped read `municipalityLinks`, so without a village they are left
 * out of both. "Sí" links them all to the whole village; "Ahora no" hides the
 * ask for this village on this device. A persona from somewhere else is set
 * from its own card in the profile.
 *
 * Render it only on the user's own village (active or a member of), so nobody
 * is asked about a pueblo they are only passing through.
 */
export function FamilyVillagePrompt({ uid, municipalityId, villageName }: Props) {
  const { t } = useT();
  const showError = useCallableErrorHandler();
  const [dismissed, setDismissed] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  const personas = useWatch<PersonDoc[]>('villageHome:watchPersonsByCreator', uid, (next, error) =>
    watchPersonsByCreator(uid, uid, next, error),
  );
  const unlinked = useMemo(() => (personas.data ?? []).filter(isDependentWithoutVillage), [personas.data]);

  useEffect(() => {
    let cancelled = false;
    void isFamilyVillageAskDismissed(uid, municipalityId).then((d) => {
      if (!cancelled) setDismissed(d);
    });
    return () => {
      cancelled = true;
    };
  }, [uid, municipalityId]);

  if (dismissed !== false || unlinked.length === 0) return null;

  const names = joinFamilyNames(
    unlinked.map((p) => p.nickname ?? p.givenName),
    t,
  );
  const one = unlinked.length === 1;
  const params = { names, village: villageName };

  async function onConfirm() {
    setSaving(true);
    try {
      await setPersonsVillage(
        unlinked.map((p) => p.id),
        municipalityId,
      );
    } catch (e) {
      showError(e, { operation: 'villageHome:setPersonsVillage' });
    } finally {
      setSaving(false);
    }
  }

  function onDismiss() {
    setDismissed(true);
    void dismissFamilyVillageAsk(uid, municipalityId);
  }

  return (
    <VStack gap={2} className="mx-4 mt-4 rounded-md border border-subtle bg-surface-elevated p-4" testID="family-village-prompt">
      <HStack gap={2} className="items-center">
        <Ionicons name="people-outline" size={iconSizes.md} color={colors.light.fg.muted} />
        <Text className="flex-1 font-semibold">
          {t(one ? 'village.familyVillage.titleOne' : 'village.familyVillage.titleOther', params)}
        </Text>
      </HStack>
      <Text variant="bodySm" tone="muted">
        {t(one ? 'village.familyVillage.bodyOne' : 'village.familyVillage.bodyOther', params)}
      </Text>
      <Button onPress={() => void onConfirm()} loading={saving} fullWidth testID="family-village-confirm">
        {t(one ? 'village.familyVillage.confirmOne' : 'village.familyVillage.confirmOther', params)}
      </Button>
      <Button variant="ghost" onPress={onDismiss} disabled={saving} fullWidth testID="family-village-dismiss">
        {t('village.familyVillage.dismiss')}
      </Button>
    </VStack>
  );
}
