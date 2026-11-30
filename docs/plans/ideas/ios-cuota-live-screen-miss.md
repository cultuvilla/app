# iOS: a live group screen misses its own write

**Priority:** medium — cause unknown, and it could be user-visible on prod

**Next:** rerun the trace (branch `diag/h60-cuota-trace`) the next time ios-e2e flow 13 fails

**Goal:** find why, on iOS, a screen fed by a Firestore listener sometimes does not re-render after its document is written, and fix it where it lives.

## Context

Carried over when `ios-e2e-emulator-watch-keepalive` and `ios-e2e-unclassified-first-attempts` retired (2026-11-30): the lane is green on develop (ios-e2e gate runs 46274035694, 46287198622, 46421415181; PRs #865–#872). This is the one finding they left open; the keepalive and cancelled-listener fixes are in [ios-e2e-emulator-keepalive.md](../../decisions/ios-e2e-emulator-keepalive.md).

- In ios-e2e flow 13 (`13-group-cuota-socios.yaml`), about one run in three, a live screen did not re-render for 30 s after its document was written: `CuotaAdmin` (fed by `watchCuotaSettings`, `cuotaService.ts`) and `GroupContactGate` (fed by `watchSocioPrivate`, `socioService.ts`).
- It happened even for the device's own local `setDoc`, which the SDK should surface from its cache at once. No client error, no stream error.
- Two workarounds stay because of it: flow 13's re-sign-in fallback (#662) and its entry in `FLOW_TIMEOUT_OVERRIDES_MS` (`scripts/lib/maestro-suite.mjs`). Remove both once this is fixed.
- A trace run (46324080872, branch `diag/h60-cuota-trace`, never to merge) ran flow 13 clean 3 of 3 times and did not reproduce it.

Unknown whether it is the emulator, the iOS SDK, or the app's `useWatch` subscription. If it is the SDK or the app, a real user on iOS could save a setting and not see it.

## Design

Rerun the trace branch when flow 13 next fails on a first attempt, and read whether the listener got a snapshot (with `hasPendingWrites`) that the screen did not render, or got none at all. Then fix it in the layer the trace names. Never a retry or longer timeout that hides an app failure.

## Open questions

- Does Android ever show it? So far it has not been seen there.
