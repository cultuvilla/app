# The app is the product — the web is a separate read site

**Summary:** The app is the product, built for iOS and Android only; the web is a server-rendered read site with no Firebase client SDK and no sign-up.
**Binds:** functions/src/web/**, apps/studio/**

Supersedes the September 2026 record *web-parity-not-a-build-rule*, which kept
the Expo web export as a full copy of the app and forbade taking any working
flow away from it. Its history is in git; what survives of it is folded in
below.

## Context

`apps/mobile/` ships one codebase to iOS, Android and the web (Expo web export
→ Firebase Hosting). The previous decision kept that arrangement on three
grounds. By 2026-10 two of them had expired and the third had turned into a
cost:

- **"Until Play production is live, the web *is* the Android app."** Both
  stores are public since 2026-09-28.
- **"The app has no capability the web lacks."** Push is in the store binaries
  ([device-notifications.md](../plans/ongoing/device-notifications.md)), and
  offline-first is next.
- **"There is only one codebase, so parity costs nothing."** True for screens,
  false for architecture. Because the web bundle runs the same services, every
  service must stay on the Firestore **JS** SDK — which on React Native has no
  persistent cache. That is the direct reason the app cannot open offline,
  shows skeletons on every visit, and re-reads the village on every focus. The
  web was no longer limiting a feature; it was limiting the app's data layer.

## The data at decision time (prod, 2026-07-13 → 2026-10-01)

| | Web (GA4) | All (Firestore) |
|---|---|---|
| Event registrations | 227 (5 desktop) | 253 since 2026-08-03 |
| — of which the fiesta week of 2026-08-17 | 203 | 230 |
| Onboarding completions / new users since 2026-08-03 | 102 | 125 |
| Users with a registered app device | — | 3 |

Two readings, kept separate on purpose:

- **Participation has so far happened on mobile web.** About 88% of every
  registration ever made came through the browser, almost all on a phone, in
  one fiesta week — the WhatsApp-link visitor the previous decision protected.
- **That says nothing about whether those people would have installed.** The
  app reached the stores after the fiesta, there have been no registrations
  since 2026-08-31, and native analytics was a no-op — so no install-from-link
  number exists. Desktop is ~2%, which retires the "ayuntamiento staff on a
  laptop" concern.

## Decision

1. **The app is the product.** Every capability — writes, accounts, offline,
   push — is built for iOS and Android only. Web never shapes an app API or
   the app's data layer again.
2. **The web is a separate, server-rendered read site** for the two anonymous
   audiences that matter: the WhatsApp-link recipient and Google search. It
   reads through the Admin SDK on the server and ships **no Firebase client
   SDK** to the browser. It shares only models and URL builders
   (`packages/shared/src/utils/urls.ts`) with the app — never screens or
   services — so it does not recreate the two-codebases-to-sync problem that
   sank the old Next.js `apps/web`.
3. **The Expo web export is retired** once the read site serves every public
   route. With it go the `.web.*` overrides, the `Platform.OS === 'web'`
   branches, `check-web-compat` / `check-web-export` and the
   `mobile-web-compat` skill.
4. **Every action on the read site is an app call-to-action**: open the app
   through the universal link when installed, otherwise the store via
   `/descarga`. No web sign-in, except what store policy requires (account
   deletion).
5. **No sign-up on the web — decided 2026-10-06 (user).** Event sign-up,
   like every other action, is an app call-to-action: "Apúntate desde la app"
   opens the event in the app when it is installed and otherwise sends the
   phone to its store (`/descarga`). This was left open pending
   install-from-link data, and settled without it: the web stays a read site
   with no accounts. Native analytics (`app.link.opened`, `first_open`) still
   measures how many link visitors install.

## What this binds

- Web read routes are permanent. Every public entity detail and village route
  must resolve on the read site, with share previews and JSON-LD, because share
  links and the printed `/descarga` QR depend on them
  ([og-share-link-previews.md](og-share-link-previews.md),
  [qr-descarga.md](qr-descarga.md)). A new entity is not done until its read
  page exists.
- Spanish, village-first URLs stay exactly as they are
  ([spanish-village-urls.md](spanish-village-urls.md)): the same path opens the
  read page in a browser and the app screen through a universal link.
- Member-only data (private events, censo, personas) is never rendered on web.
  The one exception is the `/embajadores` wall: each pueblo's Embajador, by
  name and photo, when their profile is public
  ([embajador-title.md](embajador-title.md)).
- The read site replaced the Expo export in one cutover. It was verified on prod
  on 2026-10-08: a pueblo, an event's OG tags, `/descarga` from an iPhone (302 to
  the App Store), `robots.txt`, the sitemap and the AASA (JSON).
- An app feature never carries a web fallback, a `.web.*` twin or a web test.

## The one form: `/embajadores` (2026-10-08)

Decided by the user on 2026-10-08: the read site takes **one** write, the
would-be Embajador's request on `/embajadores` (pueblo picker, name, phone,
consent). It is a *lead* for the team to call back, not an app flow on the web:

- It stores `ambassadorLeads/{id}` through the `readSite` function and the admin
  SDK. The browser still ships no Firebase SDK, and no account is created. The
  real `organizerRequests/` request is still made in the app, after the call.
- A spam guard runs before anything is stored: a honeypot field and a cap per
  network (5 a day, keyed by a hash of the address). Rules let only app admins
  read the collection, and no client writes it.
- The form carries its own data-protection notice; the privacy policy itself
  is a legal text the user updates.
- Each lead is posted, name and phone included, to the founders' *Cultuvilla
  Overview* Telegram group (`onAmbassadorLeadCreated`; decided by the user on
  2026-10-22, so the call-back happens without anyone opening the console).
  Telegram is therefore a recipient of that data, which the privacy record must
  name.

This is the exception, not a precedent: the next web write needs its own yes.

## The view beacon: `/_v` (2026-11-28)

Decided by the user on 2026-11-28: the read site's **second** write is a view
counter, so the people who can edit an entity see how many people opened it, from
a shared link as well as in the app (`docs/plans/ongoing/entity-reach-for-authors.md`).

- Every entity page (event, news, group, place, barrio, cartel, history entry)
  and every word page carries a 1×1 `<img>` to `/_v/<kind>/<municipalityId>/<id>`.
  `readSite` answers it with a `204` and `Cache-Control: no-store`, and adds one to
  the doc's `readCount` with the admin SDK: the same counter the app's
  `recordEntityView` callable feeds. No form, no account, no client SDK.
- Why a beacon and not a write on render: Hosting caches a page for an hour at the
  edge, so a render-time write would count one visit an hour. The uncached beacon
  reaches the function on every load, edge-cached page or not.
- Bots are kept out two ways. Link-preview fetchers (WhatsApp, Telegram…) read the
  page's meta tags and never load its images, and `classifyDevice`'s bot user
  agents (crawlers, previews, scripts, no UA) are skipped on the server. A `HEAD`
  never counts.
- A hand-made beacon cannot count a doc an anonymous visitor may not open: it
  re-reads the doc and applies the same `isPublicDoc` gate as the page, and a
  top-level doc must belong to the pueblo in the path. Each visitor address counts
  once per doc an hour, held in the instance's memory (best-effort).
- `/_v` is in `RESERVED_ROOT_SEGMENTS` and outside the AASA paths (`NOT /_v/*`),
  so no pueblo can take the slug and no app claims the URL.
- Cost: no new function or resource. Each entity-page load now runs `readSite`
  once more and makes one read and one write; `maxInstances: 20` caps it.

## The web studio: `/estudio` (2026-10-24)

Decided by the user on 2026-10-24, when authors asked to write articles from a
PC: a **separate, signed-in web app** for authoring, rather than writes on the
read site ([web-studio.md](../plans/ongoing/web-studio.md)). It is the
"non-anonymous web audience" this record named as the trigger to revisit, and it
leaves the read site exactly as it was:

- **Its own app, never the read site.** `apps/studio/` is a static React app
  (Vite) that Hosting serves under `/estudio`, ahead of the `readSite`
  catch-all. The read site still ships no Firebase SDK and stays anonymous.
- **Accounts stay in the app.** The only sign-in is pairing with the signed-in
  app: the studio shows a QR code, the app approves it, and the studio receives
  a custom token for that user (`createStudioPairing` / `claimStudioPairing` /
  `inspectStudioPairing` / `approveStudioPairing`). There is no web sign-up and
  no password, so only people who already use the app can write. The QR code
  carries only the pairing id; the token is redeemed with a secret that never
  leaves the studio tab, and the app shows the studio's code so the user can
  check they approve their own screen. The session lives in that tab only.
- **Writes go through the rules as the real user.** The studio calls the same
  shared services as the app (`createNewsPost`, `uploadNewsImage`, …); there is
  no Admin-SDK write path, so authority is never duplicated.
- **One content model, two editors.** The studio's rich-text document converts
  to and from the stored `NewsBlock[]` in `packages/shared`
  (`models/news/newsDocument.ts`), round-trip tested, so an article written on
  either side edits on the other.
- **The boundary:** the studio is for *authoring* by existing users. It is never
  a second copy of the app — no feed, no sign-up, no event registration. It
  started with articles; every other kind of content (events, carteles, village
  info) needs its own yes.

## Operating notes

- `/robots.txt` and `/favicon.ico` stay static files per env
  (`scripts/build-web-static.mjs`). A function behind Hosting cannot serve them
  reliably.
- The sitemap uses no composite index on purpose, so a sitemap change never has
  to touch `firestore.indexes.json`.
- Verify a deploy with a cache-busting query (`?cb=$RANDOM`). Hosting caches a
  404 for 10 minutes, which looks exactly like a broken rewrite.

## Rejected alternatives

- **Keep the Expo web export, cut down to read routes.** It still bundles the
  services, so the app's data layer stays on the JS SDK — the exact cost this
  decision removes.
- **Platform-split services** (`.native.ts` / `.web.ts` per service). Doubles
  the service layer and every mock.
- **Next.js on Cloud Run (ordago-web's shape).** Planned first, dropped at
  build time (2026-10-02): it needs a Cloud Run service, a container build and
  deploy-workflow changes in each of three projects, for ~13 read-only pages
  that need no client JavaScript. The read site is instead one Cloud Function,
  `readSite` (`functions/src/web/`), shipped by the existing functions deploy
  and cached at the Hosting edge. What made "grow `ogRenderer`" a poor option —
  hand-written HTML strings — is answered by a small escape-by-default template
  layer (`html.ts`), so user content can never become markup.
- **Drop web entirely.** Share previews, SEO and the printed QR need it.

## Revisit when

- Install-from-link turns out low in the 2027 fiesta season (web share-link
  visits vs. native `first_open` over the same window) — that, not a wish for
  parity, is the reason to reopen web sign-up.
- A non-anonymous web audience appears with real numbers (e.g. ayuntamientos
  asking for a desktop panel). Ordago runs an organizer web panel; that is the
  model if it ever comes.
