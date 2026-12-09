/**
 * The platform-neutral half of the native E2E runners
 * (scripts/run-android-e2e.mjs, scripts/run-ios-e2e.mjs): one Maestro suite,
 * run flow by flow, with an announced quarantine.
 *
 * Each runner owns its device — proving one is attached, installing the build —
 * and its quarantine, since a flow can fail on one platform's transport and
 * pass on the other's. Everything after that is identical, and lives here so the
 * two gates cannot drift into meaning different things by "green".
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { emulatorTargets, restoreSnapshot, takeSnapshot } from './emulator-snapshot.mjs';
import { callablesToWarm, readFlowCallables, startKeepAlive, warmCallables } from './warm-callables.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SUITE_DIR = path.join(ROOT, 'apps', 'mobile', 'e2e', 'native');
const FLOWS_DIR = path.join(SUITE_DIR, 'flows');

export const MAESTRO = process.env.MAESTRO_BIN || 'maestro';

// What a flow picks in the OS photo picker. The deep flows set every field,
// images included, and a picker with nothing in it can only be cancelled. Two,
// so an edit can swap one for the other. Committed seed art, not new binaries.
export const PICKER_IMAGES = ['aranjuez-cover-1.jpg', 'admin-avatar.jpg'].map((f) =>
  path.join(ROOT, 'scripts', 'data', 'seed-fixtures', 'demo_1', 'images', f),
);

// Maestro installs a driver on the device and connects to it. Its default
// startup budget is tight enough that a cold or loaded device — a CI runner's
// software-rendered AVD, a first-boot Simulator, or a Windows-hosted AVD reached
// across a WSL2 adb bridge — loses the race and dies with an opaque driver
// timeout that reads like a broken flow. Give it room unless the caller has
// already said otherwise.
export const MAESTRO_ENV = {
  ...process.env,
  MAESTRO_DRIVER_STARTUP_TIMEOUT: process.env.MAESTRO_DRIVER_STARTUP_TIMEOUT || '180000',
};

// Backend state a flow creates and must undo, and that nothing else heals: the
// seed never writes these docs, so re-seeding leaves them. A flow undoes its
// own in `onFlowComplete`, but that never runs when the Maestro process dies.
// A leftover update wall (95) would block the whole app; a leftover block (41)
// would hide the admin's comments from the attendee. Platform-neutral: these
// live in the emulator, not on the device.
const LEFTOVER_DOCS = ['config/appVersion', 'users/e2e-user/blockedUsers/e2e-admin'];

async function deleteLeftoverDocs(label) {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) return;
  const project = process.env.E2E_FIREBASE_PROJECT || process.env.GCLOUD_PROJECT || 'cultuvilla-test';
  for (const doc of LEFTOVER_DOCS) {
    const url = `http://${host}/v1/projects/${project}/databases/(default)/documents/${doc}`;
    const res = await fetch(url, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
    if (!res.ok) {
      console.error(`[${label}] could not reset ${doc}: HTTP ${res.status}; stopping the run.`);
      process.exit(1);
    }
  }
}

export function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

// A Maestro call must end, pass or fail. On iOS its XCTest driver can wedge —
// shard 1 of an early sharded run threw `deviceInfo … 500` and then sat until
// the job's 75-minute timeout, so its six flows reported nothing at all. Kill
// a call that outlives this and count it as a failure; the next flow gets a
// fresh Maestro.
export const MAESTRO_CALL_TIMEOUT_MS = Number(process.env.E2E_FLOW_TIMEOUT_MS || 15 * 60_000);

// Flows that pass slower than the cap, each with its own. Granted per flow:
// raised for the suite, a hang anywhere would hold every attempt on every shard
// that much longer. Flow 13 passes on iOS in 14–15 minutes, so 15 killed it in
// its own cleanup, and the retry then found the driver unreachable (ios-e2e
// 43481140813, 43481145635). Flows 80 and 81 pass in 9–10.5 minutes, but on a
// runner running everything about 1.5 times slower they reached 15 and were
// killed one step from the end, and each retry then found the driver
// unreachable (ios-e2e 46299996779).
export const FLOW_TIMEOUT_OVERRIDES_MS = new Map([
  ['13-group-cuota-socios.yaml', 20 * 60_000],
  ['80-news-lifecycle.yaml', 20 * 60_000],
  ['81-place-lifecycle.yaml', 20 * 60_000],
]);

export function flowTimeoutMs(name) {
  return Math.max(MAESTRO_CALL_TIMEOUT_MS, FLOW_TIMEOUT_OVERRIDES_MS.get(name) ?? 0);
}

export function run(label, cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { stdio: 'inherit', cwd: ROOT, killSignal: 'SIGKILL', ...opts });
  if (res.error?.code === 'ETIMEDOUT') {
    console.error(`[${label}] ${cmd} ran past ${opts.timeout / 1000}s and was killed`);
    return 1;
  }
  if (res.error) {
    console.error(`[${label}] failed to spawn ${cmd}: ${res.error.message}`);
    process.exit(1);
  }
  return res.status ?? 1;
}

/**
 * Run the flows IN FILENAME ORDER, one `maestro test` per flow, and exit.
 *
 * Maestro's workspace mode does not guarantee the order it discovers flows in,
 * and this suite depends on it: 21 organizes what 20 signed up. A reshuffle
 * would turn a healthy suite red for reasons that have nothing to do with the
 * app. Driving the order here also gives one JUnit report per flow, so a CI
 * failure names the flow instead of the workspace.
 *
 * A failing flow does NOT stop the run: the rest of the suite is still worth
 * knowing about, and a cascade (22 failing because 20 did) is itself the
 * diagnosis.
 *
 * `quarantined` maps a flow file to the reason it is held OUT of the gate. A
 * quarantine is a coverage cut, so it is announced on every run and named in the
 * summary: a suite that silently shrank reads as "everything passed", which is
 * worse than a red lane. A selection still runs a quarantined flow explicitly,
 * so chasing one needs no edit.
 *
 * `flow` optionally narrows the run to some flows — see `selectFlows`.
 * `shard` (`i/N`) runs this machine's slice of them — see `shardFlows`.
 * `retries` re-runs a failed flow that many times; one that passes only on a
 * retry is reported as FLAKY by name, never silently. Each retry starts from the
 * emulator data the first attempt started from (scripts/lib/emulator-snapshot.mjs),
 * never from what the failed attempt left; without the emulators to restore,
 * there is no retry.
 * Before the first flow, the callables the planned flows wait on are warmed
 * (scripts/lib/warm-callables.mjs), so a worker boot never lands in a UI wait.
 * A restore warms again: it pauses and resumes background triggers, and the
 * resume reloads the Functions emulator, which drops every warm worker.
 * While each flow runs, its own callables are pinged to stay resident, since
 * the macOS runner swaps idle workers out.
 * `beforeEachFlow` runs before every flow: platform-specific state that
 * Maestro's `clearState` does not reach. Leftover backend docs are reset for
 * every platform here.
 */
