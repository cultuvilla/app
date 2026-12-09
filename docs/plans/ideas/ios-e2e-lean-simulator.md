# e2e: shrink the iOS Simulator's memory so the macOS runner stops swapping

**Priority:** low — #886's keep-alive already stops callable stalls; this would speed up every iOS flow, but nothing is failing on it

**Goal:** ios-e2e runs without the macOS runner swapping, by switching off Simulator processes the app never uses.

## Context

While building #886 (plan e2e-callable-cold-start, retired), w6 read `runner-cpu.log` from ios-e2e 48280140824 shard 3. The runner holds 1.34–1.46 GB in swap all run, with pageouts and swap-ins rising throughout. Its largest resident processes:

- the Simulator's own SpringBoard and widget extensions (Fitness, Health, News, Calendar), 200–340 MB each;
- the Firestore emulator JVM, about 370 MB, which also holds the suite's data, so its heap has a floor.

An idle emulator worker gets paged out, and its next call pays to page it back in. #886 works around that for callables with a per-flow keep-alive. A leaner Simulator would help every flow, including UI settles and app launches.

## Design

Disable the widget and extension processes the app never uses on the CI Simulator (`xcrun simctl spawn … launchctl` or Simulator defaults), then measure swap in use and per-flow time on ios-e2e against a develop baseline. Keep it only if both drop. Test-and-CI health: pre-approved.
