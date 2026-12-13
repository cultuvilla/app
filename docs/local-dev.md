# Local development

Seed data, mirroring a village, previewing a Wrapped, the mobile app, and what an agent may run locally.

Moved out of the root [AGENTS.md](../AGENTS.md) on 2026-12-13, unchanged; it is read on demand, from the map there. A section named in italics (*Approval*, *Backfills*, *Versioning & releases*, …) is in AGENTS.md or in one of the files its map lists.

## Shared machine, hooks

**Other sessions run emulators on this machine.** Before any `adb` command run `adb -s <serial> emu avd name` and pin `ANDROID_SERIAL` to your own AVD, and check who owns a Metro port before using it. `scripts/avd-dev.sh boot Cultuvilla_Big` returns without booting when another session's emulator is already up, so boot yours on an explicit port (`emulator -avd Cultuvilla_Big -port 5610 -no-window`). On 2026-11-01 a session skipped this, installed the app on another repo's emulator and removed its `tcp:8081` reverse, which broke its dev client. The local arm64-only `app-debug.apk` crashes on an x86_64 AVD; build with `-PreactNativeArchitectures=x86_64`.

Pre-commit (Husky + lint-staged) currently only formats `*.{json,md,yml,yaml}`; commit-msg runs commitlint. The lint/typecheck/test gate runs via `pnpm check` and in CI, not on commit.

## Dev seed data

`pnpm seed:dev` populates the dev Firestore (`villa-events`) with a named dataset from [scripts/data/seed-fixtures/](../scripts/data/seed-fixtures/). Each dataset folder is `<name>/fixtures.mjs`, an optional `images.manifest.mjs`, and an `images/` folder whose files get uploaded to Cloud Storage and wired into the seeded docs. The seeders live under [scripts/seed/](../scripts/seed/) — one per domain, sharing [scripts/seed/lib/](../scripts/seed/lib/); [scripts/seed/all.mjs](../scripts/seed/all.mjs) is the orchestrator.

```bash
DATASET=demo_1 pnpm seed:dev          # seed everything (users → villages → orgs → places → events → news)
DATASET=demo_1 pnpm seed:dev:wipe     # remove just that dataset (reverse order)
```

`DATASET` defaults to `demo_1` (the showcase dataset). Requires `GOOGLE_APPLICATION_CREDENTIALS` (same key as the escudos uploader). See `firebase-admin-dev` skill.

Each domain also runs à la carte (resolves its dependencies by email / deterministic ID), e.g. `pnpm seed:dev:news` or `pnpm seed:dev:events:wipe`. Available: `users`, `villages`, `orgs`, `places`, `events`, `news`.

Images are **generated or pre-downloaded once, never fetched at seed time**; either way the results are committed.

- **`demo_1` is drawn, not photographed** — `pnpm seed:images:generate` ([generate-demo-images.mjs](../scripts/seed/generate-demo-images.mjs)) renders every asset as a flat brand-coloured card carrying a glyph for what it depicts. It replaced Lorem Picsum because random photos were *actively misleading*, not merely generic: "Casa Consistorial" was a person in a beanie and "Ayuntamiento de Aranjuez" was a camera — and those images are what the Play Store screenshots are built from. We cannot license real photos of Aranjuez, so the honest alternative is imagery that is obviously illustrative. Output is deterministic (palette from a hash of the filename), so re-running makes no diff.
- **Other datasets still download** — `DATASET=real_villages_1 pnpm seed:images` reads that dataset's `images.manifest.mjs` ([prepare-images.mjs](../scripts/seed/prepare-images.mjs)) and resizes with sharp.

Image-capable entities: user/persona photo, village escudo, barrio, place, organization, event `imageURL`, news `images[]`.

To activate real villages via the **actual organizer-request → admin-approval flow** (rather than direct seeding), use the sibling script:

```bash
DATASET=real_villages_1 pnpm seed:villages          # default DATASET
DATASET=real_villages_1 pnpm seed:villages:wipe
```

It assumes `pnpm seed:dev` has been run (so the requester + approver users exist) and `pnpm seed:municipalities` has been run (so the target municipality with the matching `codigoINE` exists). Doc writes replay what the `requestOrganizeVillage` / `respondToOrganizerRequest` Cloud Functions do — `organizerRequests` records the audit trail.

## Mirroring a real village into the emulator

