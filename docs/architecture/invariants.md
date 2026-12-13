# Architecture invariants

The full text of the six invariants, the request types and membership roles. Read it before touching services, collections, memberships or the web.

Moved out of the root [AGENTS.md](../../AGENTS.md) on 2026-12-13, unchanged; it is read on demand, from the map there. A section named in italics (*Approval*, *Backfills*, *Versioning & releases*, …) is in AGENTS.md or in one of the files its map lists.

## The business seam

The one seam between the two is the snapshot: the business repo's deploy writes it to `_admin/businessSnapshot` on the dev project, and [getBusinessSnapshot](../../functions/src/business/getBusinessSnapshot.ts) serves it to app admins. That callable owns only the access check — the snapshot's shape is the business repo's.

## 1. Service-layer ownership

Components, pages, and hooks **must not** import from `firebase/firestore`, `firebase/storage`, `firebase/functions`, or `firebase/auth` directly. All Firebase access goes through a service in [packages/shared/src/services/](../../packages/shared/src/services/). See [_services-map.md](../../packages/shared/src/services/_services-map.md) for the catalogue.

- Need `GeoPoint`, `Timestamp`, or the `User` type? Import from `@cultuvilla/shared/firebase` (the shared package re-exports them).
- The auth boundary, [apps/mobile/lib/auth/AuthContext.tsx](../../apps/mobile/lib/auth/AuthContext.tsx) (sign-in/out, listeners), is the one screen-side owner of Firebase. Only the bootstrap (`lib/firebaseInit.ts`, `lib/appCheck.ts`, `app.config.ts`) and native analytics and crash reporting (`lib/observability/analytics.ts`, `lib/observability/crashlytics.ts`, which have no seam twin) share its exemption. Everything else routes through services.
- **Services import Firebase from the SDK seam** ([packages/shared/src/firebase/sdk/](../../packages/shared/src/firebase/sdk/README.md)), never `firebase/*`. On device the seam resolves to `@react-native-firebase/*` — the persistent offline cache, and the native Auth session the other SDKs authenticate with; Node tests resolve it to the JS SDK against the emulators. A lint rule forbids direct imports, and `sdkParity.test.ts` fails when a name the code imports is missing from a `.native.ts` twin. Compare error codes with `firebaseErrorCode()` — the two SDKs prefix them differently.

All four workspaces are ESLint-gated by `pnpm lint` in CI: [packages/shared](../../packages/shared/eslint.config.mjs), [functions](../../functions/eslint.config.mjs), and, with invariant rules only, [apps/mobile](../../apps/mobile/eslint.config.mjs) and [apps/studio](../../apps/studio/eslint.config.mjs). In the apps a raw SDK import (type imports included) fails anywhere but the files above, and so does reaching the seam or `refs/*` instead of a service (`sdk/errors` aside); the few files that still do are an explicit allowlist in the config, pinned by [appLintRules.test.ts](../../packages/shared/test/eslint/appLintRules.test.ts). Don't widen it — add a service instead.

> **See also:** the `touch-service` and `guardrail-enforcement` skills for the procedures.

**Why:** Firebase SDK calls scattered through UI code are the #1 source of duplicate reads, missing security checks, and broken offline behaviour. One place per collection. One place to add caching or migrate when needed.

## 2. Shared types, shared models

Anything that crosses workspace boundaries — between the mobile app and functions — lives in [packages/shared](../../packages/shared). Domain types live under `src/models/`, organized by entity (event, village, person, etc.). Services consume models, never the reverse.

## 3. First-class top-level collections, scoped by `municipalityId`

Single Firebase project. Domain entities (`events`, `organizations`, `persons`, `occupations`, news, …) live at the **top level** of Firestore and carry a `municipalityId` field that scopes them to a village. The only nesting we keep is for data that is genuinely owned by a parent doc (e.g. `municipalities/{id}/members/{userId}`, `organizations/{orgId}/members/{userId}`, `events/{eventId}/registrations/{regId}`, `users/{uid}/notifications/{nid}`).

**Municipality vs. village** — these are two layers of one entity, not synonyms: `municipality` = the physical INE doc and all identity/foreign-key/storage names (`municipalityId`, `municipalities/{id}/…`); `village` = that municipality once its `community` overlay is activated, and all community-facing display names (`villageName`, `VillageMemberData`, `syncVillageDenormalization`). Read [docs/architecture/municipality-vs-village.md](../../docs/architecture/municipality-vs-village.md) before adding a field or collection that touches either word.

This is the result of the migration recorded in [docs/decisions/open-feed-architecture.md](../../docs/decisions/open-feed-architecture.md): top-level keeps cross-village/global queries trivial, leaves the door open to multi-village orgs, and removes most of the collection-group indexing burden. Indexes on `municipalityId + <sortField>` (and similar single-collection composite indexes) are declared in [firestore.indexes.json](../../firestore.indexes.json) and must be added in the same change as a new query shape.

> **See also:** the `add-firestore-collection` skill for the multi-file checklist when adding a new collection.

## Request types (solicitudes)

Four user-initiated requests exist. They surface in the **Buzón** (mobile):
*Necesita tu acción* lists what you can resolve, scoped to what you administer,
and the activity feed shows the requests you've sent while they're pending.
Requests are created from in-context screens; outcomes arrive as notifications.

