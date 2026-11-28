/**
 * Branded HTML/text templates for auth emails, sent via Resend instead of
 * Firebase's unbrandable built-in mail
 * (docs/plans/ideas/branded-auth-email-delivery.md). Hand-written table-based
 * HTML with inline styles — no react-email/JSX, no external CSS/JS/images, so
 * it survives Gmail/Outlook/Apple Mail's markup stripping. The shell is shared
 * with every other email (`renderEmailShell`, packages/shared/src/email/layout.ts).
 *
 * Two templates live here: the link template (`renderAuthEmailHtml`/`Text`,
 * used only by the re-authentication step in changeEmail — see
 * docs/plans/ongoing/otp-email-signin.md for why sign-in moved off links) and
 * the OTP code template (`renderAuthOtpEmailHtml`/`Text`, used for sign-in).
 *
 * Link-template copy is deliberately generic: the server can't know whether
 * this address is registering or returning until the link is redeemed.
 */
import { EMAIL_PALETTE as P, emailButton, escapeHtml, renderEmailShell } from '@cultuvilla/shared/email';

export interface AuthEmailContent {
  actionUrl: string;
}

/** Caller builds the actual subject as `${prefix} · ${timestamp}` so repeated
 * sends don't collapse into one Gmail thread. */
export const AUTH_EMAIL_SUBJECT_PREFIX = 'Accede a Cultuvilla';

const FOOTER_TEXT = 'Cultuvilla · cultuvilla.app@gmail.com';

export function renderAuthEmailHtml(content: AuthEmailContent): string {
  const url = escapeHtml(content.actionUrl);
  return renderEmailShell({
    size: 'large',
    title: AUTH_EMAIL_SUBJECT_PREFIX,
    header: 'Cultuvilla',
    body: `<p style="margin:0 0 16px;">Pulsa el botón para entrar en Cultuvilla.</p>
                ${emailButton({ size: 'large', href: content.actionUrl, label: 'Entrar en Cultuvilla', margin: '0 auto 24px' })}
                <p style="margin:0 0 8px; font-size:14px; color:${P.muted};">Si el botón no funciona, copia y pega este enlace en tu navegador:</p>
                <p style="margin:0 0 24px; font-size:13px; word-break:break-all;"><a href="${url}" target="_blank" style="color:${P.brand};">${url}</a></p>
                <p style="margin:0; font-size:13px; color:${P.muted};">Si no has solicitado este correo, puedes ignorarlo con tranquilidad.</p>`,
    footer: FOOTER_TEXT,
  });
}

export function renderAuthEmailText(content: AuthEmailContent): string {
  return [
    'Cultuvilla',
    '',
    'Pulsa este enlace para entrar en Cultuvilla:',
    content.actionUrl,
    '',
    'Si no has solicitado este correo, puedes ignorarlo con tranquilidad.',
    '',
    FOOTER_TEXT,
  ].join('\n');
}

export interface AuthOtpEmailContent {
  code: string;
}

/** Caller builds the actual subject as `${prefix} · ${timestamp}` so repeated
 * sends don't collapse into one Gmail thread. */
export const AUTH_OTP_EMAIL_SUBJECT_PREFIX = 'Tu código de acceso a Cultuvilla';

export function renderAuthOtpEmailHtml(content: AuthOtpEmailContent): string {
  return renderEmailShell({
    size: 'large',
    title: AUTH_OTP_EMAIL_SUBJECT_PREFIX,
    header: 'Cultuvilla',
    centered: true,
    body: `<p style="margin:0 0 16px;">Tu código de acceso a Cultuvilla:</p>
                <p style="margin:0 0 24px; font-size:36px; font-weight:bold; letter-spacing:8px; color:${P.brand};">${escapeHtml(content.code)}</p>
                <p style="margin:0 0 8px; font-size:14px; color:${P.muted};">Caduca en 10 minutos.</p>
                <p style="margin:0; font-size:13px; color:${P.muted};">Si no has solicitado este código, puedes ignorar este correo.</p>`,
    footer: FOOTER_TEXT,
  });
}

export function renderAuthOtpEmailText(content: AuthOtpEmailContent): string {
  return [
    'Cultuvilla',
    '',
    `Tu código de acceso: ${content.code}`,
    '',
    'Caduca en 10 minutos.',
    'Si no has solicitado este código, puedes ignorar este correo.',
    '',
    FOOTER_TEXT,
  ].join('\n');
}
