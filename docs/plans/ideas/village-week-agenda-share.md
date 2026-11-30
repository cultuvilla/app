# Share the pueblo's week in one WhatsApp message

**Priority:** medium — WhatsApp is where the pueblo already is, and today the app shares only one event at a time
**Gate:** decision:Add a "Compartir la semana" action on the village home that sends the next seven days' public events as one WhatsApp-ready message, available to every member?

**Goal:** one tap on the village home sends the coming week's public events as one message, each line linking to its read-site page (built with `getEventLink` and `getVillageViewLink` in `deepLinkService.ts`, which sit on `entityPath` / `villagePath` in `packages/shared/src/utils/urls.ts`, never by hand). Posting the weekly agenda in the pueblo's WhatsApp group becomes a ten-second habit instead of five separate shares, and every line is a way into the app.

## Context

As of `4ef17908` (2026-11-28):

- **The read site exists for the WhatsApp reader.** Invariant 6 and [web-is-a-read-site](../../decisions/web-is-a-read-site.md) name "the WhatsApp link recipient" as the web's one job. Every event already has a public page (`functions/src/web/routes.ts` entity route, `entityPath` in `packages/shared/src/utils/urls.ts`).
- **Sharing is one link at a time.** `apps/mobile/lib/deeplink/useShareDeepLink.ts` wraps `buildShareMessage(link, t, name)` (`deepLinkService.ts`) for one link, and 10 screens and components call it, plus `useWrappedShare`, which wraps it for the Wrapped. The one share of a *list* is the fiesta programme ("Compartir el programa", `village.fiestas.programme.share` in `apps/mobile/app/[pueblo]/fiestas/[year].tsx`, from [programa-de-fiestas](../ongoing/programa-de-fiestas.md)): one link to `/<pueblo>/fiestas/<año>`, and only for a fiesta edition. Nothing shares the ordinary weeks of the year. A repo-wide grep finds no week agenda or digest share in `packages/i18n/messages/es.json` or `docs/plans/`; "Esta semana" exists only as the feed's date filter (`apps/mobile/app/(tabs)/index.tsx`, preset `semana`, `+7` days) and a group-tasks filter.
- **Sharing is the lever.** [village-first-steps](../ongoing/village-first-steps.md) shows that Matabuena (26 events, 178 members on 2026-09-29) lives because one person brings the content and shares it, and 20 started villages with no sharer stalled. That plan's first-post card adds a share of the *village link*. This plan is the habit after it: a weekly message that keeps the link flowing once there is content.
- **The query exists.** `eventService.watchEventsByMunicipality` already feeds the village home. The 7-day window is the same arithmetic as the feed's `semana` preset. The Madrid-day cut is `ongoing/event-madrid-day-cutoff`.

## Design

A small "Compartir la semana" action in the village home's events section (`apps/mobile/components/feature/VillageHomeBody.tsx`), shown when the next seven days hold at least one public event. It opens the OS share sheet with plain text, built by a pure `buildWeekAgendaMessage(village, events, t)` in `packages/shared` next to `buildShareMessage` (illustrative):

```
Esta semana en Matabuena 🎉
• Sáb 29 · 18:00 — Concierto en la plaza
  https://cultuvilla.es/matabuena/evento/concierto-en-la-plaza_abc
• Dom 30 · 12:00 — Mercadillo
  https://cultuvilla.es/matabuena/evento/mercadillo_def
Toda la agenda: https://cultuvilla.es/matabuena
```

- Only events the anonymous reader would see listed (`isPubliclyListed('event', …)` in `packages/shared/src/policy/publicRead.ts`), because the links must open on the web. Private and group-only events are left out.
- Day and time through `formatDate` (es-ES), never `Intl` directly. Copy is in the i18n catalog with an ICU plural for the "y N más" tail when the week holds more than eight events.
- WhatsApp previews the first link, so the first line is the soonest event, and its OG card does the visual work. No image generation.
- Every member sees the action, not just the Equipo: the content is public already, and whoever is in the WhatsApp group is the right sender.

**Alternatives considered:** a shareable image card, Satori-rendered like the Wrapped, looks better but costs a render path, and the text version already gets a preview from the first link. A `/<pueblo>/semana` read-site page with its own OG card is one link instead of N, but it adds a public route and `RESERVED_ROOT_SEGMENTS` churn for what the village page already lists. A scheduled push nudging the Embajador every Friday is worth trying after this, but it adds a scheduled function, a running cost.

**Testing strategy:** vitest on `buildWeekAgendaMessage`: ordering, the public-only filter, the eight-line cap and plural tail, Madrid day boundaries, and a pueblo whose slug needs encoding. A jest test that the action hides with no public event in the week. A QA entry: share to WhatsApp on a device and open a line's link logged out.

## Paths

- `packages/shared/src/services/deepLinkService.ts`, or a sibling `weekAgenda.ts` (new), and `packages/shared/test/` (new test)
- `apps/mobile/components/feature/VillageHomeBody.tsx`
- `apps/mobile/lib/deeplink/` (a `useShareWeekAgenda` hook, new)
- `packages/i18n/messages/es.json`
- `docs/qa/pending/village-week-agenda-share.md` (new)

## Approval

**Needs your yes.** It adds something a user can see and do. The question is the `Gate` one. Recommended answer: yes, for every member, text only. It is the cheapest way to turn the WhatsApp group the pueblo already reads into a weekly stream of read-site visits, with no new route, function or stored data.

## Out of scope

- Scheduled reminders to share, and automatic posting to WhatsApp (no API exists for groups).
- Image cards or a new read-site page for the week.
- Group-level agendas (a group's own events and tareas).
- The fiesta programme: during a fiesta edition its one link (`/<pueblo>/fiestas/<año>`, programa-de-fiestas) is the better share, and the build may point to it instead of listing that week's events.
