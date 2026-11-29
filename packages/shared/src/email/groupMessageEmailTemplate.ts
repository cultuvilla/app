/**
 * A message from a group's junta, sent by the `sendGroupMessage` callable in
 * the sending admin's name — the signature is a person of the junta, not
 * Cultuvilla. Renders into the shared email shell (./layout.ts), with a
 * plain-text twin carrying every fact.
 */
import {
  groupMessageSignatureLines,
  type GroupMessageSignature,
  type GroupPoll,
} from '../models/organization/GroupMessageDataModel';
import { escapeHtml } from './html';
import { EMAIL_PALETTE, emailButton, emailParagraph, emailSignature, renderEmailShell } from './layout';

const FOOTER_TEXT = 'Enviado con Cultuvilla en nombre de la junta del grupo.';

export interface GroupMessageEmailContent extends GroupMessageSignature {
  title: string;
  body: string;
  poll: Pick<GroupPoll, 'question' | 'options'> | null;
  /** Absolute link that opens the app on the group. */
  appUrl: string;
}

export function groupMessageEmailSubject(content: Pick<GroupMessageEmailContent, 'title' | 'orgName'>): string {
  const title = content.title.trim();
  return title ? `${title} · ${content.orgName}` : content.orgName;
}

/** The "From" display name: the group. The address already says Cultuvilla. */
export function groupMessageFromName(content: Pick<GroupMessageEmailContent, 'orgName'>): string {
  return content.orgName;
}

function paragraphs(body: string): string[] {
  return body
    .trim()
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function renderGroupMessageEmailText(content: GroupMessageEmailContent): string {
  return [
    content.title.trim(),
    '',
    ...paragraphs(content.body).flatMap((p) => [p, '']),
    ...(content.poll
      ? [content.poll.question, ...content.poll.options.map((o) => `- ${o}`), `Responde en la app: ${content.appUrl}`, '']
      : [`Míralo en la app: ${content.appUrl}`, '']),
    ...groupMessageSignatureLines(content),
    '',
    FOOTER_TEXT,
  ].join('\n');
}

export function renderGroupMessageEmailHtml(content: GroupMessageEmailContent): string {
  // Line breaks inside a paragraph are the writer's: keep them.
  const p = (text: string, style = '') => emailParagraph(text, style, { keepLineBreaks: true });
  const body = paragraphs(content.body).map((text) => p(text)).join('\n                ');
  const poll = content.poll
    ? `<p style="margin:16px 0 8px; font-size:15px; font-weight:bold; color:${EMAIL_PALETTE.text};">${escapeHtml(content.poll.question)}</p>
                ${content.poll.options.map((o) => p(`· ${o}`, ' margin-bottom:4px;')).join('\n                ')}`
    : '';

  return renderEmailShell({
    size: 'compact',
    title: groupMessageEmailSubject(content),
    header: content.orgName,
    body: `${p(content.title.trim(), ' font-size:18px; font-weight:bold;')}
                ${body}
                ${poll}
                ${emailButton({
                  size: 'compact',
                  href: content.appUrl,
                  label: content.poll ? 'Responder en la app' : 'Abrir en la app',
                  margin: '16px auto 24px',
                })}
                ${emailSignature(groupMessageSignatureLines(content))}`,
    footer: FOOTER_TEXT,
  });
}
