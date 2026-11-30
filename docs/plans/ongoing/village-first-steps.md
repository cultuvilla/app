# Village first steps — from "started" to "alive"

**Priority:** medium
**Landed:** dev
**Gate:** release:1.14.0
**Next:** retire once live on prod; witness its QA entry (docs/qa/pending/village-first-steps.md)

**Goal:** make the path for a new pueblo *find it → "Es mi pueblo" → post one thing → share the link*, with the Embajador as something that emerges from activity rather than a prompt in the way of it.

## Shipped (#850, merged 2026-11-29)

All three parts of the proposal landed in one PR:

1. **The Embajador prompt moved down.** «Quiero ser embajador» shows below the content sections, and only after the village's first post or its third integrante (`apps/mobile/lib/village/firstSteps.ts`).
2. **Groups are approved on creation in the wiki phase.** Where the pueblo has no Embajador, a new peña or asociación is approved at once (`functions/src/organizations/autoApproveWithoutAmbassador.ts`), with reporting and hiding as the backstop, matching events and news. The rationale is in [content-moderation-optimistic-visibility.md](../../decisions/content-moderation-optimistic-visibility.md). This went through a function, not a rules change, so it needed no separate PR.
3. **First-post empty state.** An empty village home leads with `FirstStepsCard`: create the first event, write a news post, or share the village link to WhatsApp.

## Why (as of 2026-09-29)

Prod then: Matabuena (with an Embajador) had 178 members, 26 events, 4 news posts and 12 groups; the 20 other active villages, all in the wiki phase, had 0–2 members each and no content. Nobody was blocked from posting; the flow pointed the lone starter at the wrong next action. This plan removes friction; outreach is still the bigger lever.

## Open after this plan

- **Measurement.** No event yet tells whether it worked (time from a village start to its first post, share taps from the card). Worth an idea of its own if the prod numbers do not move.
- **Curiosity starts.** Joining activates a dormant pueblo, so expect more one-member villages. Anything reading `communityActive` as a quality signal may want "has content" instead.
