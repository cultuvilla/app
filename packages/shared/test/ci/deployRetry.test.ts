import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Every `firebase deploy` in the deploy lane goes through
// scripts/firebase-deploy.mjs, which retries a deploy a Google API rate-limited
// (scripts/lib/deploy-retry.mjs decides; scripts/__tests__/deploy-retry.test.mjs
// covers that decision). A bare `firebase deploy` would put back the
// half-deployed envs of 2026-11: scheduled functions with an unset invoker.

const repoRoot = resolve(__dirname, '../../../..');
const deploy = readFileSync(resolve(repoRoot, '.github/workflows/deploy-firebase.yml'), 'utf-8');
const runnable = deploy
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('#'))
  .join('\n');

describe('deploy-firebase.yml deploys through the retry wrapper', () => {
  it('never runs a bare firebase deploy', () => {
    expect(runnable).not.toMatch(/\bfirebase deploy\b/);
  });

  it.each([
    ['Deploy Firestore & Storage rules', '--only firestore:rules,storage'],
    ['Deploy Firestore indexes', '--only firestore:indexes'],
    ['Deploy Cloud Functions', '--only functions'],
    ['Deploy Hosting', '--only hosting:app'],
  ])('"%s" calls the wrapper with %s', (name, only) => {
    const at = deploy.indexOf(`- name: ${name}\n`);
    expect(at, `step "${name}" not found`).toBeGreaterThan(-1);
    const next = deploy.indexOf('- name:', at + 1);
    const step = deploy.slice(at, next === -1 ? undefined : next);
    expect(step).toContain(`run: node scripts/firebase-deploy.mjs ${only} --project "$FIREBASE_ALIAS" --non-interactive`);
  });

  // production-release.yml reads this step's conclusion by name.
  it('keeps the step name production-release.yml reads', () => {
    const release = readFileSync(resolve(repoRoot, '.github/workflows/production-release.yml'), 'utf-8');
    expect(release).toContain('select(.name == "Deploy Cloud Functions")');
    expect(deploy).toMatch(/^ {6}- name: Deploy Cloud Functions$/m);
  });

  // Two retries of a full functions deploy (~4 min each) plus 3 min of waits
  // must still fit the job.
  it('leaves the job room for the retries', () => {
    const timeout = Number(/timeout-minutes: (\d+)/.exec(deploy)?.[1]);
    expect(timeout).toBeGreaterThanOrEqual(30);
  });
});