export async function runMaestroSuite({
  label,
  device,
  quarantined,
  flow,
  reportDir,
  env = MAESTRO_ENV,
  beforeEachFlow = () => {},
  shard = process.env.E2E_SHARD,
  retries = 0,
}) {
  mkdirSync(reportDir, { recursive: true });
  const { flows, skipped } = planFlows({ label, quarantined, flow, shard });
  startPollPauseServer();

  for (const name of skipped) {
    console.warn(`\n[${label}] !! QUARANTINED, NOT RUN: ${name}`);
    console.warn(`[${label}]    ${quarantined.get(name)}`);
  }

  const flowCallables = readFlowCallables(SUITE_DIR);
  const functionsEmulator = {
    host: process.env.FIREBASE_FUNCTIONS_EMULATOR_HOST,
    project: process.env.E2E_FIREBASE_PROJECT || process.env.GCLOUD_PROJECT || 'cultuvilla-test',
  };
  const warmFor = (remaining) =>
    warmCallables({ label, names: callablesToWarm(remaining, flowCallables), ...functionsEmulator });
  await warmFor(flows);

  const failed = [];
  const flaky = [];
  const emulators = retries > 0 ? emulatorTargets() : null;
  if (retries > 0 && !emulators) {
    console.warn(`[${label}] !! no emulators to restore between attempts, so a failed flow is not retried`);
  }
  for (const [index, name] of flows.entries()) {
    let status = 1;
    let start = null;
    for (let attempt = 1; attempt <= 1 + (emulators ? retries : 0) && status !== 0; attempt++) {
      const retry = attempt > 1 ? ` (retry ${attempt - 1}/${retries})` : '';
      console.log(`\n[${label}] ─── ${name}${retry} ───`);
      await beforeEachFlow(name);
      if (attempt > 1) {
        await restoreAttemptStart(label, emulators, start);
        // Flow 12's retry waited 68 s for sendGroupMessage after a restore had
        // reloaded the emulator and outlasted its 60 s wait (ios-e2e 46188947999).
        await warmFor(flows.slice(index));
      }
      await deleteLeftoverDocs(label);
      if (emulators && attempt === 1) start = await takeSnapshot(emulators);
      // Keeps this flow's callable workers from being swapped out while it
      // runs (scripts/lib/warm-callables.mjs). Stopped in `finally`, so a flow
      // that times out or throws never leaves it pinging into the next one.
      const keepAlive = startKeepAlive({ names: flowCallables[name] ?? [], ...functionsEmulator });
      try {
        status = run(
          label,
          MAESTRO,
          [
            '--device',
            device,
            'test',
            path.join(FLOWS_DIR, name),
            '--format',
            'junit',
            '--output',
            path.join(reportDir, `${name.replace(/\.yaml$/, '')}${attempt > 1 ? `.retry${attempt - 1}` : ''}.xml`),
          ],
          { env, timeout: flowTimeoutMs(name) },
        );
      } finally {
        keepAlive.stop();
      }
      if (status === 0 && attempt > 1) flaky.push(name);
    }
    if (status !== 0) failed.push(name);
  }

  const quarantineNote = skipped.length
    ? ` (${skipped.length} quarantined and NOT run: ${skipped.join(', ')})`
    : '';
  // A flow that needed its retry passed, but it is not healthy: name it on
  // every run, like a quarantine, so flakiness is visible rather than absorbed.
  const flakyNote = flaky.length ? ` (${flaky.length} FLAKY, passed only on retry: ${flaky.join(', ')})` : '';
  for (const name of flaky) console.warn(`[${label}] !! FLAKY, passed only on retry: ${name}`);

  if (failed.length > 0) {
    console.error(`\n[${label}] ${failed.length}/${flows.length} flow(s) failed:`);
    for (const name of failed) console.error(`  - ${name}`);
    if (quarantineNote) console.error(`[${label}]${quarantineNote}`);
    if (flakyNote) console.error(`[${label}]${flakyNote}`);
    process.exit(1);
  }
  console.log(`\n[${label}] all ${flows.length} flow(s) passed${quarantineNote}${flakyNote}`);
  process.exit(0);
}

