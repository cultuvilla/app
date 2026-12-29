#!/usr/bin/env bash
# Boot the emulator `pnpm smooth:measure` plays on: no window, drawn by the
# computer's graphics card. Software drawing, which CI uses, makes every frame
# late. Linux only; the smooth-app skill says what to do on a Mac.
#
#   bash scripts/smooth-device.sh        boot Cultuvilla_E2E as emulator-5558
#   bash scripts/smooth-device.sh stop
set -euo pipefail

AVD=Cultuvilla_E2E
PORT=5558
SERIAL="emulator-$PORT"
IMAGE="${CULTUVILLA_AVD_IMAGE:-system-images;android-36;google_apis;x86_64}"
SDK="${ANDROID_HOME:-$HOME/Android/Sdk}"
# Where the emulator looks; a desktop session sends avdmanager elsewhere (scripts/avd-dev.sh).
export ANDROID_AVD_HOME="${ANDROID_AVD_HOME:-$HOME/.android/avd}"
export PATH="$SDK/platform-tools:$SDK/emulator:$SDK/cmdline-tools/latest/bin:$PATH"
# The SDK's own emulator 37.2.13 crashes with the graphics card (2026-12-23), so a
# separately installed build under emulator-builds/ goes first when there is one.
for build in "$SDK"/emulator-builds/*/emulator; do
  [[ -x "$build/emulator" ]] && PATH="$build:$PATH"
done

if [[ "${1:-}" == stop ]]; then
  adb -s "$SERIAL" emu kill
  exit 0
fi
if adb devices | grep -q "^$SERIAL"; then
  echo "$SERIAL is already up, maybe drawing by software: stop it first" >&2
  exit 1
fi
emulator -list-avds | grep -qx "$AVD" ||
  avdmanager create avd --name "$AVD" --package "$IMAGE" --device pixel_7_pro <<<no >/dev/null
log="${TMPDIR:-/tmp}/smooth-$AVD.log"
setsid emulator -avd "$AVD" -port "$PORT" -no-window -gpu host -noaudio -no-boot-anim \
  -no-snapshot-load -no-snapshot-save -camera-back none >"$log" 2>&1 </dev/null &
pid=$!
deadline=$((SECONDS + 300))
until [[ "$(adb -s "$SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]]; do
  kill -0 "$pid" 2>/dev/null || { echo "the emulator exited before booting; see $log" >&2; exit 1; }
  # One that never boots (no display to draw on, say) still holds its memory: it goes too.
  [[ $SECONDS -lt $deadline ]] || { kill -- "-$pid" 2>/dev/null || kill "$pid" 2>/dev/null; echo "no boot after 300 s; see $log" >&2; exit 1; }
  sleep 2
done
echo "$AVD up as $SERIAL"
