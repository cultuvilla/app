import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Running only some native E2E flows — locally (`E2E_NATIVE_FLOW=20,21`) or on
// CI (`pnpm e2e:ci:ios -f flows=20,21`) — on both platforms, through the one
// shared resolver in scripts/lib/maestro-suite.mjs.

const repoRoot = resolve(__dirname, '../../../..');
const read = (p: string) => readFileSync(resolve(repoRoot, p), 'utf8');
const discovered = readdirSync(resolve(repoRoot, 'apps/mobile/e2e/native/flows'))
  .filter((f) => f.endsWith('.yaml'))
  .sort();

interface Selection {
  flows: string[];
  unknown: string[];
}
const {
  selectFlows,
  shardFlows,
  flowTimeoutMs,
  flowMinutes,
  MAESTRO_CALL_TIMEOUT_MS,
  FLOW_TIMEOUT_OVERRIDES_MS,
  FLOW_MINUTES,
} = (await import(
  pathToFileURL(resolve(repoRoot, 'scripts/lib/maestro-suite.mjs')).href
)) as {
  selectFlows: (discovered: string[], selection: string) => Selection;
  shardFlows: (flows: string[], shard: string) => string[];
  flowTimeoutMs: (name: string) => number;
  flowMinutes: (name: string) => number;
  MAESTRO_CALL_TIMEOUT_MS: number;
  FLOW_TIMEOUT_OVERRIDES_MS: Map<string, number>;
  FLOW_MINUTES: Map<string, number>;
};

describe('selectFlows', () => {
  it('takes numeric prefixes, names and filenames alike', () => {
    expect(selectFlows(discovered, '20').flows).toEqual(['20-registration-signup.yaml']);
    expect(selectFlows(discovered, '20-registration-signup').flows).toEqual(['20-registration-signup.yaml']);
    expect(selectFlows(discovered, '20-registration-signup.yaml').flows).toEqual([
      '20-registration-signup.yaml',
    ]);
  });

  // 21 organizes what 20 signed up: typed order must not reorder the run.
  it('runs a selection in filename order, whatever order it was typed in', () => {
    expect(selectFlows(discovered, ' 21 , 20 ').flows).toEqual([
      '20-registration-signup.yaml',
      '21-registration-organize.yaml',
    ]);
  });

  // A typo that quietly ran zero flows would read as a pass.
  it('reports a token that matches nothing instead of dropping it', () => {
    expect(selectFlows(discovered, '20,nope').unknown).toEqual(['nope']);
    // A prefix is a whole number, not a leading digit: `2` is not `20-…`.
    expect(selectFlows(discovered, '2').unknown).toEqual(['2']);
  });

  it('fails the run on an unknown token', () => {
    expect(read('scripts/lib/maestro-suite.mjs')).toMatch(
      /selection\?\.unknown\.length\)[\s\S]{0,300}process\.exit\(1\)/,
    );
  });
});

describe.each(['android', 'ios'])('%s-e2e flow selection on CI', (platform) => {
  const workflow = read(`.github/workflows/${platform}-e2e.yml`);
  const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

  it('takes a `flows` input on manual dispatch, defaulting to the whole suite', () => {
    expect(workflow).toMatch(/workflow_dispatch:\s*\n\s*inputs:\s*\n\s*flows:[\s\S]*?default: ''/);
  });

  it('hands it to the runner the way a developer would locally', () => {
    expect(workflow).toContain('E2E_NATIVE_FLOW: ${{ inputs.flows }}');
    expect(read(`scripts/run-${platform}-e2e.mjs`)).toMatch(/process\.env\.E2E_NATIVE_FLOW/);
  });

  it('has a one-line dispatch shortcut', () => {
    expect(pkg.scripts[`e2e:ci:${platform}`]).toBe(`gh workflow run ${platform}-e2e.yml`);
  });
});

describe('shardFlows', () => {
  const shards = (n: number) =>
    Array.from({ length: n }, (_, i) => shardFlows(discovered, `${String(i + 1)}/${String(n)}`));

  it('covers every flow exactly once across the shards', () => {
    for (const n of [1, 2, 4]) {
      const all = shards(n).flat().sort();
      expect(all).toEqual(discovered);
    }
  });

  // Each shard starts from a fresh seed, so a split group would lose its earlier
  // half: 21 would find nothing of 20's to organize.
  it('never splits a tens-group across shards', () => {
    const four = shards(4);
    for (const shard of four) {
      for (const other of four) {
        if (shard === other) continue;
        const groups = new Set(shard.map((f) => f.charAt(0)));
        expect(other.some((f) => groups.has(f.charAt(0)))).toBe(false);
      }
    }
  });

  it('keeps filename order within a shard, and is deterministic', () => {
    for (const shard of shards(4)) expect(shard).toEqual([...shard].sort());
    expect(shards(4)).toEqual(shards(4));
  });

  // Balanced by count, shard 4 of ios-e2e carried ~76 min of flows to the
  // others' ~60 and ran into the job's 120-min cap. Placing each group, longest
  // first, on the lightest shard keeps any two shards within one group's time.
  it('balances the shards by time', () => {
    const minutes = (flows: string[]) => flows.reduce((sum, f) => sum + flowMinutes(f), 0);
    const groupMinutes = [...new Set(discovered.map((f) => f.charAt(0)))].map((digit) =>
      minutes(discovered.filter((f) => f.charAt(0) === digit)),
    );
    for (const n of [4, 5]) {
      const loads = shards(n).map(minutes);
      expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(Math.max(...groupMinutes));
    }
  });

  it('weighs only flows that exist', () => {
    for (const name of FLOW_MINUTES.keys()) expect(discovered).toContain(name);
  });

  it('gives one long flow a shard of its own rather than adding it to two short groups', () => {
    const flows = [
      '13-group-cuota-socios.yaml',
      '21-registration-organize.yaml',
      '23-seat-claim.yaml',
      '30-village-join.yaml',
      '32-village-roles.yaml',
    ];
    // By flow count 2x and 3x would split first and 13 would join 2x.
    expect(shardFlows(flows, '1/2')).toEqual(['13-group-cuota-socios.yaml']);
    expect(shardFlows(flows, '2/2')).toEqual(flows.slice(1));
  });

  it('rejects a malformed shard', () => {
    expect(() => shardFlows(discovered, '5/4')).toThrow(/E2E_SHARD/);
    expect(() => shardFlows(discovered, 'two')).toThrow(/E2E_SHARD/);
  });
});