async function restoreAttemptStart(label, emulators, start) {
  const began = Date.now();
  const stats = { clears: 0, writes: 0, cancelled: 0 };
  const attempts = () =>
    `${stats.clears} clear(s), ${stats.writes} batchWrite(s), ${stats.cancelled} answered 499`;
  try {
    await restoreSnapshot(emulators, start, stats);
  } catch (error) {
    console.error(`[${label}] emulator restore failed after ${attempts()}`);
    throw error;
  }
  console.log(
    `[${label}] emulator data restored to this flow's start (${start.documents.length} docs, ` +
      `${start.accounts.length} accounts) in ${Date.now() - began} ms: ${attempts()}`,
  );
}

/**
 * Starts scripts/lib/poll-pause-server.mjs for the flows' backend assertions to
 * pause on between polls (see that file), and stops it when this process
 * exits. Detached from nothing: it dies with the run.
 */
function startPollPauseServer() {
  const server = spawn(process.execPath, [path.join(ROOT, 'scripts', 'lib', 'poll-pause-server.mjs')], {
    stdio: 'ignore',
  });
  process.on('exit', () => server.kill());
}

/**
 * Which flows this run executes, and which quarantined ones it holds out —
 * after the selection (`flow`) and this machine's shard. Exits on a stale
 * quarantine entry or a selection naming no flow. Exported so a runner can
 * skip its device setup when its shard has nothing to run.
 */
