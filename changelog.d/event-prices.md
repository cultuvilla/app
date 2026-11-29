- New: an event can carry prices — a general price, a child price up to an age,
  and, for an event a group organizes, a price for its socios (0 if they don't
  pay). When someone signs up the app gives each person the cheapest price
  that applies to them. Organizers see each person's price and what has been
  collected and is still owed; the group's yearly accounts add up what its
  events took in by themselves, and its admins can see who signed up to its
  events. The public web page shows the prices as text. **Migration:**
  `events.prices` and `registrations.priceTier`/`priceCents` are seeded to null
  by `scripts/backfill-event-prices.mjs` (`event-prices`, runs on deploy).
