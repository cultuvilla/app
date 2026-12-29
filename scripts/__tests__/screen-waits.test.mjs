import assert from 'node:assert/strict';
import { test } from 'node:test';

import { queryFor, rowsOf } from '../screen-waits.mjs';

test('the query only reads, and takes the days as a parameter', () => {
  const { sql, parameters, versus } = queryFor({ SMOOTH_DAYS: '7' });
  assert.match(sql.trim(), /^WITH waits AS \(\s+SELECT/);
  assert.doesNotMatch(sql, /\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER|TRUNCATE)\b/i);
  assert.match(sql, /event_name = 'screen_content_shown'/);
  assert.deepEqual(parameters, ['days:INT64:7']);
  assert.equal(versus, false);
});

test('two versions become two sides, each a parameter', () => {
  const { sql, parameters, versus } = queryFor({ SMOOTH_DAYS: '21', SMOOTH_BEFORE: '1.12', SMOOTH_AFTER: '1.13.1' });
  assert.match(sql, /THEN 'before'/);
  assert.match(sql, /THEN 'after'/);
  assert.doesNotMatch(sql, /1\.12|1\.13/);
  assert.deepEqual(parameters, ['days:INT64:21', 'before:STRING:1.12', 'after:STRING:1.13.1']);
  assert.equal(versus, true);
});

test('what is not a number of days or a version never reaches the query', () => {
  assert.throws(() => queryFor({ SMOOTH_DAYS: '7; DROP TABLE x' }), /not a number of days/);
  assert.throws(() => queryFor({ SMOOTH_DAYS: '0' }), /not a number of days/);
  assert.throws(() => queryFor({ SMOOTH_BEFORE: "1.12' OR '1'='1", SMOOTH_AFTER: '1.13' }), /not a version/);
  assert.throws(() => queryFor({ SMOOTH_BEFORE: '1.12' }), /go together/);
});

test("BigQuery's text becomes the rows smooth:where reads", () => {
  const printed = JSON.stringify([
    { screen: 'explora', side: 'all', openings: '40', people: '25', content_p50: '310', content_p90: '900', tap_people: '0', tap_p50: null, tap_p90: null },
  ]);
  assert.deepEqual(rowsOf(printed, false), [
    { screen: 'explora', openings: 40, people: 25, content_p50: 310, content_p90: 900, tap_people: 0, tap_p50: null, tap_p90: null },
  ]);
  assert.equal(rowsOf(printed, true)[0].side, 'all');
  assert.deepEqual(rowsOf('', false), []);
});