export function planFlows({ label, quarantined, flow, shard = process.env.E2E_SHARD, quiet = false }) {
  const discovered = readdirSync(FLOWS_DIR)
    .filter((f) => f.endsWith('.yaml'))
    .sort();

  // An entry that no longer matches a file is a stale quarantine — fail rather
  // than let it rot into a line nobody can act on.
  for (const name of quarantined.keys()) {
    if (!discovered.includes(name)) {
      console.error(`[${label}] quarantine names a flow that does not exist: ${name}`);
      process.exit(1);
    }
  }

  const selection = flow ? selectFlows(discovered, flow) : null;
  if (selection?.unknown.length) {
    console.error(`[${label}] no flow matches: ${selection.unknown.join(', ')}`);
    console.error(`[${label}] available: ${discovered.join(', ')}`);
    process.exit(1);
  }
  const skipped = selection ? [] : discovered.filter((f) => quarantined.has(f));
  const selected = selection ? selection.flows : discovered.filter((f) => !quarantined.has(f));
  if (selection && !quiet) console.log(`[${label}] running a selection: ${selected.join(', ')}`);
  const flows = shard ? shardFlows(selected, shard) : selected;
  if (shard && !quiet) console.log(`[${label}] shard ${shard}: ${flows.join(', ') || '(no flows)'}`);
  return { flows, skipped };
}

/**
 * Resolve a comma-separated selection (`20,21` / `20-registration-signup` /
 * `20-registration-signup.yaml`) against the discovered flow files. Returned in
 * FILENAME order whatever order it was typed in, since the suite's pairs depend
 * on it (21 organizes what 20 signed up — select both to run 21). A token
 * that matches nothing is reported rather than dropped: a typo that quietly ran
 * zero flows would read as a pass.
 */
export function selectFlows(discovered, selection) {
  const tokens = selection
    .split(',')
    .map((t) => t.trim().replace(/\.yaml$/, ''))
    .filter(Boolean);
  const picked = new Set();
  const unknown = [];
  for (const token of tokens) {
    const matches = discovered.filter(
      (f) => f === `${token}.yaml` || (/^\d+$/.test(token) && f.startsWith(`${token}-`)),
    );
    if (matches.length === 0) unknown.push(token);
    for (const m of matches) picked.add(m);
  }
  return { flows: discovered.filter((f) => picked.has(f)), unknown };
}

/**
 * Minutes each flow takes on the iOS Simulator, its first attempt passing:
 * the mean of ios-e2e runs 45048382918, 45107105077, 45121559236, 45121565814
 * and 45145495514 (2026-11-22/23). Only `shardFlows` reads them, to balance the
 * shards by time. Balanced by flow count, shard 4 carried ~76 min of flows to
 * the others' ~58-60 and ran into the job's 120-min cap. A flow missing here
 * counts as DEFAULT_FLOW_MINUTES; re-measure when a shard drifts.
 */
