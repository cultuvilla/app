# Move functions to firebase-admin 14

**Priority:** low — no live alert depends on it; it removes uuid 9 from the functions runtime (alerts 1 and 75, dismissed as not used) and unblocks future Dependabot bumps of firebase-admin

**Goal:** `functions/` runs on firebase-admin 14 with the modular API only, every callable's error codes unchanged.

## Context

Found by the github-security-alerts plan (2026-12-09), which closed Dependabot #862 for this reason.

- admin 14 removes the legacy namespace API (`import * as admin`, `admin.firestore()` and friends), used in about 15 files under `functions/src`.
- It drops Node 18/20 and reworks error handling: the codes our callables map must be checked against tests.
- `firebase-functions-test` 3.5.0 caps its firebase-admin peer at ^13, so the emulator tests need an npm override or a newer release.

## Approval

Pre-approved as a refactor only if the tests prove every callable's error behaviour unchanged; anything a client can observe changing needs a yes.
