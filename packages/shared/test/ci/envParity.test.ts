import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  backupScheduleLine,
  BASELINE_PATH,
  bigQueryDatasetLine,
  bucketLine,
  durationText,
  lifecycleText,
  logBucketLine,
  logSinkLine,
  type Baseline,
  configDifferences,
  DIMENSIONS,
  diffSnapshot,
  draftBaseline,
  expectedFor,
  exportedFunctionNames,
  indexKey,
  normalize,
  validateBaseline,
} from '../../../../scripts/check-env-parity.mjs';

// Dev and beta exist to prove prod will work; they only can while they are
// configured like prod. 2026-10-07 a Storage rule every deployed project
// refuses reached prod with every gate green. Every deploy and a nightly run
// now hold each env to one declared configuration.

const repoRoot = resolve(__dirname, '../../../..');
const read = (p: string) => readFileSync(resolve(repoRoot, p), 'utf-8');
const deploy = read('.github/workflows/deploy-firebase.yml');
const nightly = read('.github/workflows/env-parity.yml');
const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf-8')) as Baseline & { expected: { iam: string[] } };

const snap = () => ({
  firestore: { locationId: 'eu', pitr: 'ON' },
  bucket: { location: 'US' },
  auth: { email: true },
  apis: ['a.googleapis.com', 'b.googleapis.com'],
  iam: ['serviceAccount:x@<project>.iam.gserviceaccount.com roles/editor'],
  secrets: ['KEY'],
  authProviders: ['google.com'],
  authDomains: ['<project>.web.app'],
  artifactCleanup: ['us-east1/gcf-artifacts firebase-functions-cleanup DELETE tagState=ANY,olderThan=86400s'],
  dataStores: ['firestore-database (default) eu'],
});

describe('the committed baseline', () => {
  it('is valid: every dimension, and every exception has a reason and does something', () => {
    expect(validateBaseline(baseline)).toEqual([]);
  });

  it('declares where every env keeps data — the backups, buckets and logs whose loss or growth must not go unnoticed', () => {
    const stores = baseline.expected.dataStores as string[];
    expect(stores).toContain('firestore-database (default) europe-southwest1');
    expect(stores.filter((l) => l.startsWith('firestore-backup '))).not.toEqual([]);
    expect(stores).toContain('storage <project>.firebasestorage.app US-EAST1 lifecycle=none');
    expect(stores.some((l) => l.startsWith('log-bucket global/_Default retention='))).toBe(true);
    expect(stores.some((l) => l.startsWith('bigquery-dataset analytics_'))).toBe(true);
  });

  it('keeps the GA4 export dataset on prod only, with its reason', () => {
    type Exception = { dimension: string; remove?: string[]; reason: string };
    const datasetRemovals = (env: string) =>
      ((baseline.exceptions?.[env] ?? []) as Exception[]).filter(
        (e) => e.dimension === 'dataStores' && (e.remove ?? []).some((l) => l.startsWith('bigquery-dataset ')),
      );
    for (const env of ['dev', 'beta']) {
      expect(datasetRemovals(env)).toHaveLength(1);
      expect(datasetRemovals(env)[0]?.reason).toMatch(/BigQuery export/);
    }
    expect(datasetRemovals('prod')).toEqual([]);
  });

  it('declares no project-specific value — envs compare through placeholders', () => {
    const text = JSON.stringify(baseline);
    for (const project of ['villa-events', 'cultuvilla-beta', 'cultuvilla-prod']) expect(text).not.toContain(project);
  });
});

