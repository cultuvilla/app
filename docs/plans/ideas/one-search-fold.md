# One accent-and-case fold for every in-app search

**Priority:** low — eight private copies of the same fold, and the three searches without one miss accented Spanish names
**Gate:** decision:Should Explora's search, the filter sheets' search and the @-mention suggestions ignore accents, as every other search box in the app (and the studio's @-mentions) already does?

**Goal:** One `foldForSearch` in `@cultuvilla/shared/utils`, used by every in-memory search and match in the app and the studio, so typing «alcala» finds «Alcalá» everywhere instead of in some boxes only.

## Context

As of `4ef17908` (origin/develop, 2026-11-28):

- The fold `normalize('NFD')` + strip combining marks + `toLowerCase()` (some with `.trim()`) is written privately eight times for in-memory search or matching:
  - `apps/mobile/components/feature/PhoneField.tsx` `normalize` ("peru" matches "Perú");
  - `apps/mobile/components/feature/pickerOptions.ts` `normalizeSearchText` (also collapses whitespace);
  - `apps/mobile/components/feature/groups/agreementTimeline.ts` `folded`;
  - `apps/mobile/components/feature/groups/cosateca/escaparate.ts` `fold`;
  - `apps/mobile/lib/orgs/cuotaCollection.ts` `foldSearch` (exported);
  - `apps/mobile/lib/orgs/socioRoster.ts` `fold`;
  - `packages/shared/src/models/organization/recordsLogic.ts` `normalized` (the «asamblea» task match);
  - `apps/studio/src/editor/mentionFilter.ts` `fold` (strips `\p{M}` rather than U+0300–U+036F; identical for Spanish) — the studio's @-mention filter, so the same mention search already folds on desktop and not in the app.
- Three searches do **not** fold, only `toLowerCase().includes(q)`:
  - Explora, `apps/mobile/app/(tabs)/index.tsx` `visibleEvents` / `visibleNews` (titles, descriptions, bodies);
  - `apps/mobile/components/feature/FilterSheet.tsx` `rows` — the village picker on Explora and the task filters (`GroupTaskBoard`, `TaskFilterSheet`): «avila» does not find «Ávila»;
  - `apps/mobile/components/feature/MentionTextInput.tsx` `suggestions` — @-mentions of villages, barrios and places (`mentionCandidateService`).
  So the same person typing the same word gets a match in the country picker, the socio roster, the cosateca and the studio's mentions, and none in Explora, the village filter or the app's mentions.
- No shared fold exists: `packages/shared/src/utils/` has none (`slugify` in `urls.ts` folds but also replaces non-alphanumerics with dashes, a key builder, not a search fold).
- Stored keys built the same way are **not** in this unit and must keep their exact output: `municipalitySearchKey` (`nameLower`), `settlementSeedId`, `fiestaBlockId`, `slugifyOccupation`, `slugifyFieldKey`, `slugify` (`utils/urls.ts`), `municipalityPeople.sortName` (`functions/src/village/syncMunicipalityPeople.ts`), the Wrapped image key (`functions/src/wrapped/render/images.ts`) and the export file-name sanitisers.

## Design

- `packages/shared/src/utils/searchText.ts` (new; illustrative): `foldForSearch(s: string): string` = NFD, strip combining marks, lowercase, trim, collapse whitespace; and `matchesSearch(haystack: string, query: string): boolean` = `foldForSearch(haystack).includes(foldForSearch(query))`, with an empty query matching everything.
- The eight copies import it and are deleted; `cuotaCollection.foldSearch` and `pickerOptions.normalizeSearchText` go, their callers move. Where a copy did not trim or collapse whitespace, it only ever compared against a trimmed (or word-split) query, so the surviving behaviour is the tested one (each copy's existing test stays as its contract); the one difference is that a haystack with a double space now matches a single-spaced query, which only widens a match. The studio keeps its starts-with-first ranking; only its `fold` is replaced.
- The three non-folding searches switch to `matchesSearch` — the part that needs the yes.

**Alternatives considered:** fixing only the three searches with a ninth copy (grows the drift); a shared fold that also replaces the slug and stored-key builders (risks changing stored ids for no user gain).

**Testing strategy:** a vitest for `foldForSearch` / `matchesSearch` in `packages/shared/test/utils/` (accents, ñ kept as n, case, spaces, empty query); one case per newly folding search (Explora «musica» finds «Música», FilterSheet «avila» finds «Ávila», a mention «leon» suggests «León»). The per-copy fold tests inside the existing module tests shrink to their own behaviour.

## Paths

- `packages/shared/src/utils/searchText.ts` (new), `packages/shared/src/utils/index.ts`, `packages/shared/test/utils/searchText.test.ts` (new)
- `apps/mobile/components/feature/PhoneField.tsx`, `pickerOptions.ts`, `FilterSheet.tsx`, `MentionTextInput.tsx`
- `apps/mobile/components/feature/groups/agreementTimeline.ts`, `groups/cosateca/escaparate.ts`
- `apps/mobile/lib/orgs/cuotaCollection.ts`, `apps/mobile/lib/orgs/socioRoster.ts` and their callers
- `packages/shared/src/models/organization/recordsLogic.ts`
- `apps/studio/src/editor/mentionFilter.ts`
- `apps/mobile/app/(tabs)/index.tsx` (or `lib/feed/feedFilters.ts` if `explora-date-filter-ongoing-events` lands first)
- the matching `__tests__` files; `changelog.d/search-ignores-accents.md` (new); `docs/qa/pending/search-ignores-accents.md` (new)

## Approval

**Needs your yes** — the `Gate` question; recommended answer: yes, because Spanish place and event names are full of accents, and the app already ignores them in seven other boxes (and the studio in its mentions), so this makes search behave one way. The consolidation alone is pre-approved ("consolidating duplicates into one source of truth") but is little use without the three searches, so the whole plan waits for the yes.

## Out of scope

- Stored search keys, ids and slugs (`nameLower`, settlement and fiesta ids, occupation slugs, censo field keys).
- Server-side or Firestore search; ranking; typo tolerance.
