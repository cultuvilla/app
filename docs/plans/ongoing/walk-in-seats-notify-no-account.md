# A walk-in seat is never notified as a user

**Priority:** high — five event paths in three handlers throw on any event that holds a walk-in, so an organizer cannot remove one, and a cancelled or edited event tells nobody
**Landed:** dev
**Gate:** release:1.14.0
**Next:** retire once a release carrying #839 has its backend live in prod (QA ledger: docs/qa/pending/walk-in-seat-no-account.md)

**Goal:** every server path that tells "the person on this seat" something skips a seat that has no account (`userId: ''`), through one helper, so a walk-in no longer makes the callable or trigger around it throw.

## Context

As of `4ef17908` (origin/develop, 2026-11-28).

`addWalkInRegistration` (`functions/src/events/addWalkInRegistration.ts`) writes a walk-in as a registration with `userId: ''` and `personId: ''`, since 0db6ba0b (2026-06-22). An empty id inside a path is fatal in the Admin SDK: `userNotificationsCollection(db, '')` builds `users//notifications`, and `db.collection()` throws synchronously. Checked against `@google-cloud/firestore` 7.11.6 in `functions/node_modules` on 2026-11-28 (`userDoc(db, '')` throws too: *"Path must be a non-empty string"*): *"Value for argument "collectionPath" is not a valid resource path. Paths must not contain //."*

Five paths in three handlers build that ref from a registration's `userId` with no guard:

- **`cancelRegistrationAs`** (`functions/src/events/cancelRegistration.ts`). An organizer removing a walk-in (the trash button in `apps/mobile/components/feature/EventAttendees.tsx`) builds a `CancellationRecipient` for `''`. It is not `selfInflicted`, so the transaction calls `tx.set(userNotificationsCollection(db, recipient.userId).doc(\`removed_${eventId}\`), …)` and throws. The whole transaction fails, the walk-in stays on the roster, and the organizer gets a generic error. The notification arrived with d279b522 (*feat(events): email people when a seat of theirs is cancelled*, 2026-08-25). No case in `functions/src/__tests__/handlers/groupSignup.test.ts` (`describe('cancelRegistration')`) removes a walk-in. E2E flow `21-registration-organize.yaml` removes a dependent persona, not a walk-in.
- **`onEventUpdated`, cancelled branch** (`functions/src/events/notificationTriggers.ts`). It runs `new Set(regs.docs.map((r) => r.data().userId))` over every registration, so `''` gets in. When an event with any walk-in is cancelled, the loop throws before `batch.commit()`, and **no** registrant gets "Evento cancelado".
- **`onEventUpdated`, edited branch** (same file): the same bug for "Evento actualizado" on a title, date or place change. This is the likeliest one to hit: `addWalkInRegistration` stays open on an event whose in-app sign-ups are off (`onEventUpdated.test.ts`, *"does not re-sweep an event whose sign-ups were already off"*), so a door-only event can hold nothing but walk-ins. That test seeds its "walk-in" with `userId: 'sd-alice'`, not `''`, which is why it passes.
- **`onEventUpdated`, sign-ups-off branch** (same file): the sweep's deletes are queued on a `BulkWriter`, then the notification loop throws before `writer.close()`. The sweep can be left partial.
- **`onRegistrationDeleted`** (`functions/src/events/waitlistPromotion.ts`). Walk-ins are waitlisted like anyone else: `addWalkInRegistration` runs `computeStatuses` against `maxAttendees`. When one is promoted, the status update lands, then `userNotificationsCollection(db, nextData.userId)` throws. Every later candidate in the batch stays waitlisted, and `confirmedCount`/`totalCount` are never recomputed, so the event's counters stay stale until the next registration delete.

The repo already knows the sentinel in two places, and handles it differently in each:

