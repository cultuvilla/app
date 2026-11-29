# Retry a functions deploy the Google APIs rate-limited

**Priority:** medium — 5 Deploy dev runs since 2026-11-20 died in "Deploy Cloud Functions" on per-minute API quotas, leaving scheduled functions' invokers or schedules unset; beta and prod deploy the same ~100 functions with no retry

**Goal:** When `firebase deploy --only functions` fails only because a Google API rate-limited it, wait and redeploy just the functions that failed. A quota blip then stops leaving an environment half-deployed with a red run.

## Context

As of `4ef17908` (origin/develop, 2026-11-28).

**What fails.** `.github/workflows/deploy-firebase.yml`, step `Deploy Cloud Functions`, runs `firebase deploy --only functions --project "$FIREBASE_ALIAS" --non-interactive --force` once, with no retry. Since 2026-11-20 it failed on dev in runs 44662656144 (11-20), 44893957033 (11-21), 45038407001 (11-22), 46038388077 and 46053559527 (11-27). Each log shows 18–26 `HTTP Error: 429` / `Quota Exceeded` lines against two quotas: `'Per project mutation requests per minute per region' of service 'cloudfunctions.googleapis.com'` and `'Read requests per minute per region' of service 'run.googleapis.com'`. Firebase CLI's own "Waiting to retry..." gets most function updates through, but it gives up on the steps that follow them: the final errors are `Failed to set invoker function <name>` and `Failed to upsert schedule function <name>`, all on scheduled functions. Run 46053559527: 21 functions hit a 429 on update and all 100 updates landed, but the invoker of `sendGroupTaskReminders` and `sendEventReminders` failed. Run 45038407001: schedule `sendEventReminders` and invoker `sendCuotaReminders`. Run 44662656144: invokers `refreshVillageRanking` and `runVillageWrappedLifecycle`, and schedule `sendCosaReminders`. Runs 44893957033 and 46038388077: the invoker of `runVillageWrappedLifecycle` only. The invoker step logs just `Failed to get the IAM Policy on the Service …`, with the 429 hidden inside it: in firebase-tools 14.27.0 (`lib/deploy/functions/release/fabricator.js`) the function update runs on an executor whose retry codes include Cloud Run's RESOURCE_EXHAUSTED, but `run.setInvokerUpdate` runs on a plain executor and fails on the first quota hit. A failed invoker or schedule upsert can leave a scheduled job unable to call its function, or not updated.

