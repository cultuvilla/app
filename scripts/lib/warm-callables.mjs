/**
 * Loads the Functions emulator's worker for each callable a run's flows wait
 * on, before the first flow, so no flow's UI wait pays for a worker boot.
 *
 * The emulator starts a worker per function on its first call. On a loaded
 * macOS runner that call queued 53 s and outlasted flow 12's 60 s wait for
 * "Enviado a" (ios-e2e 44826311824), while the next, warm call took 2.6 s.
 * Production cold starts take seconds, so warming hides nothing a user sees;
 * the flows still make every real call.
 *
 * Booting the worker is not enough. A warm call the callable protocol rejected
 * (a body with no `data`) answered in ~0.1 s, and the worker it booted stayed
 * up, yet that worker's first real call still paid for the request
 * verification and the Admin SDK's first Firestore round trip: 18.3 s for
 * sendAuthOtpCode ten minutes after its warm-up (ios-e2e 46299996779, flow 11).
 * Over 12 runs a worker's first real call averaged 5.4 s and later ones 1.5 s.
 * So the warm call is a valid request carrying WARM_UP_HEADER, which the
 * callable seam answers, in the emulator only, with that verification and one
 * read of an empty collection instead of the handler
 * (functions/src/shared/define/emulatorWarmUp.ts): no handler runs, nothing
 * is written.
 * Warming is best effort: a failure is announced and the run goes on, slower.
 *
 * Warming once does not hold, because the macOS runner swaps: about 1.35 GB of
 * swap was in use and paging the whole run (runner-cpu.log, ios-e2e
 * 48280140824), so an idle worker is paged out and its next call pages it back
 * in. Over 20 ios-e2e runs a call's latency followed its worker's idle time:
 * under a minute, 0.9 s on average and never over 10 s; idle 15 min or more,
 * 5.9 s and up to 33 s, warmed or not. So while a flow runs, startKeepAlive
 * pings the callables it waits on, which keeps their workers resident.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Every callable here is defined in the functions' default region. */
export const WARM_REGION = 'us-central1';

/** functions/src/shared/define/emulatorWarmUp.ts `WARM_UP_HEADER`. */
export const WARM_UP_HEADER = 'x-cultuvilla-warm-up';

/** Under a minute idle, no call took over 10 s; this keeps well inside that. */
export const KEEP_ALIVE_INTERVAL_MS = 20_000;

const SELF = fileURLToPath(import.meta.url);

/** `apps/mobile/e2e/native/callables.json`: flow file → callables it waits on. */
export function readFlowCallables(suiteDir) {
  return JSON.parse(readFileSync(path.join(suiteDir, 'callables.json'), 'utf8')).flows;
}

/** The callables `flows` wait on, each once, in first-use order. */
export function callablesToWarm(flows, flowCallables) {
  return [...new Set(flows.flatMap((flow) => flowCallables[flow] ?? []))];
}

/**
 * Calls each callable once, one at a time: in parallel the worker boots would
 * compete for the runner's three cores and each take as long as the 53 s
 * they are meant to remove from a flow.
 */
export async function warmCallables({
  label,
  names,
  host,
  project,
  fetchImpl = fetch,
  log = console,
  loadBudgetMs = 120_000,
  retryDelayMs = 2_000,
}) {
  if (names.length === 0) return { warmed: [], failed: [] };
  if (!host) {
    log.warn(`[${label}] !! no Functions emulator host, so ${names.length} callable(s) start cold in their flows`);
    return { warmed: [], failed: names };
  }
  const warmed = [];
  const failed = [];
  const began = Date.now();
  for (const name of names) {
    const url = `http://${host}/${project}/${WARM_REGION}/${name}`;
    try {
      let res;
      for (;;) {
        res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', [WARM_UP_HEADER]: '1' },
          body: '{"data":null}',
          signal: AbortSignal.timeout(180_000),
        });
        // The emulator answers 404 until it has loaded the functions'
        // definitions, which can finish after its ports are already open.
        if (res.status !== 404 || Date.now() - began >= loadBudgetMs) break;
        await new Promise((r) => setTimeout(r, retryDelayMs));
      }
      // Anything but the seam's own answer means the handler path is still cold.
      const body = res.status === 200 ? await res.json().catch(() => null) : null;
      if (body?.result?.warmed === true) warmed.push(name);
      else failed.push(`${name} (HTTP ${res.status}${res.status === 200 ? ', not a warm-up answer' : ''})`);
    } catch (error) {
      failed.push(`${name} (${error.message})`);
    }
  }
  log.log(`[${label}] warmed ${warmed.length} callable worker(s) in ${Date.now() - began} ms: ${warmed.join(', ')}`);
  if (failed.length) log.warn(`[${label}] !! could not warm, so these start cold: ${failed.join(', ')}`);
  return { warmed, failed };
}

async function ping(host, project, name, fetchImpl = fetch) {
  const res = await fetchImpl(`http://${host}/${project}/${WARM_REGION}/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', [WARM_UP_HEADER]: '1' },
    body: '{"data":null}',
    signal: AbortSignal.timeout(60_000),
  });
  await res.text().catch(() => '');
  return res.status;
}

/**
 * Pings `names` every `intervalMs` from a child process, until `stop()`. A
 * child, because the suite runs each flow with spawnSync, which blocks this
 * process's own timers for the whole flow. The child also exits by itself once
 * this process is gone, so a crashed suite cannot leave it running.
 */
export function startKeepAlive({
  names,
  host,
  project,
  intervalMs = KEEP_ALIVE_INTERVAL_MS,
  spawnImpl = spawn,
}) {
  if (names.length === 0 || !host) return { child: null, stop: () => {} };
  const child = spawnImpl(
    process.execPath,
    [SELF, '--keep-alive', String(process.pid), host, project, String(intervalMs), ...names],
    { stdio: 'ignore' },
  );
  child.on?.('error', () => {});
  return {
    child,
    stop: () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    },
  };
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function keepAliveMain([parentPid, host, project, intervalMs, ...names]) {
  for (;;) {
    if (!alive(Number(parentPid))) process.exit(0);
    for (const name of names) await ping(host, project, name).catch(() => {});
    await new Promise((r) => setTimeout(r, Number(intervalMs)));
  }
}

if (process.argv[1] === SELF && process.argv[2] === '--keep-alive') await keepAliveMain(process.argv.slice(3));
