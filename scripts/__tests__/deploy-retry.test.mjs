import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyFailure, retryArgs } from '../lib/deploy-retry.mjs';
import { deployWithRetry } from '../firebase-deploy.mjs';

// Excerpts of real Deploy dev logs, ANSI colour codes kept where firebase-tools
// printed them.
const RUN_QUOTA = 'project_number:790546266005';
const run429 = (fn) =>
  `\x1b[33m\x1b[1m⚠  functions:\x1b[22m\x1b[39m Request to https://cloudfunctions.googleapis.com/v2/projects/villa-events/locations/us-central1/functions/${fn}?updateMask=name had HTTP Error: 429, Could not get Cloud Run service projects/villa-events/locations/us-central1/services/${fn.toLowerCase()}. Quota exceeded for quota metric 'Read requests' and limit 'Read requests per minute per region' of service 'run.googleapis.com' for consumer '${RUN_QUOTA}'.
\x1b[33m\x1b[1m⚠  functions:\x1b[22m\x1b[39m Got "Quota Exceeded" error while trying to update projects/villa-events/locations/us-central1/functions/${fn}. Waiting to retry...
\x1b[33m\x1b[1m⚠  functions:\x1b[22m\x1b[39m  failed to update function projects/villa-events/locations/us-central1/functions/${fn}
\x1b[32m\x1b[1m✔ \x1b[22m\x1b[39m \x1b[1m\x1b[32mfunctions[${fn}(us-central1)]\x1b[39m\x1b[22m Successful update operation.`;
const mutation429 = (fn) =>
  `\x1b[33m\x1b[1m⚠  functions:\x1b[22m\x1b[39m Request to https://cloudfunctions.googleapis.com/v2/projects/villa-events/locations/us-central1/functions/${fn}?updateMask=name had HTTP Error: 429, Quota exceeded for quota metric 'Per project mutation requests' and limit 'Per project mutation requests per minute per region' of service 'cloudfunctions.googleapis.com' for consumer '${RUN_QUOTA}'.`;
const INVOKER_HINT = `
Some common causes of this:

- You may not have the roles/functions.admin IAM role. Note that roles/functions.developer does not allow you to change IAM policies.

- An organization policy that restricts Network Access on your project.`;

// Run 46053559527 (2026-11-27): every update landed, two invokers did not.
const RUN_46053559527 = `${run429('syncVocabularyWordIndex')}
${mutation429('refreshVillageRanking')}

Functions deploy had errors with the following functions:
\tsendEventReminders(us-central1)
\tsendGroupTaskReminders(us-central1)

Unable to set the invoker for the IAM policy on the following functions:
\tsendEventReminders(us-central1)
\tsendGroupTaskReminders(us-central1)
${INVOKER_HINT}
\x1b[1mFunction URL\x1b[22m (readSite(europe-west1)): https://readsite-23hq7wdazq-ew.a.run.app
\x1b[1m\x1b[31mError:\x1b[39m\x1b[22m \x1b[4mThere was an error deploying functions\x1b[24m:
- \x1b[1mError\x1b[22m Failed to set invoker function sendGroupTaskReminders in region us-central1
- \x1b[1mError\x1b[22m Failed to set invoker function sendEventReminders in region us-central1
`;

// Run 45038407001 (2026-11-22): a schedule upsert and an invoker.
const RUN_45038407001 = `${run429('syncOrgMemberCount')}
Request to https://cloudscheduler.googleapis.com/v1/projects/villa-events/locations/us-central1/jobs/firebase-schedule-sendEventReminders-us-central1?updateMask=name%2CtimeZone had HTTP Error: 400, URL cannot be empty: invalid argument

Functions deploy had errors with the following functions:
\tsendCuotaReminders(us-central1)
\tsendEventReminders(us-central1)

Unable to set the invoker for the IAM policy on the following functions:
\tsendCuotaReminders(us-central1)
${INVOKER_HINT}
\x1b[1m\x1b[31mError:\x1b[39m\x1b[22m \x1b[4mThere was an error deploying functions\x1b[24m:
- \x1b[1mError\x1b[22m Failed to upsert schedule function sendEventReminders in region us-central1
- \x1b[1mError\x1b[22m Failed to set invoker function sendCuotaReminders in region us-central1
`;

// Run 44659125546 (2026-11-20): nothing deployed yet.
const RUN_LIST_FAILED = `\x1b[36m\x1b[1mi \x1b[22m\x1b[39m \x1b[36m\x1b[1mfunctions:\x1b[22m\x1b[39m packaged \x1b[1m/home/runner/work/app/app/functions\x1b[22m (3.18 MB) for uploading

\x1b[1m\x1b[31mError:\x1b[39m\x1b[22m Failed to list functions for villa-events
`;

// Run 43450494379 (2026-11-13), Deploy Firestore & Storage rules.
const RUN_RULES_503 = `\x1b[36m\x1b[1mi  cloud.firestore:\x1b[22m\x1b[39m checking \x1b[1mfirestore.rules\x1b[22m for compilation errors...
\x1b[1m\x1b[31mError:\x1b[39m\x1b[22m Request to https://firebaserules.googleapis.com/v1/projects/villa-events:test had HTTP Error: 503, The service is currently unavailable.
`;

// Run 34651059529 (2026-09-11): a missing secret must never retry.
const RUN_MISSING_SECRET = `\x1b[36m\x1b[1mi  cloud.firestore:\x1b[22m\x1b[39m checking \x1b[1mfirestore.rules\x1b[22m for compilation errors...
\x1b[1m\x1b[31mError:\x1b[39m\x1b[22m In non-interactive mode but have no value for the secret: APNS_AUTH_KEY
`;

