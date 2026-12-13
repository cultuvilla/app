# Data migrations and backfills

Changing the shape of stored data: no shims, backfilling dev, and the backfill registry and gates.

Moved out of the root [AGENTS.md](../AGENTS.md) on 2026-12-13, unchanged; it is read on demand, from the map there. A section named in italics (*Approval*, *Backfills*, *Versioning & releases*, …) is in AGENTS.md or in one of the files its map lists.

## No retrocompat shims unless asked

When changing the shape of data already in Firestore, surface the migration explicitly:

- Note the affected docs and field(s) in the commit body and the PR description.
- Add a backfill script under `scripts/` when the change can't be expressed as a Cloud Function trigger.
- **Register the backfill so the deploy can enforce it** — see *Backfills* below. A registered backfill declares a `phase`, and `pre-deploy` ones block the promotion until they have actually run against the target env. That, not a doc, is what makes "a backfill is pending" a checkable fact: the completion marker at `_admin/backfills/markers/{id}.{env}` is the source of truth.
- **Also mark it in the CHANGELOG.** Put a `**Migration:**` marker inline in that change's `changelog.d/` entry naming the script (e.g. `**Migration:** existing rows are purged by re-running \`scripts/backfill-municipality-people.mjs\` (per env)`). `pnpm release:cut` and `promote-to-main.yml` turn every `**Migration:**` in the stamped version block into a checklist in the `release/X.Y.Z → beta` / `beta → main` promotion PRs. The registry is the *enforcement*; this marker is the human-readable release story that says which data moved and why.
- Don't leave dual-read code, shim re-exports, or `// removed: …` comments. Pairs with the `### Delete > deprecate` rule above.
- If the change breaks older store clients, raise `config/appVersion.minSupported` to the fixed version at release time (see *Versioning & releases*).

Only add a compatibility layer when the user explicitly asks for one (e.g. when an in-flight client release would break without it).

**Installed store clients are the exception, and expand → migrate → contract is the default for them.** Both store apps are published and installed binaries lag the backend by weeks, so a callable, a rule or a stored field an old binary still depends on is kept (dual-written, kept callable) until `minSupported` has passed it — that compatibility window is **not a shim**. The removal is a later *contract* commit, and only that commit may carry `Breaking-Client:` (or `Breaking-Client-Exempt:` once the drain is provably complete). CI's `breaking-changes` job fails an undeclared callable removal and a stored-schema change that tightens without a `pre-deploy` backfill or loosens without a trailer. Read [docs/decisions/breaking-change-and-hard-wall.md](../docs/decisions/breaking-change-and-hard-wall.md).

## Backfill dev when a schema field is added

Reads route through a **strict** Zod converter ([makeConverter](../packages/shared/src/firebase/converters/makeConverter.ts) → `schema.parse`), so a doc missing a newly-added field makes the converter *throw* and crashes whatever screen reads that collection. When a feature adds or tightens a model field, backfill the existing dev docs (`villa-events`) in the same change — don't leave the field optional just to tolerate stale data (that's a retrocompat shim; see above).

