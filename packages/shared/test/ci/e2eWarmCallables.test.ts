import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';

// The native E2E runner warms the Functions emulator's worker for every
// callable a run's flows wait on, before the first flow: a cold worker queued
// 53 s on a loaded macOS runner and outlasted flow 12's 60 s wait (ios-e2e
// 44826311824), and again after each restore, which reloads the emulator.
// A booted worker is not enough: its first real call still paid for request
// verification and the first Firestore round trip (sendAuthOtpCode 18.3 s,
// ios-e2e 46299996779), so the warm call goes through the callable seam's
// emulator-only warm-up instead of being refused by the protocol.
// These pin the warm step and the flow → callable map it reads.

const repoRoot = resolve(__dirname, '../../../..');
const read = (p: string) => readFileSync(resolve(repoRoot, p), 'utf8');
const suiteDir = resolve(repoRoot, 'apps/mobile/e2e/native');

interface WarmResult {
  warmed: string[];
  failed: string[];
}
type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  status: number;
  json?: () => Promise<unknown>;
}>;
interface FakeChild {
  exitCode: number | null;
  signalCode: string | null;
  kill: (signal: string) => void;
  on?: (event: string, cb: () => void) => void;
}
interface KeepAlive {
  child: FakeChild | ChildProcess | null;
  stop: () => void;
}
const { WARM_REGION, WARM_UP_HEADER, callablesToWarm, readFlowCallables, startKeepAlive, warmCallables } = (await import(
  pathToFileURL(resolve(repoRoot, 'scripts/lib/warm-callables.mjs')).href
)) as {
  WARM_REGION: string;
  WARM_UP_HEADER: string;
  startKeepAlive: (opts: {
    names: string[];
    host: string | undefined;
    project: string;
    intervalMs?: number;
    spawnImpl?: (cmd: string, args: string[], opts: object) => FakeChild;
  }) => KeepAlive;
  callablesToWarm: (flows: string[], map: Record<string, string[]>) => string[];
  readFlowCallables: (dir: string) => Record<string, string[]>;
  warmCallables: (opts: {
    label: string;
    names: string[];
    host: string | undefined;
    project: string;
    fetchImpl?: FetchLike;
    loadBudgetMs?: number;
    retryDelayMs?: number;
    log?: { log: (m: string) => void; warn: (m: string) => void };
  }) => Promise<WarmResult>;
};

const silent = { log: () => {}, warn: () => {} };
const warmAnswer = { status: 200, json: () => Promise.resolve({ result: { warmed: true } }) };

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.parentPath.includes('__tests__'))
    .map((e) => resolve(e.parentPath, e.name));
}

const callableSources = new Map<string, string>();
for (const file of filesUnder(resolve(repoRoot, 'functions/src'))) {
  const src = readFileSync(file, 'utf8');
  for (const m of src.matchAll(/export const (\w+) = defineCallable\b/g)) callableSources.set(m[1], src);
}

describe('the flow → callable map', () => {
  const map = readFlowCallables(suiteDir);
  const flows = readdirSync(resolve(suiteDir, 'flows')).filter((f) => f.endsWith('.yaml'));

  it('names only flows that exist, in filename order', () => {
    for (const flow of Object.keys(map)) expect(flows).toContain(flow);
    expect(Object.keys(map)).toEqual([...Object.keys(map)].sort());
  });

  it('names only callables, each defined in the region the runner warms', () => {
    expect(callableSources.size).toBeGreaterThan(10);
    expect(read('functions/src/shared/define/region.ts')).toContain(`DEFAULT_FUNCTIONS_REGION = '${WARM_REGION}'`);
    for (const [flow, names] of Object.entries(map)) {
      expect(names.length, flow).toBeGreaterThan(0);
      for (const name of names) {
        const src = callableSources.get(name);
        expect(src, `${flow}: ${name} is not a defineCallable export`).toBeDefined();
        expect(src, `${name} overrides its region`).not.toMatch(/\bregion:/);
      }
    }
  });

  // The flows whose first callable call failed a first attempt on 2026-11-20.
  it('covers the callables flows 11 and 12 timed out on', () => {
    expect(map['11-otp-login.yaml']).toEqual(expect.arrayContaining(['sendAuthOtpCode', 'verifyAuthOtpCode']));
    expect(map['12-group-avisos-chat.yaml']).toContain('sendGroupMessage');
  });
});

describe('callablesToWarm', () => {
  it("warms only this run's flows, each callable once", () => {
    const map = { 'a.yaml': ['x', 'y'], 'b.yaml': ['y', 'z'], 'c.yaml': ['w'] };
    expect(callablesToWarm(['a.yaml', 'b.yaml', 'd.yaml'], map)).toEqual(['x', 'y', 'z']);
    expect(callablesToWarm([], map)).toEqual([]);
  });
});

