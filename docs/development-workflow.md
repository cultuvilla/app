# Development workflow

The full change loop, the branch model, environment parity, the plan metadata block and the PR checklist.

Moved out of the root [AGENTS.md](../AGENTS.md) on 2026-12-13; it is read on demand, from the map there. A section named in italics (*Approval*, *Backfills*, *Versioning & releases*, …) is in AGENTS.md or in one of the files its map lists.

All non-trivial changes follow the same loop. Tiny edits (typo in a doc, a renamed string) can skip steps 2–4 (reading plans, the service, adding tests), never step 1, but any code change goes through every step.

**Branch model (three-tier):** `develop` → `beta` → `main`, each mapped to a Firebase
environment (dev `villa-events`, beta `cultuvilla-beta`, prod `cultuvilla-prod`).
Merging into a branch auto-deploys backend + hosting to its env via CI — prod
included, with no manual approval step; `main` is production and **forbids direct
pushes** (merge-from-`beta` only). The `production` GitHub Environment still
restricts which branch may deploy (branch policy), but no longer requires a
reviewer. All daily work targets `develop`. See
[docs/decisions/dev-beta-prod-environments.md](../docs/decisions/dev-beta-prod-environments.md).

**Dev and beta are configured like prod, and every deploy checks it.**
[infra/env-parity.json](../infra/env-parity.json) declares the expected project
setup — database and bucket settings, enabled APIs, service-account IAM, secret
names, Auth — and each env may differ only by an exception that states its
reason. The deploy fails before writing anything if its env has drifted, and
again afterwards if the live rules, indexes or functions are not the commit's
([check-env-parity.mjs](../scripts/check-env-parity.mjs)); a nightly run checks all
three. So a console change (an API, an IAM grant, a bucket setting) is made in
every env and recorded in that file in the same PR — or declared, with why.
Landing that PR on develop is enough to unblock beta and prod deploys: the
`config` check also accepts develop's baseline. Read
[docs/decisions/environment-parity.md](../docs/decisions/environment-parity.md).

