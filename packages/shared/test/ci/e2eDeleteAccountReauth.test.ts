import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Flow 92 deletes its account at least five minutes after signing in on a slow
// runner, past deleteAccount's fresh sign-in window, and the screen then asks
// for an emailed code (ios-e2e 46332429586). The flow reads that code from the
// emulator's authOtpCodes doc, whose id it must precompute: Maestro's JS
// runtime has no crypto.

const repoRoot = resolve(__dirname, '../../../..');
const flow = readFileSync(resolve(repoRoot, 'apps/mobile/e2e/native/flows/92-settings-and-delete-account.yaml'), 'utf8');
const envValue = (key: string) => flow.match(new RegExp(`^  ${key}: (\\S+)$`, 'm'))?.[1];

describe('flow 92 answers the delete screen’s reauth step', () => {
  it("names the OTP doc of the flow's own email", () => {
    const email = envValue('EMAIL') ?? '';
    expect(email).toContain('@');
    const id = createHash('sha256').update(email.toLowerCase()).digest('hex');
    expect(envValue('OTP_DOC')).toBe(`authOtpCodes/${id}`);
  });

  it('types the code only when the reauth step shows, after the confirm step leaves', () => {
    const submit = flow.indexOf("id: 'delete-account-submit'");
    const waitGone = flow.indexOf("notVisible:\n      id: 'delete-account-submit'");
    const reauth = flow.indexOf("visible:\n        id: 'delete-account-reauth-code'");
    const answer = flow.indexOf("id: 'delete-account-reauth-submit'");
    const deleted = flow.indexOf("DOC_PATH: 'users/${UID}'");
    expect(submit).toBeGreaterThan(-1);
    expect([submit, waitGone, reauth, answer, deleted]).toEqual(
      [...[submit, waitGone, reauth, answer, deleted]].sort((a, b) => a - b),
    );
    expect(waitGone).toBeGreaterThan(submit);
  });
});
