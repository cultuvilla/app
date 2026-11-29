import { Linking } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, iconSizes } from '@cultuvilla/shared/design-system';
import { whatsappShareLink } from '@cultuvilla/shared/models/organization';
import { buildShareMessage, getVillageViewLink } from '@cultuvilla/shared/services/deepLinkService';
import { Button, HStack, Text, VStack } from '../primitives';
import { createEventHref, createNewsHref } from '../../lib/navigation/routes';
import { useShareDeepLink } from '../../lib/deeplink/useShareDeepLink';
import { useT } from '../../lib/i18n';

interface Props {
  villageId: string;
  villageSlug: string;
  villageName: string;
}

/**
 * What an empty village home leads with, for its integrantes: post the first
 * thing, then send the pueblo's link to its WhatsApp group. Twenty-odd villages
 * were started and stalled at their starter with nothing posted; this points
 * the starter at the next action instead of empty sections.
 */
export function FirstStepsCard({ villageId, villageSlug, villageName }: Props) {
  const { t } = useT();
  const share = useShareDeepLink();

  const shareOnWhatsapp = () => {
    const link = getVillageViewLink(villageSlug);
    // No WhatsApp installed: the OS share sheet still sends the link.
    void Linking.openURL(whatsappShareLink(buildShareMessage(link, t, villageName))).catch(
      () => void share(link, villageName),
    );
  };

  return (
    <VStack gap={2} className="mx-4 mt-4 rounded-md border border-subtle bg-surface-elevated p-4" testID="village-first-steps">
      <HStack gap={2} className="items-center">
        <Ionicons name="sparkles-outline" size={iconSizes.md} color={colors.light.fg.muted} />
        <Text className="flex-1 font-semibold">{t('village.firstSteps.title', { name: villageName })}</Text>
      </HStack>
      <Text variant="bodySm" tone="muted">
        {t('village.firstSteps.body')}
      </Text>
      <Button onPress={() => router.push(createEventHref({ villageId }))} fullWidth testID="village-first-steps-event">
        {t('village.firstSteps.createEvent')}
      </Button>
      <Button variant="ghost" onPress={() => router.push(createNewsHref({ villageId }))} fullWidth testID="village-first-steps-news">
        {t('village.firstSteps.writeNews')}
      </Button>
      <Button variant="secondary" onPress={shareOnWhatsapp} fullWidth testID="village-first-steps-share">
        {t('village.firstSteps.shareWhatsapp')}
      </Button>
    </VStack>
  );
}