describe('expectedFor / diffSnapshot', () => {
  const base = { expected: snap(), exceptions: {} as Record<string, unknown[]> };

  it('an env equal to the baseline has no differences', () => {
    expect(diffSnapshot(snap(), expectedFor(base, 'beta'))).toEqual([]);
  });

  it('reports every missing, unexpected and changed item', () => {
    const actual = { ...snap(), apis: ['b.googleapis.com', 'c.googleapis.com'], firestore: { locationId: 'us', pitr: 'ON' } };
    expect(diffSnapshot(actual, expectedFor(base, 'beta'))).toEqual([
      'apis: missing a.googleapis.com',
      'apis: unexpected c.googleapis.com',
      'firestore.locationId: is "us", expected "eu"',
    ]);
  });

  it('applies only the env own exceptions', () => {
    const withEx = {
      ...base,
      exceptions: {
        dev: [
          { dimension: 'apis', add: ['c.googleapis.com'], remove: ['a.googleapis.com'], reason: 'dev only, for a reason' },
          { dimension: 'firestore', set: { pitr: 'OFF' }, reason: 'backups cost money' },
        ],
      },
    };
    const dev = { ...snap(), apis: ['b.googleapis.com', 'c.googleapis.com'], firestore: { locationId: 'eu', pitr: 'OFF' } };
    expect(diffSnapshot(dev, expectedFor(withEx, 'dev'))).toEqual([]);
    expect(diffSnapshot(dev, expectedFor(withEx, 'beta'))).not.toEqual([]);
  });
});

describe('configDifferences — an infra change declared on develop does not block a release branch', () => {
  // 2026-10-08: the appspot editor grant was removed from prod and from
  // develop's baseline; main's baseline still expected it, so the 1.8.0 prod
  // deploy failed its parity gate and a whole release was cut just to carry
  // the baseline over.
  const branch = { expected: snap(), exceptions: {} };
  const develop = { expected: { ...snap(), iam: [] as string[] }, exceptions: {} };
  const changed = { ...snap(), iam: [] as string[] };

  it("passes when the env matches develop's baseline but not the branch's", () => {
    expect(configDifferences(changed, 'prod', [branch, develop])).toEqual([]);
  });

  it("still passes when it matches the branch's baseline and develop has moved on", () => {
    expect(configDifferences(snap(), 'prod', [branch, develop])).toEqual([]);
  });

  it("fails against the branch's own baseline when neither matches", () => {
    const drifted = { ...changed, apis: ['a.googleapis.com'] };
    expect(configDifferences(drifted, 'prod', [branch, develop])).toEqual(
      diffSnapshot(drifted, expectedFor(branch, 'prod')),
    );
  });

  it('is the plain diff when no other baseline is given', () => {
    expect(configDifferences(changed, 'prod', [branch])).toEqual(diffSnapshot(changed, expectedFor(branch, 'prod')));
  });

  it("is wired into the deploy's parity gate with develop's baseline", () => {
    expect(deploy).toContain('git show FETCH_HEAD:infra/env-parity.json');
    expect(deploy).toMatch(/check-env-parity\.mjs --env="\$FIREBASE_ALIAS" --scope=config \$also/);
  });

  it("is wired into the nightly run with develop's baseline", () => {
    expect(nightly).toContain('git show FETCH_HEAD:infra/env-parity.json');
    expect(nightly).toContain('--also-baseline=$RUNNER_TEMP/develop-env-parity.json');
    expect(nightly).toMatch(/check-env-parity\.mjs --env="\$\{PARITY_ENV\}" --scope=all \$also/);
  });
});

describe('validateBaseline', () => {
  const ok = { expected: snap(), exceptions: {} };
  it('refuses an exception without a real reason', () => {
    const b = { ...ok, exceptions: { dev: [{ dimension: 'secrets', add: ['X'], reason: 'TODO' }] } };
    expect(validateBaseline(b)).toEqual(['exceptions.dev[0]: needs a real reason']);
  });
  it('refuses a no-op exception, which is a stale one', () => {
    const b = {
      ...ok,
      exceptions: {
        dev: [
          { dimension: 'secrets', add: ['KEY'], reason: 'already there, so stale' },
          { dimension: 'bucket', set: { location: 'US' }, reason: 'same as expected, so stale' },
        ],
      },
    };
    expect(validateBaseline(b)).toEqual([
      'exceptions.dev[0]: adds KEY, already expected',
      'exceptions.dev[1]: sets location to its expected value',
    ]);
  });
  it('refuses an unknown env or dimension', () => {
    const b = { ...ok, exceptions: { staging: [{ dimension: 'cdn', set: { a: 1 }, reason: 'there is no such thing' }] } };
    expect(validateBaseline(b)).toEqual(['exceptions.staging: unknown env', 'exceptions.staging[0]: unknown dimension "cdn"']);
  });
  it('requires every dimension in expected', () => {
    expect(validateBaseline({ expected: {}, exceptions: {} })).toHaveLength(DIMENSIONS.length);
  });
});

