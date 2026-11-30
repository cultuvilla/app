# Remember the last hard wall so it blocks before the network

**Priority:** medium
**Landed:** dev
**Gate:** release:1.14.0
**Next:** Witness docs/qa/pending/remember-the-update-wall.md in the release QA pass.

Decided 2026-11-28 (Álvaro, `go` to all picks): a walled binary blocks from its cached wall at cold start, even offline.

Shipped in #811.

Third Órdago harvest run, 2026-11-27. It changes when walled users see the blocker.

**Goal:** today the wall is decided from the network on every cold start, so a walled binary runs until the config read lands (or forever offline). Cache the last `minSupported` and block from it at start.

Source: ordago-apps `apps/ordago-app/components/updates/`, e29141a99.
