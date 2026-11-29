import {
  eventEndBoundary,
  madridDayKey,
  startOfMadridDay,
  type EventData,
} from '../models/event/EventDataModel';
import { isPubliclyListed } from '../policy/publicRead';

/** Past this many events the message ends with "y N más" instead of more lines. */
export const WEEK_AGENDA_MAX_LINES = 8;

const WEEK_DAYS = 7;

export type WeekAgendaEvent = Pick<
  EventData,
  'title' | 'startDate' | 'endDate' | 'status' | 'visibilityOrgId'
> & { id: string };

/** The Madrid day key `days` after the day that holds `now`. */
function madridDayKeyAfter(now: Date, days: number): string {
  // Noon of the target day sits safely inside it across a DST switch.
  const noon = new Date(startOfMadridDay(now).getTime() + (days * 24 + 12) * 3_600_000);
  return madridDayKey(noon);
}

/**
 * The events of a week's agenda share: on in the next seven Europe/Madrid days
 * (today included, and an event that started earlier but is still running),
 * soonest first. Only what the anonymous reader sees listed, since every line
 * links to a read-site page: private, group-only and cancelled events drop.
 */
export function selectWeekAgenda<E extends WeekAgendaEvent>(events: readonly E[], now: Date): E[] {
  const firstDay = madridDayKey(now);
  const lastDay = madridDayKeyAfter(now, WEEK_DAYS - 1);
  return events
    .filter((e) => isPubliclyListed('event', e))
    .filter(
      (e) =>
        madridDayKey(eventEndBoundary(e)) >= firstDay && madridDayKey(e.startDate) <= lastDay,
    )
    .sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
}
