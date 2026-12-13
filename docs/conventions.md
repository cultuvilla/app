# Code conventions

Forms, entities, data fetching, styling, i18n, Cloud Functions, naming, commits and comments.

Moved out of the root [AGENTS.md](../AGENTS.md) on 2026-12-13; it is read on demand, from the map there. A section named in italics (*Approval*, *Backfills*, *Versioning & releases*, …) is in AGENTS.md or in one of the files its map lists.

## Forms

Currently controlled inputs with `useState`. No form library yet. New forms should match the existing style until/unless we adopt `react-hook-form + zod` — still an open call.

## Entities

An **entity** is a village-scoped domain object that appears in a horizontal
`Section` scroll (as a `BigCard` / `EntityCard`) and opens a hero-image detail
screen. The family: **event, festival-poster (cartel), place, barrio,
organization, news**, plus **history entry**, which opens the same hero-detail
screen but is listed on the village's timeline rather than in a `Section`
scroll. `person` and `village` are **not** entities — they open into forms
(`ScreenHeader`), not hero-detail screens.

Every entity detail screen is a thin consumer of one scaffold,
[apps/mobile/components/feature/EntityDetailScaffold.tsx](../apps/mobile/components/feature/EntityDetailScaffold.tsx):
a solid static top bar (`EntityDetailHeader` — back + action icons) above a
full-bleed flyer (`DetailHeroImage`), then title + body. Don't hand-roll a
detail screen; add a scaffold consumer. The term is also carried by
`EntityCard` and `useEntityCapabilities`; the per-kind fallback icon lives in
[apps/mobile/lib/entities/registry.ts](../apps/mobile/lib/entities/registry.ts).

## State and data fetching

React Context for cross-tree state (auth, village). No global store, no query cache: the cache is Firestore's own persistent one on the native SDK. A screen reads through a service's `watch*` function and `useWatch` (`apps/mobile/lib/hooks/useWatch.ts`), so it paints from the device and stays live; a `get*` read plus a `useFocusEffect` reload is the legacy shape, kept only for per-user data not yet moved. Don't roll your own cache — see [docs/plans/ongoing/offline-first-village.md](../docs/plans/ongoing/offline-first-village.md).

## Styling

Tailwind v3 via NativeWind v4, with a JS-based `tailwind.config.ts` ([apps/mobile/tailwind.config.ts](../apps/mobile/tailwind.config.ts)).
**Design tokens live in `@cultuvilla/shared/design-system`** and feed
Tailwind's `backgroundColor` / `textColor` / `borderColor` / `boxShadow` /
`borderRadius` / `spacing` / `fontSize` / `zIndex` extensions. New code
must use semantic Tailwind classes (`bg-surface`, `text-primary`,
`rounded-md`, `shadow-sm`, `text-body`, etc.) — not raw Tailwind palette
names (`bg-white`, `text-gray-900`). Existing screens still use raw
classes; migration is opportunistic, not mandatory.

When a screen needs a raw numeric value (computed style, RN inline style),
import directly from the design-system: `spacing[4]`, `iconSizes.md`,
`elevation.sm.rn`. See [packages/shared/src/design-system/README.md](../packages/shared/src/design-system/README.md)
for the full token vocabulary.

**Primitives** live under
[apps/mobile/components/primitives/](../apps/mobile/components/primitives/) —
`Screen`, `HStack`, `VStack`, `Text`, `Pressable`, `Button`, `Card`,
`Input`, and more. New screens compose primitives; an inline RN `<View>` +
NativeWind class is fine where a primitive doesn't fit, but reach for the
primitive first.

Icons: `@expo/vector-icons` (`Ionicons`). Pass
`iconSizes.sm | md | lg` for size — no ad-hoc `size={18}`.

## i18n

Messages live in [@cultuvilla/i18n](../packages/i18n/) and are consumed by the
mobile app via the thin `useT()` adapter in
[apps/mobile/lib/i18n.tsx](../apps/mobile/lib/i18n.tsx). User-facing strings go
through `useT()`; hardcoded Spanish is allowed only in dev-only admin
surfaces where i18n is not a current priority. New strings go in
`packages/i18n/messages/es.json` (nested JSON); dotted-path lookup works (the
adapter walks the object on `.` splits). Procedure: the `i18n-add-string` skill.

Locale formatting (`formatDate`, `formatPrice`, `formatRelativeTime`)
lives in `@cultuvilla/shared/utils/format.ts`, preset to `es-ES`. Never
call `Intl.DateTimeFormat` or `Intl.NumberFormat` directly in screens —
the formatter is the single point of locale truth.

## Defining a function

Every Cloud Function is defined through [functions/src/shared/define/](../functions/src/shared/define/):
`defineCallable`, `defineDocumentTrigger`, `defineSchedule`, `defineHttpFunction`,
`defineObjectFinalized`. A raw `onCall` / `onDocument*` / `onSchedule` / `onRequest` /
`onObject*` fails lint. The first argument is the function's export name in
`functions/src/index.ts`, which the seam records: a gateway routes clients by it, and
[definedFunctions.test.ts](../functions/src/__tests__/define/definedFunctions.test.ts) holds
the two equal. The seam also owns the default region.

