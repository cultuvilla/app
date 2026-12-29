#!/usr/bin/env node
/**
 * How long each screen made people wait for its content, from production's
 * analytics export. It is what `pnpm smooth:where` reads (`where.command` in
 * .agents/smooth.config.json; format in .agents/_shared/README.md, «Smoothness passes»).
 *
 * Read-only: one SELECT over the `screen.content.shown` events that
 * apps/mobile/lib/observability/screenWait.ts sends, for the accounts that said
 * yes to usage statistics. It prints a JSON list, one row per screen.
 *
 *   SMOOTH_DAYS=21 node scripts/screen-waits.mjs
 *   SMOOTH_BEFORE=1.12 SMOOTH_AFTER=1.13 node scripts/screen-waits.mjs
 *
 * `bq` runs under the gcloud configuration CLOUDSDK_ACTIVE_CONFIG_NAME names,
 * `cultuvilla` when unset; the account must be able to read the dataset.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PROJECT = 'cultuvilla-prod';
/** The GA4 export (docs/plans/ongoing/product-analytics-behavioral-dashboard.md). */
const TABLES = `${PROJECT}.analytics_546204987.events_*`;
/** Native analytics send `_` where the catalogue has `.` (apps/mobile/lib/observability/analytics.ts). */
const EVENT = 'screen_content_shown';
/** A longer wait is a phone left on the table, not a wait. */
const LONGEST_MS = 120_000;
const VERSION = /^\d+\.\d+(\.\d+)?$/;

/** What to ask, with every outside value as a query parameter and never as text. */
export function queryFor({ SMOOTH_DAYS = '21', SMOOTH_BEFORE = '', SMOOTH_AFTER = '' } = {}) {
  const days = Number(SMOOTH_DAYS);
  if (!Number.isInteger(days) || days <= 0) throw new Error(`SMOOTH_DAYS: "${SMOOTH_DAYS}" is not a number of days`);
  if (Boolean(SMOOTH_BEFORE) !== Boolean(SMOOTH_AFTER)) throw new Error('SMOOTH_BEFORE and SMOOTH_AFTER go together');
  for (const version of [SMOOTH_BEFORE, SMOOTH_AFTER]) {
    if (version && !VERSION.test(version)) throw new Error(`"${version}" is not a version like 1.12 or 1.12.3`);
  }
  const versus = Boolean(SMOOTH_BEFORE);
  const number = (key) =>
    `(SELECT COALESCE(value.int_value, CAST(value.double_value AS INT64)) FROM UNNEST(event_params) WHERE key = '${key}')`;
  const isVersion = (name) => `(version = @${name} OR STARTS_WITH(version, CONCAT(@${name}, '.')))`;
  const sql = `
WITH waits AS (
  SELECT
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'surface') AS screen,
    ${number('content_ms')} AS content_ms,
    ${number('tap_ms')} AS tap_ms,
    user_pseudo_id AS person,
    app_info.version AS version
  FROM \`${TABLES}\`
  WHERE event_name = '${EVENT}'
    AND REPLACE(_TABLE_SUFFIX, 'intraday_', '') >= FORMAT_DATE('%Y%m%d', DATE_SUB(CURRENT_DATE(), INTERVAL @days DAY))
),
sided AS (
  SELECT *, ${versus ? `CASE WHEN ${isVersion('before')} THEN 'before' WHEN ${isVersion('after')} THEN 'after' END` : "'all'"} AS side
  FROM waits
  WHERE screen IS NOT NULL AND content_ms BETWEEN 0 AND ${LONGEST_MS}
)
SELECT
  screen,
  side,
  COUNT(*) AS openings,
  COUNT(DISTINCT person) AS people,
  APPROX_QUANTILES(content_ms, 100)[OFFSET(50)] AS content_p50,
  APPROX_QUANTILES(content_ms, 100)[OFFSET(90)] AS content_p90,
  COUNT(DISTINCT IF(tap_ms IS NULL, NULL, person)) AS tap_people,
  APPROX_QUANTILES(tap_ms, 100)[OFFSET(50)] AS tap_p50,
  APPROX_QUANTILES(tap_ms, 100)[OFFSET(90)] AS tap_p90
FROM sided
WHERE side IS NOT NULL
GROUP BY screen, side
ORDER BY screen, side`;
  const parameters = [`days:INT64:${days}`];
  if (versus) parameters.push(`before:STRING:${SMOOTH_BEFORE}`, `after:STRING:${SMOOTH_AFTER}`);
  return { sql, parameters, versus };
}

/** BigQuery prints every number as text; a row for all versions carries no `side`. */
export function rowsOf(printed, versus) {
  const number = (value) => (value === null || value === undefined ? null : Number(value));
  return JSON.parse(printed.trim() || '[]').map((row) => ({
    screen: row.screen,
    ...(versus ? { side: row.side } : {}),
    openings: number(row.openings),
    people: number(row.people),
    content_p50: number(row.content_p50),
    content_p90: number(row.content_p90),
    tap_people: number(row.tap_people),
    tap_p50: number(row.tap_p50),
    tap_p90: number(row.tap_p90),
  }));
}

function main() {
  const { sql, parameters, versus } = queryFor(process.env);
  const printed = execFileSync(
    'bq',
    [
      'query',
      `--project_id=${PROJECT}`,
      '--use_legacy_sql=false',
      '--format=json',
      '--max_rows=1000',
      '--quiet',
      ...parameters.map((parameter) => `--parameter=${parameter}`),
      sql,
    ],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
      env: { ...process.env, CLOUDSDK_ACTIVE_CONFIG_NAME: process.env.CLOUDSDK_ACTIVE_CONFIG_NAME || 'cultuvilla' },
    },
  );
  process.stdout.write(`${JSON.stringify(rowsOf(printed, versus), null, 2)}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`[screen-waits] ${error.message}`);
    process.exit(1);
  }
}