| Request | Collection | Created by | Approved by |
|---|---|---|---|
| Organizer (be the pueblo's **Embajador**) | `organizerRequests/` | any user | super admin (`respondToOrganizerRequest` callable) |
| Organization (create peña/asociación/ayuntamiento) | `organizations/` (status `pending`) | village member | village admin (own village) or super admin (`approveOrganization` callable; `rejectOrganization` stays a client write). In a pueblo with no Embajador a peña/asociación is approved on creation (`onOrganizationUpdated`) |
| Join a group | `organizations/{orgId}/joinRequests/{uid}` | any user | org admin, admin of its village, or super admin (`respondToOrgJoinRequest` callable) |
| List a group in another pueblo | `organizations/{orgId}/presenceRequests/{municipalityId}` | group admin | admin of the pueblo asked, or super admin (`respondToOrgPresenceRequest` callable) |

Every Embajador request and every `/embajadores` web lead (`ambassadorLeads/`) is
posted to the founders' *Cultuvilla Overview* Telegram group by
`onOrganizerRequestCreated` / `onAmbassadorLeadCreated`: an envelope on the
project's `notify` Pub/Sub topic ([publishNotify](../../functions/src/notify/publishNotify.ts)),
which the homelab notify-gateway pulls from prod only. Topics and the prod
subscription: `pnpm notify:setup <project>`.

**A group has integrantes.** An *integrante* is a member,
`organizations/{orgId}/members/{uid}`. **The group's admin picks how someone becomes
one** (`joinPolicy`): by a join request an admin accepts (table above), the default and
the only way into an ayuntamiento, or on the spot if the admin opened the group. In a
group with a socio roster every integrante is a socio, and any group may hold private
events, open or not. User-facing copy says
*integrante*, never *miembro*; the code names stay. Read
[docs/decisions/org-join-policy.md](../../docs/decisions/org-join-policy.md).

**Membership roles & the audit log.** Villages and orgs are the same abstraction —
a membership group with members that carry a `role` and one *founder*. Authority is
ALWAYS the role flag, never the founder pointer:

- **Village:** members at `municipalities/{id}/members/{uid}` with `role: 'admin' | 'user'`.
  `community.organizerId` is the pueblo's **Embajador** — a single, nullable pointer
  (`null` during the wiki phase, where any member may edit basic info). It grants no
  authority of its own and it is **not** "the admin": a village can have many admins.
  **User-facing names differ from code names on purpose:** the pointer's holder is
  the *Embajador/Embajadora de Cultuvilla* (gendered from `community.organizerSex`),
  every other admin is *Equipo del pueblo*. Never say "administrador" or
  "organizador" for the village role in copy; keep the identifiers. The title moves
  only via `transferVillageAmbassador`. Read
  [docs/decisions/embajador-title.md](../../docs/decisions/embajador-title.md).
- **Org:** members at `organizations/{orgId}/members/{uid}` with `role: 'admin' | 'member'`;
  `requestedBy` is the founder, seeded as admin on approval.

`role` is **function-owned** — clients cannot write it. New admins are created (and
demoted) only through the audited callables **`changeVillageMemberRole` /
`changeOrgMemberRole`**, which verify authority, mutate the role, and append to the
append-only **`membershipEvents/`** log (top-level, scoped by `municipalityId`,
readable by the village/org admins) in one transaction. The same callables remove
someone else (`remove: true`, a `removed` event); leaving yourself stays a client
delete. Neither ever leaves a group or village without an admin: demoting or removing
its last admin is refused, whoever asks. Organizer approval and org approval also emit
events. Village/app admins are the backstop: an admin of a group's home village may
call `changeOrgMemberRole` on its members.

## 4. Denormalized read models for high fan-out

When a query would require N reads or live across collection boundaries, write a denormalized read model and keep it in sync via a Cloud Function trigger. See [docs/architecture/denormalized-read-models.md](../../docs/architecture/denormalized-read-models.md) for the pattern; [functions/src/village/syncVillageDenormalization.ts](../../functions/src/village/syncVillageDenormalization.ts) is the canonical example.

> **See also:** the `denormalized-read-model` skill for the step-by-step.

## 5. Strict TypeScript

`strict: true` everywhere. No `any`. No `@ts-nocheck`. If a type is genuinely unknown at the boundary, use `unknown` and narrow. `@typescript-eslint/no-explicit-any` is an error in every workspace (`packages/shared`, `functions`, `apps/mobile`, `apps/studio`), and an `eslint-disable` that silences nothing fails the apps' lint — fix at the source, never silence with `as any`.

## 6. The app is the product; the web is a read site

iOS and Android are the product. Every capability — writes, accounts, offline,
push — is built for the app only, and web never shapes an app API or the app's
data layer.

The web's one job is the **anonymous reader** — the WhatsApp link recipient and
Google search. Every public read route must resolve on web, permanently: share
previews and the printed `/descarga` QR depend on it. Actions on web are app
calls-to-action (universal link, store fallback), not flows — with one
exception, the `/embajadores` lead form (name + phone, stored server-side in
`ambassadorLeads/`); see the decision record's "The one form". Its one other
write is the `/_v` view beacon, an anonymous `readCount` increment ("The view
beacon").

The web is the **read site**: the `readSite` Cloud Function
([functions/src/web/](../../functions/src/web/)) server-renders every public page,
and Hosting serves only its static files (`web/`). `apps/mobile/` builds for
iOS and Android only — no Expo web export, no `.web.*` files, no
`Platform.OS === 'web'` branches. A new entity needs a read page there as well
as its app screen.

The one signed-in web surface is the **web studio** (`apps/studio/`, served
under `/estudio`): a separate React app where existing users write articles on a
desktop. It signs in only by pairing with the app (no web accounts), writes
through the shared services and the rules as the real user, and shares models
and services with the app — never screens. Its auth boundary is
[apps/studio/src/auth/StudioAuth.tsx](../../apps/studio/src/auth/StudioAuth.tsx), the
counterpart of the app's `AuthContext.tsx`. It is for authoring only: never a
second copy of the app.

Read [docs/decisions/web-is-a-read-site.md](../../docs/decisions/web-is-a-read-site.md)
before adding anything to the web, or proposing that web sign-up return.