A trigger's subject can be deleted before its own write lands, so a trigger's
`update()` on a document it does not own goes through `updateIfStillExists`
([functions/src/shared/notFound.ts](../functions/src/shared/notFound.ts)), or reads
it first inside a transaction. A test scans every trigger for it; read
[docs/decisions/triggers-tolerate-a-deleted-subject.md](../docs/decisions/triggers-tolerate-a-deleted-subject.md).

## Storage triggers

A Cloud Storage trigger (`onObjectFinalized`, …) has two prerequisites that a
Firestore trigger does not, and getting either wrong fails the **entire**
`firebase deploy` — so one bad Storage trigger blocks every other function from
shipping.

1. **Pin the region to the bucket's.** Functions default to `us-central1`; the
   default bucket in all three envs is **`us-east1`**. A mismatch fails with
   "A function in region us-central1 cannot listen to a bucket in region
   us-east1". `generateImageVariants` declares `region: STORAGE_BUCKET_REGION`
   and a test asserts the resolved `__endpoint.region`.
2. **The GCS service agent needs `roles/pubsub.publisher`** on the project
   (Storage → Eventarc). The deploy service account deliberately lacks the
   permission to grant this itself, so the deploy stops with "We failed to
   modify the IAM policy for the project" and prints the exact command.

The grant is **already applied to dev, beta and prod** — it is one-time per
project, not per trigger, so a new Storage trigger needs only rule 1. Should a
fourth environment ever appear, the agent is created lazily and does not exist
until asked for, which makes the binding fail with "Service account … does not
exist" on a fresh project. Provision it first:

```bash
gcloud storage service-agent --project=<project>   # creates + prints the agent
gcloud projects add-iam-policy-binding <project> \
  --member=serviceAccount:service-<projectNumber>@gs-project-accounts.iam.gserviceaccount.com \
  --role=roles/pubsub.publisher
```

Also: `sharp` is **external** in [functions/esbuild.config.mjs](../functions/esbuild.config.mjs).
It is a native module, and bundling it emits a `createRequire(import.meta.url)`
call into CJS output that throws at load — which the emulator reports only as
"codebase could not be analyzed successfully", with every unrelated trigger
silently absent. Any other native dependency needs the same treatment.
`satori` is external too ([functions/esbuild.shared.mjs](../functions/esbuild.shared.mjs)):
its text shaper, harfbuzzjs, reads `hb.wasm` from its own folder the moment it
is required, so bundled it looks in `dist/` and the whole codebase fails to
load. Any dependency that reads a file next to itself at load is the same case;
it must sit in `dependencies`, not `devDependencies`, so the runtime installs it.

## Cloud Functions logging

Cloud Functions write to Cloud Logging. **Never use `console.*`** — `console.log("foo " + bar)` produces an unstructured `textPayload` that filters and dashboards can't query. Use the v2 logger instead, with a structured second arg:

```ts
import { logger } from 'firebase-functions/v2';

logger.info('Migrated persons', {
  handler: 'onOccupationProposalApproved',
  proposalId,
  pendingOccupation: name,
  migratedCount: snap.size,
});
```

> **See also:** the `cloud-function-logging` skill for the rationale and severity guidance.

The second arg becomes searchable `jsonPayload` fields in Cloud Logging. Always include a `handler` field so you can filter by Cloud Function name. Use `logger.warn` for recoverable anomalies and `logger.error` only when the function bails out unsuccessfully.

This rule is enforced by [functions/src/__tests__/helpers/no-console.test.ts](../functions/src/__tests__/helpers/no-console.test.ts) — any `console.*` call under `functions/src/` (outside `__tests__/`) fails the build.

## File naming

- React components: `PascalCase.tsx`
- Hooks: `useCamelCase.ts`
- Services and models: `camelCaseService.ts`, `entityName.ts`
- Test files: colocated as `*.test.ts`

## Commit messages

Conventional commits, enforced by commitlint:

```
feat(scope): short imperative summary
fix(scope): ...
refactor(scope): ...
docs(scope): ...
chore(scope): ...
ci(scope): ...
```

Header ≤ 100 chars. Which changes may go straight to `develop` is decided by the work modes (Direct, Visual) in [development-workflow.md](development-workflow.md); `beta` and `main` advance only via promotion PRs.

## Delete > deprecate

If something is unused, delete it. Don't leave dead code, "removed: …" comments, or shim re-exports. Git keeps history; the codebase should reflect the present.

## Comments

Don't explain *what* the code does — name things well instead. Only comment to explain *why* something non-obvious is the way it is: a security constraint, a Firestore quirk, a workaround for a specific bug.
