import { entityPath, type EntityLinkTarget } from '../utils/urls';
/**
 * Branded HTML/text templates for the event-registration confirmation email,
 * sent via Resend by the `registerToEvent`, waitlist-promotion and cancellation
 * Cloud Functions. Renders into the shared email shell (./layout.ts).
 *
 * The event flyer is a remote <img>. Gmail proxies it and Outlook/Apple Mail
 * block remote images until the reader opts in, so the email must be complete
 * without it: every fact (title, date, place, who is signed up, capacity) is
 * also in the text below the image, and the img carries a real alt.
 */

import { webOriginForProject } from '../utils/webOrigin';
import { escapeHtml } from './html';
import { EMAIL_PALETTE as P, emailButton, renderEmailShell } from './layout';

const FOOTER_TEXT = 'Cultuvilla · cultuvilla.app@gmail.com';

export type RegistrationEmailStatus = 'confirmed' | 'waitlisted';

export interface RegistrationEmailAttendee {
  name: string;
  status: RegistrationEmailStatus;
  /** 1-based queue position; only meaningful when status is 'waitlisted'. */
  position: number;
}

/** A seat that no longer exists; there is no status left to report on it. */
export interface CancelledEmailAttendee {
  name: string;
}

interface RegistrationEmailBase {
  eventTitle: string;
  /** Absolute https URL to the event's web route. */
  eventUrl: string;
  /** Storage download URL, or null when the event has no flyer. */
  imageURL: string | null;
  /** Preformatted in Europe/Madrid by the caller (see EVENT_TZ). */
  dateLabel: string;
  locationName: string;
  villageName: string;
}

export type RegistrationEmailKind = RegistrationEmailContent['kind'];

/**
 * 'registration' — the user just signed up. 'waitlist_promotion' — a slot
 * freed up and they moved off the waitlist; same layout, different lead so
 * the reader knows why they got a second email about the same event.
 * 'cancellation' / 'removed' — the seat is gone, either because the reader
 * cancelled it or because an organizer (or the group's owner) did. Two kinds
 * rather than one because "has anulado" is a receipt and "te han dado de
 * baja" is news.
 *
 * The union is load-bearing: a cancelled seat has no capacity to report and
 * no queue position, so the cancellation variants simply do not carry those
 * fields. That makes it impossible for a caller to invent a plausible count
 * for an email that never shows one.
 */
export type RegistrationEmailContent =
  | (RegistrationEmailBase & {
      kind: 'registration' | 'waitlist_promotion';
      attendees: RegistrationEmailAttendee[];
      confirmedCount: number;
      /** null when the event has no capacity limit. */
      maxAttendees: number | null;
    })
  | (RegistrationEmailBase & {
      kind: 'cancellation' | 'removed';
      attendees: CancelledEmailAttendee[];
    });

function isCancellation(
  content: RegistrationEmailContent,
): content is Extract<RegistrationEmailContent, { kind: 'cancellation' | 'removed' }> {
  return content.kind === 'cancellation' || content.kind === 'removed';
}

/**
 * Absolute URL of the event's web route, on the env's public origin — the brand
 * domain on prod, `<projectId>.web.app` elsewhere (see `webOriginForProject`).
 */
export function eventWebUrl(event: EntityLinkTarget, projectId: string | undefined): string {
  return `${webOriginForProject(projectId)}${entityPath('event', event)}`;
}

export const REGISTRATION_EMAIL_SUBJECT_PREFIX = 'Inscripción confirmada';
export const PROMOTION_EMAIL_SUBJECT_PREFIX = '¡Plaza confirmada!';
export const CANCELLATION_EMAIL_SUBJECT_PREFIX = 'Inscripción cancelada';
export const REMOVAL_EMAIL_SUBJECT_PREFIX = 'Te han dado de baja';

const SUBJECT_PREFIXES: Record<RegistrationEmailKind, string> = {
  registration: REGISTRATION_EMAIL_SUBJECT_PREFIX,
  waitlist_promotion: PROMOTION_EMAIL_SUBJECT_PREFIX,
  cancellation: CANCELLATION_EMAIL_SUBJECT_PREFIX,
  removed: REMOVAL_EMAIL_SUBJECT_PREFIX,
};

export function registrationEmailSubject(content: RegistrationEmailContent): string {
  return `${SUBJECT_PREFIXES[content.kind]}: ${content.eventTitle}`;
}

const LEAD_LINES: Record<RegistrationEmailKind, string | null> = {
  registration: null,
  waitlist_promotion: 'Se ha liberado una plaza y ya tienes sitio en este evento.',
  cancellation: 'Has anulado tu inscripción en este evento.',
  removed: 'La organización te ha dado de baja de este evento.',
};

function leadLine(content: RegistrationEmailContent): string | null {
  return LEAD_LINES[content.kind];
}

/** "3 de 50 plazas ocupadas", or "3 personas apuntadas" when uncapped. */
export function capacityLabel(confirmedCount: number, maxAttendees: number | null): string {
  if (maxAttendees === null) {
    return confirmedCount === 1
      ? '1 persona apuntada'
      : `${String(confirmedCount)} personas apuntadas`;
  }
  return maxAttendees === 1
    ? `${String(confirmedCount)} de 1 plaza ocupada`
    : `${String(confirmedCount)} de ${String(maxAttendees)} plazas ocupadas`;
}

