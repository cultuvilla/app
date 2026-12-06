# Queue a picked cover and upload it when the connection is back

**Priority:** medium — on a weak link an event reaches the server by itself (Firestore queues the write) but its cartel does not, so a closed form loses the picture

**Goal:** A cover picked in a create/edit form survives the form closing or the app restarting: the image is kept on the device with the entity it belongs to, uploaded once there is a connection, and the entity's image field patched then.

## Context

As of 2026-12-06:

- Firestore's native SDK queues document writes offline and shows them at once in every listener. `watch*` rows now carry `isPendingWrite` (`packages/shared/src/services/watch.ts`), and entity cards and detail screens say «Pendiente de enviar» (`changelog.d/pending-sync.md`).
- Storage uploads do not queue. `apps/mobile/app/crear/evento.tsx` uploads the cover only after the event write is acknowledged; leaving while it is in flight now asks first (`lib/navigation/useLeaveGuard.ts`), and «Salir» drops the cover.
- The report behind this: on 2026-12-06 an organizer saved an event with a flyer on a weak link and closed the app; the event stayed queued on the phone and the flyer was gone.

## Open questions

- Where the image waits (app cache vs. document directory) and how long before it is dropped.
- Whether one queue serves every image field (news images, places, carteles) or event covers first.
