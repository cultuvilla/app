/**
 * The one shell every transactional email renders into: page, card, header
 * bar, content cell, button and footer, in one palette. Hand-written
 * table-based HTML with inline styles — no external CSS/JS, so it survives
 * Gmail/Outlook/Apple Mail's markup stripping. A template writes only its
 * content and calls `renderEmailShell`.
 *
 * `EmailSize` keeps the two header/button sizes the emails already use: the
 * Cultuvilla-branded ones (auth, event registration) are `large`, the ones
 * sent in a group's name (cuota reminder, group message) are `compact`.
 * The header is styled text, not a logo (docs/plans/ideas/logo-svg.md).
 */
import { escapeHtml } from './html';

export const EMAIL_PALETTE = {
  brand: '#2f5233',
  page: '#f4f1ec',
  surface: '#ffffff',
  text: '#2b2b2b',
  muted: '#5a5a5a',
  faint: '#8a8a8a',
} as const;

const P = EMAIL_PALETTE;

export type EmailSize = 'large' | 'compact';

const HEADER: Record<EmailSize, { padding: string; textStyle: string }> = {
  large: {
    padding: '24px',
    textStyle: `color:${P.surface}; font-size:24px; font-weight:bold; letter-spacing:0.5px;`,
  },
  compact: { padding: '20px 24px', textStyle: `color:${P.surface}; font-size:20px; font-weight:bold;` },
};

const BODY_CELL: Record<EmailSize, string> = {
  large: `padding:32px 24px; color:${P.text}; font-size:16px; line-height:24px;`,
  compact: 'padding:28px 24px;',
};

const BUTTON: Record<EmailSize, { padding: string; fontSize: string }> = {
  large: { padding: '14px 28px', fontSize: '16px' },
  compact: { padding: '12px 24px', fontSize: '15px' },
};

export interface EmailShell {
  size: EmailSize;
  /** The document <title>; plain text. */
  title: string;
  /** The header bar's text; plain text. */
  header: string;
  /** Raw `<tr>` rows between header and content (the event flyer). Undefined: the email has no such slot. */
  hero?: string;
  /** Raw HTML of the content cell; lines after the first are indented 16 spaces. */
  body: string;
  /** Centre the content cell's text. */
  centered?: boolean;
  /** The footer line; plain text. */
  footer: string;
}

export function renderEmailShell(shell: EmailShell): string {
  const header = HEADER[shell.size];
  const bodyStyle = `${BODY_CELL[shell.size]}${shell.centered ? ' text-align:center;' : ''}`;
  const hero = shell.hero === undefined ? '' : `\n            ${shell.hero}`;
  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(shell.title)}</title>
  </head>
  <body style="margin:0; padding:0; background-color:${P.page}; font-family:Helvetica, Arial, sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${P.page}; padding:24px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px; width:100%; background-color:${P.surface}; border-radius:12px; overflow:hidden;">
            <tr>
              <td style="background-color:${P.brand}; padding:${header.padding}; text-align:center;">
                <span style="${header.textStyle}">${escapeHtml(shell.header)}</span>
              </td>
            </tr>${hero}
            <tr>
              <td style="${bodyStyle}">
                ${shell.body}
              </td>
            </tr>
            <tr>
              <td style="padding:16px 24px; background-color:${P.page}; text-align:center; font-size:12px; color:${P.faint};">
                ${escapeHtml(shell.footer)}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export interface EmailButton {
  size: EmailSize;
  href: string;
  label: string;
  /** The CSS margin of the button's table, e.g. `0 auto 24px`. */
  margin: string;
}

/** A bulletproof (table-cell) button, for the content cell. */
export function emailButton(button: EmailButton): string {
  const { padding, fontSize } = BUTTON[button.size];
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:${button.margin};">
                  <tr>
                    <td align="center" style="border-radius:8px; background-color:${P.brand};">
                      <a href="${escapeHtml(button.href)}" target="_blank" style="display:inline-block; padding:${padding}; color:${P.surface}; text-decoration:none; font-size:${fontSize}; font-weight:bold; border-radius:8px;">${escapeHtml(button.label)}</a>
                    </td>
                  </tr>
                </table>`;
}

/**
 * A compact-email paragraph. `style` is appended to the base style;
 * `keepLineBreaks` turns the writer's own line breaks into `<br />`.
 */
export function emailParagraph(text: string, style = '', options: { keepLineBreaks?: boolean } = {}): string {
  const html = options.keepLineBreaks ? escapeHtml(text).replace(/\n/g, '<br />') : escapeHtml(text);
  return `<p style="margin:0 0 12px; font-size:15px; line-height:22px; color:${P.text};${style}">${html}</p>`;
}

/** A person's signature: the first line (their name) bold, the rest muted. */
export function emailSignature(lines: readonly string[]): string {
  return lines
    .map(
      (line, i) =>
        `<p style="margin:0; font-size:15px; color:${i === 0 ? P.text : P.muted};${i === 0 ? ' font-weight:bold;' : ''}">${escapeHtml(line)}</p>`,
    )
    .join('\n                ');
}