- **Dev and beta backfills are autonomous — no confirmation needed** (see *Approval*). Dev (`villa-events`) and beta (`cultuvilla-beta`) are non-production; an agent may write and run the backfill there directly — dry run first, `--confirm` on beta. Prod stays the user's (CI on promotion, or their explicit go for a specific run).
- Write the backfill as a one-off, idempotent `scripts/backfill-<thing>.mjs` **registered on the harness** (mirror `scripts/backfill-municipality-namelower.mjs`): only patch docs missing the field, set the same default the model builder uses, and give it `phase: 'pre-deploy'` so the promotion to beta/prod blocks until it has run there. See *Backfills* above.
- Verify with **`pnpm check:dev-conformance`** ([scripts/check-dev-conformance.mjs](../scripts/check-dev-conformance.mjs)) — it walks every dev collection through its converter and reports nonconforming docs. Run it before and after the backfill. It needs credentials, so it is **not** part of the `pnpm check` CI gate; run it manually against dev after schema changes.
- **Beta/prod are gated automatically, twice.** Every `develop → beta` and `beta → main` deploy runs, *before* any `firebase deploy` and against the target env's live data (via the WIF service account): the **conformance gate** (this same check — does the stored data parse under the shipped converters?) and the **backfill gate** (`pnpm backfills:verify` — has every `pre-deploy` backfill actually run here?). Either one failing blocks the whole promotion instead of shipping a converter crash. See the "Conformance gate" and "Backfill gate" steps in [.github/workflows/deploy-firebase.yml](../.github/workflows/deploy-firebase.yml); the wiring is locked in by [conformanceGate.test.ts](../packages/shared/test/ci/conformanceGate.test.ts) and [backfillGate.test.ts](../packages/shared/test/ci/backfillGate.test.ts). So the practical rule is: backfill the target env before promoting, or the promotion's deploy will block.
- **And weekly, between deploys.** [firestore-schema-audit.yml](../.github/workflows/firestore-schema-audit.yml) runs the same walker on beta and prod with each branch's converters (dispatched onto `beta` and `main`, as env-parity does, since each environment admits only its own branch). Schema drift fails closed unless [the allowlist](../scripts/audit-firestore-schemas.allowlist.json) accepts it with a reason; a stored field the schema drops fails unless [the baseline](../scripts/audit-firestore-schemas.baseline.json) records it, and CI fails a PR that grows that baseline — model the field or clean the data. Run it locally with `env -u GOOGLE_APPLICATION_CREDENTIALS pnpm audit:schemas --env=beta`; `pnpm census:fields --collection=<c> --env=<e>` tallies what a collection really stores before you tighten its converter.

- **Backfill the source before the projection, then the projection again.** A projection trigger (`syncMunicipalityPeople`, `syncPersonDenormalization`, …) writes its read model with a full `set()`, not a merge. On beta/prod the *currently deployed* trigger predates the new field, so patching the source collection fires it and it rewrites every projected row **without** the field — silently undoing a projection backfill you already ran. Backfilling `persons.isPublic` on beta wiped the `municipalityPeople.isPublic`/`barrioId` rows it had just written. The deploy can't go first (the gates block on the un-backfilled data), so the order is: **source collection first → let the old trigger clobber → re-run the projection backfills → verify conformance → promote.** Re-check conformance immediately before merging the promotion PR: any write to the source in between re-clobbers the projection until the new trigger is deployed.

## Backfills

A backfill is a script that mutates existing Firestore data to match a schema
change. **Code deploys on merge; data does not** — so every backfill is
registered, and the deploy verifies it actually ran against the env being
promoted to.

Registered backfills live under `scripts/` as a `.mjs` exporting `meta` + `run`:

```js
import { isMain, runBackfill } from './lib/backfill-harness.mjs';
import { backfillCollection } from './lib/backfill.mjs';

export const meta = {
  id: 'barrio-resident-count',   // kebab-case; == _admin/backfills/markers/{id}
  kind: 'backfill',              // backfill | cleanup | migration | audit
  description: 'why this exists, in one line',
  phase: 'pre-deploy',           // pre-deploy | post-deploy | none
  envs: ['dev', 'beta', 'prod'],
  idempotent: true,
  owner: 'alvaro',
  autoApply: ['dev', 'beta', 'prod'], // envs the deploy runs this on unattended
  dependsOn: [],                 // ids that must run BEFORE this one
};

export async function run({ db, apply, log }) {
  // must honour `apply` — without it the run is a dry run and writes nothing
  return await backfillCollection(db, 'label', db.collection('x'), patchFor, { apply });
}

if (isMain(import.meta.url)) await runBackfill({ meta, run });
```

**`phase` is the load-bearing field**, and it is about ordering around the
deploy, not about a version. The strict Zod converters make it bidirectional:

| phase | meaning | deploy behaviour |
|---|---|---|
| `pre-deploy` | new code can't read old data (adding a required field) | **blocks** the deploy until the marker exists |
| `post-deploy` | old code can't read new data (dropping a field) | **warns** — blocking would deadlock |
| `none` | never gates (audits; one-offs already run everywhere) | ignored |

