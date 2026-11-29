import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNT_SCOPE,
  budgetLine,
  check,
  desiredBudget,
  loadDeclaration,
  planFor,
  run,
  scopeOf,
  scopesFor,
  validateDeclaration,
} from '../setup-budget-alerts.mjs';

const ENVS = {
  dev: { project: 'villa-events' },
  beta: { project: 'cultuvilla-beta' },
  prod: { project: 'cultuvilla-prod' },
};
const NUMBERS = { 'villa-events': '111', 'cultuvilla-beta': '222', 'cultuvilla-prod': '333' };

const decl = loadDeclaration();

describe('the declaration in infra/env-parity.json', () => {
  it('is valid', () => {
    assert.deepEqual(validateDeclaration(decl, ENVS), []);
  });

  it('warns before the money is gone: a forecast rule at 100%', () => {
    assert.ok(decl.thresholds.some((t) => t.basis === 'FORECASTED_SPEND' && t.percent === 1));
  });

  it('rejects an account budget that could never alert before the project ones', () => {
    const bad = { ...decl, monthly: { ...decl.monthly, account: 1000 } };
    assert.ok(validateDeclaration(bad, ENVS).some((p) => p.includes('account')));
  });

  it('rejects a missing amount and an unknown basis', () => {
    const bad = { ...decl, thresholds: [{ percent: 0.5, basis: 'SOMETIMES' }], monthly: { ...decl.monthly, beta: 0 } };
    const problems = validateDeclaration(bad, ENVS);
    assert.ok(problems.some((p) => p.includes('SOMETIMES')));
    assert.ok(problems.some((p) => p.includes('monthly.beta')));
  });
});

describe('scopesFor', () => {
  it('a non-prod env writes only its own budget; prod also writes the account-wide one', () => {
    assert.deepEqual(scopesFor('beta', ENVS).map((s) => s.scope), ['beta']);
    assert.deepEqual(scopesFor('prod', ENVS).map((s) => s.scope), ['prod', ACCOUNT_SCOPE]);
    assert.equal(scopesFor('prod', ENVS)[1].project, null);
  });
});

describe('planFor', () => {
  const desired = desiredBudget(decl, { displayName: 'villa-events', amount: 2, projectNumber: '111' });

  it('creates when nothing is scoped there, keeps when identical', () => {
    assert.deepEqual(planFor(desired, undefined), { action: 'create' });
    assert.deepEqual(planFor(desired, { ...desired, name: 'billingAccounts/A/budgets/x' }), { action: 'keep' });
  });

  it('adopts a console-made budget on the same project — renamed, its rules replaced', () => {
    const consoleMade = {
      ...desired,
      displayName: 'Firebase Project villa-events',
      thresholdRules: [{ thresholdPercent: 0.5, spendBasis: 'CURRENT_SPEND' }],
    };
    const plan = planFor(desired, consoleMade);
    assert.equal(plan.action, 'update');
    assert.ok(plan.changes.some((c) => c.includes('rename')));
  });

  it('notices an email switched off', () => {
    const silenced = { ...desired, notificationsRule: { disableDefaultIamRecipients: true } };
    assert.equal(planFor(desired, silenced).action, 'update');
  });
});

describe('budgetLine / scopeOf', () => {
  it('reads like the declaration', () => {
    const b = desiredBudget(decl, { displayName: 'x', amount: 5, projectNumber: '333' });
    assert.equal(budgetLine(b), `x 5 ${decl.currency}/MONTH 50%,90%,100%,100%f`);
    assert.equal(scopeOf(b), '333');
    assert.equal(scopeOf(desiredBudget(decl, { displayName: 'all', amount: 8, projectNumber: null })), ACCOUNT_SCOPE);
  });
});

const fakeApi = (budgets, { disabled = false } = {}) => {
  const writes = [];
  let enabled = !disabled;
  const api = async (url, init) => {
    if (url.includes('cloudresourcemanager')) return { projectNumber: NUMBERS[url.split('/').pop()] };
    if (url.endsWith(':enable')) {
      enabled = 'propagating';
      writes.push({ url, method: 'POST' });
      return {};
    }
    if (init?.method) {
      writes.push({ url, method: init.method, body: JSON.parse(init.body) });
      return {};
    }
    if (url.includes('/budgets?')) {
      if (enabled === 'propagating') {
        enabled = true;
        throw Object.assign(new Error('403 Cloud Billing Budget API has not been used in project'), { status: 403 });
      }
      if (!enabled) throw Object.assign(new Error('403 Cloud Billing Budget API has not been used in project'), { status: 403 });
      return { budgets };
    }
    throw new Error(`unrouted ${url}`);
  };
  return Object.assign(api, { writes });
};