// A wedged Maestro once held a shard until the job timed out, reporting
// nothing for six flows. Every Maestro call is bounded and a kill is a failure.
describe('a hung Maestro call is bounded', () => {
  const lib = read('scripts/lib/maestro-suite.mjs');

  it('kills a call that outlives its budget and reports it as failed', () => {
    expect(lib).toMatch(/killSignal: 'SIGKILL'/);
    expect(lib).toMatch(/ETIMEDOUT'\) \{[\s\S]{0,160}return 1;/);
  });

  it('bounds every flow, and the iOS trust step', () => {
    expect(lib).toMatch(/\{ env, timeout: flowTimeoutMs\(name\) \}/);
    expect(read('scripts/run-ios-e2e.mjs')).toMatch(/timeout: MAESTRO_CALL_TIMEOUT_MS/);
  });

  // A raised cap lets a hang in that flow eat the longer budget on every
  // attempt, so it is granted per flow, never to the suite.
  it('keeps the 15-minute cap for every flow but the named long ones', () => {
    expect(MAESTRO_CALL_TIMEOUT_MS).toBe(15 * 60_000);
    expect(flowTimeoutMs('10-auth-login.yaml')).toBe(MAESTRO_CALL_TIMEOUT_MS);
    expect(flowTimeoutMs('13-group-cuota-socios.yaml')).toBe(20 * 60_000);
    expect(flowTimeoutMs('80-news-lifecycle.yaml')).toBe(20 * 60_000);
    expect(flowTimeoutMs('81-place-lifecycle.yaml')).toBe(20 * 60_000);
    expect([...FLOW_TIMEOUT_OVERRIDES_MS.keys()]).toEqual([
      '13-group-cuota-socios.yaml',
      '80-news-lifecycle.yaml',
      '81-place-lifecycle.yaml',
    ]);
  });

  it('names only flows that exist', () => {
    for (const name of FLOW_TIMEOUT_OVERRIDES_MS.keys()) expect(discovered).toContain(name);
  });
});

// The backend assertions poll in a loop, and Maestro's JS has no sleep. Back to
// back, the polls starved a 3-core macOS runner: a callable the app sent during
// a poll only began executing the second the poll gave up. Each poll now waits
// on the runner's pause server between attempts.
describe('backend assertions poll politely', () => {
  const scripts = ['docField.js', 'queryCollection.js'].map((f) => [
    f,
    read(`apps/mobile/e2e/native/scripts/${f}`),
  ]);

  it.each(scripts)('%s pauses between polls', (_name, source) => {
    const loop = source.slice(source.indexOf('while (true) {'));
    expect(loop.slice(0, loop.indexOf('\n}'))).toMatch(/\n {2}pause\(\);/);
    expect(source).toMatch(/http:\/\/127\.0\.0\.1:9399\/pause\?ms=\d+/);
  });

  it('the suite loop starts the pause server on the port the scripts call', () => {
    expect(read('scripts/lib/maestro-suite.mjs')).toMatch(/startPollPauseServer\(\);/);
    expect(read('scripts/lib/poll-pause-server.mjs')).toMatch(/E2E_POLL_PAUSE_PORT \|\| 9399/);
  });
});

// A retry may absorb a load-induced race, but never silently: a flow that
// needed it is named FLAKY, and a flow failing every attempt still fails.
describe('retries are loud and bounded', () => {
  const lib = read('scripts/lib/maestro-suite.mjs');

  it('names every flow that passed only on a retry', () => {
    expect(lib).toMatch(/if \(status === 0 && attempt > 1\) flaky\.push\(name\)/);
    expect(lib).toMatch(/FLAKY, passed only on retry/);
  });

  it('still fails a flow that fails every attempt', () => {
    expect(lib).toMatch(/if \(status !== 0\) failed\.push\(name\)/);
  });

  it('retries once on iOS only; Android retries nothing', () => {
    expect(read('scripts/run-ios-e2e.mjs')).toMatch(/retries: 1,/);
    expect(read('scripts/run-android-e2e.mjs')).not.toMatch(/retries:/);
    expect(lib).toMatch(/retries = 0,/);
  });
});
