# Tabs: open the app, scroll Explora, Mi pueblo and Perfil

Last pass: 2026-12-24, emulator, the busy village of `scripts/seed/smooth.mjs` (60
events and 30 news, a 1600 px photo each). **A measurement only: nothing was
changed.** Medians of three plays, load per core 0.2 to 0.5. Another program was
using the whole graphics card, so late frames can only be fewer than these.

| Step | Late frames | Longest freeze | JavaScript work | Memory | Views |
|---|---|---|---|---|---|
| Open from closed | 16 | 0.05 s | 0.73 s | 460 MB | 368 |
| Scroll Explora | 0 | none | 0.46 s | 529 MB | 629 |
| Mi pueblo | 1 | 0.02 s | 0.53 s | 595 MB | 897 |
| Scroll Mi pueblo | 0 | none | 0.03 s | 582 MB | 897 |
| Perfil | 0 | none | 0.26 s | 595 MB | 980 |

With the tests' small village and no photos (2026-12-23) the app held 317 to 334 MB
and Explora's scroll cost 0.04 s of JavaScript.

## What was wrong

Nothing a person would notice: scrolling Explora with 1600 px photos drops no
frame. What grew is memory, about 260 MB more by the end.

## What to fix first

The memory the photos take, before anything else: a phone with little of it closes
the app sooner. The cards show a 1600 px photo in a much smaller box.