const SEAT_HEADING = 'Tu inscripción';
const CANCELLED_SEAT_HEADING = 'Plazas anuladas';
const CANCEL_HINT = 'Puedes anular tu inscripción desde la página del evento.';
const RESIGNUP_HINT = 'Puedes volver a apuntarte desde la página del evento.';

function attendeeLine(a: RegistrationEmailAttendee): string {
  return a.status === 'confirmed'
    ? `${a.name} — plaza confirmada`
    : `${a.name} — en lista de espera (nº ${String(a.position)})`;
}

/** One line per seat: the sign-up status while it exists, the bare name once it doesn't. */
function attendeeLines(content: RegistrationEmailContent): string[] {
  return isCancellation(content)
    ? content.attendees.map((a) => a.name)
    : content.attendees.map(attendeeLine);
}

export function renderRegistrationEmailHtml(content: RegistrationEmailContent): string {
  const title = escapeHtml(content.eventTitle);
  const cancelled = isCancellation(content);
  const capacityRow = isCancellation(content)
    ? ''
    : `<p style="margin:0 0 24px; font-size:15px; color:${P.muted};">${escapeHtml(capacityLabel(content.confirmedCount, content.maxAttendees))}</p>`;
  const anyWaitlisted =
    !isCancellation(content) && content.attendees.some((a) => a.status === 'waitlisted');
  const lead = leadLine(content);
  const leadRow = lead
    ? `<p style="margin:0 0 16px; font-size:16px; color:${P.brand}; font-weight:bold;">${escapeHtml(lead)}</p>`
    : '';

  const heroRow = content.imageURL
    ? `<tr>
              <td style="padding:0;">
                <img src="${escapeHtml(content.imageURL)}" alt="${title}" width="480" style="display:block; width:100%; max-width:480px; height:auto; border:0;" />
              </td>
            </tr>`
    : '';

  const attendeeRows = attendeeLines(content)
    .map(
      (line) =>
        `<tr><td style="padding:4px 0; font-size:15px; color:${P.text};">${escapeHtml(line)}</td></tr>`,
    )
    .join('\n                  ');

  const waitlistNote = anyWaitlisted
    ? `<p style="margin:0 0 16px; font-size:14px; color:${P.muted};">Si se libera una plaza te avisaremos automáticamente por orden de lista.</p>`
    : '';

  return renderEmailShell({
    size: 'large',
    title: registrationEmailSubject(content),
    header: 'Cultuvilla',
    hero: heroRow,
    body: `${leadRow}
                <h1 style="margin:0 0 8px; font-size:22px; line-height:28px; color:${P.brand};">${title}</h1>
                <p style="margin:0 0 4px; font-size:15px;">${escapeHtml(content.dateLabel)}</p>
                <p style="margin:0 0 4px; font-size:15px; color:${P.muted};">${escapeHtml(content.locationName)}</p>
                <p style="margin:0 0 24px; font-size:15px; color:${P.muted};">${escapeHtml(content.villageName)}</p>

                <p style="margin:0 0 8px; font-size:14px; font-weight:bold; color:${P.muted}; text-transform:uppercase; letter-spacing:0.5px;">${escapeHtml(cancelled ? CANCELLED_SEAT_HEADING : SEAT_HEADING)}</p>
                <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 16px;">
                  ${attendeeRows}
                </table>
                ${waitlistNote}
                ${capacityRow}

                ${emailButton({ size: 'large', href: content.eventUrl, label: 'Ver el evento', margin: '0 auto 8px' })}
                <p style="margin:0; font-size:13px; color:${P.muted}; text-align:center;">${escapeHtml(cancelled ? RESIGNUP_HINT : CANCEL_HINT)}</p>`,
    footer: FOOTER_TEXT,
  });
}

export function renderRegistrationEmailText(content: RegistrationEmailContent): string {
  const cancelled = isCancellation(content);
  const anyWaitlisted =
    !isCancellation(content) && content.attendees.some((a) => a.status === 'waitlisted');
  const lead = leadLine(content);
  return [
    'Cultuvilla',
    '',
    ...(lead ? [lead, ''] : []),
    content.eventTitle,
    content.dateLabel,
    content.locationName,
    content.villageName,
    '',
    `${cancelled ? CANCELLED_SEAT_HEADING : SEAT_HEADING}:`,
    ...attendeeLines(content).map((line) => `- ${line}`),
    ...(anyWaitlisted
      ? ['', 'Si se libera una plaza te avisaremos automáticamente por orden de lista.']
      : []),
    '',
    ...(isCancellation(content)
      ? []
      : [capacityLabel(content.confirmedCount, content.maxAttendees), '']),
    `Ver el evento: ${content.eventUrl}`,
    cancelled ? RESIGNUP_HINT : CANCEL_HINT,
    '',
    FOOTER_TEXT,
  ].join('\n');
}
