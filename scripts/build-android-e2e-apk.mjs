#!/usr/bin/env node
/**
 * Build the standalone Android APK the native E2E suite runs against.
 *
 * WHY A SCRIPT AND NOT THREE LINES IN THE WORKFLOW: the build has three
 * non-obvious requirements that must hold together, and each one is a silent
 * failure if it drifts. Keeping them in one place means the local run and the
 * CI run are the same build.
 *
 *   1. `assembleRelease`, not `assembleDebug`. Only a release variant embeds the
 *      JS bundle; a debug APK expects a Metro server, which CI has none of.
 *      Expo's generated template signs `release` with the debug keystore, so no
 *      signing material is needed. `debugOptimized` looks like the right variant
 *      but is in React Native's `debuggableVariants` — also unbundled.
 *
 *   2. Cleartext HTTP to the emulator host. The app talks to
 *      `http://10.0.2.2:{8080,9099,5001,9199}`, and Android blocks cleartext in
 *      a release variant (the RN gradle plugin pins the manifest placeholder to
 *      "false"). We add a release-source-set manifest that re-enables it — the
 *      same trick Expo's own `src/debug/AndroidManifest.xml` uses. It is written
 *      into the GENERATED, gitignored `android/` tree, so it exists only for
 *      builds produced by this script; `eas build` runs its own prebuild and
 *      never sees it.
 *
 *   3. Gradle needs more metaspace than Expo's template grants it. The
 *      generated `gradle.properties` ships `-XX:MaxMetaspaceSize=512m`, and
 *      `:expo-updates:kspReleaseKotlin` exhausts it — KSP loads the whole
 *      annotation-processor classpath into metaspace, and `expo-updates` is the
 *      module that tips it over. The failure is doubly nasty: the OOM kills the
 *      Gradle daemon, which then spins emitting `OutOfMemoryError: Metaspace`
 *      from its RMI threads instead of exiting, so the job burns to its
 *      `timeout-minutes` and reports "cancelled" rather than the real error.
 *      We raise the ceiling AND build with `--no-daemon` so a fatal build dies
 *      immediately instead of hanging for another 45 minutes.
 *
 *   4. Off CI, Gradle runs in its own systemd scope with a memory cap. On a
 *      shared host (powerserver runs CI lanes too) the build is the largest
 *      process by far, and when memory ran out on 2026-11-22 the kernel killed
 *      it inside the agent's tmux scope, whose default OOM policy then stopped
 *      every process in it, the Claude session included. In its own capped
 *      scope the build fails alone and the session sees a failed command.
 *      `E2E_GRADLE_MEMORY_MAX` overrides the cap; CI runners have no user
 *      systemd, so they build as before. A first build on 16 cores went past
 *      8G twice (2026-12-24): `E2E_GRADLE_MEMORY_MAX=10G taskset -c 0-3`
 *      passed, and `--skip-prebuild` carries on from a failed one.
 *
 *   5. The emulator-armed env and the re-pointed google-services.json are
 *      shared with the iOS build — see scripts/lib/e2e-build-env.mjs for why
 *      each one must hold.
 *
 * Usage: node scripts/build-android-e2e-apk.mjs [--skip-prebuild]
 * Prints the APK path on the last line.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MOBILE, e2eBuildEnv, writeE2ENativeFirebaseConfig } from './lib/e2e-build-env.mjs';
import { nativeMark } from './build-android-e2e-js.mjs';

const ANDROID = path.join(MOBILE, 'android');
const APK = path.join(ANDROID, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');

// The AVD's alias for the host loopback interface. `127.0.0.1` inside an
// emulator is the device itself, so the app would find nothing there.
const EMULATOR_HOST = process.env.EXPO_PUBLIC_EMULATOR_HOST || '10.0.2.2';

const buildEnv = e2eBuildEnv(EMULATOR_HOST);
const projectId = writeE2ENativeFirebaseConfig(buildEnv, 'android');
console.log(`[android-e2e-apk] native Firebase project: ${projectId}`);

function run(cmd, args, cwd) {
  console.log(`[android-e2e-apk] ${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, { cwd, env: buildEnv, stdio: 'inherit' });
  if ((res.status ?? 1) !== 0) {
    console.error(`[android-e2e-apk] "${cmd} ${args.join(' ')}" failed`);
    process.exit(res.status ?? 1);
  }
}

// See requirement 4 above. Probed rather than assumed: a host without a user
// systemd (CI, a container) must still build.
function ownScope(cmd, args) {
  if (process.env.CI) return [cmd, args];
  const probe = spawnSync('systemd-run', ['--user', '--scope', '--quiet', 'true'], { stdio: 'ignore' });
  if (probe.status !== 0) return [cmd, args];
  const memoryMax = process.env.E2E_GRADLE_MEMORY_MAX || '8G';
  console.log(`[android-e2e-apk] gradle in its own scope, MemoryMax=${memoryMax}`);
  return [
    'systemd-run',
    ['--user', '--scope', '--quiet', '--collect', '-p', `MemoryMax=${memoryMax}`, '-p', 'MemorySwapMax=0', '--', cmd, ...args],
  ];
}

if (!process.argv.includes('--skip-prebuild')) {
  run('npx', ['expo', 'prebuild', '--platform', 'android', '--clean'], MOBILE);
}

// See requirement 3 above. `expo prebuild --clean` rewrites gradle.properties
// from the template every run, so this re-applies each time rather than being a
// one-off edit. Keyed on the exact property so a future template change that
// already raises the ceiling is left alone.
const gradleProps = path.join(ANDROID, 'gradle.properties');
const JVM_ARGS = '-Xmx4096m -XX:MaxMetaspaceSize=2048m';
const props = readFileSync(gradleProps, 'utf8');
const JVM_ARGS_LINE = /^org\.gradle\.jvmargs=.*$/m;
if (!JVM_ARGS_LINE.test(props)) {
  console.error(`[android-e2e-apk] no org.gradle.jvmargs line in ${gradleProps} to patch`);
  process.exit(1);
}
writeFileSync(gradleProps, props.replace(JVM_ARGS_LINE, `org.gradle.jvmargs=${JVM_ARGS}`));
console.log(`[android-e2e-apk] gradle jvmargs: ${JVM_ARGS}`);

// See requirement 2 above. `tools:replace` is required because the merged
// manifest would otherwise conflict with the library manifests that declare it.
const releaseManifestDir = path.join(ANDROID, 'app', 'src', 'release');
mkdirSync(releaseManifestDir, { recursive: true });
writeFileSync(
  path.join(releaseManifestDir, 'AndroidManifest.xml'),
  `<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
    <!-- Generated by scripts/build-android-e2e-apk.mjs. E2E ONLY: the suite's
         Firebase emulators are plain HTTP on the AVD host alias. Never committed
         and never present in an \`eas build\` prebuild. -->
    <application android:usesCleartextTraffic="true" tools:targetApi="28"
        tools:replace="android:usesCleartextTraffic" />
</manifest>
`,
);

// Only the ABI the AVD actually runs. The default builds all four, and the
// native compile of the RN/Expo modules for the three unused ones is the single
// largest chunk of wall-clock here — minutes, for an APK that is installed on
// exactly one x86_64 emulator and then thrown away.
const abi = process.env.E2E_ANDROID_ABI || 'x86_64';
const gradleArgs = ['assembleRelease', `-PreactNativeArchitectures=${abi}`, '--no-daemon'];
const [gradleCmd, gradleCmdArgs] = ownScope('./gradlew', gradleArgs);
run(gradleCmd, gradleCmdArgs, ANDROID);

// What scripts/build-android-e2e-js.mjs checks before it puts other JavaScript in this APK.
writeFileSync(`${APK}.native`, `${nativeMark()}\n`);
console.log(`[android-e2e-apk] emulator host baked in: ${EMULATOR_HOST}`);
console.log(APK);
