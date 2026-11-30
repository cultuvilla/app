# Store release pipeline — build only the promoted branch

**Priority:** low — what is left is a structural guard; the live problems this plan was opened for are fixed

**Goal:** every store build checks out the branch it releases, so no dispatch can put another branch's code in front of testers or users.

## Context

This plan once covered the whole store pipeline. Everything else in it shipped and is recorded elsewhere: announce-when-live ([announce-when-live-poller.md](../../decisions/announce-when-live-poller.md)), automatic production on `beta → main` ([production-auto-release.md](../../decisions/production-auto-release.md)), the beta Play app ([beta-is-its-own-play-app.md](../../decisions/beta-is-its-own-play-app.md)), and Play release notes (`ongoing/play-release-notes.md`). Only its §3 remains.

Origin: on 24 Aug a `beta-build-and-submit` dispatched from `develop` put `5 (0.24.0)` in front of testers without a promotion.

As of `befc49cb` (2026-11-30):

- `beta-build-and-submit.yml` runs on `push` to `beta`, and every checkout pins `ref: beta` (#828), so a manual dispatch rebuilds what beta holds.
- `production-release.yml` runs on `push` to `main` and checks out the pushed commit.
- `mobile-release.yml` (`workflow_dispatch`) checks out the dispatched ref. Its jobs name the `production` environment, whose branch policy admits only `main`, so a dispatch from another branch is rejected before any step. That is a guard, but through environment config rather than the workflow itself.

## Design

ordago-apps' shape: trigger on the merged promotion PR (`pull_request: closed`, merged, head is the expected source branch) and check out `ref: beta` / `ref: main` explicitly, so the guard is structural rather than a condition someone has to remember. Here the push triggers already do the first half. What is left:

- `mobile-release.yml`: check out `ref: main` explicitly, so the guard holds even if the environment's branch policy changes.
- Decide whether moving the push triggers to `pull_request: closed` adds anything. It would skip a direct push to `beta`/`main`, which branch protection already forbids.

`storeRelease.test.ts` pins the triggers and checkouts; change it in the same PR.

## Open questions

- Is the environment branch policy enough, making this plan worth retiring as is?
