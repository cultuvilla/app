import { describe, it, expect } from 'vitest';
import { EMAIL_PALETTE, emailButton, emailParagraph, emailSignature, renderEmailShell } from '../../src/email/layout';

const shell = (over: Partial<Parameters<typeof renderEmailShell>[0]> = {}) =>
  renderEmailShell({ size: 'large', title: 'A & B', header: 'Peña <La Bota>', body: '<p>hola</p>', footer: 'pie & fin', ...over });

describe('renderEmailShell', () => {
  it('escapes the plain-text slots and leaves the body as given', () => {
    const html = shell();
    expect(html).toContain('<title>A &amp; B</title>');
    expect(html).toContain('Peña &lt;La Bota&gt;');
    expect(html).toContain('pie &amp; fin');
    expect(html).toContain('<p>hola</p>');
  });

  it('paints every colour from the one palette', () => {
    const colours = new Set(shell().match(/#[0-9a-f]{6}/g));
    expect([...colours].every((c) => (Object.values(EMAIL_PALETTE) as string[]).includes(c))).toBe(true);
  });

  it('sizes the header by variant', () => {
    expect(shell({ size: 'large' })).toContain('padding:24px; text-align:center;');
    expect(shell({ size: 'compact' })).toContain('padding:20px 24px; text-align:center;');
  });

  it('adds the hero slot only when the email has one, and centres on request', () => {
    expect(shell({ hero: '<tr><td>flyer</td></tr>' })).toContain('<tr><td>flyer</td></tr>');
    expect(shell()).not.toContain('flyer');
    expect(shell({ centered: true })).toContain('line-height:24px; text-align:center;');
  });
});

describe('content helpers', () => {
  it('escapes a button href and label', () => {
    const html = emailButton({ size: 'compact', href: 'https://x.es/?a=1&b=2', label: 'Ver <ya>', margin: '0 auto' });
    expect(html).toContain('href="https://x.es/?a=1&amp;b=2"');
    expect(html).toContain('>Ver &lt;ya&gt;</a>');
    expect(html).toContain('padding:12px 24px');
  });

  it('keeps the writer line breaks only when asked', () => {
    expect(emailParagraph('a\nb', '', { keepLineBreaks: true })).toContain('a<br />b');
    expect(emailParagraph('a\nb')).toContain('a\nb');
  });

  it('bolds the first signature line', () => {
    const [first, second] = emailSignature(['Ana', 'Tesorería']).split('\n');
    expect(first).toContain('font-weight:bold;');
    expect(second).not.toContain('font-weight:bold;');
  });
});