describe('warmCallables', () => {
  it("sends a valid request with the seam's warm-up header", async () => {
    const calls: { url: string; body: string; method: string; headers: Record<string, string> }[] = [];
    const fetchImpl: FetchLike = (url, init) => {
      calls.push({ url, body: init.body, method: init.method, headers: init.headers });
      return Promise.resolve(warmAnswer);
    };
    const result = await warmCallables({
      label: 't',
      names: ['sendGroupMessage'],
      host: '127.0.0.1:5001',
      project: 'cultuvilla-test',
      fetchImpl,
      log: silent,
    });
    expect(calls).toEqual([
      {
        url: `http://127.0.0.1:5001/cultuvilla-test/${WARM_REGION}/sendGroupMessage`,
        body: '{"data":null}',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [WARM_UP_HEADER]: '1' },
      },
    ]);
    expect(result).toEqual({ warmed: ['sendGroupMessage'], failed: [] });
  });

  it('names the header the callable seam answers, and the seam answers it only in the emulator', () => {
    const seam = read('functions/src/shared/define/emulatorWarmUp.ts');
    expect(seam).toContain(`WARM_UP_HEADER = '${WARM_UP_HEADER}'`);
    expect(seam).toMatch(/if \(!isFunctionsEmulator\(\)\) return false;/);
    expect(read('functions/src/shared/define/defineCallable.ts')).toContain('isEmulatorWarmUp(request)');
  });

  // A 400 is the protocol refusing the request: the worker booted, but the
  // handler path the flow will take is still cold, which is what failed flow 11.
  it('counts only the seam\'s answer as warmed', async () => {
    const answers: Record<string, Awaited<ReturnType<FetchLike>>> = {
      refused: { status: 400 },
      handled: { status: 200, json: () => Promise.resolve({ result: { ok: true } }) },
      warm: warmAnswer,
    };
    const fetchImpl: FetchLike = (url) => Promise.resolve(answers[url.split('/').pop() ?? '']);
    const result = await warmCallables({
      label: 't',
      names: ['refused', 'handled', 'warm'],
      host: 'h:1',
      project: 'p',
      fetchImpl,
      log: silent,
    });
    expect(result).toEqual({
      warmed: ['warm'],
      failed: ['refused (HTTP 400)', 'handled (HTTP 200, not a warm-up answer)'],
    });
  });

  it('boots one worker at a time', async () => {
    let inFlight = 0;
    let peak = 0;
    const fetchImpl: FetchLike = async () => {
      peak = Math.max(peak, ++inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return warmAnswer;
    };
    await warmCallables({ label: 't', names: ['a', 'b', 'c'], host: 'h:1', project: 'p', fetchImpl, log: silent });
    expect(peak).toBe(1);
  });

  it('reports what it could not warm and never throws', async () => {
    const fetchImpl: FetchLike = (url) =>
      url.endsWith('/gone') ? Promise.resolve({ status: 404 }) : Promise.reject(new Error('ECONNREFUSED'));
    const result = await warmCallables({
      label: 't',
      names: ['gone', 'down'],
      host: 'h:1',
      project: 'p',
      fetchImpl,
      loadBudgetMs: 0,
      log: silent,
    });
    expect(result).toEqual({ warmed: [], failed: ['gone (HTTP 404)', 'down (ECONNREFUSED)'] });
  });

  // Seen locally: the emulator opens its ports before it has loaded the
  // functions, and answers 404 meanwhile.
  it('waits out the 404s of an emulator still loading its functions', async () => {
    let calls = 0;
    const fetchImpl: FetchLike = () => Promise.resolve(++calls < 3 ? { status: 404 } : warmAnswer);
    const result = await warmCallables({
      label: 't',
      names: ['a'],
      host: 'h:1',
      project: 'p',
      fetchImpl,
      retryDelayMs: 1,
      log: silent,
    });
    expect(calls).toBe(3);
    expect(result).toEqual({ warmed: ['a'], failed: [] });
  });

  it('warms nothing without a Functions emulator', async () => {
    const result = await warmCallables({ label: 't', names: ['a'], host: undefined, project: 'p', log: silent });
    expect(result).toEqual({ warmed: [], failed: ['a'] });
  });
});

