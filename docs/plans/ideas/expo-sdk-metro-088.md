# Expo SDK upgrade that moves metro to 0.88 or later

**Priority:** low — clears two dismissed build-time advisories; worth folding into the next Expo SDK upgrade rather than doing alone

**Goal:** the next Expo SDK upgrade lands metro ≥ 0.88 (which drops `image-size`) and, if the newer expo-router allows, leaves `query-string` 7.

## Context

Found by the github-security-alerts plan (2026-12-09):

- metro 0.88 drops `image-size` (alerts 205/206, dismissed as build-time only).
- A newer expo-router may also leave `query-string` 7, whose `decode-uri-component` alerts (160/301) are dismissed.

## Approval

Changes the native fingerprint: needs the `expo-native-rebuild` skill and a store binary, so it needs Álvaro's yes on timing.