`pnpm mirror:village --municipality=<id|name>` copies one village's data from a
real environment into the **local emulator**, so a feature can be developed
against real shapes, counts and distributions instead of invented fixtures.
Reads are read-only and default to prod; writes only ever reach an emulator.

```bash
export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
pnpm mirror:village --municipality=Matabuena --dry-run   # counts, writes nothing
pnpm mirror:village --municipality=Matabuena             # ~1.4k docs
pnpm mirror:village --municipality=Matabuena --anonymize # scrub names/photos/emails
```

**Two guards make it safe to point at prod**, and both must hold: `FIRESTORE_EMULATOR_HOST`
must be set, and the target project id must not be one of the three real ones. A
mirror writes over a thousand documents, so a misconfigured target would not be a
small mistake. They are unit-tested — don't weaken them.

Not a registered backfill: it never mutates a real environment, so there is
nothing for the deploy gate to verify.

**`persons` is reached through the `municipalityPeople` projection**, not a
`municipalityId` filter. A person is linked to a village by `municipalityLinks`,
an array of `{municipalityId, barrioId}` **objects** — Firestore matches an array
element whole, so a field filter returns zero rows silently rather than failing.
Any future collection scoped that way needs the same treatment.

## Previewing a village Wrapped

`pnpm wrapped:preview` renders a village's post-fiestas Wrapped cards to local
image files from real data, read-only — the design loop for the Wrapped, with no
deploy and no emulator.

```bash
pnpm wrapped:preview --municipality=digSmD1NFyaOJCPQ99cC \
  --blocks="Santiago@2026-07-24..2026-07-26|Carmen@2026-08-14..2026-08-28" \
  [--range=2026-07-15..2026-08-31] [--project=cultuvilla-prod] [--out=DIR]
```

