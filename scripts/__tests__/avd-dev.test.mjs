import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = new URL('../avd-dev.sh', import.meta.url).pathname;
const IMAGE = 'system-images;android-36;google_apis;x86_64';

// A fake HOME with ~/Android/Sdk holding recording stubs, run on the Linux host.
// `adb` reports boot_completed only once the stub emulator has been launched.
function linuxBox({ imageInstalled = true, emulatorDies = false } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'avd-dev-'));
  const sdk = join(home, 'Android', 'Sdk');
  const log = join(home, 'calls');
  const stub = (rel, body) => {
    const file = join(sdk, rel);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(file, 0o755);
  };
  if (imageInstalled) mkdirSync(join(sdk, 'system-images', 'android-36', 'google_apis', 'x86_64'), { recursive: true });
  stub('emulator/emulator', [
    'if [ "$1" = -list-avds ]; then exit 0; fi',
    `echo "emulator $* avd_home=$ANDROID_AVD_HOME" >> ${JSON.stringify(log)}`,
    emulatorDies ? 'exit 1' : `touch ${JSON.stringify(join(home, 'booted'))}; sleep 5`,
  ].join('\n'));
  stub('cmdline-tools/latest/bin/avdmanager', `cat >/dev/null; echo "avdmanager $* avd_home=$ANDROID_AVD_HOME" >> ${JSON.stringify(log)}; echo "Error: devices.xml missing" >&2`);
  stub('platform-tools/adb', [
    'case "$1" in',
    '  devices) echo "List of devices attached" ;;',
    `  reverse) echo "adb $*" >> ${JSON.stringify(log)} ;;`,
    `  shell) echo "adb $*" >> ${JSON.stringify(log)}; if [ -f ${JSON.stringify(join(home, 'booted'))} ]; then echo 1; fi ;;`,
    'esac',
  ].join('\n'));
  const run = (args, env = {}) => spawnSync('bash', [SCRIPT, ...args], {
    encoding: 'utf8',
    timeout: 30000,
    env: { PATH: '/usr/bin:/bin', HOME: home, AVD_DEV_HOST: 'linux', XDG_CONFIG_HOME: join(home, '.config'), ...env },
  });
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []);
  return { home, run, calls };
}

test('an unknown AVD_DEV_HOST is refused', () => {
  const r = spawnSync('bash', [SCRIPT, 'doctor'], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', AVD_DEV_HOST: 'mac' } });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /expected wsl or linux/);
});

test('on Linux, boot creates the missing AVD in ~/.android/avd and launches it', () => {
  const box = linuxBox();
  const r = box.run(['boot'], { AVD_BOOT_TIMEOUT: '20' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const avdHome = join(box.home, '.android', 'avd');
  const [create, launch] = box.calls().filter((line) => !line.startsWith('adb '));
  assert.equal(create, `avdmanager create avd --name Cultuvilla_Big --package ${IMAGE} --device pixel_7_pro avd_home=${avdHome}`);
  assert.equal(launch, `emulator @Cultuvilla_Big -no-snapshot-save avd_home=${avdHome}`);
  assert.doesNotMatch(r.stderr, /devices\.xml/, 'avdmanager\'s devices.xml noise is filtered');
});

test('the AVD home is pinned even when a desktop session sets XDG_CONFIG_HOME', () => {
  const box = linuxBox();
  box.run(['boot'], { AVD_BOOT_TIMEOUT: '20' });
  const tools = box.calls().filter((line) => !line.startsWith('adb '));
  assert.ok(tools.length === 2 && tools.every((line) => line.endsWith(`avd_home=${join(box.home, '.android', 'avd')}`)));
});

test('on Linux, an emulator that exits fails boot at once instead of waiting forever', () => {
  const box = linuxBox({ emulatorDies: true });
  const started = Date.now();
  const r = box.run(['boot'], { AVD_BOOT_TIMEOUT: '25' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /exited before booting/);
  assert.ok(Date.now() - started < 15000, 'failed well before the timeout');
});

test('on Linux, a missing system image names the sdkmanager command and creates nothing', () => {
  const box = linuxBox({ imageInstalled: false });
  const r = box.run(['boot'], { AVD_BOOT_TIMEOUT: '5' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, new RegExp(`sdkmanager --install '${IMAGE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`));
  assert.deepEqual(box.calls(), []);
});

// A base well away from any real Metro, so a dev server on this machine never
// changes the outcome.
const BASE = 42000 + Math.floor(Math.random() * 900);

// A git checkout holding a copy of avd-dev.sh, so the script's own checkout is
// one the test controls.
function checkout() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'avd-dev-checkout-')));
  mkdirSync(join(root, 'scripts'));
  mkdirSync(join(root, 'apps', 'mobile'), { recursive: true });
  copyFileSync(SCRIPT, join(root, 'scripts', 'avd-dev.sh'));
  spawnSync('git', ['init', '-q', root]);
  return root;
}

// A stand-in Metro: a process listening on `port` with its cwd in `cwd`.
function listener(port, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e',
      `require('net').createServer().listen(${port}, '127.0.0.1', () => console.log('up'))`], { cwd });
    child.once('error', reject);
    child.stdout.once('data', () => resolve(child));
  });
}

