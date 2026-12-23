# Tabs: open the app, scroll Explora, Mi pueblo and Perfil

Last pass: 2026-12-23, emulator, the tests' seeded village. **A measurement only,
to prove the tools work here: nothing was changed.** Medians of three plays on a
calm computer (load per core 0.15 to 0.22).

| Step | Late frames | Longest freeze | JavaScript work | Memory | Views |
|---|---|---|---|---|---|
| Open from closed | 18 | 0.04 s | 0.52 s | 317 MB | 134 |
| Scroll Explora | 0 | none | 0.04 s | 307 MB | 134 |
| Mi pueblo | 2 | 0.02 s | 0.21 s | 329 MB | 268 |
| Scroll Mi pueblo | 0 | none | 0.02 s | 327 MB | 268 |
| Perfil | 0 | none | 0.12 s | 334 MB | 351 |

## What was wrong

Nothing worth fixing with this data once the app is open. Opening it from closed
costs the most: 0.52 s of JavaScript, in small late frames and no real freeze.

## What to fix first

Nothing yet. The seed is one village with a few events and no photos, so this
says nothing about a long feed with pictures: seed one before the next pass.
