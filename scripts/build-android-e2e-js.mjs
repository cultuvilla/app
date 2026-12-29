#!/usr/bin/env node
/**
 * This checkout's JavaScript inside an E2E APK built before, in about a minute
 * instead of a Gradle build. It is `commands.buildJs` of .agents/smooth.config.json:
 * a smoothness pass compares builds that differ only in their JavaScript.
 *
 *   node scripts/build-android-e2e-js.mjs <out.apk> <base.apk>
 *   node scripts/build-android-e2e-js.mjs --mark <apk>     for a whole build of this checkout that has no mark
 *
 * Everything in an APK that is not its JavaScript comes from the dependencies,
 * the native config and the images. `--mark` writes what those were, beside the
 * APK (`<apk>.native`), and a base whose mark differs from this checkout's is
 * refused: its JavaScript would run on another native side.
 *
 * The bundle is made as the release build makes it (`expo export:embed`, Hermes
 * bytecode) under the same environment as scripts/build-android-e2e-apk.mjs, so
 * it talks to the local emulators and nothing else.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOBILE, e2eBuildEnv } from './lib/e2e-build-env.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NATIVE_FILE =
  /^(pnpm-lock\.yaml$|patches\/)|^apps\/mobile\/(package\.json|app\.config\.ts|eas\.json|firebase\.json|google-services\/|plugins\/)|\.(png|jpe?g|webp|gif|svg|ttf|otf|mp[34]|wav|xml)$/;

/** One hash of every file the native side and the packed images are made from. */
export function nativeMark(root = ROOT) {
  const listed = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', 'pnpm-lock.yaml', 'patches', 'apps/mobile', 'packages'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const hash = createHash('sha256');
  for (const file of listed.split('\n').filter((name) => NATIVE_FILE.test(name) && !name.includes('/__tests__/')).sort()) {
    const full = path.join(root, file);
    if (!existsSync(full)) continue;
    hash.update(`${file}\0`).update(readFileSync(full)).update('\0');
  }
  return hash.digest('hex');
}

const fail = (message) => {
  console.error(`[android-e2e-js] ${message}`);
  process.exit(1);
};

function run(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, { stdio: 'inherit', ...options });
  if ((res.status ?? 1) !== 0) fail(`"${cmd} ${args.join(' ')}" failed`);
}

function main() {
  const args = process.argv.slice(2);
  // pnpm runs scripts from the repo root; a path is relative to where it was typed.
  const typedIn = process.env.INIT_CWD || process.cwd();
  if (args[0] === '--mark') {
    if (!args[1]) fail('--mark needs the APK that was just built from this checkout');
    const apk = path.resolve(typedIn, args[1]);
    if (!existsSync(apk)) fail(`${apk} does not exist`);
    writeFileSync(`${apk}.native`, `${nativeMark()}\n`);
    console.log(`${apk}.native`);
    return;
  }
  if (args.length !== 2) fail('usage: build-android-e2e-js.mjs <out.apk> <base.apk> | --mark <apk>');
  const out = path.resolve(typedIn, args[0]);
  const base = path.resolve(typedIn, args[1]);
  const mark = nativeMark();
  const baseMark = existsSync(`${base}.native`) ? readFileSync(`${base}.native`, 'utf8').trim() : null;
  if (baseMark !== mark) {
    fail(`${base} was not built from this checkout's dependencies, native config and images (or has no .native mark): make a whole build (pnpm app:android:e2e-apk), which writes the mark, and copy both`);
  }
  const sdk = process.env.ANDROID_HOME || path.join(os.homedir(), 'Android', 'Sdk');
  const toolsRoot = path.join(sdk, 'build-tools');
  const version = existsSync(toolsRoot)
    ? readdirSync(toolsRoot).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).at(-1)
    : null;
  if (!version) fail(`no build-tools under ${sdk} (set ANDROID_HOME)`);
  const tools = path.join(toolsRoot, version);
  // Expo's template signs a release build with the debug keystore it puts in android/,
  // the same file in every checkout. E2E_KEYSTORE names it where this one has no android/.
  const keystore = process.env.E2E_KEYSTORE || path.join(MOBILE, 'android', 'app', 'debug.keystore');
  if (!existsSync(keystore)) fail(`${keystore} is missing: a whole build leaves it there, or name one with E2E_KEYSTORE`);

  mkdirSync(path.dirname(out), { recursive: true });
  const work = mkdtempSync(`${out}.`);
  try {
    mkdirSync(path.join(work, 'assets'));
    mkdirSync(path.join(work, 'res'));
    const env = { ...e2eBuildEnv(process.env.EXPO_PUBLIC_EMULATOR_HOST || '10.0.2.2'), NODE_ENV: 'production' };
    run('pnpm', ['shared:build'], { cwd: ROOT, env });
    run(
      'npx',
      ['expo', 'export:embed', '--platform', 'android', '--dev', 'false', '--bytecode', '--reset-cache',
        '--bundle-output', path.join(work, 'assets', 'index.android.bundle'), '--assets-dest', path.join(work, 'res')],
      { cwd: MOBILE, env },
    );
    copyFileSync(base, path.join(work, 'app.apk'));
    // Stored, not compressed: the app maps the bundle from the APK.
    run('zip', ['-q', '-0', 'app.apk', 'assets/index.android.bundle'], { cwd: work });
    run(path.join(tools, 'zipalign'), ['-f', '-p', '4', path.join(work, 'app.apk'), path.join(work, 'aligned.apk')]);
    run(path.join(tools, 'apksigner'), ['sign', '--ks', keystore, '--ks-pass', 'pass:android', '--key-pass', 'pass:android',
      '--ks-key-alias', 'androiddebugkey', '--out', path.join(work, 'signed.apk'), path.join(work, 'aligned.apk')]);
    renameSync(path.join(work, 'signed.apk'), out);
    writeFileSync(`${out}.native`, `${mark}\n`);
    console.log(`Built ${out}: this checkout's JavaScript over ${base}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