- `sendEventReminders` (`functions/src/events/eventReminders.ts`) skips it: *"Walk-ins have no account, so an empty userId is skipped."*
- `sendEventEmail` (`functions/src/events/eventEmail.ts`) expects it (*"Walk-in registrations carry no user account"*). But `userDoc(db, '')` throws before its check runs, so a walk-in reaches the `catch`. It is logged as `logger.error('Could not load user for event email')`, which puts a non-error into Error Reporting.

The cancelled and edited branches also commit one `db.batch()` per event. A batch holds at most 500 writes, so an event with more than 500 distinct registrants would throw there too. The sign-ups-off branch already moved to `BulkWriter` for exactly this reason (its own comment says so).

**Dependency category:** in-process (pure selection of recipients) plus local-substitutable (the handlers run under the functions emulator in `functions/src/__tests__/handlers/`).

## Design

**One predicate for "who holds this seat".** Add `seatHolderUid(reg: Pick<RegistrationData, 'userId'>): string | null` next to `RegistrationDataModel` in `packages/shared/src/models/event/`. It returns `null` for `''`. Add `seatHolderUids(regs): Set<string>` beside it, which drops the nulls. (Illustrative names.)

Every path above goes through it:

- In `cancelRegistrationAs`, a recipient with no holder gets neither the notification nor the email. The removal itself proceeds.
- In `onEventUpdated`, all three branches take `seatHolderUids(regs)`. The cancelled and edited branches move from `db.batch()` to `BulkWriter`, like the sign-ups-off branch.
- In `onRegistrationDeleted`, a promoted seat with no holder is still promoted and counted. It is simply not told.
- `sendEventReminders` drops its inline check for the helper.
- `sendEventEmail` returns early on a `null` holder, before `userDoc`, with the existing `logger.info`.

**Alternatives considered:**
- *Make `userId` nullable for walk-ins.* That is the honest shape, but it is a stored-schema change on a collection old store binaries read and write (`registrationService`, rules on `registrations`). It would be an expand → migrate → contract job across releases, only to fix a crash the predicate fixes today.
- *Guard inside `userNotificationsCollection`.* That would hide a bad id at every other caller too. A path builder should fail on a bad id. Callers should choose who to tell.

**Testing strategy:** add one walk-in case at each boundary, under the existing emulator handler suites:
- `groupSignup.test.ts` → `cancelRegistration`: an organizer removes a walk-in. The row is gone and no notification doc is written.
- `onEventUpdated.test.ts`: cancel an event, then edit one, each holding a walk-in and a user seat. The user is notified once and nothing throws. The sign-ups-off sweep removes a walk-in too.
- `waitlistPromotion.test.ts`: a waitlisted walk-in ahead of a user. Both are promoted and the counters are recomputed.
- A unit test for `seatHolderUid` in `packages/shared/test/`.

## Paths

- `packages/shared/src/models/event/RegistrationDataModel.ts` (or a new sibling `seatHolder.ts`), plus its export in `packages/shared/src/models/event/index.ts`
- `packages/shared/test/models/event/` (new test)
- `functions/src/events/cancelRegistration.ts`
- `functions/src/events/notificationTriggers.ts`
- `functions/src/events/waitlistPromotion.ts`
- `functions/src/events/eventReminders.ts`
- `functions/src/events/eventEmail.ts`
- `functions/src/__tests__/handlers/groupSignup.test.ts`, `onEventUpdated.test.ts`, `waitlistPromotion.test.ts`
- `changelog.d/` (new fragment), `docs/qa/pending/` (new entry: remove a walk-in on an AVD, then cancel an event that has one)

## Approval

Pre-approved — "fixing a defect whose correct behaviour is not in dispute — a crash, a leak, a wrong result, code that breaks its own docs or tests — unless the fix changes a product rule". Removing a walk-in, telling registrants an event was cancelled and promoting the waitlist are all existing behaviour that throws today. Nobody new is notified, and no stored shape changes.

## Out of scope

- Changing walk-ins' stored `userId` sentinel (see the alternatives).
- Who is told about a cancellation. Waitlisted and all other statuses stay as today.
- Moving the hard-coded Spanish notification copy into the catalog.