describe('classifyFailure', () => {
  it('retries the invokers a quota error left unset, by name', () => {
    const v = classifyFailure(RUN_46053559527);
    assert.equal(v.transient, true);
    assert.deepEqual(v.failedFunctions, ['sendEventReminders', 'sendGroupTaskReminders']);
    assert.deepEqual(v.quotas, [
      'run.googleapis.com: Read requests per minute per region',
      'cloudfunctions.googleapis.com: Per project mutation requests per minute per region',
    ]);
  });

  it('retries a schedule upsert in a quota-hit run, though its own error is a 400', () => {
    const v = classifyFailure(RUN_45038407001);
    assert.equal(v.transient, true);
    assert.deepEqual(v.failedFunctions, ['sendCuotaReminders', 'sendEventReminders']);
  });

  it('never names a function from the pre-retry "failed to update" warnings', () => {
    const v = classifyFailure(RUN_46053559527);
    assert.ok(!v.failedFunctions.includes('syncVocabularyWordIndex'));
    assert.ok(!v.failedFunctions.includes('refreshVillageRanking'));
  });

  it('reruns the whole command when listing the functions failed', () => {
    const v = classifyFailure(RUN_LIST_FAILED);
    assert.equal(v.transient, true);
    assert.deepEqual(v.failedFunctions, []);
  });

  it('retries a rules API 503', () => {
    assert.equal(classifyFailure(RUN_RULES_503).transient, true);
  });

  it('does not retry a missing secret', () => {
    assert.equal(classifyFailure(RUN_MISSING_SECRET).transient, false);
  });

  it('does not retry an invoker failure with no quota error: that is a real permission problem', () => {
    const noQuota = RUN_46053559527.split('\n')
      .filter((l) => !/429|Quota/i.test(l))
      .join('\n');
    const v = classifyFailure(noQuota);
    assert.equal(v.transient, false);
  });

  it('does not retry when any summary error is not an invoker or schedule step', () => {
    const mixed = RUN_46053559527.replace(
      '- \x1b[1mError\x1b[22m Failed to set invoker function sendEventReminders in region us-central1',
      '- \x1b[1mError\x1b[22m Failed to update function syncPublicProfile in region us-central1',
    );
    assert.equal(classifyFailure(mixed).transient, false);
  });

  it('does not retry a build error', () => {
    const build = `\x1b[1m\x1b[31mError:\x1b[39m\x1b[22m functions predeploy error: Command terminated with non-zero exit code 1\n`;
    assert.equal(classifyFailure(build).transient, false);
  });

  it('does not retry a permission refusal', () => {
    const denied = `\x1b[1m\x1b[31mError:\x1b[39m\x1b[22m Request to https://firebaserules.googleapis.com/v1/projects/villa-events/releases had HTTP Error: 403, The caller does not have permission\n`;
    assert.equal(classifyFailure(denied).transient, false);
  });

  it('does not retry output with no error line', () => {
    assert.equal(classifyFailure('killed\n').transient, false);
  });
});

describe('retryArgs', () => {
  const args = ['--only', 'functions', '--project', 'dev', '--non-interactive', '--force'];

  it('narrows a functions deploy to the failed functions', () => {
    assert.deepEqual(retryArgs(args, ['a', 'b']), [
      '--only',
      'functions:a,functions:b',
      '--project',
      'dev',
      '--non-interactive',
      '--force',
    ]);
  });

  it('handles --only=value', () => {
    assert.deepEqual(retryArgs(['--only=functions', '--force'], ['a']), ['--only=functions:a', '--force']);
  });

  it('keeps the command when no function was named', () => {
    assert.deepEqual(retryArgs(args, []), args);
  });

  it('never narrows a deploy that also targets something else', () => {
    const mixed = ['--only', 'functions,hosting:app'];
    assert.deepEqual(retryArgs(mixed, ['a']), mixed);
  });
});

describe('deployWithRetry', () => {
  const quiet = { sleep: async () => {}, warn: () => {} };

  it('passes a green deploy through on the first attempt', async () => {
    const calls = [];
    const code = await deployWithRetry(['--only', 'functions'], {
      ...quiet,
      run: async (_bin, a) => (calls.push(a), { code: 0, output: '' }),
    });
    assert.equal(code, 0);
    assert.equal(calls.length, 1);
  });

  it('redeploys only the failed functions, after waiting, and succeeds', async () => {
    const calls = [];
    const waits = [];
    const warnings = [];
    const outcomes = [
      { code: 2, output: RUN_46053559527 },
      { code: 0, output: '' },
    ];
    const code = await deployWithRetry(['--only', 'functions', '--project', 'dev'], {
      sleep: async (s) => void waits.push(s),
      warn: (m) => warnings.push(m),
      run: async (_bin, a) => (calls.push(a), outcomes.shift()),
    });
    assert.equal(code, 0);
    assert.deepEqual(calls[1], [
      '--only',
      'functions:sendEventReminders,functions:sendGroupTaskReminders',
      '--project',
      'dev',
    ]);
    assert.deepEqual(waits, [60]);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /run\.googleapis\.com/);
  });

  it('stops after two retries with the last exit code', async () => {
    let n = 0;
    const code = await deployWithRetry(['--only', 'functions'], {
      ...quiet,
      run: async () => (n++, { code: 1, output: RUN_LIST_FAILED }),
    });
    assert.equal(code, 1);
    assert.equal(n, 3);
  });

  it('fails at once, with firebase exit code, on a non-transient error', async () => {
    let n = 0;
    const code = await deployWithRetry(['--only', 'functions'], {
      ...quiet,
      run: async () => (n++, { code: 1, output: RUN_MISSING_SECRET }),
    });
    assert.equal(code, 1);
    assert.equal(n, 1);
  });
});
