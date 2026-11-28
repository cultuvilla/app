import { mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import config from '../app.config';

// The EAS account + project this repo builds into. Pinned as literals rather
// than read from the environment: EAS_PROJECT_ID would be machine-global, and
// the dev machines also check out ordago-apps (owner `ordago-apps`). A stray
// export in a shell profile would have silently pointed one repo's builds at
// the other's EAS project — `owner` + `projectId` in the file make the routing
// per-repo by construction.
const EAS_OWNER = 'cultuvilla.app';
const EAS_PROJECT_ID = '53188e5f-c5a1-4b1c-a009-44108826d54d';

// The Apple teams the app ships under. Not a secret — they are served publicly
// in every app's apple-app-site-association. Both are listed while the app moves
// from Jaime's team to Álvaro's (docs/plans/ongoing/apple-team-transfer.md):
// installed builds stay signed by the old team until each user updates.
const APPLE_TEAM_IDS = ['78RB67NT38', '8HWS4483VD'];

describe('app.config EAS identity', () => {
  it('pins the owning EAS account', () => {
    expect(config.owner).toBe(EAS_OWNER);
  });

  it('pins the EAS project id as a literal, not from the environment', () => {
    expect(config.extra?.['eas']).toMatchObject({ projectId: EAS_PROJECT_ID });

    // Matches env *usage*, not the prose in the comment above the pin.
    const source = readFileSync(join(__dirname, '..', 'app.config.ts'), 'utf8');
    expect(source).not.toMatch(/process\.env\[?['"`]EAS_PROJECT_ID/);
  });
});

describe('native Firebase on iOS', () => {
  // SPM + static frameworks aborts `pod install`; the first iOS build after the
  // native SDKs landed failed exactly there. Both settings must hold together.
  it('links static frameworks with Firebase resolved through CocoaPods, not SPM', () => {
    const plugins = (config.plugins ?? []) as (string | [string, unknown])[];
    const options = (name: string) => plugins.find((p) => Array.isArray(p) && p[0] === name)?.[1];
    expect(options('expo-build-properties')).toMatchObject({ ios: { useFrameworks: 'static' } });
    expect(options('@react-native-firebase/app')).toEqual({ ios: { disableSPM: true } });
  });

  // The App Check plugin registers the native provider factory in the
  // AppDelegate; without it iOS never attests. The App Attest entitlement stays
  // out: EAS cannot sync that capability through the App Store Connect API, so
  // declaring it fails the archive (the plugins comment in app.config.ts).
  it('registers App Check without the App Attest entitlement', () => {
    expect(config.plugins).toContain('@react-native-firebase/app-check');
    expect(config.ios?.entitlements ?? {}).not.toHaveProperty(
      'com.apple.developer.devicecheck.appattest-environment',
    );
  });
});

describe('native crash reporting', () => {
  // Without the Gradle plugin Android still links the SDK but ships no build id,
  // and the app aborts at launch (expo-native-rebuild skill, symptom 4).
  it('wires the Crashlytics Gradle plugin alongside the Android Firebase config', () => {
    expect(config.android?.googleServicesFile).toBeDefined();
    expect(config.plugins).toContain('@react-native-firebase/crashlytics');
  });

  // globalHandlers reports every uncaught JS error through captureError; the
  // SDK's own report would file it twice and log analytics outside consent.
  it("leaves uncaught JS errors to captureError, not the SDK's own handler", () => {
    const firebaseJson = JSON.parse(readFileSync(join(__dirname, '../firebase.json'), 'utf8'));
    expect(firebaseJson['react-native']).toMatchObject({
      crashlytics_is_error_generation_on_js_crash_enabled: false,
      analytics_auto_collection_enabled: false,
    });
  });
});

describe('apple-app-site-association', () => {
  const envs = ['dev', 'beta', 'prod'] as const;
  const bundleIdPerEnv = {
    dev: 'com.cultuvilla.app.dev',
    beta: 'com.cultuvilla.app.beta',
    prod: 'com.cultuvilla.app',
  } as const;

  it.each(envs)('carries both Apple Team IDs for %s', (env) => {
    const path = join(__dirname, '..', '..', '..', 'web', 'well-known', env, 'apple-app-site-association');
    const aasa = JSON.parse(readFileSync(path, 'utf8'));

    const appIDs = aasa.applinks.details.map((d: { appID: string }) => d.appID);
    for (const teamId of APPLE_TEAM_IDS) expect(appIDs).toContain(`${teamId}.${bundleIdPerEnv[env]}`);
  });
});

// The E2E auth bypass used to be structurally unable to reach a store binary
// because the fixture-login seam was web-only. The native (Maestro) driver
// removed that wall, so app.config.ts became the wall instead: it refuses to
// evaluate at all for a non-dev env with the flag set. This test is what keeps
// that refusal from being quietly deleted.
describe('E2E emulator flag guard', () => {
  const load = (env: string | undefined, flag: string | undefined) => {
    const prevEnv = process.env['APP_ENV'];
    const prevFlag = process.env['USE_FIREBASE_EMULATOR'];
    if (env === undefined) delete process.env['APP_ENV'];
    else process.env['APP_ENV'] = env;
    if (flag === undefined) delete process.env['USE_FIREBASE_EMULATOR'];
    else process.env['USE_FIREBASE_EMULATOR'] = flag;
    try {
      jest.isolateModules(() => {
        require('../app.config');
      });
    } finally {
      if (prevEnv === undefined) delete process.env['APP_ENV'];
      else process.env['APP_ENV'] = prevEnv;
      if (prevFlag === undefined) delete process.env['USE_FIREBASE_EMULATOR'];
      else process.env['USE_FIREBASE_EMULATOR'] = prevFlag;
    }
  };

  it.each(['beta', 'prod'])('refuses to build a %s bundle with the bypass armed', (env) => {
    expect(() => load(env, '1')).toThrow(/USE_FIREBASE_EMULATOR=1/);
  });

  it('allows the dev bundle the E2E jobs actually build', () => {
    expect(() => load('dev', '1')).not.toThrow();
  });

  it.each(['dev', 'beta', 'prod'])('never blocks an ordinary %s build', (env) => {
    expect(() => load(env, undefined)).not.toThrow();
  });

  it('surfaces the flag as extra.useEmulator only when armed', () => {
    expect(config.extra?.['useEmulator']).toBe(false);
  });
});

// The iOS E2E build re-points the native SDK at the emulators' test project
// with a generated plist (scripts/lib/e2e-build-env.mjs). The override must be
// inert unless the bypass is armed, or a stray env var could swap the Firebase
// project of a real build.
describe('E2E native Firebase config override', () => {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-plist-'));
  const plist = join(dir, 'GoogleService-Info.plist');
  writeFileSync(plist, '<plist/>');

  const iosConfigFile = (flag: string | undefined): unknown => {
    const keys = ['APP_ENV', 'USE_FIREBASE_EMULATOR', 'E2E_GOOGLE_SERVICE_INFO_FILE'] as const;
    const prev = keys.map((k) => process.env[k]);
    process.env['APP_ENV'] = 'dev';
    process.env['E2E_GOOGLE_SERVICE_INFO_FILE'] = plist;
    if (flag === undefined) delete process.env['USE_FIREBASE_EMULATOR'];
    else process.env['USE_FIREBASE_EMULATOR'] = flag;
    let loaded: typeof config | undefined;
    try {
      jest.isolateModules(() => {
        loaded = require('../app.config').default;
      });
    } finally {
      keys.forEach((k, i) => {
        const value = prev[i];
        if (value === undefined) delete process.env[k];
        else process.env[k] = value;
      });
    }
    return loaded?.ios?.googleServicesFile;
  };

  it('uses the generated plist in an armed build', () => {
    expect(iosConfigFile('1')).toBe(plist);
  });

  it('ignores it in an ordinary build', () => {
    expect(iosConfigFile(undefined)).toBe('./google-services/dev/GoogleService-Info.plist');
  });
});

describe('universal link paths', () => {
  it('claims every path except sign-in and the view beacon, since URLs start with the pueblo slug', () => {
    for (const env of ['dev', 'beta', 'prod'] as const) {
      const path = join(__dirname, '..', '..', '..', 'web', 'well-known', env, 'apple-app-site-association');
      const aasa = JSON.parse(readFileSync(path, 'utf8'));
      for (const detail of aasa.applinks.details) {
        expect(detail.paths).toEqual(['NOT /entrar', 'NOT /entrar/*', 'NOT /_v/*', '*']);
      }
    }
  });
});

// The dev login buttons carry a real password in `extra`, which ships in every
// bundle's manifest. This gate is what keeps it out of beta/prod builds.
describe('dev login gate', () => {
  type DevLogin = { emails: string[]; password: string } | null;
  const VARS = ['APP_ENV', 'DEV_LOGIN_EMAILS', 'DEV_LOGIN_PASSWORD'] as const;

  const loadDevLogin = (vars: Partial<Record<(typeof VARS)[number], string>>): DevLogin => {
    const prev = Object.fromEntries(VARS.map((k) => [k, process.env[k]]));
    for (const k of VARS) {
      const v = vars[k];
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    let devLogin: DevLogin = null;
    try {
      jest.isolateModules(() => {
        const loaded = require('../app.config').default as typeof config;
        devLogin = (loaded.extra?.['devLogin'] ?? null) as DevLogin;
      });
    } finally {
      for (const k of VARS) {
        if (prev[k] === undefined) delete process.env[k];
        else process.env[k] = prev[k];
      }
    }
    return devLogin;
  };

  const BOTH = { DEV_LOGIN_EMAILS: 'a@x.dev', DEV_LOGIN_PASSWORD: 'pw' };

  it.each(['beta', 'prod'])('never carries dev credentials into a %s bundle', (env) => {
    expect(loadDevLogin({ APP_ENV: env, ...BOTH })).toBeNull();
  });

  it('wires the accounts into a dev bundle', () => {
    expect(loadDevLogin({ APP_ENV: 'dev', ...BOTH })).toEqual({ emails: ['a@x.dev'], password: 'pw' });
  });

  it.each([
    ['emails', { DEV_LOGIN_EMAILS: 'a@x.dev' }],
    ['password', { DEV_LOGIN_PASSWORD: 'pw' }],
  ])('stays off in dev when only the %s are set', (_, vars) => {
    expect(loadDevLogin({ APP_ENV: 'dev', ...vars })).toBeNull();
  });

  it('tolerates whitespace and a trailing comma in the email list', () => {
    const devLogin = loadDevLogin({
      APP_ENV: 'dev',
      DEV_LOGIN_EMAILS: ' a@x.dev, b@x.dev,',
      DEV_LOGIN_PASSWORD: 'pw',
    });
    expect(devLogin?.emails).toEqual(['a@x.dev', 'b@x.dev']);
  });
});
