# Explora's date filter keeps events already under way, on the Madrid day

**Priority:** medium — a live wrong result on the app's first tab: «Hoy» hides a fiesta that is running today, and the filter's day follows the phone's clock against the app's own Madrid-day rule
**Landed:** dev
**Gate:** release:1.14.0
**Next:** retire once a release carrying #836 is live on both stores (QA ledger: docs/qa/pending/explora-date-filter-ongoing.md)

**Goal:** Move Explora's event and news filtering out of `app/(tabs)/index.tsx` into the tested `lib/feed/feedFilters.ts`, and make the date presets select every event whose days overlap the window, counted in Europe/Madrid days, so the filter never hides an event the unfiltered feed lists as still running.

## Context

As of `4ef17908` (origin/develop, 2026-11-28):

- `apps/mobile/app/(tabs)/index.tsx` `inDatePreset(d, preset)` builds the window from `new Date()` + `getFullYear/getMonth/getDate` — the **device's** local midnight — and `visibleEvents` applies it as `inDatePreset(e.startDate, dateFilter)`: only the **start** is tested.
- The feed itself lists every event with `endBoundary >= startOfMadridDay(now)` (`feedService.ts`, after `6e0f2398` fix(events): cut the feed and the completion sweep at Madrid midnight). So a multi-day event that began before today (`endDate` came back for exactly this, see `docs/decisions/event-news-ownership-and-single-date.md`) is listed in the unfiltered feed (its card carries `relativeDayLabel(startDate)`, no ongoing marker) and **disappears under every preset** — «Hoy», «Esta semana» and «Este mes» alike, since its `startDate` is before the window's start. Fiestas that run Thursday to Sunday are the main case: on Saturday, «Hoy» shows nothing for them.
- The same decision record binds the day rule: "Date/"ongoing" logic must go through `isStartDayOver` — do not compute end-of-day inline in device-local or UTC time." `inDatePreset` is the one Explora path that still does; `docs/plans/ongoing/event-madrid-day-cutoff.md` fixed the feed query and the listener key but did not list it.
- The filtering (`visibleEvents`, `visibleNews`: village, date, search, proximity sort, then `firstOfEachSeries`) is inline in a 659-line screen, tested only through the screen test `app/(tabs)/__tests__/index.test.tsx`, which mocks the feed services and has no date-filter case. `lib/feed/feedFilters.ts` already holds `hasActiveFeedFilter` with its own unit test (`d26d0496` fix(mobile): say nothing matches when Explora's filters hide every result), so the module exists and is the natural home.
- The screen changed in 16 commits in 90 days (2 of them merge commits), 4 of them fixes (`6e0f2398`, `d26d0496`, `ec919b81`, `cd6c30d8`).

## Design

- In `lib/feed/feedFilters.ts` (illustrative signatures):
  - `inDateWindow(event: Pick<EventData, 'startDate' | 'endDate'>, preset: DatePreset, now: Date): boolean` — true when the event's Madrid days `[madridDayKey(startDate), madridDayKey(eventEndBoundary(event))]` overlap the window `[today, today + 1 | 7 | 30 days)`, all as Madrid day keys from `madridDayKey`, so no device-local arithmetic is left.
  - `filterFeedEvents(events, filters, { now, referenceCoords })` and `filterFeedNews(news, filters)` — the current `visibleEvents` / `visibleNews` bodies, unchanged apart from the date predicate, `firstOfEachSeries` still applied after the filters.
- `index.tsx` keeps only `useMemo(() => filterFeedEvents(...))`; `inDatePreset` is deleted.
- Day-key arithmetic for "+7 days" goes through a Madrid-day helper in `EventDataModel.ts` beside `madridDayKey` / `startOfMadridDay` if one is needed (e.g. `addMadridDays(key, n)`), not a second copy.

**Alternatives considered:** only swapping the clock to Madrid (leaves running fiestas hidden, the bigger half of the defect); keeping start-only matching but computing it in Madrid time (same); filtering on `isEventOngoing` for «Hoy» only (a second rule for the week and month presets).

**Testing strategy:** jest unit tests in `lib/feed/__tests__/feedFilters.test.ts` with a pinned `now`: a multi-day event started yesterday matches «Hoy»; one ending yesterday matches nothing; a single-day event at 23:30 Madrid, with a pinned `now` whose UTC/device date differs from Madrid's, counts as the Madrid day (the predicate reads only `madridDayKey`, so the process `TZ` cannot change the result); window edges for «semana» and «mes»; village + search + date combined; one card per series after a date filter. The screen test keeps a single smoke case that a filter narrows the list; nothing else in it is duplicated.

## Paths

- `apps/mobile/lib/feed/feedFilters.ts`
- `apps/mobile/lib/feed/__tests__/feedFilters.test.ts`
- `apps/mobile/app/(tabs)/index.tsx`
- `apps/mobile/app/(tabs)/__tests__/index.test.tsx`
- `packages/shared/src/models/event/EventDataModel.ts` (only if a Madrid day-offset helper is needed) and `packages/shared/test/models/event/EventDataModel.test.ts`
- `docs/qa/pending/explora-date-filter-ongoing.md` (new)
- `changelog.d/explora-date-filter-ongoing.md` (new)

## Approval

Pre-approved — "fixing a defect whose correct behaviour is not in dispute — a crash, a leak, a wrong result, code that breaks its own docs or tests — unless the fix changes a product rule": the date filter hides running events the unfiltered feed lists, and computes its day in device-local time against `docs/decisions/event-news-ownership-and-single-date.md`. Moving the filters into `feedFilters.ts` is "debt and refactors that change nothing observable".

## Out of scope

- The feed query, its page growth (`grownFeedSize`) and the listener keys — already Madrid-day since `6e0f2398`.
- Accent folding in Explora's search (a separate question; see `one-search-fold`).
- Changing which presets exist or their labels.
