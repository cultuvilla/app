import { useCallback } from 'react';
import { Share } from 'react-native';
import { buildWeekAgendaMessage } from '@cultuvilla/shared/services/deepLinkService';
import type { WeekAgendaEvent } from '@cultuvilla/shared/utils/weekAgenda';
import { useT } from '../i18n';

/**
 * Opens the OS share sheet with the week's agenda as plain text, one read-site
 * link per event. `events` is `selectWeekAgenda`'s pick. Message only, no
 * `url`, for the same reason as useShareDeepLink: a separate url is rendered
 * twice on iOS.
 */
export function useShareWeekAgenda(): (
  village: { name: string; slug: string },
  events: readonly WeekAgendaEvent[],
) => Promise<void> {
  const { t } = useT();
  return useCallback(
    async (village, events) => {
      try {
        await Share.share({ message: buildWeekAgendaMessage(village, events, t) });
      } catch {
        // No-op: the user dismissed the sheet.
      }
    },
    [t],
  );
}
