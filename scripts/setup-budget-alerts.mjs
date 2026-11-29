#!/usr/bin/env node
/**
 * setup-budget-alerts.mjs
 *
 * A monthly Cloud Billing budget per environment, so a cost that starts to grow
 * (Storage, egress, a runaway function) sends an email weeks before it hurts.
 * Dry run by default.
 *
 *   node scripts/setup-budget-alerts.mjs --env=<dev|beta|prod> [--apply] [--confirm]
 *   node scripts/setup-budget-alerts.mjs --check        # every budget vs the declaration; exit 1 on drift
 *
 * WHAT IT DECLARES. `budgets` in infra/env-parity.json: the billing account,
 * its currency, the threshold rules and each budget's monthly amount. `--env`
 * writes that env's project-scoped budget; `--env=prod` also writes the
 * account-wide one, since it counts prod's spend.
 *
 * ALERTS, NOT CAPS. Crossing a threshold sends an email and nothing else; GCP
 * has no hard spend cap. The email goes to the billing account's Billing
 * Account Administrators (cultuvilla.app@gmail.com) — Google's default
 * recipients, kept on.
 *
 * Budgets live on the billing account, not in a project, so the API's quota
 * is charged to the `hostEnv` project (dev): that is the only project with
 * billingbudgets.googleapis.com enabled, recorded as a dev exception in
 * env-parity.json. A deploy identity cannot read the billing account, so the
 * deploy's parity check does not see budgets; `--check` is how to.
 *
 * Existing budgets are matched by the project they filter on (or none, for the
 * account-wide one), never by display name — a budget made in the console is
 * adopted and renamed instead of duplicated, so no threshold alerts twice.
 *
 * Adapted from Órdago's scripts/setup-billing-guardrails.sh.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BUDGETS_API = 'https://billingbudgets.googleapis.com/v1';
export const ACCOUNT_SCOPE = 'account';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The `budgets` block of infra/env-parity.json. */
export function loadDeclaration(path = resolve(repoRoot, 'infra/env-parity.json')) {
  return JSON.parse(readFileSync(path, 'utf8')).budgets;
}

/** Problems with the declaration itself. */
export function validateDeclaration(decl, envs) {
  const problems = [];
  if (!/^[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}$/.test(decl?.billingAccount ?? '')) problems.push('billingAccount is not a billing account id');
  if (!/^[A-Z]{3}$/.test(decl?.currency ?? '')) problems.push('currency is not an ISO code');
  if (!envs[decl?.hostEnv]) problems.push('hostEnv is not one of the envs');
  if (!Array.isArray(decl?.thresholds) || decl.thresholds.length === 0) problems.push('thresholds is empty');
  for (const t of decl?.thresholds ?? []) {
    if (!(t.percent > 0 && t.percent <= 1.5)) problems.push(`threshold ${t.percent} is out of range`);
    if (!['CURRENT_SPEND', 'FORECASTED_SPEND'].includes(t.basis)) problems.push(`threshold basis ${t.basis} is unknown`);
  }
  for (const scope of [...Object.keys(envs), ACCOUNT_SCOPE]) {
    const amount = decl?.monthly?.[scope];
    if (!Number.isInteger(amount) || amount <= 0) problems.push(`monthly.${scope} must be a positive whole amount`);
  }
  const projectTotal = Object.keys(envs).reduce((sum, env) => sum + (decl?.monthly?.[env] ?? 0), 0);
  if (decl?.monthly?.[ACCOUNT_SCOPE] > projectTotal) {
    problems.push(`monthly.${ACCOUNT_SCOPE} exceeds the project budgets' sum (${projectTotal}) and could never alert first`);
  }
  return problems;
}

/** The budget the declaration wants for one scope. `projectNumber` is null for the account-wide one. */
export function desiredBudget(decl, { displayName, amount, projectNumber }) {
  return {
    displayName,
    budgetFilter: {
      ...(projectNumber && { projects: [`projects/${projectNumber}`] }),
      calendarPeriod: 'MONTH',
      creditTypesTreatment: 'INCLUDE_ALL_CREDITS',
    },
    amount: { specifiedAmount: { currencyCode: decl.currency, units: String(amount) } },
    thresholdRules: decl.thresholds.map((t) => ({ thresholdPercent: t.percent, spendBasis: t.basis })),
    notificationsRule: { disableDefaultIamRecipients: false },
  };
}

