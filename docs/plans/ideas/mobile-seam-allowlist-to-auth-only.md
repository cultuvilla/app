# Empty the mobile seam allowlist: owner summaries and the error bridge behind services

**Priority:** medium — the last two app files that reach Firebase without a service; one of them is the only client callable call that skips `getCallable`, which the gateway contract step depends on
**Gate:** blocked:PR #816 (open; edits `apps/mobile/lib/__tests__/useOwnerSummary.test.ts`, its `handWrittenServiceFactories.json` entry and `appLintRules.test.ts`, all of which this plan changes)

**Goal:** Move `useOwnerSummary`'s document reads and `errorBridge`'s two callables into `packages/shared` services, so `SEAM_ALLOWLIST` shrinks to `lib/auth/**`, every client callable goes through `getCallable`, and the shared package loses its React hooks.

## Context

As of `4ef17908` (2026-11-28):

- `apps/mobile/eslint.config.mjs` `SEAM_ALLOWLIST` lists `lib/observability/errorBridge.ts`, `lib/useOwnerSummary.ts` and two tests, under the comment "Moving errorBridge and useOwnerSummary behind a service is a follow-up; a new entry here is a visible diff." No plan carries that follow-up (grep of `docs/plans/`). `packages/shared/test/eslint/appLintRules.test.ts` pins the list.
- **errorBridge bypasses the callable transport.** `sendClientError` and `fetchUserIdHash` call `httpsCallable(getFirebaseFunctions(), 'logClientError' | 'getUserIdHash')` directly — the only two raw `httpsCallable` calls left in `apps/` and `packages/shared/src` outside `services/callableTransport.ts`, whose header says it is "The one way client code reaches a callable". `getUserIdHash` is not in `CALLABLES_OUTSIDE_GATEWAY` (`packages/shared/src/firebase/callableGateway.ts`), so on villa-events and cultuvilla-beta every other routed callable goes through `callableGateway` while this one still hits its standalone service. Phase 5 of `docs/plans/ongoing/cloud-run-gateways.md` drops standalone callables; done today, it would silently break `getUserIdHash` (the call is wrapped in a `catch` that returns `null`, so analytics would lose the user hash with no error).
- **useOwnerSummary builds refs in the app.** `apps/mobile/lib/useOwnerSummary.ts` calls `getDb()` and `publicProfileDoc` / `personDoc` / `organizationDoc` from `@cultuvilla/shared/firebase/refs/client`, erases the converter type (`ref as unknown as Parameters<typeof useFirestoreDoc>[0]`) and re-types the payload by hand. It backs `LiveAvatar` and `LiveOwnerChip` (7 other components and screens import them). This path already broke once: `44be424a fix(mobile): resolve other users' names through publicProfiles` — the hook subscribed to `users/{uid}` after rules closed it (`c32e0245`), a read no service would have kept after that rules change, and names vanished in prod.
- **A second live-read mechanism.** `packages/shared/src/hooks/firestoreSubscription/` (`cache.ts` 216 lines, `useFirestoreDoc.ts` 88, `useFirestoreQuery.ts` 153) sits beside the house pattern, service `watch*` + `apps/mobile/lib/hooks/useWatch.ts`. `useFirestoreQuery` has no caller; `useFirestoreDoc` has one, `useOwnerSummary`. These hooks are the only React code in `packages/shared/src` and the only reason it declares a `react` peer. The cache's real value — N avatars of one person share one listener (`docs/architecture/live-references.md`) — is the one thing to keep.
- The user avatar comes from a one-shot `getPersonByUserId` inside the hook although `personService.watchPersonByUserId` exists.

## Design

- **Observability:** move `sendClientError` and `fetchUserIdHash`'s callable halves into a new file in `packages/shared/src/services/observability/` on `getCallable` — not into `observabilityService.ts`, which `_services-map.md` describes as a platform-free port that owns no Firebase access (`logClientError` stays outside the gateway via `CALLABLES_OUTSIDE_GATEWAY`, so only `getUserIdHash` changes route); `errorBridge.ts` keeps the AsyncStorage hash cache and the fire-and-forget `catch`.
- **Owner summary:** a service `watchOwnerSummary(ownerType, ownerId, onNext, onError): Unwatch` (illustrative) in `packages/shared/src/services/` resolving `{ name, imageUri }` from `publicProfiles` / `persons` / `organizations` through the typed refs, with the name logic (`buildDisplayName`, `images[0]`) moved with it. Its doc listeners go through the existing path-keyed subscription cache, moved from `hooks/firestoreSubscription/cache.ts` to `services/` as-is with its tests, so dedupe and the sign-out `listenerManager.clearAll()` teardown are unchanged. `useOwnerSummary` becomes `useWatch('ownerSummary', key, watcher)` plus the deleted-user case.
- Delete `packages/shared/src/hooks/` and the `react` peer of `@cultuvilla/shared`; `SEAM_ALLOWLIST` becomes `['lib/auth/**']` and the pinning test follows.

**Alternatives considered:** keep `useFirestoreDoc` in shared and only wrap the ref-building in a service — the allowlist empties but two live-read mechanisms remain, and React stays in the shared package; move only errorBridge (the gateway-relevant half) — useful alone, so if #816 drags it may land first as its own PR.

**Testing strategy:** vitest for `watchOwnerSummary` per owner type against the emulator (the cases `useOwnerSummary.test.ts` holds today, incl. the `publicProfiles` read for another user), and a `getCallable` assertion for both observability calls; `useOwnerSummary.test.ts` and `LiveAvatar.test.tsx` then mock the service with `fakeService` instead of `@cultuvilla/shared/hooks`, replacing their ref-level mocks. `firestoreSubscriptionCache.test.ts` moves with the cache.

## Paths

`apps/mobile/lib/useOwnerSummary.ts`, `apps/mobile/lib/__tests__/useOwnerSummary.test.ts`, `apps/mobile/components/feature/__tests__/LiveAvatar.test.tsx`, `apps/mobile/lib/observability/errorBridge.ts`, `apps/mobile/lib/observability/__tests__/errorBridge.test.ts`, `apps/mobile/eslint.config.mjs`, `packages/shared/test/eslint/appLintRules.test.ts`, `packages/shared/src/hooks/` (deleted), `packages/shared/src/services/` (new owner-summary service and the moved cache), `packages/shared/src/services/observability/` (new callable file), `packages/shared/src/services/_services-map.md`, `packages/shared/test/services/firestoreSubscriptionCache.test.ts`, `packages/shared/package.json`, `docs/architecture/live-references.md`.

## Approval

Pre-approved — "debt and refactors that change nothing observable". Avatars and names render the same, from the same documents, with the same listener sharing; `getUserIdHash` reaching the gateway on dev and beta (prod clients are not routed yet) changes which service answers, not what any user sees.

## Out of scope

Whether `LiveOwnerChip` should also show live persona photos for users (the one-shot read may become live only if it is a like-for-like swap), the `lib/auth/**` boundary, and the gateway's own phases.
