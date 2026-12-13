# Decisions hygiene: first audit of docs/decisions

**Priority:** low

The first read-only audit of all 73 decisions, done while they got their Summary/Binds
block (2026-12-13). Each finding was checked with grep, ls or git log. Fixing a
decision that contradicts the code is pre-approved (docs that contradict the code);
a finding that changes a product rule or adds a check that blocks merges is not.
Biggest theme: many decisions still reason from the retired web export
(invariant 6: the app is the product, the web is a read site).

## Contradicts the code

- news-feed — "What this binds" lists `setTrustedNewsAuthor`, `moderateNewsPost`, `resolveNewsReport`, `newsReactions`, `newsReports`; none exist (CHANGELOG.md records the callables' removal; only `functions/src/news/deleteNewsPost.ts`).
- pueblo-location-map — rejects `react-native-maps`; it is a dependency (`apps/mobile/package.json`) used by `apps/mobile/components/feature/MapLocationPicker.tsx`.
- qr-descarga — says `/descarga` is client-side in `apps/mobile/app/descarga.tsx`; the read site answers it server-side (`functions/src/web/routes.ts`, `functions/src/web/handler.ts`).
- village-censo — names a `validateCensoUpdate` function that does not exist; validation is in `functions/src/census/updateCenso.ts`.
- admin-surfaces-mobile — village-admin tier under `app/village/[villageId]/admin/*` with a guard layout; no such tree (routes are `apps/mobile/app/[pueblo]/*`).
- auth-and-persona-onboarding — magic link via `(auth)/finish.tsx`; sign-in is OTP (`apps/mobile/app/(auth)/entrar/confirmar.tsx`, otp-email-signin), no superseded note.
- persons-registry — nested personas deleted, but `storage.rules` still matches `/users/{userId}/personas/{personaId}/photo/{imageId}`.
- mobile-app-scaffold — mobile as "a peer to web" with prop parity to web twins; `apps/web/` is gone.
- e2e-testing-substrate — still binds a `web-e2e` CI job; none in `.github/workflows/`.
- dev-beta-prod-environments — built around Next.js; `apps/web` is gone, yet `packages/shared/src/config/environments.ts` still keys on `NEXT_PUBLIC_*`.
- deeplink-service, news-mention-editor, otp-email-signin, pueblo-location-map, observability-foundation, carteles-de-fiestas, date-time-pickers, article-external-links — reason from "web-first / the web export ships", against invariant 6.
- announce-when-live-poller — internally inconsistent: "Beta is announced too, always automatically" vs "Beta's `latest` is no longer moved by anything".

## Stale facts

- Old route paths: pueblo-tab-detail-screens, villagers-screen, village-history (`village/[villageId]/…` → `apps/mobile/app/[pueblo]/…`), unified-inbox (`/inbox` → `/buzon`), terms-acceptance (`/legal/terms` → `legal/terminos.tsx`), creation-stepper and village-discovery-onboarding (`complete-profile` → `completar-perfil.tsx`; tabs are four now).
- og-share-link-previews, village-escudo-only-images — cite `functions/src/og/*`, now `functions/src/web/`.
- open-feed-architecture — links `functions/src/syncVillageDenormalization.ts` (now under `functions/src/village/`); fields are `villageName`/`villageCoverImage`, not `municipality*`.
- mobile-app-scaffold — "shipped on SDK 54"; the app is on Expo ~56.
- account-lifecycle — "Google OAuth + email magic-link only"; sign-in is OTP (email change still uses a link).
- business-repo-split — local paths `cultuvilla-app` / `cultuvilla-business`; now `app` / `business`.
- environment-parity — cites `cloud-run-gateways.md` as a decision; it is `docs/plans/ongoing/cloud-run-gateways.md`.
- entity-reactions-removed-read-count — Status names a branch; open "run the same backfill at release if desired".
- auth-and-persona-onboarding — `PasswordInput` "currently unused" still shipped (`apps/mobile/components/primitives/PasswordInput.tsx`).

## Merge candidates

- breaking-change-and-hard-wall + announce-when-live-poller + hard-wall-replaces-app-tree — all restate the wall-raising sequence.
- og-share-link-previews → web-is-a-read-site (fully superseded; keep the surviving rules there).
- qr-descarga → web-is-a-read-site for `/descarga` behaviour; keep only the QR asset rule.
- deeplink-service → spanish-village-urls (URL shape already superseded).
- delete-in-edit-flow + content-moderation-optimistic-visibility — both define "Eliminar = soft-hide in the edit stepper".
- village-discovery-onboarding → self-service-membership (its join flow is retired).
- news-feed — moderation half superseded by content-moderation-optimistic-visibility; the rest overlaps open-feed-architecture.
- e2e-testing-substrate — its patch-coverage revisit item is now patch-coverage-not-absolute-total.

## Triggers that fired

- membership-roles-and-audit — "until a transfer-organizer flow exists": it exists (`functions/src/village/transferVillageAmbassador.ts`).
- pueblo-location-map — "pin-on-map entry → reconsider a native map SDK": fired (`MapLocationPicker.tsx`).
- article-external-links — "native apps released → swap to expo-web-browser": fired, not done.
- news-mention-editor — "native apps ship and the web textarea is no longer primary": fired.
- e2e-testing-substrate — "coverage should gate → diff-cover": runs in `.github/workflows/coverage.yml`, report only.
- dev-beta-prod-environments — "store shipping needed → EAS": fired and done.
- firestore-typed-converters — "beta launch nears → audit strict reads": fired; `firestore-schema-audit.yml` exists, decision not updated.
- deeplink-service — "custom domain ready": fired on `cultuvilla.es`, not the `cultuvilla.app` the file names.

## Rules with no check

- web-is-a-read-site — no `.web.*` files, no `Platform.OS === 'web'` branches (also invariant 6): no lint; holds today.
- firestore-typed-converters — no raw `collection(getDb(), …)` / `db.collection` outside refs: no lint; cost cited, schema drift.
- non-production-never-reaches-real-people — a new channel must ask `deliveryAudience`: no check; cost, reaching real people from dev/beta.
- per-village-barrio-membership — every residence-link write through `buildResidenceLinks`: no lint; cost, a person silently missing from residents.
- observability-foundation — no personal data in `captureError` messages: no check.
- multi-village-groups — groups query filters `municipalityIds`, never `municipalityId`: no check; cost, visiting groups missing.
- event-news-ownership-and-single-date — end-of-day only via `isStartDayOver`: no check.
- terms-acceptance — read `CURRENT_TERMS_VERSION`, keep `docs/legal/*.md` and `packages/shared/src/legal/content.ts` in sync: no test.
- spanish-village-urls — screens never hand-write a path: no lint.
- delete-in-edit-flow, date-time-pickers, article-external-links (`isSafeHttpUrl`), creation-stepper, admin-surfaces-mobile (route guard per admin route), unified-inbox (`buildActivityFeed` pure), places-generalization (`burialPlace` must be a cemetery): convention only.