Other transient failures in the same step or its siblings over 90 days: `Failed to list functions for villa-events` (34536227073 on 09-10, 38080299129 on 10-10, 44659125546 on 11-20), and `firebaserules.googleapis.com … HTTP Error: 503` in `Deploy Firestore & Storage rules` (43450494379 on 11-13). Of the 41 failed Deploy dev runs since 2026-08-30, 23 are the parity gate (PR #810's area, covered) and 14 are this step: 8 transient (the 5 quota runs and the 3 list failures) and 6, all on 2026-09-11, `In non-interactive mode but have no value for the secret: APNS_AUTH_KEY`, which a retry must never touch.

**Why every function, and why a retry is cheap.** The functions are one esbuild bundle (`functions/esbuild.config.mjs`), so a change that reaches the bundle changes the source hash of all ~100 endpoints at once. Run 46177419593 updated 101, run 46137596092 updated 98. Firebase CLI tags each function it updates with a hash label (`firebase-tools` `lib/gcp/cloudfunctionsv2.js`, `HASH_LABEL` = `firebase-functions-hash`; read at 14.27.0, the lockfile version, while the workflow installs `firebase-tools@14` globally). Its planner (`lib/deploy/functions/release/planner.js`, `calculateChangesets` → `toSkipPredicate`) skips an `ACTIVE` endpoint whose hash matches, unless `--only` named it. A docs-only push proves the skip works: run 46137781149 logged "Skipping the deploy of unchanged functions" and updated 1. So a rerun redeploys only what failed. There is one trap. A function whose update landed but whose invoker or schedule step then failed already carries the new hash, so a plain rerun would skip it and leave the invoker or schedule unset. It has to be named in `--only functions:<name>` to be redone.

**Exposure.** beta (20 runs since 2026-08-30, none failed) and prod (16 runs, one failure, on the parity gate) have not hit it yet, but since 11-20 each has deployed only once (11-23), against the same ~100 functions and per-minute quotas that dev crosses about one deploy in forty. On prod a half-deployed backend means a red deploy with no `vX.Y.Z` tag (the `tag` job in `deploy-prod.yml` needs it green), and production-release.yml reads this step's conclusion.

**Related, not overlapping.** `ongoing/cloud-run-gateways` shrinks the number of endpoints per deploy, and its phase 4 (job gateway) targets exactly the scheduled functions whose invoker and schedule steps fail here. Phases 3 and 4 need no `minSupported` wall, since no client calls a trigger or a schedule, so that plan could remove much of this surface before the callables' contract. It does not make this moot: phases 3 and 4 are unbuilt, the connected → served migration runs old and new side by side and so adds endpoints first, phase 2 already added `callableGateway` while keeping all 38 routed callables, and the list and 503 failures have nothing to do with endpoint count. `ongoing/verify-deployed-functions` checks health after the deploy. It reports a half-deployed env but does not repair one. `ongoing/cloud-run-revision-cleanup` is about revision count, not API rate.

## Design

A tested wrapper, `scripts/firebase-deploy.mjs` (new; the name is illustrative), that the deploy steps call instead of bare `firebase deploy`:

```js
// illustrative
const result = await runDeploy(args);            // tee output, keep exit code
const verdict = classifyFailure(result.output);   // pure: { transient, failedFunctions }
// transient: every error line matches a known signature (429 / Quota Exceeded,
// "Failed to list functions", HTTP 503) and nothing else failed
// failedFunctions: the indented list under "Functions deploy had errors with the
// following functions:" (firebase-tools reporter.js), cross-checked against
// "Failed to set invoker function <x>" / "Failed to upsert schedule function <x>".
// NOT "failed to update function …/<x>": the CLI logs that before its own retry,
// and those updates mostly land (all 100 did in 46053559527)
```

- Not transient → exit with the original code at once. A build error, a missing secret, a bad rule or an IAM refusal never retries. The "Unable to set the invoker" summary always prints a generic "You may not have the roles/functions.admin IAM role" hint, so the classifier keys on the 429 / Quota Exceeded lines in the same output, not on that text.
- Transient → wait (60 s, then 120 s; at most 2 retries, inside the step's timeout). Then rerun with `--only functions:<a>,functions:<b>…` when names were parsed, or the original command when none were (a list failure happens before anything deploys).
- Each attempt prints a `::warning::` naming the quota and the functions retried, so a retried deploy is visible in the run summary.

`Deploy Cloud Functions`, `Deploy Firestore & Storage rules`, `Deploy Firestore indexes` and `Deploy Hosting` call the wrapper. Step names stay, because `production-release.yml` reads `Deploy Cloud Functions`' conclusion.

**Alternatives considered:**
- Ask Google for higher per-minute quotas in all three projects. It costs nothing, but it is a console change per env (recorded in `infra/env-parity.json`), may not be granted, and does not cover the 503 and list failures. Worth doing alongside, not instead.
- Deploy in fixed batches of `--only functions:…`. That paces every deploy, including the 97% that pass, and needs a batch list kept in sync with `functions/src/index.ts`.
- A generic `nick-fields/retry` action around the step. It reruns blind: it retries non-transient errors, and it skips the invoker and schedule functions that already carry the new hash.

**Testing strategy:** unit tests for `classifyFailure` on excerpts from the five failed runs above (429 mix, list failure, rules 503), plus non-transient samples that must not retry: the 2026-09-11 missing-secret runs (e.g. 34651059529), a build error, a real permission denied. A `packages/shared/test/ci/` assertion, in the style of `backfillGate.test.ts`, that every `firebase deploy` in `deploy-firebase.yml` goes through the wrapper and that the step names production-release.yml reads are unchanged.

## Paths

`scripts/firebase-deploy.mjs` (new), `scripts/lib/` (the pure classifier, new file), `.github/workflows/deploy-firebase.yml`, `packages/shared/test/ci/deployRetry.test.ts` (new), `docs/decisions/environment-parity.md` or `docs/ops/` (one line on the retry).

## Approval

Pre-approved — "test and CI health — flakes, missing coverage, a broken lane". It changes only how the deploy lane handles a rate-limit failure: no user-visible behaviour, no stored data, no new recurring cost (a retry redeploys only the functions that failed).

## Out of scope

Raising quotas, fewer function deploys (that is `cloud-run-gateways`), the parity-gate failures (PR #810), and retrying any failure that is not a recognised transient API error.