describe('draftBaseline', () => {
  it('takes prod as the reference and turns dev and beta differences into TODO exceptions', () => {
    const prod = snap();
    const dev = { ...snap(), secrets: ['KEY', 'DEV_ONLY'] };
    const draft = draftBaseline({ prod, beta: snap(), dev });
    expect(draft.expected).toEqual(prod);
    expect(draft.exceptions).toEqual({ dev: [{ dimension: 'secrets', add: ['DEV_ONLY'], reason: 'TODO' }] });
    expect(validateBaseline(draft)).toEqual(['exceptions.dev[0]: needs a real reason']);
  });
});

describe('data-store lines', () => {
  it('states durations in whole days where they are, seconds otherwise, none when absent', () => {
    expect(durationText('604800s')).toBe('7d');
    expect(durationText('90s')).toBe('90s');
    expect(durationText(undefined)).toBe('none');
  });

  it('names a backup schedule by recurrence and retention, not by its generated id', () => {
    expect(backupScheduleLine('(default)', { weeklyRecurrence: { day: 'SUNDAY' }, retention: '8467200s' })).toBe(
      'firestore-backup (default) weekly:SUNDAY retention=98d',
    );
  });

  it('reads lifecycle rules independent of their order and their conditions order', () => {
    const a = { lifecycle: { rule: [
      { action: { type: 'Delete' }, condition: { numNewerVersions: 3, isLive: false } },
      { action: { type: 'SetStorageClass', storageClass: 'COLDLINE' }, condition: { age: 30 } },
    ] } };
    const b = { lifecycle: { rule: [...a.lifecycle.rule].reverse() } };
    expect(lifecycleText(a)).toBe('delete(isLive=false,numNewerVersions=3);setstorageclass:COLDLINE(age=30)');
    expect(lifecycleText(b)).toBe(lifecycleText(a));
    expect(lifecycleText({})).toBe('none');
  });

  it('carries a bucket retention lock, a locked log bucket and a disabled sink', () => {
    expect(bucketLine({ name: 'b', location: 'EU', retentionPolicy: { retentionPeriod: '86400' } })).toBe(
      'storage b EU lifecycle=none retentionPolicy=1d',
    );
    expect(logBucketLine({ name: 'projects/p/locations/eu/buckets/audit', retentionDays: 3650, locked: true })).toBe(
      'log-bucket eu/audit retention=3650d locked',
    );
    expect(logSinkLine({ name: 's', destination: 'bigquery.googleapis.com/x', disabled: true })).toBe(
      'log-sink s -> bigquery.googleapis.com/x filter=none disabled',
    );
  });

  it('reads a BigQuery dataset\'s expirations as days, and absent ones as none', () => {
    expect(bigQueryDatasetLine({ datasetReference: { datasetId: 'a' }, location: 'EU', defaultTableExpirationMs: '5184000000' })).toBe(
      'bigquery-dataset a EU tableExpiration=60d partitionExpiration=none timeTravel=default',
    );
  });
});

describe('normalize', () => {
  it('replaces the project id and number so envs compare', () => {
    expect(
      normalize(
        { iam: ['serviceAccount:123-compute@developer.gserviceaccount.com', 'serviceAccount:demo-prod@appspot.gserviceaccount.com'] },
        { project: 'demo-prod', number: 123 },
      ),
    ).toEqual({ iam: ['serviceAccount:<number>-compute@developer.gserviceaccount.com', 'serviceAccount:<project>@appspot.gserviceaccount.com'] });
  });
});

