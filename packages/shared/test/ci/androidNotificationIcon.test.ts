import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Android renders a notification's small icon from its alpha channel only.
// Without a dedicated icon expo-notifications falls back to the app icon, an
// opaque square, and the status bar shows a white blob instead of the logo.

const repoRoot = resolve(__dirname, '../../../..');
const appConfig = readFileSync(resolve(repoRoot, 'apps/mobile/app.config.ts'), 'utf8');
const iconPath = appConfig.match(
  /'expo-notifications',\s*\{[^}]*?icon:\s*'\.\/([^']+)'/,
)?.[1];

describe('Android notification icon', () => {
  it('is handed to the expo-notifications plugin', () => {
    expect(iconPath).toBe('assets/notification-icon.png');
  });

  it('is a 96px PNG with an alpha channel', () => {
    const png = readFileSync(resolve(repoRoot, 'apps/mobile', iconPath ?? ''));
    expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(96); // width
    expect(png.readUInt32BE(20)).toBe(96); // height
    expect(png[25]).toBe(6); // colour type 6 = RGBA
  });
});
