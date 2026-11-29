# Deploy retry on a Google API rate limit

Every `firebase deploy` in [deploy-firebase.yml](../../.github/workflows/deploy-firebase.yml)
runs through [scripts/firebase-deploy.mjs](../../scripts/firebase-deploy.mjs). When a
deploy fails only because a Google API rate-limited it (`HTTP Error: 429`, `Quota exceeded`),
was briefly unavailable (`503`), or could not list the functions, it waits 60 s, then 120 s,
and deploys again — at most twice. Each retry is a `::warning::` on the run naming the quota
and what it redeployed. Any other failure (a build error, a missing secret, a bad rule, a
permission refusal) fails the step at once.

**Why it names functions.** A functions deploy changes the hash of all ~100 endpoints, and
crosses the per-minute Cloud Functions and Cloud Run quotas about once in forty runs.
firebase-tools retries the updates but not the invoker and schedule steps after them, so a
scheduled function is left with its invoker or schedule unset. Its update already landed with
the new hash, so a plain rerun would skip it; the retry names it in
`--only functions:<name>`, which forces it. Five dev deploys failed this way between
2026-11-20 and 2026-11-27.

The decision is [scripts/lib/deploy-retry.mjs](../../scripts/lib/deploy-retry.mjs), tested on
excerpts of those runs in `scripts/__tests__/deploy-retry.test.mjs`. Run locally with
`FIREBASE_BIN="bash scripts/firebase.sh" node scripts/firebase-deploy.mjs --only … --project dev`.
