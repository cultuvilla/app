import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, iconSizes } from '@cultuvilla/shared/design-system';
import { getPublishedVillageWrapped, type VillageWrapped } from '@cultuvilla/shared/services/villageWrappedService';
import { Pressable, Text } from '../../primitives';
import { wrappedHref } from '../../../lib/navigation/routes';
import { withFirestoreErrorLog } from '../../../lib/firestoreErrorLog';
import { useT } from '../../../lib/i18n';

/** A full-width banner, a little flatter than the village map. */
const BUTTON_ASPECT = 3;

// Drawn once and bundled: a festive illustration, not a preview of the cards,
// so the button costs no download and looks the same for every village.
const ILLUSTRATION = require('../../../assets/wrapped/fiestas-button.svg') as number;

/**
 * The village's latest published fiestas Wrapped, closing its home: a banner
 * button that opens the story. Visible to everyone, the anonymous web reader
 * included — the Wrapped is public. Stays until a newer year replaces it;
 * renders nothing when there is none. Once a village has more than one year,
 * the older ones are listed below it, quieter, as "Fiestas de otros años".
 */
export function VillageWrappedStrip({ municipalityId, villageSlug }: { municipalityId: string; villageSlug: string }) {
  const { t } = useT();
  const [published, setPublished] = useState<VillageWrapped[]>([]);

  useEffect(() => {
    let cancelled = false;
    withFirestoreErrorLog('villageHome:getPublishedVillageWrapped', () => getPublishedVillageWrapped(municipalityId))
      .then((rows) => {
        if (!cancelled) setPublished(rows);
      })
      .catch(() => {
        // Decoration on the village home: a failed read hides the button
        // (a denial is already reported by withFirestoreErrorLog).
      });
    return () => {
      cancelled = true;
    };
  }, [municipalityId]);

  const [wrapped, ...olderYears] = published;
  if (!wrapped) return null;
  const label = t('village.wrapped.strip.label', { year: String(wrapped.year) });

  return (
    <View className="px-4 pt-8">
      <Pressable
        testID="village-wrapped-strip"
        onPress={() => router.push(wrappedHref(villageSlug, wrapped.year))}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <View
          className="overflow-hidden bg-accent"
          style={{ width: '100%', aspectRatio: BUTTON_ASPECT, borderRadius: 16 }}
        >
          <Image
            source={ILLUSTRATION}
            style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
            contentFit="cover"
            accessible={false}
          />
          <View className="flex-1 flex-row items-end justify-between px-4 pb-3">
            <Text variant="h2" className="flex-1 font-bold" style={{ color: colors.light.fg['on-accent'] }}>
              {label}
            </Text>
            <Ionicons name="chevron-forward" size={iconSizes.md} color={colors.light.fg['on-accent']} />
          </View>
        </View>
      </Pressable>
      {olderYears.length > 0 ? (
        <View className="pt-4" testID="village-wrapped-other-years">
          <Text variant="bodySm" tone="muted" className="pb-1 font-semibold">
            {t('village.wrapped.otherYears.title')}
          </Text>
          {olderYears.map((w) => {
            const rowLabel = t('village.wrapped.otherYears.row', { year: String(w.year) });
            return (
              <Pressable
                key={w.id}
                testID={`village-wrapped-year-${String(w.year)}`}
                onPress={() => router.push(wrappedHref(villageSlug, w.year))}
                accessibilityRole="button"
                accessibilityLabel={rowLabel}
                className="min-h-[44px] flex-row items-center justify-between py-2"
              >
                <Text>{rowLabel}</Text>
                <Ionicons name="chevron-forward" size={iconSizes.sm} color={colors.light.fg.muted} />
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