/** Scope key of an existing budget: its project number, or `account` when it filters on none. */
export function scopeOf(budget) {
  const projects = budget.budgetFilter?.projects ?? [];
  return projects.length ? projects[0].split('/').pop() : ACCOUNT_SCOPE;
}

/** One comparable line per budget — what `--check` and the dry run print. */
export function budgetLine(budget) {
  const units = budget.amount?.specifiedAmount?.units ?? '?';
  const currency = budget.amount?.specifiedAmount?.currencyCode ?? '';
  const rules = (budget.thresholdRules ?? [])
    .map((r) => `${Math.round(r.thresholdPercent * 100)}%${r.spendBasis === 'FORECASTED_SPEND' ? 'f' : ''}`)
    .join(',');
  const period = budget.budgetFilter?.calendarPeriod ?? 'MONTH';
  const iam = budget.notificationsRule?.disableDefaultIamRecipients ? ' no-email' : '';
  return `${budget.displayName} ${units} ${currency}/${period} ${rules}${iam}`;
}

/** What to do with one scope: `create`, `update` (with what changes) or `keep`. */
export function planFor(desired, existing) {
  if (!existing) return { action: 'create' };
  const changes = [];
  if (existing.displayName !== desired.displayName) changes.push(`rename "${existing.displayName}"`);
  if (budgetLine({ ...existing, displayName: desired.displayName }) !== budgetLine(desired)) {
    changes.push(`${budgetLine(existing)} → ${budgetLine(desired)}`);
  }
  if ((existing.budgetFilter?.creditTypesTreatment ?? 'INCLUDE_ALL_CREDITS') !== 'INCLUDE_ALL_CREDITS') {
    changes.push('count credits');
  }
  return changes.length ? { action: 'update', changes } : { action: 'keep' };
}

/** The scopes an `--env` run writes: its project, and for prod the account-wide budget too. */
export function scopesFor(env, envs) {
  const scopes = [{ scope: env, displayName: envs[env].project, project: envs[env].project }];
  if (env === 'prod') scopes.push({ scope: ACCOUNT_SCOPE, displayName: 'all-cultuvilla-projects', project: null });
  return scopes;
}

export async function listBudgets(api, billingAccount) {
  const out = [];
  let pageToken = '';
  do {
    const body = await api(
      `${BUDGETS_API}/billingAccounts/${billingAccount}/budgets?pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`,
    );
    out.push(...(body.budgets ?? []));
    pageToken = body.nextPageToken ?? '';
  } while (pageToken);
  return out;
}

export async function projectNumber(api, project) {
  return (await api(`https://cloudresourcemanager.googleapis.com/v1/projects/${project}`)).projectNumber;
}

/** Enable the Budget API on the host project; a no-op when already on. */
export async function enableBudgetApi(api, hostProject) {
  await api(`https://serviceusage.googleapis.com/v1/projects/${hostProject}/services/billingbudgets.googleapis.com:enable`, {
    method: 'POST',
    body: '{}',
  });
}

const isServiceDisabled = (err) => err.status === 403 && /billingbudgets|has not been used|disabled/i.test(err.message);

/**
 * Plan, and with `apply` write, the budgets of `scopes`. Returns counts.
 * `scopes` items: { scope, displayName, project } — project null for the account.
 */