export const DEFAULT_FLOW_MINUTES = 5;
export const FLOW_MINUTES = new Map([
  ['00-anonymous-deep-link.yaml', 2],
  ['10-login-and-profile.yaml', 1],
  ['11-otp-login.yaml', 3],
  ['12-group-avisos-chat.yaml', 10],
  ['13-group-cuota-socios.yaml', 14],
  ['14-group-tasks.yaml', 7],
  ['15-group-cosateca.yaml', 9],
  ['20-registration-signup.yaml', 8],
  ['21-registration-organize.yaml', 4],
  ['23-seat-claim.yaml', 4],
  ['30-village-join.yaml', 2],
  ['31-village-settings.yaml', 9],
  ['32-village-roles.yaml', 3],
  ['33-village-fiestas.yaml', 6],
  ['40-entity-comments.yaml', 2],
  ['41-report-and-block.yaml', 2],
  ['50-onboarding-complete-profile.yaml', 9],
  ['51-own-profile.yaml', 6],
  ['52-feed-discovery.yaml', 3],
  ['53-vocabulary.yaml', 6],
  ['54-dependents.yaml', 11],
  ['60-event-create.yaml', 10],
  ['62-event-permissions.yaml', 2],
  ['63-private-event-feed.yaml', 2],
  ['64-event-edit.yaml', 11],
  ['65-event-private-and-cancel.yaml', 3],
  ['66-event-recurring.yaml', 7],
  ['67-event-repeat-next-year.yaml', 5],
  ['70-org-create-approve-join.yaml', 8],
  ['71-organizer-request-approval.yaml', 5],
  ['72-org-join-request.yaml', 4],
  ['73-org-invite-link.yaml', 2],
  ['74-org-edit-and-members.yaml', 10],
  ['75-comision-de-festejos.yaml', 5],
  ['80-news-lifecycle.yaml', 9],
  ['81-place-lifecycle.yaml', 9],
  ['82-barrio-lifecycle.yaml', 5],
  ['84-history-create.yaml', 8],
  ['85-history-edit.yaml', 10],
  ['90-content-soft-hide.yaml', 2],
  ['91-delete-account-blockers.yaml', 1],
  ['92-settings-and-delete-account.yaml', 3],
  ['93-place-burials.yaml', 8],
  ['95-app-version-gate.yaml', 1],
]);

export function flowMinutes(name) {
  return FLOW_MINUTES.get(name) ?? DEFAULT_FLOW_MINUTES;
}

/**
 * This machine's slice of `flows` for `shard` = `i/N` (1-based), so N machines
 * can each run part of the suite against their own emulators and seed.
 *
 * Flows travel in GROUPS that share a tens digit, never alone: within a group
 * order is load-bearing (21 organizes what 20 signed up; 95 must run after
 * every other 9x flow), while each shard starts from a fresh seed, so a group
 * split across machines would lose its earlier half. Groups go longest-first
 * (FLOW_MINUTES) to the shard with the fewest minutes so far (lowest index on a
 * tie) — deterministic, so a shard always means the same flows for the same
 * suite.
 */
export function shardFlows(flows, shard) {
  const match = /^(\d+)\/(\d+)$/.exec(String(shard).trim());
  const index = Number(match?.[1]);
  const total = Number(match?.[2]);
  if (!match || total < 1 || index < 1 || index > total) {
    throw new Error(`E2E_SHARD must be i/N with 1 <= i <= N, got "${shard}"`);
  }
  const groups = new Map();
  for (const flow of flows) {
    const key = flow.charAt(0);
    groups.set(key, [...(groups.get(key) ?? []), flow]);
  }
  const minutes = (group) => group.reduce((sum, flow) => sum + flowMinutes(flow), 0);
  const loads = Array.from({ length: total }, () => ({ flows: [], minutes: 0 }));
  const ordered = [...groups.entries()].sort(
    ([ka, a], [kb, b]) => minutes(b) - minutes(a) || ka.localeCompare(kb),
  );
  for (const [, group] of ordered) {
    const lightest = loads.reduce((best, load, i) => (load.minutes < loads[best].minutes ? i : best), 0);
    loads[lightest].flows.push(...group);
    loads[lightest].minutes += minutes(group);
  }
  return [...loads[index - 1].flows].sort();
}