describe('artifacts', () => {
  it('reads the deployed function set from functions/src/index.ts', () => {
    const names = exportedFunctionNames(read('functions/src/index.ts'));
    expect(names.length).toBeGreaterThan(50);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('registerToEvent');
    expect(exportedFunctionNames('export {\n  a, // note\n  b as c,\n} from "./x";\nexport const d = 1;')).toEqual(['a', 'c', 'd']);
  });

  it('compares indexes without the implicit __name__ tiebreaker a deployed one carries', () => {
    const declared = { collectionGroup: 'events', queryScope: 'COLLECTION', fields: [{ fieldPath: 'status', order: 'ASCENDING' }] };
    const deployed = { ...declared, fields: [...declared.fields, { fieldPath: '__name__', order: 'ASCENDING' }] };
    expect(indexKey(deployed)).toBe(indexKey(declared));
    expect(indexKey({ ...declared, fields: [{ fieldPath: 'tags', arrayConfig: 'CONTAINS' }] })).toBe('events|COLLECTION|tags:CONTAINS');
  });
});

describe('workflow wiring', () => {
  const at = (needle: string) => {
    const i = deploy.indexOf(needle);
    expect(i, needle).toBeGreaterThan(-1);
    return i;
  };

  it('gates every deploy on config parity before anything deploys', () => {
    const gate = at('node scripts/check-env-parity.mjs --env="$FIREBASE_ALIAS" --scope=config');
    expect(gate).toBeGreaterThan(at('google-github-actions/auth@v2'));
    expect(gate).toBeLessThan(at('Release plan — hold a breaking release'));
    expect(gate).toBeLessThan(at('Auto-apply opted-in backfills'));
    expect(gate).toBeLessThan(at('firebase-deploy.mjs --only firestore:rules,storage'));
    const step = deploy.slice(deploy.lastIndexOf('- name:', gate), gate);
    expect(step).not.toMatch(/\bif:/);
  });

  it('checks what went live after deploying, except while a release holds its backend', () => {
    const check = at('node scripts/check-env-parity.mjs --env="$FIREBASE_ALIAS" --scope=artifacts');
    expect(check).toBeGreaterThan(at('firebase-deploy.mjs --only functions'));
    expect(check).toBeGreaterThan(at('firebase-deploy.mjs --only hosting:app'));
    const step = deploy.slice(deploy.lastIndexOf('- name:', check), check);
    expect(step).toContain("if: ${{ steps.release.outputs.hold_backend != 'true' }}");
  });

  it('deploys indexes with --force, so firestore.indexes.json is the whole truth', () => {
    expect(deploy).toContain('firebase-deploy.mjs --only firestore:indexes --project "$FIREBASE_ALIAS" --non-interactive --force');
  });

  it('checks every env nightly, each from its own branch', () => {
    expect(nightly).toMatch(/schedule:\s*\n\s*- cron:/);
    expect(nightly).toContain('for ref in develop beta main');
    expect(nightly).toContain("environment: ${{ github.ref_name == 'main' && 'production' || github.ref_name == 'beta' && 'beta' || 'dev' }}");
    expect(nightly).toContain('node scripts/check-env-parity.mjs --env="${PARITY_ENV}" --scope=all');
  });

  it('grants the deploy identity the read-only roles the check needs', () => {
    const setup = read('scripts/setup-ci-deploy-wif.sh');
    for (const role of ['roles/iam.securityReviewer', 'roles/serviceusage.serviceUsageViewer', 'roles/bigquery.metadataViewer']) {
      expect(setup).toContain(`  ${role}`);
      expect(baseline.expected.iam).toContain(`serviceAccount:gha-deployer@<project>.iam.gserviceaccount.com ${role}`);
    }
  });
});