export async function run({ api, decl, hostProject, scopes, apply, log = console.log, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let existing;
  try {
    existing = await listBudgets(api, decl.billingAccount);
  } catch (err) {
    if (!isServiceDisabled(err)) throw err;
    if (!apply) {
      log(`  billingbudgets.googleapis.com is off on ${hostProject}; --apply enables it. Everything below shows as create.`);
      existing = [];
    } else {
      log(`  enabling billingbudgets.googleapis.com on ${hostProject}`);
      await enableBudgetApi(api, hostProject);
      // An enabled API takes a minute or two to answer.
      for (let attempt = 1; ; attempt += 1) {
        try {
          existing = await listBudgets(api, decl.billingAccount);
          break;
        } catch (retryErr) {
          if (!isServiceDisabled(retryErr) || attempt >= 12) throw retryErr;
          await sleep(15000);
        }
      }
    }
  }
  const byScope = new Map(existing.map((b) => [scopeOf(b), b]));

  const counts = { created: 0, updated: 0, kept: 0 };
  for (const { scope, displayName, project } of scopes) {
    const number = project ? await projectNumber(api, project) : null;
    const desired = desiredBudget(decl, { displayName, amount: decl.monthly[scope], projectNumber: number });
    const current = byScope.get(number ?? ACCOUNT_SCOPE);
    const plan = planFor(desired, current);
    if (plan.action === 'keep') {
      counts.kept += 1;
      log(`  ${budgetLine(desired)}: in place → kept`);
      continue;
    }
    const verb = apply ? (plan.action === 'create' ? 'creating' : 'updating') : `would ${plan.action}`;
    log(`  ${budgetLine(desired)}: ${verb}${plan.changes ? ` (${plan.changes.join('; ')})` : ''}`);
    if (plan.action === 'create') counts.created += 1;
    else counts.updated += 1;
    if (!apply) continue;
    if (plan.action === 'create') {
      await api(`${BUDGETS_API}/billingAccounts/${decl.billingAccount}/budgets`, {
        method: 'POST',
        body: JSON.stringify(desired),
      });
    } else {
      // thresholdRules is replaced as a whole, so a re-run never stacks duplicates.
      await api(`${BUDGETS_API}/${current.name}?updateMask=displayName,budgetFilter,amount,thresholdRules,notificationsRule`, {
        method: 'PATCH',
        body: JSON.stringify(desired),
      });
    }
  }
  return counts;
}

/** Every declared budget vs the live ones: the drift lines, empty when in place. */
export async function check({ api, decl, envs }) {
  const existing = await listBudgets(api, decl.billingAccount);
  const byScope = new Map(existing.map((b) => [scopeOf(b), b]));
  const drift = [];
  const declared = new Set();
  for (const env of Object.keys(envs)) {
    for (const { scope, displayName, project } of scopesFor(env, envs)) {
      const number = project ? await projectNumber(api, project) : null;
      declared.add(number ?? ACCOUNT_SCOPE);
      const desired = desiredBudget(decl, { displayName, amount: decl.monthly[scope], projectNumber: number });
      const plan = planFor(desired, byScope.get(number ?? ACCOUNT_SCOPE));
      if (plan.action === 'create') drift.push(`missing: ${budgetLine(desired)}`);
      if (plan.action === 'update') drift.push(`differs: ${plan.changes.join('; ')}`);
    }
  }
  for (const [scope, b] of byScope) if (!declared.has(scope)) drift.push(`undeclared: ${budgetLine(b)}`);
  return drift;
}

async function main() {
  const { ENVS, resolveEnv } = await import('./lib/env-credentials.mjs');
  const { accessToken, client } = await import('./check-env-parity.mjs');
  const arg = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
  const decl = loadDeclaration();
  const invalid = validateDeclaration(decl, ENVS);
  if (invalid.length) {
    for (const p of invalid) console.error(`::error::infra/env-parity.json budgets: ${p}`);
    process.exit(1);
  }
  const hostProject = ENVS[decl.hostEnv].project;
  const api = client(await accessToken(), hostProject);

  if (process.argv.includes('--check')) {
    const drift = await check({ api, decl, envs: ENVS });
    for (const line of drift) console.log(`  ${line}`);
    console.log(drift.length ? `${drift.length} budget(s) drifted from infra/env-parity.json.` : 'Every budget matches infra/env-parity.json.');
    process.exit(drift.length ? 1 : 0);
  }

  const env = resolveEnv(arg('env'));
  const apply = process.argv.includes('--apply');
  if (apply && env === 'prod' && !process.argv.includes('--confirm')) {
    console.error('Refusing to write prod without --confirm.');
    process.exit(2);
  }
  console.log(`Budget alerts — ${env} (billing account ${decl.billingAccount}) — ${apply ? 'APPLY' : 'dry run'}`);
  const counts = await run({ api, decl, hostProject, scopes: scopesFor(env, ENVS), apply });
  const pending = counts.created + counts.updated;
  console.log(`${apply ? 'created' : 'to create'}: ${counts.created}  ${apply ? 'updated' : 'to update'}: ${counts.updated}  kept: ${counts.kept}`);
  if (!apply && pending) console.log('Dry run — re-run with --apply to write.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`::error::Budget alerts could not run: ${err.message}`);
    process.exit(1);
  });
}
