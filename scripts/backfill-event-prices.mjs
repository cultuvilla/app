#!/usr/bin/env node
/**
 * Seed the fields event prices introduced (EventPricesModel):
 *
 *   events/{id}.prices                              -> null
 *   events/{id}/registrations/{regId}.priceTier     -> null
 *   events/{id}/registrations/{regId}.priceCents    -> null
 *
 * Each carries a `.default(null)` in the strict Zod converter, because installed
 * binaries keep creating events without a price; the backfill makes the stored
 * data say what the model means for everything that already exists. Null is the
 * truth for all of them: no event had a price before this field.
 *
 * Registered on the backfill harness: see AGENTS.md "Backfills".
 *
 *   node scripts/backfill-event-prices.mjs --env=dev            (dry run)
 *   node scripts/backfill-event-prices.mjs --env=dev --apply
 *   node scripts/backfill-event-prices.mjs --env=beta --confirm --apply
 */

import { backfillCollection } from './lib/backfill.mjs';
import { isMain, runBackfill } from './lib/backfill-harness.mjs';

export const meta = {
  id: 'event-prices',
  kind: 'backfill',
  description: 'Seed events.prices and registrations.priceTier/priceCents to null on existing docs',
  phase: 'pre-deploy',
  envs: ['dev', 'beta', 'prod'],
  idempotent: true,
  owner: 'alvaro',
  autoApply: ['dev', 'beta', 'prod'],
  dependsOn: [],
};

export function eventPatch(data) {
  return data.prices === undefined ? { prices: null } : null;
}

export function registrationPatch(data) {
  const patch = {};
  if (data.priceTier === undefined) patch.priceTier = null;
  if (data.priceCents === undefined) patch.priceCents = null;
  return Object.keys(patch).length > 0 ? patch : null;
}

export async function run({ db, apply, log }) {
  log('events.prices + registrations.priceTier/priceCents');
  const events = await backfillCollection(db, 'events', db.collection('events'), eventPatch, { apply });
  const regs = await backfillCollection(db, 'registrations', db.collectionGroup('registrations'), registrationPatch, {
    apply,
  });
  return {
    events: events.total,
    eventsPatched: events.patched,
    registrations: regs.total,
    registrationsPatched: regs.patched,
  };
}

if (isMain(import.meta.url)) await runBackfill({ meta, run });
