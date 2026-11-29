/**
 * The cuota reminder email, sent by the scheduled `sendCuotaReminders` job in
 * the treasurer's name — the signature is a person of the junta, not
 * Cultuvilla. Renders into the shared email shell (./layout.ts), with a
 * plain-text twin that carries every fact (the amount, the due day, how to
 * pay, the concept).
 */
import type { CuotaReminderStage } from '../models/organization/CuotaDataModel';
import { ORG_ADMIN_TITLE_SIGNATURE, type OrgAdminTitle } from '../models/organization/SocioDataModel';
import { escapeHtml } from './html';
import { EMAIL_PALETTE, emailButton, emailParagraph, emailSignature, renderEmailShell } from './layout';

const FOOTER_TEXT = 'Enviado con Cultuvilla en nombre de la junta. Cultuvilla no cobra ni guarda ningún pago.';

export interface CuotaReminderLine {
  /** The socio's name — the member themself or a persona a cargo. */
  name: string;
  /** Preformatted ("30,00 €"). */
  amountLabel: string;
  /** The suggested concept for this socio's transfer. */
  concept: string;
}

export interface CuotaReminderEmailContent {
  stage: CuotaReminderStage;
  orgName: string;
  /** "2026" or "Marzo 2026". */
  periodLabel: string;
  /** Preformatted in Madrid ("1 de marzo de 2026"). */
  dueLabel: string;
  lines: CuotaReminderLine[];
  /** Preformatted total of every line. */
  totalLabel: string;
  bizum: string | null;
  iban: string | null;
  payInstructions: string | null;
  /** Null when the group has no admin on its roster: then the junta signs. */
  signer: { name: string; title: OrgAdminTitle | null } | null;
  /** Absolute link that opens the app on the group. */
  appUrl: string;
}

export function cuotaReminderEmailSubject(content: CuotaReminderEmailContent): string {
  const what = `Cuota ${content.periodLabel} de ${content.orgName}`;
  return content.stage === 'before' ? `${what}: vence el ${content.dueLabel}` : `${what}: pendiente de pago`;
}

/** The "From" display name: the group, through Cultuvilla. */
export function cuotaReminderFromName(content: Pick<CuotaReminderEmailContent, 'orgName'>): string {
  return content.orgName;
}

function leadLine(content: CuotaReminderEmailContent): string {
  const what = `la cuota ${content.periodLabel} de ${content.orgName}`;
  return content.stage === 'before'
    ? `Te recordamos que ${what} vence el ${content.dueLabel}.`
    : `${what.charAt(0).toUpperCase()}${what.slice(1)} venció el ${content.dueLabel} y todavía no nos consta el pago.`;
}

const PAID_HINT = 'Si ya la has pagado, no hagas caso de este mensaje: la anotaremos en cuanto la veamos.';

function howToPay(content: CuotaReminderEmailContent): string[] {
  const rows: string[] = [];
  if (content.bizum) rows.push(`Bizum: ${content.bizum}`);
  if (content.iban) rows.push(`Transferencia: ${content.iban}`);
  if (content.payInstructions) rows.push(content.payInstructions);
  return rows;
}

function signatureLines(content: CuotaReminderEmailContent): string[] {
  if (!content.signer) return [`La junta de ${content.orgName}`];
  const title = content.signer.title ? ORG_ADMIN_TITLE_SIGNATURE[content.signer.title] : null;
  return [content.signer.name, title ? `${title} · ${content.orgName}` : content.orgName];
}

export function renderCuotaReminderEmailText(content: CuotaReminderEmailContent): string {
  const pay = howToPay(content);
  return [
    'Hola:',
    '',
    leadLine(content),
    '',
    ...content.lines.map((l) => `- ${l.name}: ${l.amountLabel} (concepto: "${l.concept}")`),
    ...(content.lines.length > 1 ? [`Total: ${content.totalLabel}`] : []),
    '',
    ...(pay.length > 0 ? ['Cómo pagar:', ...pay.map((r) => `- ${r}`), ''] : []),
    PAID_HINT,
    '',
    `Míralo en la app: ${content.appUrl}`,
    '',
    ...signatureLines(content),
    '',
    FOOTER_TEXT,
  ].join('\n');
}

export function renderCuotaReminderEmailHtml(content: CuotaReminderEmailContent): string {
  const p = emailParagraph;
  const lineRows = content.lines
    .map(
      (l) =>
        `<tr><td style="padding:6px 0; font-size:15px; color:${EMAIL_PALETTE.text};"><strong>${escapeHtml(l.name)}</strong>: ${escapeHtml(l.amountLabel)}<br /><span style="font-size:13px; color:${EMAIL_PALETTE.muted};">Concepto: ${escapeHtml(l.concept)}</span></td></tr>`,
    )
    .join('\n                  ');
  const total = content.lines.length > 1 ? p(`Total: ${content.totalLabel}`, ' font-weight:bold;') : '';
  const pay = howToPay(content);
  const payBlock =
    pay.length > 0
      ? `<p style="margin:16px 0 8px; font-size:14px; font-weight:bold; color:${EMAIL_PALETTE.muted}; text-transform:uppercase; letter-spacing:0.5px;">Cómo pagar</p>
                ${pay.map((r) => p(r)).join('\n                ')}`
      : '';

  return renderEmailShell({
    size: 'compact',
    title: cuotaReminderEmailSubject(content),
    header: content.orgName,
    body: `${p('Hola:')}
                ${p(leadLine(content))}
                <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 12px;">
                  ${lineRows}
                </table>
                ${total}
                ${payBlock}
                ${p(PAID_HINT, ` color:${EMAIL_PALETTE.muted}; font-size:14px;`)}
                ${emailButton({ size: 'compact', href: content.appUrl, label: 'Ver mi cuota', margin: '16px auto 24px' })}
                ${emailSignature(signatureLines(content))}`,
    footer: FOOTER_TEXT,
  });
}
