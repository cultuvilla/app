# e2e: switch user without reinstalling the app

**Priority:** medium — about half of iOS flow 13's 16 min is reinstall and settle cost, which keeps `FLOW_TIMEOUT_OVERRIDES_MS` alive and makes every multi-user flow slow on both platforms
**Landed:** dev
**Gate:** soak:ios-e2e on develop at or after 75374b07 (#887), 3 runs with no `Dev-*.ips` crash report in the switch-user flows and flow 80 passing on its first attempt, plus android-e2e ×2 on develop
**Next:** Dispatch ios-e2e on develop (at or after 75374b07). Check every `maestro-artifacts-ios-shard-*` for `Dev-*.ips` and record the times of flows 80 and 81. Once 3 iOS and 3 Android runs are clean with 80 and 81 under 15 min, remove their entries from `FLOW_TIMEOUT_OVERRIDES_MS` in `scripts/lib/maestro-suite.mjs`, keeping flow 13's (see `ideas/ios-cuota-live-screen-miss.md`), and update `packages/shared/test/ci/nativeE2eSelection.test.ts`. A sign-out crash report means #887 missed a path: symbolize it before anything else.
Done on develop:
- #877: the switch-user subflow, which moved 25 flows off `clearState`.
- #885: Android sign-out waits for the tree to unmount before Firestore terminates.
- #887: the iOS sign-out SIGSEGV. expo-updates' `RelaunchProcedure` resolved `Updates.reloadAsync`'s promise and freed it after the JS runtime was gone (symbolized from ios-e2e 48284279273's own Dev binary). iOS now reloads through `reloadAppAsync`, so a pending OTA applies at the next cold start rather than at sign-out. Android is unchanged.
- #887's own ios-e2e proof never got a macOS runner, so it landed on the proven cause plus jest tests. Store iOS 1.10.0–1.13.0 are exposed; the fix reaches them by OTA with the release that carries it.
Evidence so far: ios 48193220058 clean (80 9m09s, 81 8m59s); ios 48284279273 green after a retry (the crash above); android 48324482427 47/47 (80 11m47s, 81 9m33s).

**Goal:** Let a Maestro flow change the signed-in user without `clearState`'s uninstall/reinstall, so a login costs seconds instead of about a minute and the per-flow timeout overrides can go.

## Context

Measured by w18 on 2026-11-20 (ios-e2e run fix-2, flow 13's first login, `maestro.log` + `commands.json`), one 78 s login:

- `clearState`: 22 s, all simctl (terminate 2.6, copy binary 4.0, uninstall 3.3, install 4.9, applesimutils 1.4, privacy reset 3.2);
- 3× `openLink` with Maestro's animation settle: 25 s, the first including app launch;
- hierarchy and screenshot settles: about 16 s (`waitForAnimationToEnd` 7.0 s against its 4 s timeout);
- cold start to the Explora tab bar: 13.6 s;
- sign-in plus first reads: 23–30 s, overlapping the steps above;
- App Check: negligible (a 17 ms 403), and skipped in emulator builds since the keepalive PR.

So about 63 of 78 s is simctl and Maestro on the shared runner. Flow 13 logs in about 6 times, which puts roughly 8 of its 16 min there. The connection stalls that used to dominate are fixed: emulator keepalive enforcement, see `docs/decisions/ios-e2e-emulator-keepalive.md`.

## Design

Sign out and back in through the existing `e2eLogin` deep-link seam, without `clearState`, wherever a flow only needs a different user. Keep `clearState` where a flow needs a truly fresh install (onboarding, permission prompts). Isolation is the risk: prove that no per-user state (Firestore cache, AsyncStorage, notification settings) leaks between users, for example with a flow that signs in as A, then B, and asserts none of A's data shows.

**Alternatives considered:** a faster runner (declined 2026-11-20, running cost); trimming Maestro settles alone (saves about 16 s, not the 22 s reinstall).

**Testing strategy:** the cross-user leak flow above, plus 3 clean ios-e2e and android-e2e runs before dropping `FLOW_TIMEOUT_OVERRIDES_MS`.

## Paths

`apps/mobile/e2e/native/**` (the shared `login.yaml` and its callers), the `e2eLogin` seam in the app, `scripts/lib/maestro-suite.mjs`, `packages/shared/test/ci/iosE2e.test.ts`.

## Approval

Pre-approved — "test and CI health — flakes, missing coverage, a broken lane". It only touches the test path, and the `e2eLogin` seam exists only in emulator builds, so no user sees a change.

## Out of scope

Changing the runner, and any change to how real users sign in.
