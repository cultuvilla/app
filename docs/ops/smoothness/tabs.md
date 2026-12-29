# Tabs: open the app, scroll Explora, Mi pueblo and Perfil

Last pass: 2026-12-29, emulator, the busy village of `scripts/seed/smooth.mjs` (60
events and 30 news, a 1600 px photo each; Explora asks for 50 at once). Medians of
five plays at each speed, the two builds taking turns. Before it, the same build
was played against itself five times and every column came out quiet: memory moved
by 9 MB at most and the number of views by none, so a difference larger than that
is the change and not the computer.

**The flow was picked by reasoning, not by what people wait for:** `pnpm smooth:where`
has nothing to show yet (see «To check after the release»).

## Before and after

Memory the app holds, and how many views are mounted, at the end of each step.
Nothing a person sees changed: the screenshots of both builds are the same pixel
for pixel, and no film of the scroll shows a blank stretch, at either speed.

| Step | Memory before | Memory after | Views before | Views after |
|---|---|---|---|---|
| Open from closed | 447 MB | 368 MB | 368 | 201 |
| Scroll Explora | 528 MB | 423 MB | 629 | 341 |
| Mi pueblo | 585 MB | 480 MB | 897 | 609 |
| Scroll Mi pueblo | 586 MB | 481 MB | 897 | 609 |
| Perfil | 594 MB | 487 MB | 980 | 692 |

On the slow phone (the processor held to a quarter) the same: 458 to 368 MB on
opening, 594 to 488 MB by Perfil. Opening from closed there also froze for less
(longest freeze 0.22 s to 0.09 s). Late frames, waits and JavaScript work stayed
within what the computer moves by itself: at most 3 late frames on opening, none
while scrolling, before and after.

## What was wrong

Nothing a person would notice in the moment: scrolling Explora drops no frame. What
was wrong is memory, which a phone with little of it answers by closing the app
sooner. Explora's two lists (events, and news on the page beside it) kept every
card they had ever drawn, each with its photo: the list's own default keeps ten
screens each way, and a feed of 50 cards is shorter than that.

## What was changed

Both lists now keep two screens each way (`FEED_WINDOW` in
`apps/mobile/app/(tabs)/index.tsx`). About 80 MB less on opening and 105 MB less
from the first scroll on. The test beside the screen holds the window; the numbers
above do not run in CI.

## Tried and dropped

**Asking for a smaller photo.** The suspicion was that 1600 px photos drawn in a
card 390 points wide cost memory by themselves. They do not: a build that asked
the test server for the 1080 px copy instead (the one production already asks
for) held the same memory at every step, 445 to 445 MB on opening and 593 to 593 MB
by Perfil, and its screenshots confirm it drew the other file. The image library
already decodes a photo at the size it is drawn, so the size of the file asked for
changes the download, not the memory. Not kept, since it made nothing better. What
costs memory is how many photos stay mounted, not how large their files are.

## What still costs most

- Each tab stays mounted once visited: Mi pueblo adds about 57 MB and 268 views
  that are still there on Perfil. Not looked into.
- Opening from closed on the slow phone takes several seconds until the feed is
  there, and that wait moved between 2.7 s and 7.5 s from one play to the next with
  no change in the build, so this pass could not judge it.
- With the tests' small village and no photos (2026-12-23) the app held 317 to
  334 MB: 368 MB on opening is close to that floor.

## To check after the release

- **How long each tab makes people wait.** The app records it since 2026-12-29
  (`screen.content.shown`, only for people who accepted usage statistics), and
  `pnpm smooth:where` reads it. It shows nothing until the Android and iOS streams
  are ticked on the Analytics link to BigQuery, the step already waiting in
  `docs/plans/ongoing/product-analytics-behavioral-dashboard.md`. Until then the
  next flow is picked by reasoning too.
- Memory on a real phone with little of it: the emulator shows the direction, not
  the figure.

## To decide

Nothing: no change here lowers what a person sees.

## How this pass was run

On a base APK with this tree's JavaScript put in (`commands.buildJs`), three builds:
as it was, with the window, with the smaller photo. One cause per build. The test
server ran its functions in one process (`EMULATOR_FUNCTIONS_ONE_WORKER=1`, set by
`pnpm smooth:server`): left to its default it started 85 processes holding 12.5 GB
while the 90 photos were seeded, and with the emulator beside it left this
computer 2.9 GB. The lean run holds about 6.5 GB, emulator included.