**`autoApply` is the default for an additive, idempotent `pre-deploy` backfill
— not the exception.** The deploy applies opted-in backfills itself, first,
before both gates, so the migration and the code that needs it land in one
green run. Leaving it empty means every promotion stops until a human dispatches
"Run Backfill" per env — and it stops *badly*: the deploy fails at the gate,
someone runs the script, someone re-runs the deploy. The 0.21.0 release did that
twelve times for six purely additive migrations. `pnpm backfills:lint` warns
about an idempotent `pre-deploy` backfill with an empty `autoApply`. Opt out
deliberately (destructive, non-idempotent, or needs a human reading the diff),
not by default.

**A `post-deploy` backfill can opt into `autoApply` too**, and the deploy runs
it in a second pass *after* Cloud Functions deploy (`auto-apply
--phase=post-deploy`). That is the place for work only the new code keeps
right — a recount of a trigger-maintained read model, which a pre-deploy run
would leave short by whatever changed before the trigger went live
(`village-people-count-reconcile` is the worked example). Same marker rule;
dev is never auto-applied, so run it there by hand after the deploy.

**`dependsOn` declares run order.** Without it, auto-apply runs in `meta.id`
alphabetical order, which is not a safe order for a **projection**. A backfill
that writes a read model must declare the source-collection backfills it
follows — patching a source fires the currently-deployed trigger, which rewrites
projected rows with a full `set()` that predates the new field and silently
undoes projection work already done. `registration-person-denorm` is the worked
example. A cycle is an error, not a coin flip.

**The marker is the source of truth.** A successful `--apply` writes
`_admin/backfills/markers/{id}.{env}` with `{ completedAt, gitSha, actor, counts }`.
`_admin/**` is denied to all clients in `firestore.rules` (the Admin SDK bypasses
rules); a client-writable marker would let anyone wave a nonconforming schema
through the gate.

**Running one needs no local credentials.** Beta/prod enforce
`iam.disableServiceAccountKeyCreation`, so there is no key to hand out. Use
**Actions → "Run Backfill"** ([run-backfill.yml](../.github/workflows/run-backfill.yml)),
which authenticates keylessly via the same WIF service account the deploy uses.
It is dry-run by default, always dry-runs before applying, and is dispatchable
via the GitHub API — so an agent can drive a migration it has no credentials
for. Locally, dev is autonomous; beta/prod need `--confirm`.

```bash
pnpm backfills:list                                   # the registry (no credentials needed)
pnpm backfills:verify --env=beta                      # what the deploy gate checks
pnpm backfills:run --id=<id> --env=dev                # dry run
pnpm backfills:run --id=<id> --env=dev --apply        # writes + records the marker
pnpm backfills:test                                   # registry unit tests
```

**Gotchas.**

- **`_admin` paths need an EVEN number of segments.** `_admin/backfills/markers/{id}`
  (4) is a document; `_admin/backfills/{id}` (3) is a collection and `db.doc()`
  throws on it at runtime.
- **Discovery imports every registered module**, so the `isMain(import.meta.url)`
  guard is what stops `backfills:list` from *running* all of them. It is covered
  by a test that fails if the guard is dropped.
- **`autoApply` opts a backfill into running unattended on every deploy.** Only
  for provably additive, idempotent work — `validateMeta` rejects the opt-in on
  a non-idempotent backfill. It runs **before both gates**, since it writes the
  data the conformance gate reads; that ordering is locked by
  [backfillGate.test.ts](../packages/shared/test/ci/backfillGate.test.ts).
- **A backfill only reaches beta/prod once its script is on that branch.** The
  `beta` / `production` GitHub Environments are branch-restricted, so
  `run-backfill.yml` must be dispatched with `ref: beta` / `ref: main` — a
  dispatch from `develop` is rejected in ~2s before any step runs. That is the
  circularity `autoApply` dissolves: the deploy already runs on the right branch
  with the right credentials, so a self-applying migration never needs a
  manual dispatch at all.
- **Six legacy scripts** predate the registry and are not on it.
  `pnpm backfills:lint` warns about them in CI without failing. Convert
  opportunistically; register anything new. The other ~17 were spent one-offs
  and have been deleted (*Delete > deprecate*) — what survives is the set with a
  live pointer: five are the **backfill-of-record** named in
  [denormalized-read-models.md](../docs/architecture/denormalized-read-models.md)
  for a read model that could still drift, and one is wired to a `package.json`
  script. Deleting those would throw away the answer to "how do I repopulate
  this?", so retire one only after its entry in that doc goes too.