function runIn(root, box, args, env = {}) {
  return spawnSync('bash', [join(root, 'scripts', 'avd-dev.sh'), ...args], {
    encoding: 'utf8',
    timeout: 30000,
    env: { PATH: '/usr/bin:/bin', HOME: box.home, AVD_DEV_HOST: 'linux', METRO_PORT_BASE: String(BASE), ...env },
  });
}

test('open deep-links through the dev launcher\'s exp+ scheme, never the app\'s own', () => {
  const box = linuxBox();
  const r = box.run(['open'], { METRO_PORT: '8081' });
  assert.equal(r.status, 0, r.stderr);
  const start = box.calls().find((line) => line.includes('am start'));
  assert.match(start, /-d exp\+cultuvilla:\/\/expo-development-client\/\?url=http%3A%2F%2Flocalhost%3A8081$/);
});

test('METRO_PORT wins over the lookup for reverse and open', () => {
  const box = linuxBox();
  const root = checkout();
  assert.equal(runIn(root, box, ['reverse'], { METRO_PORT: '8090' }).status, 0);
  assert.ok(box.calls().includes('adb reverse tcp:8090 tcp:8090'), box.calls().join('\n'));
  runIn(root, box, ['open'], { METRO_PORT: '8090' });
  assert.match(box.calls().join('\n'), /localhost%3A8090/);
});

test('reverse and open find this checkout\'s Metro, skipping another checkout\'s on the base port', async () => {
  const box = linuxBox();
  const mine = checkout();
  const other = checkout();
  const metros = [await listener(BASE, join(other, 'apps', 'mobile')), await listener(BASE + 10, join(mine, 'apps', 'mobile'))];
  try {
    const port = String(BASE + 10);
    const r = runIn(mine, box, ['reverse']);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(box.calls().includes(`adb reverse tcp:${port} tcp:${port}`), box.calls().join('\n'));
    assert.equal(runIn(mine, box, ['open']).status, 0);
    assert.match(box.calls().join('\n'), new RegExp(`localhost%3A${port}`));
  } finally {
    metros.forEach((m) => m.kill());
  }
});

test('a worktree\'s Metro does not count as the main checkout\'s', async () => {
  const box = linuxBox();
  const main = checkout();
  const worktree = join(main, '.claude', 'worktrees', 'w');
  mkdirSync(worktree, { recursive: true });
  spawnSync('git', ['init', '-q', worktree]);
  const metro = await listener(BASE, worktree);
  try {
    const r = runIn(main, box, ['reverse']);
    assert.equal(r.status, 1);
  } finally {
    metro.kill();
  }
});

test('without METRO_PORT and no Metro from this checkout, reverse and open fail instead of guessing 8081', () => {
  const box = linuxBox();
  const root = checkout();
  for (const cmd of ['reverse', 'open']) {
    const r = runIn(root, box, [cmd]);
    assert.equal(r.status, 1, cmd);
    assert.match(r.stderr, new RegExp(`no Metro running from ${root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}; start one with`));
  }
  assert.deepEqual(box.calls(), [], 'nothing reached adb');
});
