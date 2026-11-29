/**
 * Decides whether a failed `firebase deploy` failed only because a Google API
 * was briefly unavailable or rate-limited, and what to redeploy if so.
 *
 * WHY. A functions deploy updates ~100 endpoints at once (one esbuild bundle,
 * so every source hash changes) and crosses the per-minute Cloud Functions and
 * Cloud Run quotas about one deploy in forty. firebase-tools retries the
 * function updates itself, but not the invoker and schedule steps after them,
 * so the run goes red with a scheduled function's invoker or schedule unset.
 *
 * A plain rerun would not fix that: the update landed, so the function already
 * carries the new `firebase-functions-hash` label and the planner skips it. It
 * must be named in `--only functions:<name>`, which forces it.
 *
 * Anything not recognised here is not retried: a build error, a missing
 * secret, a bad rule or a real permission refusal fails the step at once.
 */

const ANSI = /\x1b\[[0-9;]*m/g;

const QUOTA = /HTTP Error: 429|Quota exceeded|RESOURCE_EXHAUSTED/i;
const UNAVAILABLE = /HTTP Error: 50[23]\b/;
const LIST_FAILED = /^Error: Failed to list functions for \S+$/;
const FUNCTIONS_SUMMARY = /^Error: There was an error deploying functions:?$/;
// The steps firebase-tools runs after a function update without retrying a
// quota error (fabricator.js, 14.x). A schedule upsert after a quota-hit read
// fails with "URL cannot be empty", so it is the 429 elsewhere in the same
// output that makes it transient, never the line itself.
const RETRYABLE_STEP = /^- Error Failed to (?:set invoker|upsert schedule) function (\S+) in region \S+$/;
const SUMMARY_ITEM = /^- Error /;
// "Functions deploy had errors with the following functions:" then one
// tab-indented `name(region)` per line (firebase-tools reporter.js).
const FAILED_LIST_HEADER = /^Functions deploy had errors with the following functions:$/;
const FAILED_LIST_ITEM = /^\s+([A-Za-z0-9_-]+)\([a-z0-9-]+\)$/;
const QUOTA_NAME = /limit '([^']+)' of service '([^']+)'/g;

export const RETRY_DELAYS_SECONDS = [60, 120];

export function stripAnsi(text) {
  return text.replace(ANSI, '');
}

/**
 * @param {string} rawOutput the combined stdout+stderr of one failed deploy
 * @returns {{ transient: boolean, reason: string, failedFunctions: string[], quotas: string[] }}
 *   `failedFunctions` empty with `transient` means "rerun the original command".
 */
export function classifyFailure(rawOutput) {
  const lines = stripAnsi(rawOutput).split(/\r?\n/).map((l) => l.trimEnd());
  const quotas = [...new Set([...stripAnsi(rawOutput).matchAll(QUOTA_NAME)].map((m) => `${m[2]}: ${m[1]}`))];
  const verdict = (transient, reason, failedFunctions = []) => ({ transient, reason, failedFunctions, quotas });

  const errorAt = lines.findLastIndex((l) => l.startsWith('Error: '));
  if (errorAt === -1) return verdict(false, 'no "Error:" line in the output');
  const error = lines[errorAt];

  if (LIST_FAILED.test(error)) return verdict(true, 'firebase could not list the deployed functions');

  if (FUNCTIONS_SUMMARY.test(error)) {
    const items = [];
    for (const line of lines.slice(errorAt + 1)) {
      if (!SUMMARY_ITEM.test(line)) break;
      items.push(line);
    }
    if (items.length === 0) return verdict(false, 'functions deploy failed with no listed errors');
    const names = [];
    for (const item of items) {
      const m = RETRYABLE_STEP.exec(item);
      if (!m) return verdict(false, `not a transient failure: ${item.slice(2)}`);
      names.push(m[1]);
    }
    if (!QUOTA.test(lines.join('\n'))) {
      return verdict(false, 'invoker or schedule failed with no quota error in the output');
    }
    const listAt = lines.findIndex((l) => FAILED_LIST_HEADER.test(l));
    if (listAt !== -1) {
      for (const line of lines.slice(listAt + 1)) {
        const m = FAILED_LIST_ITEM.exec(line);
        if (!m) break;
        names.push(m[1]);
      }
    }
    return verdict(true, 'a Google API rate-limited the invoker or schedule step', [...new Set(names)].sort());
  }

  if (error.startsWith('Error: Request to ') && (QUOTA.test(error) || UNAVAILABLE.test(error))) {
    return verdict(true, 'a Google API was rate-limited or unavailable');
  }

  return verdict(false, `not a transient failure: ${error.slice('Error: '.length)}`);
}

/**
 * The arguments for the next attempt: the original ones, with `--only` narrowed
 * to the named functions when the deploy was a functions deploy.
 *
 * @param {string[]} args `firebase deploy` arguments, without `deploy`
 * @param {string[]} failedFunctions
 */
export function retryArgs(args, failedFunctions) {
  if (failedFunctions.length === 0) return [...args];
  const at = args.findIndex((a) => a === '--only' || a.startsWith('--only='));
  if (at === -1) return [...args];
  const inline = args[at].startsWith('--only=');
  const targets = (inline ? args[at].slice('--only='.length) : args[at + 1] ?? '').split(',');
  if (!targets.every((t) => t === 'functions' || t.startsWith('functions:'))) return [...args];
  const only = failedFunctions.map((name) => `functions:${name}`).join(',');
  const next = [...args];
  if (inline) next[at] = `--only=${only}`;
  else next[at + 1] = only;
  return next;
}
