# Capture native crashes with Crashlytics behind captureError

**Priority:** medium
**Landed:** dev
**Gate:** release:1.14.0
**Next:** when 1.14.0 is submitted, Álvaro updates the Play data-safety form and the App Store privacy answers to match docs/store/play-declarations.md and docs/store/app-store-declarations.md; once prod binaries run it, confirm crash reports reach Crashlytics, then retire (native: store binary only, no OTA)

Decided 2026-11-28 (Álvaro, `go` to all picks): add the native module; no running cost.


**Needs Álvaro's yes** — third Órdago harvest run, 2026-11-27. A native module needs a store binary, and both stores' privacy declarations change. No running cost.

**Goal:** `lib/observability/globalHandlers.ts` catches JS errors only; native crashes, ANRs and OOMs are invisible. `docs/decisions/observability-foundation.md` already chose Crashlytics behind the same seam.

Source: ordago-apps `docs/decisions/crashlytics-only-crash-reporting.md`, `apps/ordago-app/logging/crashlytics.js`.
