# e2e: switch user without reinstalling the app

**Priority:** medium — about half of iOS flow 13's 16 min is reinstall and settle cost, which keeps `FLOW_TIMEOUT_OVERRIDES_MS` alive and makes every multi-user flow slow on both platforms
**Landed:** dev
**Gate:** soak:ios-e2e flow 80 passing on its first attempt in 3 runs after #885, and android-e2e ×2 on develop; plus an investigation of the iOS sign-out SIGSEGV
**Next:** #877 (the switch-user subflow, 25 flows off `clearState`) and #885 (sign-out waits for the tree to unmount before Firestore terminates) are on develop. Remaining:
1. Read ios-e2e 48355769298 (3f054642, after #885) and android-e2e 48347075733: does flow 80 pass on its first attempt, and is there any `Dev-*.ips` in `maestro-artifacts-ios-shard-2`?
2. iOS run 48284279273 (a3296f68, before #885) crashed in flow 80 during `subflows/switch-user.yaml`'s sign-out: EXC_BAD_ACCESS at 0x0 on the main thread, ExpoModulesJSI `destroy for JavaScriptPromise` ← swift_release ← `LottieLogger.__deallocating_deinit` ← `_dispatch_main_queue_drain`. It is not the Android "client has already been terminated" crash. The likely cause is a native promise released after the reload in `clearLocalCacheAndRestart` (`apps/mobile/lib/auth`) tore down the JS runtime; that is inferred, not proven. If it recurs, symbolize the `.ips` and fix it, or file a plan. Real users sign out through the same reload.
3. Once 3 iOS and 3 Android runs are clean, with flows 80 and 81 under 15 min, remove their entries from `FLOW_TIMEOUT_OVERRIDES_MS` in `scripts/lib/maestro-suite.mjs`, keeping flow 13's (see `ideas/ios-cuota-live-screen-miss.md`), and update `packages/shared/test/ci/nativeE2eSelection.test.ts`.
Evidence so far: ios 48193220058 clean (80 9m09s, 81 8m59s); ios 48284279273 green after a retry (80 crashed at 6m07s, then passed in 11m12s; 81 8m52s); android 48324482427 47/47 (80 11m47s, 81 9m33s).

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