describe('run', () => {
  const quiet = () => {};

  it('a dry run writes nothing', async () => {
    const api = fakeApi([]);
    const counts = await run({ api, decl, hostProject: 'villa-events', scopes: scopesFor('dev', ENVS), apply: false, log: quiet });
    assert.deepEqual(counts, { created: 1, updated: 0, kept: 0 });
    assert.deepEqual(api.writes, []);
  });

  it('a dry run on a host without the API plans creates and enables nothing', async () => {
    const api = fakeApi([], { disabled: true });
    const counts = await run({ api, decl, hostProject: 'villa-events', scopes: scopesFor('prod', ENVS), apply: false, log: quiet });
    assert.deepEqual(counts, { created: 2, updated: 0, kept: 0 });
    assert.deepEqual(api.writes, []);
  });

  it('apply enables the API, waits for it, then creates the project-scoped budget', async () => {
    const api = fakeApi([], { disabled: true });
    const waits = [];
    await run({ api, decl, hostProject: 'villa-events', scopes: scopesFor('beta', ENVS), apply: true, log: quiet, sleep: async (ms) => waits.push(ms) });
    assert.equal(waits.length, 1, 'waits out the propagation of a just-enabled API');
    assert.ok(api.writes[0].url.endsWith('/projects/villa-events/services/billingbudgets.googleapis.com:enable'));
    const create = api.writes[1];
    assert.equal(create.method, 'POST');
    assert.deepEqual(create.body.budgetFilter.projects, ['projects/222']);
    assert.equal(create.body.amount.specifiedAmount.units, String(decl.monthly.beta));
  });

  it('a re-run keeps what is in place and never touches another env', async () => {
    const dev = { ...desiredBudget(decl, { displayName: 'villa-events', amount: decl.monthly.dev, projectNumber: '111' }), name: 'billingAccounts/A/budgets/d' };
    const api = fakeApi([dev]);
    const counts = await run({ api, decl, hostProject: 'villa-events', scopes: scopesFor('beta', ENVS), apply: true, log: quiet });
    assert.deepEqual(counts, { created: 1, updated: 0, kept: 0 });
    assert.ok(api.writes.every((w) => !w.url.includes('budgets/d')));

    const again = fakeApi([dev]);
    assert.deepEqual(await run({ api: again, decl, hostProject: 'villa-events', scopes: scopesFor('dev', ENVS), apply: true, log: quiet }), { created: 0, updated: 0, kept: 1 });
    assert.deepEqual(again.writes, []);
  });

  it('an update replaces the threshold rules whole', async () => {
    const stale = {
      ...desiredBudget(decl, { displayName: 'Firebase Project villa-events', amount: 25, projectNumber: '111' }),
      name: 'billingAccounts/A/budgets/d',
    };
    const api = fakeApi([stale]);
    await run({ api, decl, hostProject: 'villa-events', scopes: scopesFor('dev', ENVS), apply: true, log: quiet });
    assert.equal(api.writes.length, 1);
    assert.equal(api.writes[0].method, 'PATCH');
    assert.match(api.writes[0].url, /budgets\/d\?updateMask=.*thresholdRules/);
    assert.equal(api.writes[0].body.thresholdRules.length, decl.thresholds.length);
  });
});

describe('check', () => {
  it('reports what is missing, what differs and what is undeclared', async () => {
    const dev = { ...desiredBudget(decl, { displayName: 'villa-events', amount: decl.monthly.dev, projectNumber: '111' }), name: 'b/d' };
    const beta = { ...desiredBudget(decl, { displayName: 'cultuvilla-beta', amount: 99, projectNumber: '222' }), name: 'b/b' };
    const stray = { ...desiredBudget(decl, { displayName: 'other', amount: 1, projectNumber: '999' }), name: 'b/s' };
    const drift = await check({ api: fakeApi([dev, beta, stray]), decl, envs: ENVS });
    assert.equal(drift.filter((d) => d.startsWith('missing')).length, 2); // prod + account
    assert.equal(drift.filter((d) => d.startsWith('differs')).length, 1);
    assert.equal(drift.filter((d) => d.startsWith('undeclared')).length, 1);
  });
});
