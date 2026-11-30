# Village fiestas Wrapped — what is left

**Priority:** low
**Landed:** dev
**Gate:** decision:personal-cards-deferred
**Next:** Álvaro decides whether to build the personal cards; until then, tune the auto-publish values after the first season with several villages

The Wrapped is built, published and shared; its rationale is in
[village-fiestas-wrapped.md](../../decisions/village-fiestas-wrapped.md). Past
years on the village page and the ask that parents set their family's village
shipped in #848. This file holds only the open work.

## Personal cards

Add a personal layer: the events you and your personas signed up for, above a
floor of about two sign-ups, and the village Wrapped below that floor. It is the
most shareable thing the Wrapped could add, and it needs a per-user render or a
client-side card.

## Tuning

`AUTO_PUBLISH_GRACE_DAYS` (3) and the auto-publish floor (3 events and at least
one sign-up) should be tuned against the first season with several villages.
