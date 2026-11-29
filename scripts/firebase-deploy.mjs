#!/usr/bin/env node
/**
 * `firebase deploy`, retried when a Google API rate-limited or briefly failed it.
 *
 *   node scripts/firebase-deploy.mjs --only functions --project dev --non-interactive --force
 *
 * Every argument goes to `firebase deploy` unchanged. On a failure that
 * scripts/lib/deploy-retry.mjs classifies as transient it waits (60 s, then
 * 120 s) and deploys again — just the functions that failed when it can name
 * them, else the same command. Any other failure exits at once with
 * firebase's own exit code. Each retry is a `::warning::` on the run.
 *
 * FIREBASE_BIN overrides the binary (e.g. `bash scripts/firebase.sh` locally);
 * DEPLOY_RETRY_DELAYS (comma-separated seconds) overrides the waits.
 */
import { spawn } from 'node:child_process';
import { RETRY_DELAYS_SECONDS, classifyFailure, retryArgs } from './lib/deploy-retry.mjs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function runOnce(bin, args) {
  return new Promise((resolve) => {
    const [cmd, ...pre] = bin.split(' ').filter(Boolean);
    const child = spawn(cmd, [...pre, 'deploy', ...args], { stdio: ['inherit', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => {
      process.stdout.write(chunk);
      output += chunk;
    });
    child.stderr.on('data', (chunk) => {
      process.stderr.write(chunk);
      output += chunk;
    });
    child.on('error', (err) => resolve({ code: 1, output: `${output}\nError: ${err.message}` }));
    child.on('close', (code) => resolve({ code: code ?? 1, output }));
  });
}

/**
 * @param {string[]} args
 * @param {{ run?: typeof runOnce, sleep?: (s: number) => Promise<void>, delays?: number[], bin?: string, warn?: (m: string) => void }} [deps]
 */
export async function deployWithRetry(args, deps = {}) {
  const {
    run = runOnce,
    sleep = (s) => new Promise((r) => setTimeout(r, s * 1000)),
    delays = RETRY_DELAYS_SECONDS,
    bin = 'firebase',
    warn = (m) => console.log(`::warning title=Deploy retried::${m}`),
  } = deps;
  let attemptArgs = args;
  for (let attempt = 0; ; attempt++) {
    const { code, output } = await run(bin, attemptArgs);
    if (code === 0) return 0;
    const verdict = classifyFailure(output);
    if (!verdict.transient || attempt >= delays.length) {
      if (verdict.transient) warn(`firebase deploy ${args.join(' ')} still failing after ${attempt} retries: ${verdict.reason}`);
      return code;
    }
    attemptArgs = retryArgs(attemptArgs, verdict.failedFunctions);
    const quotas = verdict.quotas.length ? ` (${verdict.quotas.join('; ')})` : '';
    warn(
      `firebase deploy ${args.join(' ')}: ${verdict.reason}${quotas}. ` +
        `Retry ${attempt + 1}/${delays.length} in ${delays[attempt]}s: firebase deploy ${attemptArgs.join(' ')}`,
    );
    await sleep(delays[attempt]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const delays = process.env.DEPLOY_RETRY_DELAYS?.split(',').map(Number);
  process.exitCode = await deployWithRetry(process.argv.slice(2), {
    bin: process.env.FIREBASE_BIN || 'firebase',
    ...(delays ? { delays } : {}),
  });
}
