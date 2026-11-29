import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// A group proposed in a pueblo with no Embajador is approved on creation
// (functions/src/organizations/autoApproveWithoutAmbassador.ts), so flow 70,
// which has Altozano's Equipo approve one from the Buzón, needs Altozano seeded
// with an Embajador. Without it the approve button never appears (ios-e2e
// 46299996779).

const repoRoot = resolve(__dirname, '../../../..');
const read = (p: string) => readFileSync(resolve(repoRoot, p), 'utf8');

describe('the E2E seed', () => {
  const seed = read('scripts/seed/e2e.mjs');

  it("gives Altozano, the village flow 70 proposes groups in, an Embajador", () => {
    const altozano = seed.slice(seed.indexOf('.doc(village.docId)'), seed.indexOf('.doc(joinVillage.docId)'));
    expect(altozano).toMatch(/buildVillageCommunity\(\{[^}]*organizerId: users\.admin\.uid/);
    expect(read('apps/mobile/e2e/native/flows/70-org-create-approve-join.yaml')).toContain(
      'VILLAGE_ID: e2e-village-altozano',
    );
  });
});
