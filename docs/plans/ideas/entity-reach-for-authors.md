# Show the people who post how many saw it

**Priority:** medium — the count already exists and nobody sees it; whoever shares a pueblo's content gets no sign that it worked
**Gate:** decision:Show each entity's view count, app and shared-link visits together, to the people who can edit it — with the read site counting link visits as its second write?

**Goal:** whoever can edit an event, news post, cartel, place, barrio, group, history entry or word sees one quiet line, "143 visitas", on its detail screen, counting both app opens and visits from a shared link. Posting stops being a shot in the dark, and the `readCount` the app has collected since July (since September for history entries and words) finally gets used.

## Context

As of `4ef17908` (2026-11-28):

- **The count is collected and never shown.** [entity-reactions-removed-read-count](../../decisions/entity-reactions-removed-read-count.md) (2026-07-11, `43f4bc38`) added a function-owned `readCount` on six entity kinds (history entries and words got it in September), "**Never displayed** — it exists purely for future analysis". It is on `EventDataModel`, `NewsPostDataModel`, `FestivalPosterDataModel`, `OrganizationDataModel`, `HistoryEntryDataModel`, `VocabularyTermDataModel` and the place and barrio models in `MunicipalityDataModel`. `functions/src/interaction/recordEntityView.ts` increments it through `applyToParent` (`syncEntityInteractionCounts.ts`, 8 kinds). All eight detail screens under `apps/mobile/app/[pueblo]/` call `recordEntityView` once per mount.
- **It only counts the app.** The read site never calls it. A WhatsApp link recipient, who is the read site's whole reason to exist ([web-is-a-read-site](../../decisions/web-is-a-read-site.md)), adds nothing to the count. Read-site reach exists only as the `read_site_visits` log metric (`functions/src/web/visit.ts`, `scripts/lib/monitoring.mjs`). On purpose, that metric carries no path or id ("A path names private-ish docs"), so it can't be broken down per entity either.
- **Server-side counting would undercount.** `readSite.ts` `cacheControlFor` serves a 200 with `public, max-age=600, s-maxage=3600`, so the Hosting edge (and the browser, for ten minutes) answers repeat visits without running the function.
- **The read site takes one write, and the next needs its own yes.** [web-is-a-read-site](../../decisions/web-is-a-read-site.md) § *The one form* lets `readSite` store `ambassadorLeads/` and says "the next web write needs its own yes". The beacon below is such a write: an anonymous, admin-SDK counter increment, with no form, account or client SDK, so it keeps the read site a read site for the visitor, but it is the second exception and the decision record gains a section for it.
- **Posting is the problem worth solving.** [village-first-steps](village-first-steps.md) counted prod on 2026-09-29: 20 of 21 active villages stalled at their starter with 0 events and 0 news, and Matabuena worked "because a real person brought the people and the peñas". Nothing in the app tells that person whether a post was seen.

## Design

1. **Show it (app only, no new data).** The detail scaffold gets a muted meta line, `t('entity.views', { count })` (an ICU plural, "1 visita" / "N visitas"), shown only when `useEntityCapabilities().can('edit', kind, doc)` is true, or for a group when the viewer is an org admin. Other viewers see nothing. The number is views, not people (one per detail mount), and the copy says "visitas", never "personas".
2. **Count shared-link visits.** Each read-site entity page carries one uncached beacon, `<img src="/_v/<kind>/<id>" alt="" width="1" height="1">`, answered by `readSite` with `Cache-Control: no-store` and a 204. The beacon calls `applyToParent(kind, id, municipalityId, 'readCount', increment(1))` unless `classifyDevice` (`visit.ts`) says `bot`. The seven `ENTITY_SEGMENT` kinds render through the `entity` route; a word renders through the `word` route and needs the same beacon with `vocabularyTerm`. Link-preview fetchers don't load subresources, and the UA filter covers the rest. A cached page still loads the beacon, so the edge cache stops undercounting. `/_v` joins `RESERVED_ROOT_SEGMENTS`. It is a route on the existing `readSite` function, not a new function. **Running cost it adds:** no new resource, but every read-site entity view now runs `readSite` once (an edge-cached page no longer saves the invocation) and makes one Firestore write; at today's read-site traffic that is marginal, and `maxInstances: 20` caps it.
3. **Spam bound.** Once the number is shown, inflating it matters a little: today `recordEntityView` is a no-auth callable. Only editors see the number, so inflation fools nobody but the author. App Check enforcement (`ongoing/app-check-rollout`) bounds the callable. The beacon gets one increment per IP and entity per hour, held in the function instance's memory, best-effort.

Phase 1 is useful alone and can ship first.

**Alternatives considered:** a separate `webReadCount` field split from app opens ("12 en la app · 131 desde enlaces") tells the author which channel worked, but it is a stored-shape change with a backfill for a distinction we can add later. Counting unique people (a per-viewer doc) is a write and a doc per view, the running cost this avoids. A per-village dashboard for the Embajador is a bigger surface: the per-entity line answers the question in the place it is asked.

**Testing strategy:** a jest test that the line renders for an editor and not for a member or a guest. A `readSite` emulator test that the beacon increments for a phone UA, skips a bot UA and a hidden doc (the `publicRead` policy), and answers `no-store`. A route test for `/_v`. A QA entry: open an event as its author, then open its link in a private browser tab, and watch the count rise.

## Paths

- `apps/mobile/components/feature/EntityDetailScaffold.tsx`, and the eight detail screens under `apps/mobile/app/[pueblo]/` (pass the count)
- `packages/i18n/messages/es.json` (`entity.views`)
- `functions/src/web/readSite.ts`, `functions/src/web/routes.ts`, `functions/src/web/pages.ts`, `functions/src/web/visit.ts`
- `functions/src/interaction/syncEntityInteractionCounts.ts` (reuse `applyToParent`)
- `packages/shared/src/utils/urls.ts` (`RESERVED_ROOT_SEGMENTS`)
- `docs/decisions/entity-reactions-removed-read-count.md` (the "never displayed" line changes)
- `docs/decisions/web-is-a-read-site.md` (a section for the view beacon, the read site's second write)
- `docs/qa/pending/entity-reach-for-authors.md` (new)

## Approval

**Needs your yes.** It changes what a user is shown: authors start seeing a number. The question is the `Gate` one. Recommended answer: yes, one combined number, shown only to editors. It reuses a count that has been accumulating since July, lets the read site's second write be an anonymous counter, and gives the person doing the sharing a reason to share again, without showing a popularity number to the whole pueblo.

## Out of scope

- Showing counts to every viewer, or ranking content by them.
- Unique-visitor counting, or any per-viewer record.
- Per-village or per-Embajador analytics screens (`ongoing/product-analytics-behavioral-dashboard` owns internal analytics).
- Any change to what the `read_site_visits` metric logs.