describe('startKeepAlive', () => {
  const fakeSpawn = () => {
    const spawned: { args: string[]; child: FakeChild & { kills: string[] } }[] = [];
    const spawnImpl = (_cmd: string, args: string[]) => {
      const child = {
        exitCode: null,
        signalCode: null,
        kills: [] as string[],
        kill(signal: string) {
          this.kills.push(signal);
        },
      };
      spawned.push({ args, child });
      return child;
    };
    return { spawned, spawnImpl };
  };

  it("pings only the flow's callables, and stop() kills the child", () => {
    const { spawned, spawnImpl } = fakeSpawn();
    const keepAlive = startKeepAlive({ names: ['a', 'b'], host: 'h:1', project: 'p', spawnImpl });
    expect(spawned).toHaveLength(1);
    expect(spawned[0].args.slice(1)).toEqual(['--keep-alive', String(process.pid), 'h:1', 'p', '20000', 'a', 'b']);
    keepAlive.stop();
    expect(spawned[0].child.kills).toEqual(['SIGKILL']);
  });

  it('starts nothing for a flow with no callables, or with no emulator', () => {
    const { spawned, spawnImpl } = fakeSpawn();
    startKeepAlive({ names: [], host: 'h:1', project: 'p', spawnImpl }).stop();
    startKeepAlive({ names: ['a'], host: undefined, project: 'p', spawnImpl }).stop();
    expect(spawned).toHaveLength(0);
  });

  // The real child, against a stand-in Functions emulator.
  it('pings through the warm-up path until stopped, then stops for good', async () => {
    const hits: { url: string; header: string | string[] | undefined; body: string }[] = [];
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        hits.push({ url: req.url ?? '', header: req.headers[WARM_UP_HEADER], body });
        res.setHeader('Content-Type', 'application/json');
        res.end('{"result":{"warmed":true}}');
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const host = `127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    try {
      const keepAlive = startKeepAlive({ names: ['sendGroupMessage'], host, project: 'p', intervalMs: 50 });
      const until = Date.now() + 10_000;
      while (hits.length < 3 && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
      keepAlive.stop();
      const child = keepAlive.child as ChildProcess;
      await new Promise((r) => {
        if (child.exitCode !== null || child.signalCode !== null) r(null);
        else child.once('exit', r);
      });
      expect(hits.length).toBeGreaterThanOrEqual(3);
      expect(hits[0]).toEqual({ url: `/p/${WARM_REGION}/sendGroupMessage`, header: '1', body: '{"data":null}' });
      const after = hits.length;
      await new Promise((r) => setTimeout(r, 200));
      expect(hits.length).toBe(after);
    } finally {
      server.close();
    }
  });
});

// If the suite itself dies (run() exits the process on a spawn failure, past
// any finally), the child must not outlive it.
it('a keep-alive child exits by itself once the suite process is gone', async () => {
  const deadPid = spawnSync(process.execPath, ['-e', '']).pid;
  const child = spawn(
    process.execPath,
    [resolve(repoRoot, 'scripts/lib/warm-callables.mjs'), '--keep-alive', String(deadPid), '127.0.0.1:9', 'p', '50', 'a'],
    { stdio: 'ignore' },
  );
  const code = await new Promise((r) => child.once('exit', r));
  expect(code).toBe(0);
});

describe('the suite loop', () => {
  const lib = read('scripts/lib/maestro-suite.mjs');
  const body = lib.slice(lib.indexOf('export async function runMaestroSuite'));
  const loop = body.indexOf('for (const [index, name] of flows.entries())');

  it("warms the planned flows' callables before the first flow", () => {
    const helper = body.indexOf('const functionsEmulator = {');
    expect(helper).toBeGreaterThan(-1);
    expect(body.indexOf('const warmFor = (remaining) =>')).toBeGreaterThan(helper);
    expect(loop).toBeGreaterThan(helper);
    const before = body.slice(helper, loop);
    expect(before).toContain('names: callablesToWarm(remaining, flowCallables)');
    expect(before).toContain('host: process.env.FIREBASE_FUNCTIONS_EMULATOR_HOST');
    expect(before).toContain('...functionsEmulator');
    expect(before).toContain('await warmFor(flows);');
  });

  // Resuming background triggers after a restore reloads the Functions
  // emulator, and flow 12's retry then waited 68 s on a cold sendGroupMessage
  // (ios-e2e 46188947999). So a restore is followed by warming this flow and
  // every later one.
  it('warms again, for this flow and the rest, after each restore', () => {
    const inLoop = body.slice(loop);
    const restore = inLoop.indexOf('await restoreAttemptStart(');
    const rewarm = inLoop.indexOf('await warmFor(flows.slice(index));');
    expect(restore).toBeGreaterThan(-1);
    expect(rewarm).toBeGreaterThan(restore);
    expect(rewarm).toBeLessThan(inLoop.indexOf('status = run('));
  });

  // A keep-alive that outlived its flow would ping the previous flow's
  // callables through the next one, and a flow that times out returns from
  // run() like any other failure does: stop() must sit in a finally around it.
  it("keeps each flow's own callables alive while it runs, and always stops", () => {
    const inLoop = body.slice(loop);
    const start = inLoop.indexOf('const keepAlive = startKeepAlive({ names: flowCallables[name] ?? []');
    const tryAt = inLoop.indexOf('try {', start);
    const runAt = inLoop.indexOf('status = run(');
    const finallyAt = inLoop.indexOf('} finally {', runAt);
    expect(start).toBeGreaterThan(-1);
    expect(tryAt).toBeGreaterThan(start);
    expect(runAt).toBeGreaterThan(tryAt);
    expect(finallyAt).toBeGreaterThan(runAt);
    expect(inLoop.slice(finallyAt, finallyAt + 60)).toContain('keepAlive.stop();');
  });
});
