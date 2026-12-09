# Bound text scaling with a preset on every Text

**Priority:** low
**Landed:** dev
**Gate:** release:1.14.0
**Next:** retire once a release carrying #822 is live on both stores (QA ledger: docs/qa/pending/bounded-text-scaling.md)

Decided 2026-11-28 (Álvaro, `go` to all picks): maximum font multiplier 1.5.



**Goal:** only Avatar and ActionPill set `maxFontSizeMultiplier`; other text scales without limit (up to 3.57× on iOS) and clips cards. Every `Text` declares a preset, enforced by a test.

Source: ordago-apps `apps/ordago-app/AGENTS.md` § Text scaling, `utils/__tests__/textScaling.test.ts`, 0531efd95.