1. **Classify the mode from the diff — never ask.** See the Autonomy contract below.
   - **Direct** — the diff touches *only* `docs/**`, `*.md`, `CHANGELOG.md`, `.agents/**` (except `.agents/_shared/**`, the committed copy of agent-skills: it carries the merge gate and the hooks agents run under, so a refresh always goes through a PR), `.claude/**`. Commit and push straight to `develop`. No branch, no PR.
   - **Visual** — the diff touches *only* app UI files — screens (`apps/mobile/app/**`), components (`apps/mobile/components/**`), the theme (`packages/shared/src/design-system/**`, `apps/mobile/tailwind.config.ts`, `apps/mobile/global.css`), the message catalog (`packages/i18n/messages/**`) and their tests (`__tests__/` beside them, `apps/mobile/__tests__/**`, `packages/shared/test/design-system/**`) — plus any Direct paths. **Commit and push straight to `develop`, at any size: no branch, no PR** (decided 2026-12-13, Álvaro, modelled on Órdago's Visual mode). First run the local gates on the **committed** state: `pnpm app:lint`, `pnpm app:typecheck`, `pnpm app:test`, plus `pnpm shared:test` when the design system changed and `pnpm i18n:test` when the catalog did. A red gate you pushed reddens `develop` for everyone. Work in the main checkout, which Álvaro's Metro serves; if it holds another session's uncommitted work, work in a worktree off `develop` and push from there. A Visual task is not dispatched to an orchestrated worker (workers live in worktrees); the leader keeps it.
     - **Unclear which** — a diff that reaches `apps/mobile/lib/**` (hooks, auth, Firebase bootstrap), the rest of `packages/shared/**` (services, models, converters), `functions/**`, `firestore.rules` / `storage.rules`, `app.config.ts`, `eas.json` or a `package.json` is no longer Visual: it is **Autonomous**.
   - **Autonomous (everything else)** — branch from the latest `develop` into a worktree under `.claude/worktrees/<short-name>/` and work there. Never edit the base checkout in this mode, except under the *Álvaro is watching Metro* exception below. Worktrees isolate dependencies, build outputs, and caches so parallel changes don't fight each other, and they make it easy to abandon work that doesn't pan out.

   **Never Direct or Visual for anything only CI verifies** — Cloud Functions, `firestore.rules`, callables, converters. A direct push has no merge gate, so a lane it reddens is found by the next person's PR. Those take a PR even at one line.

   **Exception — Álvaro is watching Metro: work live on `develop`** (decided 2026-11-01, Álvaro: "from now on work on develop so i can see the changes"). He runs Metro from the main checkout and sees each change on his phone as it's made; worktree edits are invisible to him until merged. So in a session with him, edit the main checkout in place, whatever the mode above says — this is the one exception to "never edit the base checkout". A Direct or Visual diff then pushes straight to `develop` as above. Anything else (and any push the merge-queue ruleset refuses) moves to a branch and lands through `pnpm pr:land`, keeping the checkout on `develop`. Parallel and unattended workers stay in worktrees.

   **The VSCode checkout must always stay on `develop`** — never run `git checkout`/`git switch` to a feature branch in the open editor workspace. A feature branch always lives in its own worktree, created with `git worktree add` and committed to from there, so the VSCode view never leaves `develop`. (Never commit directly to `beta` or `main` — those advance only by promotion PRs.)
2. **Read any in-flight plan** in [docs/plans/](../docs/plans/) and the relevant record in [docs/decisions/](../docs/decisions/) for the feature area.
3. **Look at the relevant service** in [packages/shared/src/services/](../packages/shared/src/services/) before writing UI code; extend the service if the API you need is missing.
4. **Add or extend tests whenever possible.** Tests are the contract that survives refactors and AI rewrites. Specifically:
   - Pure logic, model builders, validation, and service helpers go in `packages/shared/test/` (vitest).
   - New ESLint rules, type-level contracts, or other "this must keep working" invariants get a test that fails if the invariant breaks (see [packages/shared/test/eslint/sdkSeamRule.test.ts](../packages/shared/test/eslint/sdkSeamRule.test.ts) for the pattern).
   - If a change is genuinely untestable today (UI-only, no extractable logic), say so in the PR description and explain why.
   - **What must be seen on a device to believe it works?** A change a user can see or do carries a QA entry, `docs/qa/pending/<slug>.md`, in the same change — or one line in the PR saying why none is needed (a test proves it, nothing user-visible). An agent witnesses every entry on an AVD in the QA pass: at a release cut, before the release PR merges into `beta` (a ❌ blocks it), or whenever the user asks. Format and pass: the `release-qa` skill. Why: a claim written after the agent who knew how to break the change is gone gets reconstructed from `git log`, badly.
5. **Keep documentation in sync.** If you add a new collection or denormalized field, update [packages/shared/src/services/_services-map.md](../packages/shared/src/services/_services-map.md) and [docs/architecture/denormalized-read-models.md](../docs/architecture/denormalized-read-models.md) in the same change. Note user-facing changes as a fragment, `changelog.d/<topic>.md` — never under `## [Unreleased]` in [CHANGELOG.md](../CHANGELOG.md), which holds only the store notes. One file per change keeps parallel PRs from conflicting; `release:cut` stamps them. See [changelog.d/README.md](../changelog.d/README.md).
6. **Verify according to the selected mode.** In a worktree, run the relevant targeted tests/typechecks, push promptly, and use the PR's GitHub CI result as the authoritative full `pnpm check` gate — do not duplicate the entire gate locally by default. Direct-to-`develop` has no PR gate, so run `pnpm check` locally before committing; a Visual diff runs its own local gates (step 1) on the committed state instead.
7. **Open a pull request** targeting `develop` — through `pnpm pr:land` (step 8), never a bare `gh pr create`: while reviews are paused it opens the PR without a label; once they are back it adds the `ai-review` label the reviewer needs ([agent-operations.md](agent-operations.md)). A PR is a written record of what changed and why, and lets CI gate the change before it touches `develop` (and, via promotion, beta/prod). The PR description should cover:
   - **What** changed at a level the future reader needs (not a diff restatement).
   - **Why** it was done — the motivating problem or design decision.
   - **Tests** that were added (or an explicit note if none were possible).
   - **Test plan** as a checklist: targeted local checks, full CI gate, manual verification steps.
8. **Land it with `pnpm pr:land`.** It opens the PR, watches CI, applies the hard-stop rules below, and hands a green PR to the **merge queue** on `develop`, which merges it. Run it, act on the exit code, run it again: `0` merged · `10` CI red · `20` review requested changes (only while reviews are on) · `30` **hand to a human** · `40` preflight failed. Steps 7, 9 and 10 are what it automates — don't hand-roll them. **A green PR merges itself** — see the Autonomy contract for what that bar is and what it deliberately excludes.
9. **Don't rebase to stay current — the merge queue tests the merge.** `develop` requires a GitHub merge queue ([.github/rulesets/develop.json](../.github/rulesets/develop.json)): the queue runs the full `ci.yml` gate, emulators included, on your PR stacked on the latest `develop` and on every PR ahead of it, and merges only a green result. That is what catches a refactor that landed under you. Rebase only on a real conflict (`pr:land` exits `40`). Read [docs/decisions/merge-queue.md](../docs/decisions/merge-queue.md). (Promotion PRs `develop → beta` and `beta → main` have no queue and still follow a rebase-then-green rule.)
10. **Merge with a merge commit, not squash or rebase.** The queue's `merge_method` is `MERGE`, so it writes one merge commit per PR. Squashing would collapse the carefully-scoped commits in the PR (e.g. "feature" + "test for feature") into one, which makes `git bisect` and `git blame` worse. Rebase-merging hides the PR boundary entirely. A merge commit preserves both.
11. **If you broke a rule in this file deliberately**, update this file in the same PR.

## Plans carry a metadata block, and the map is generated

Every plan carries the block `managing-plans-lifecycle` defines (agent-plans v2):
`**Priority:**` everywhere, plus `**Landed:** / **Gate:** / **Next:**` once it is in
`ongoing/`. The `<!-- plans:landed -->` comment in AGENTS.md is the machine-readable switch that makes `Landed`
required here: this repo deploys, and `Landed` (`none | dev | beta | prod | n/a`, the
furthest env where the code is live) is the retirement gate — merged is not verified.
Don't write `Status`/`Stage`/`Updated` lines; the folder and git carry them.

[docs/plans/_plans-map.md](../docs/plans/_plans-map.md) is **generated — never edit it,
never commit it from a branch.** [plans-map.yml](../.github/workflows/plans-map.yml)
validates every block on a PR and regenerates the map on each push to `develop`.
`pnpm plans:validate` checks your edit locally; `pnpm plans:map` renders it for a
look. The generator is shared (`scripts/plans-map.js` links into `.agents/_shared`).

## Things to flag in PRs (or right here when you find them)

- Logic that bypasses a service.
- New `as any` / `@ts-nocheck` / `// eslint-disable`.
- New `<img>` usage when image optimization could matter.
- Reads in components that should be cached or batched.
- Spanish strings that escaped the i18n message catalog.
- Code changes that ship without tests when tests were possible.
- Work that landed outside a worktree when the diff was **not** Direct- or Visual-only and not made under the *Álvaro is watching Metro* exception (see Development workflow step 1) — and so might have polluted the `develop` base checkout state.
- A hand-rolled `gh pr merge` instead of `pnpm pr:land` — it skips the vacuous-green, staleness and hard-stop checks.