It bundles its entry with **the deploy's own esbuild options** (`functions/esbuild.shared.mjs`),
so a preview that renders proves the deployed bundle renders: fonts inlined,
`sharp` and `satori` external (satori's text shaper reads its `hb.wasm` from its own folder at load, so bundled it takes every function down). Keep those options shared —
a preview built differently would prove nothing. Reads use the same ADC as the
mirror (`~/.config/cultuvilla/adc.json`).

## Mobile app

Mobile code lives in [`apps/mobile/`](../apps/mobile/). It is an Expo SDK 56 / Expo Router 56 / NativeWind v4 React Native app that consumes `@cultuvilla/shared` and `@cultuvilla/i18n` from the monorepo.

**Boot**

```bash
# JS-only reload (most changes)
pnpm --filter cultuvilla-mobile exec expo start

# If you have a dev-client installed on device/emulator:
pnpm --filter cultuvilla-mobile exec expo start --dev-client

# Remote device (tunnels Metro through Expo's servers):
pnpm --filter cultuvilla-mobile exec expo start --tunnel
```

**Tests / typecheck**

```bash
pnpm app:test                                  # jest suite for apps/mobile
pnpm app:typecheck                             # tsc --noEmit for apps/mobile
```

**Key conventions**

- **Primitives**: `Screen`, `HStack`, `VStack`, `Text`, `Pressable`, `Button`, `Card`, `Input`, and more live under `apps/mobile/components/primitives/`. Compose them rather than dropping to raw `<View>` + NativeWind where a primitive fits.
- **Image uploads**: use `pickImageAsBlob` (returns a `Blob`) and pass it to `imageService`. Never import from `firebase/storage` directly in mobile screens — route through the service.
- **i18n**: add new strings to `packages/i18n/messages/es.json` (nested JSON), consumed via the thin `useT()` adapter in `apps/mobile/lib/i18n.tsx`. Dotted-path lookup works (the adapter walks the object on `.` splits).
- **EAS Build profiles**: `development` / `preview-dev` / `beta` / `production` (defined in `apps/mobile/eas.json`) map to the `villa-events` / `cultuvilla-beta` / `cultuvilla-prod` Firebase environments via `APP_ENV`. Keep them in sync when Firebase config changes. `production` reads its Firebase values from the **EAS `production` environment** (`eas env:list --environment production`), not from `.env` or GitHub — `app.config.ts` is evaluated on the EAS build server.
- **EAS Submit profiles**: `internal` / `closed` / `production` map to the Play tracks `internal` / `alpha` / `production` of **Cultuvilla** (`com.cultuvilla.app`, Firebase `cultuvilla-prod`), used by `mobile-release` and — `production` only — by `production-release` on a version-bumping merge to `main`. `beta` maps to the **internal** track of **Cultuvilla Beta** (`com.cultuvilla.app.beta`, Firebase `cultuvilla-beta`), used by `beta-build-and-submit` on every merge to `beta`. Nothing else reaches a store: `.dev` stays sideload-only, because a new store identity needs its own FCM config, Android OAuth client and App Links host. `cultuvilla-beta` is both the backend staging env (promotion deploys + the conformance/backfill gates) and the beta app's backend. Read [docs/decisions/beta-is-its-own-play-app.md](../docs/decisions/beta-is-its-own-play-app.md); locked by [packages/shared/test/ci/storeRelease.test.ts](../packages/shared/test/ci/storeRelease.test.ts).
- **App Check**: the `initMobileAppCheck` seam is wired in the app bootstrap but is a no-op. Do not remove it — it will be activated when the product opts in. Leave it untouched unless explicitly asked.
- **Native rebuilds**: after installing a package that ships an Expo config plugin, or after changing the `plugins` array in `apps/mobile/app.config.ts`, run a clean prebuild. See the `expo-native-rebuild` skill.

## Never start long-lived dev servers

You (Claude) **may** run the emulator-backed test suites yourself — they boot
*ephemeral* Firebase emulators via `scripts/run-tests-with-emulators.mjs` and tear
them down when the run ends, so they don't collide with anything. In worktree mode,
prefer targeted tests/typechecks locally and let the PR's CI run the full gate. In
direct-to-`develop` mode, run the full gate locally before committing:

- `pnpm check` (the full gate), `pnpm test`, `pnpm test:emulators`,
  `pnpm test:integration`, `pnpm test:rules`, `pnpm test:functions`

`pnpm test:e2e:android` (Maestro on an AVD) is the same shape but needs a booted
Android emulator, which this environment usually lacks — CI's `android-e2e`
workflow is the authoritative run. `pnpm test:e2e:ios` runs the same flows on
an iOS Simulator and needs macOS, so here only CI's `ios-e2e` workflow can run
it — built once and split across five shards by tens-group, so a flow may depend
only on the seed and on earlier flows of its own group. See
[apps/mobile/e2e/native/README.md](../apps/mobile/e2e/native/README.md); under WSL2
it also needs `EMULATOR_BIND_HOST=0.0.0.0`.

**Metro is yours to run** (decided 2026-10-31, user) when the task needs the app on a
device — to verify a change, read its logs, reproduce a bug. `pnpm app:start` binds
`:8081`, or the next free port of 8091, 8101 … 8171 ([scripts/metro-port.sh](../scripts/metro-port.sh);
`METRO_PORT` overrides it; other apps on the machine own 8082, 8083 and their series). Every
script that starts Metro goes through that script, never a bare `expo start`. If the user's
Metro is already up (`ss -ltn`), use theirs; `scripts/avd-dev.sh reverse|open` find the
port of the Metro running from their own checkout (`METRO_PORT` overrides). Run it in the
background (`scripts/avd-dev.sh metro`, or `pnpm app:start`), and stop it when you
are done: it is an indefinite server, so a Metro you leave running holds the port
the user's next session needs.

**The main checkout follows develop by itself.** [scripts/dev-sync.sh](../scripts/dev-sync.sh)
runs every minute (a systemd user timer from homelab's workstation setup): it
fast-forwards the checkout to `origin/develop`, installs dependencies when a lockfile
moved, and sends a desktop notification when the native fingerprint changed, since only
a dev-client rebuild brings native code to the phone. So the user's Metro always serves
what merged; never stash, reset or switch that checkout to "help" it. It does nothing
while the checkout is off develop, mid-merge, ahead of origin, or editing a file the
update touches. Why: on 2026-11-20 the checkout sat 23 merges behind and the user tested
a screen that had already been replaced.

Still off-limits — these run indefinitely or bypass CI:

- `firebase emulators:start` directly (standalone long-lived emulator session)
- Any deploy script (`pnpm deploy:*`) — use the `firestore-deploy` skill instead

If you need output from a long-lived server you can't start (a standalone emulator
session), ask the user to run it and paste the relevant lines.
