# AGENTS.md

The authoritative guide for anyone (human or AI) modifying this repo. Short, opinionated, load-bearing. When this file disagrees with code, the file wins — fix the code.

Task procedures live in the files the [map](#map--read-file-when-situation) at the end names: **read the one matching your task before starting it.** Their rules bind as if written here.

## What this project is

Cultuvilla is a mobile-first web app for Spanish village communities. Organizations (ayuntamientos, peñas, asociaciones) publish events; residents and visitors discover them, sign up themselves and family members ("personas"), and village admins manage invites and org approvals.

Plans live in [docs/plans/](docs/plans/) (`ideas/` → `ready/` → `ongoing/`), rationale for shipped work in [docs/decisions/](docs/decisions/) (`managing-plans-lifecycle` skill; there is no `docs/superpowers/` or `docs/archive/`). **The code is the source of truth for *what* exists**; this file for *how* to build. Each decision opens with a `**Summary:**` / `**Binds:**` / `**Recheck:**` block; [docs/decisions/_index.md](docs/decisions/_index.md) is generated from those blocks by `node ~/githubs/agent-skills/scripts/decisions-index.js` (never edit it) — read it before proposing anything in an area.

The **business** side — funding calls, encuentros, collaborators, the pueblo/fiestas market research, the legal entity, and the founders' panel — lives in the **private** [cultuvilla/business](https://github.com/cultuvilla/business) repo, not here. The boundary is one question: *would this still be true if the codebase were deleted and rewritten tomorrow?* If yes, it belongs there. This repo is public, so anything a funder, collaborator or co-founder would not want published never lands here.

## Sibling repos

The `cultuvilla` org is checked out side by side under one folder:

```bash
git clone git@github.com:cultuvilla/app.git      ~/githubs/cultuvilla/app
git clone git@github.com:cultuvilla/business.git ~/githubs/cultuvilla/business
git clone git@github.com:cultuvilla/motion.git   ~/githubs/cultuvilla/motion
```

They sit next to this one, relative to the **main checkout**, not to a worktree. Start a
session in the repo the work belongs to, never in the parent folder: a session loads only
its own repo's rules, skills and memory.

- `../business` — **private**: the business record and the founders' panel. Read it when a
  task needs it (`--add-dir` doesn't load its `AGENTS.md`: open that yourself); never copy
  its facts into this public repo — not into code, docs, commit messages or PR bodies. Edit
  it only from a session started there, under its own `AGENTS.md`.
- `../motion` — promotional video. Its `bin/marca` copies the brand from this repo's `develop`.

## Repo health beats every rule below

If a rule here makes the repo worse for a specific change, break the rule and update this file in the same PR. Rules exist to keep the codebase coherent, not to be obeyed mechanically.

## Architecture invariants

Full text, with request types and membership roles: [docs/architecture/invariants.md](docs/architecture/invariants.md).

1. **Service-layer ownership.** Components, pages, and hooks **must not** import from `firebase/firestore`, `firebase/storage`, `firebase/functions`, or `firebase/auth` directly. All Firebase access goes through a service in [packages/shared/src/services/](packages/shared/src/services/), and services import Firebase from the SDK seam, never `firebase/*`. Don't widen the lint allowlist — add a service instead.
2. **Shared types, shared models** in [packages/shared](packages/shared). Services consume models, never the reverse.
3. **First-class top-level collections, scoped by `municipalityId`.** A new query shape adds its index to [firestore.indexes.json](firestore.indexes.json) in the same change. `municipality` ≠ `village`: read [municipality-vs-village.md](docs/architecture/municipality-vs-village.md) first. Authority is always the `role` flag, which is function-owned; no group or village is ever left without an admin. User-facing copy says *integrante*, never *miembro*, and never "administrador" or "organizador" for the village role.
4. **Denormalized read models for high fan-out**, kept in sync by a Cloud Function trigger.
5. **Strict TypeScript.** `strict: true` everywhere. No `any`. No `@ts-nocheck`. Use `unknown` and narrow — never silence with `as any`.
6. **The app is the product; the web is a read site.** Every capability is built for iOS and Android only; web never shapes an app API. Every public read route must resolve on web, permanently. No Expo web export, `.web.*` files or `Platform.OS === 'web'` branches; the web studio (`apps/studio/`) is for authoring only.

## Never do

Full text of each in the map's files.

- No `console.*` under `functions/src/` — the v2 `logger` with a `handler` field. No raw `onCall` / `onDocument*` / `onSchedule` / `onRequest` / `onObject*`: define every function through `functions/src/shared/define/`.
- No hardcoded user-facing Spanish (strings go through `useT()`), no `Intl.*` in screens, no raw palette classes in new code, no hand-rolled entity detail screen (`EntityDetailScaffold`), no own cache or global store.
- No retrocompat shims unless asked; delete > deprecate. Installed store clients get expand → migrate → contract. A schema field added or tightened gets a registered `pre-deploy` backfill and a dev backfill in the same change.
- No `firebase emulators:start` and no `pnpm deploy:*` (use the `firestore-deploy` skill). Stop any Metro you start. Pin `ANDROID_SERIAL` to your own AVD before any `adb` command. Never stash, reset or switch the main checkout.
- No bare `gh pr create` / `gh pr merge` (use `pnpm pr:land`), no hand-made `vX.Y.Z` tag.
- **Never propose a cut.** Álvaro decides when (decided 2026-11-01). Leave releases, store-notes drafts included, out of end-of-task reports, decision lists and next steps.
- Never edit the vendored shared skills (`.agents/_shared`, `managing-plans-lifecycle`) to fix something about this repo.
- Freeze Play with `PLAY_SUBMIT_PAUSED=true`, never by disabling the workflow.

## Commands

```bash
pnpm install          # workspace deps (functions has its own — npm ci in functions/)
pnpm app:start        # Expo dev server (apps/mobile)
pnpm check            # lint + typecheck + test + build (CI gate)
pnpm lint             # eslint --max-warnings 0 in packages/shared, functions, apps/mobile, apps/studio
pnpm typecheck        # tsc --noEmit in shared, functions, i18n, mobile
pnpm test             # vitest (shared) + jest (mobile) + functions, under emulators
pnpm test:file <name|path> # one test file, its own config; emulators only if that config needs them
pnpm backfills:list   # registered data migrations (see Backfills)
pnpm audit:refs       # read-only referential-integrity audit (dev; --env=beta|prod) — repairs: prod-data-repair skill
pnpm test:e2e:android # Maestro on an Android AVD, under emulators (needs a device)
pnpm test:e2e:ios     # the same flows on an iOS Simulator (macOS only; CI: ios-e2e)
pnpm check:store-claims # verify the store-release runbook against live infra
```

In a worktree, run **`source scripts/agent-env.sh`** once before any emulator test (own ports; `--clean` frees them). Conventional commits, header ≤ 100 chars, enforced by commitlint; the version-bump commit is the bare version string.

## Development workflow

Full loop and branch model: [docs/development-workflow.md](docs/development-workflow.md).

- **Branches:** `develop` → `beta` → `main` (dev `villa-events`, beta `cultuvilla-beta`, prod `cultuvilla-prod`); a merge auto-deploys its env. Daily work targets `develop`; `beta` and `main` advance only by promotion PRs.
- **Classify the mode from the diff — never ask.** **Direct**: the diff touches *only* `docs/**`, `*.md`, `CHANGELOG.md`, `.agents/**` (except `.agents/_shared/**`, the committed copy of agent-skills: it carries the merge gate and the hooks agents run under, so a refresh always goes through a PR), `.claude/**` — commit and push straight to `develop`, no PR. **Visual**: *only* app UI — `apps/mobile/app/**`, `apps/mobile/components/**`, the theme, the message catalog and their tests (exact paths in the workflow doc) — push straight to `develop` at any size once `pnpm app:lint`, `app:typecheck` and `app:test` pass on the committed state. **Autonomous** (everything else): a worktree under `.claude/worktrees/<short-name>/` from the latest `develop`; never edit the base checkout. Never Direct or Visual for functions, rules, callables or converters.
- **Exception — Álvaro is watching Metro: work live on `develop`** in the main checkout (decided 2026-11-01), the one exception to "never edit the base checkout". Direct and Visual diffs push straight; anything else moves to a branch and lands through `pnpm pr:land`. Parallel and unattended workers stay in worktrees. The main/VSCode checkout always stays on `develop`.
- Add tests whenever possible. A user-visible change carries a `docs/qa/pending/<slug>.md` entry (`release-qa` skill) and a `changelog.d/<topic>.md` fragment, never `## [Unreleased]`.
- **Verify by mode:** in a worktree, targeted checks and the PR's CI; direct-to-`develop`, `pnpm check` locally first (Visual: its own gates).
- **Land with `pnpm pr:land`** (exit `0` merged · `10` CI red · `20` changes requested (reviews on) · `30` hand to a human · `40` preflight failed). The merge queue tests the merge: rebase only on a real conflict. Merge commits, never squash or rebase.
- A console change (API, IAM, bucket setting) is made in every env and recorded in [infra/env-parity.json](infra/env-parity.json) in the same PR.
- **If you broke a rule in this file deliberately**, update this file in the same PR.

## Plans carry a metadata block, and the map is generated

<!-- plans:landed -->

Every plan carries the `managing-plans-lifecycle` block (agent-plans v2); the comment above makes
`Landed` required here — merged is not verified. [docs/plans/_plans-map.md](docs/plans/_plans-map.md)
is **generated — never edit it, never commit it from a branch.** `pnpm plans:validate` checks your
edit. Full rule: [docs/development-workflow.md](docs/development-workflow.md).

## UI and UX

<!-- base:ui -->
Minimal by default: every screen asks as little of the person's attention as it can. The
repo's own design system, tokens and brand kit win wherever they differ from this.

- **One main action per screen.** Everything else on it is visibly quieter.
- **Show what most people need; fold the rest.** Advanced options, long lists and rare
  settings sit behind a "more", a details row or a second screen. Never fold what people
  use on every visit.
- **Fewer choices, good defaults.** Preselect the likely option. Keep the visible choices to
  about five to seven; past that, group, search or fold.
- **Remove before adding.** A new element earns its place; merging or deleting an existing
  one comes first.
- **Reuse what the app already has**: its components, tokens, spacing and patterns, no
  one-off styles. A new screen works the way the others do.
- **Hierarchy from spacing and type size, not boxes, borders and colour.** One accent
  colour, two or three text sizes per screen.
- **Plain words.** Buttons are verbs ("Save", "Send invite"). No jargon or internal names.
  An empty screen says what to do next.
- **Every state is designed**: loading, empty, error and success. An error says what
  happened and how to fix it, next to where it happened.
- **Accessibility is the floor.** Readable contrast, a visible focus, labels on icon-only
  buttons, tap targets of at least 44 px, everything reachable by keyboard on the web, and
  motion that respects the reduced-motion setting.
- **Motion only explains a change** (where something came from or went), and stays short.
- **Review web UI against Vercel's Web Interface Guidelines** before calling it done: read
  `https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md`
  and check the changed files against it. Native screens take the rules that apply.
- **A public landing page may be bolder.** There the `frontend-design` skill sets the look;
  the product's own screens stay minimal.
<!-- /base:ui -->

## Approval — what agents start without asking

**`ready/` means approved, not planned.** A plan reaches `ready/` because someone with the authority said *yes, this should exist* — the user, or the standing policy below — and that decision is what the stage records. The File Structure and Tasks are written by the agent that starts the work, against the code of that day: a decision holds for months, while plan facts rot in weeks. **Approve early, plan late.**

**Priority orders the queue; it never gates it.** An approved `low` plan is worked when nothing ranked above it is waiting.


**The line is subjectivity** (decided 2026-10-05, adopting ordago's policy). The user's consent is for what is a matter of judgement they hold — product, business, taste — and not for engineering the agents and the tests can verify. So the default for objective work is *do it and report it*, and a new gate needs a subjective reason.

**Free — no approval at all:** read-only investigation and audits (prod reads included), and writing or updating plans.

**Pre-approved — an agent may take these from `ideas/` to merged without asking:**
- fixing a defect whose correct behaviour is not in dispute — a crash, a leak, a wrong result, code that breaks its own docs or tests — unless the fix changes a product rule;
- debt and refactors that change nothing observable (below);
- internal instrumentation and tooling no user sees — telemetry, log severity, diagnostics, scripts;
- test and CI health — flakes, missing coverage, a broken lane;
- docs, plans and comments that contradict the code;
- consolidating duplicates into one source of truth — where the copies disagree, only if the surviving behaviour is the documented or tested one;
- a data migration or backfill that follows from an architectural benefit — a reshaped read model, a dead field, a consolidation. One that implements a product or business decision inherits that decision's yes instead;
- running dev (`villa-events`) and beta (`cultuvilla-beta`) data operations and deploys — backfills, repairs, rules, indexes, functions — dry run and backup first, logged with counts. **Beta is not a sandbox:** it is the backend of the *Cultuvilla Beta* app real testers run, so a beta write is held to a prod-grade dry run. Production (`cultuvilla-prod`) stays the user's.

**Needs the user's yes:** anything a user can see or do differently; a product rule (a limit, a permission, who may do what); anything that adds running cost; removing something a user or any supported client version can reach; a new external service or account. **Unsure which class → it needs a yes.**

What the words mean:
- **Differently** — what a user is shown or allowed changes. The same result, faster or more reliably, does not count: a crash that stops happening is a fix, not a change. A stored shape changing underneath the same experience is engineering — a migration, pre-approved above when it follows from an architectural benefit.
- **Observable / stored data** — any Firestore or Storage field or collection added, removed or reshaped, and any analytics event name or attribute a dashboard reads.
- **Running cost** — a new recurring cost line: a deployed function or trigger, a Cloud resource, a quota, a paid service, a CI job. Marginal reads or bytes per request do not count.

Three rules settle the edges. **A yes written into a plan counts** ("Decided 2026-10-05 (user)") — move that plan to `ready/` when you see it. **A plan's own `Gate` or "do not start until" outranks pre-approval.** **A plan that mixes classes** may land its pre-approved part alone only if that part is useful without the rest; otherwise the whole plan waits for the yes. Pre-approval covers *starting* the work, never merging past a hard stop (Autonomy contract).

**The classifier enforces this for unattended agents.** [.agents/auto-mode.json](.agents/auto-mode.json) restates this section and the Autonomy contract for Claude Code's auto-mode classifier; each person running agents installs it with `pnpm agent:auto-mode --write` (it never reads a repo's own settings). Change both in the same commit — the file is this policy restated, never a looser one.

## Autonomy contract

<!-- base:autonomy -->
**The user is a decider, not a merge gate.** A change should cost them two messages: their request, and one decision. The `ship-a-feature` skill owns the full procedure — front-load every business and technical question into ONE message with your recommended pick on each, take `go` as "all your picks", then implement and land without further check-ins.
<!-- /base:autonomy -->

Full contract and reasons: [docs/agent-operations.md](docs/agent-operations.md).

- **Reviews are paused (2026-10-21, user)**: `pr:land` opens the PR without a label and merges on CI green alone. Don't add the `ai-review` label by hand. **"No CI ran" is never "CI passed".**
- **Hard stops — `pr:land` exits `30` and hands the PR to the user:** a `Breaking-Client:` trailer, and any PR targeting `beta`/`main`. An agent merges a promotion only while running a release the user asked for in that session; a `Breaking-Client:` release still needs the user to name it. The `hardStop` path list in `.agents/land.config.json` is empty since 2026-10-05.
- **CI's `breaking-changes` job** catches a removed callable and a changed stored schema. What it cannot see (a tightened callable input or response, a rule tightened against old binaries, an enum widened under an old converter) is still breaking: declare it with `Breaking-Client:` or go expand → migrate → contract.
- **Production writes and deploys** (`--env=prod`, `pnpm deploy:*:prod`, *Run Backfill* / *Set App Version* against prod) need the user's go in the current session; a blanket authorization for a task covers every prod run that task needs, and nothing beyond it.
- **A red lane is not automatically your bug.** Read the log before changing code.
- **Parallel batches** (`orchestrate`, `advance-plans`): each worker inherits this whole contract, the hard-stop list included.

<!-- base:superpowers -->
**This repo overrides two `superpowers` skills.** `superpowers:brainstorming`'s one-question-per-message rule and `superpowers:finishing-a-development-branch`'s stop-and-ask merge menu are **superseded by `ship-a-feature`** — do not run those flows for work in this repo. Every other superpowers skill (`systematic-debugging`, `test-driven-development`, …) still applies.
<!-- /base:superpowers -->

## Enhance

Tunes the shared `enhance-repo` pass: read [docs/agent-operations.md § Enhance](docs/agent-operations.md#enhance) first.

## Be proactive

<!-- base:proactive -->
You're expected to **propose improvements, not just execute tasks**. End your response with a one-line suggestion (or inline diff if the change is under ~10 lines) when you notice:

- **Repeated manual ops (2+ times)** → a script or task-runner target.
- **Encodable workflow** (a release, a debug recipe, a verification loop) → skill under `.agents/skills/<name>/SKILL.md`.
- **Convention used in 3+ places but undocumented** → addition to the `AGENTS.md` for that tree, or a new deeper one so agents working there don't load the whole root file.
- **Single source of truth violated** (a duplicated constant, path, id or enum) → consolidate in the same PR if small, propose a follow-up if not.
- **Docs contradicting code** → fix or delete the doc; don't work around it.
- **Shipped plan still in `docs/plans/ongoing/`** → retire it as the `managing-plans-lifecycle` skill says: delete by default, keep only rationale nobody could re-derive.
- **Code touched without tests** → propose adding the missing coverage.
- **Friction with tooling** (slow command, repeated permission prompts, missing alias) → propose the fix.
- **The same correction a second time** → propose the script, lint or check that makes the mistake impossible, before another written rule. Nothing fails when an agent skips a sentence.

Soft proposals are the default — the user accepts or declines. Don't pre-implement large refactors uninvited; surface, then wait.
<!-- /base:proactive -->

## Shared agent setup

<!-- base:setup -->
`AGENTS.md` is the shared instruction entry point. Project skills live in
`.agents/skills/`; `.claude/skills` points to that directory. See
[`.agents/README.md`](.agents/README.md) for discovery requirements and dependencies.

Text between `<!-- base:… -->` markers in this file is a copy of a section of
[agent-skills `base/`](https://github.com/ghostaff-ai/agent-skills/tree/main/base).
Change it there, never here: the next sync overwrites a local edit.
<!-- /base:setup -->

## Map — read <file> when <situation>

[Brackets]: old AGENTS.md section names that code comments still cite.

| When you… | Read |
|---|---|
| touch a service, collection, request, membership or the web | [docs/architecture/invariants.md](docs/architecture/invariants.md) [*Request types*, *Membership roles*] |
| write UI, i18n, a Cloud Function, a Storage trigger or a log line | [docs/conventions.md](docs/conventions.md) [*Conventions*: *Entities*, *Styling*, *i18n*, *Cloud Functions logging*, …] |
| change stored data's shape or write a backfill | [docs/data-migrations.md](docs/data-migrations.md) [*No retrocompat shims*, *Backfills*] |
| touch versions, releases, OTA, store builds, deep links or `config/appVersion` | [docs/store/versioning-and-releases.md](docs/store/versioning-and-releases.md) [*Versioning & releases*] |
| seed dev, mirror a village, preview a Wrapped, run the app, Metro or emulators | [docs/local-dev.md](docs/local-dev.md) [*Dev seed data*, *Mirroring*, *Mobile app*, *Never start long-lived dev servers* (now *What you may run locally*)] |
| make a code change or review a PR | [docs/development-workflow.md](docs/development-workflow.md) [*Things to flag in PRs*] |
| land a PR, run workers, or run `enhance-repo` | [docs/agent-operations.md](docs/agent-operations.md) [*Parallel batches*, *Enhance*] |
| work in `apps/studio/`, write tests, or touch environments or store consoles | [apps/studio/AGENTS.md](apps/studio/AGENTS.md), [docs/testing.md](docs/testing.md), [docs/ENVIRONMENTS.md](docs/ENVIRONMENTS.md), [docs/store/release-runbook.md](docs/store/release-runbook.md) |

## Lessons our decisions paid for

<!-- base:principles -->
Lessons several repos paid for, each recorded as a decision there. They hold in any repo:

- **A rule holds only if something fails when it is broken.** When a decision or an incident gives a rule, add the test, lint or check that makes breaking it fail; prose alone drifts.
- **Guards fail closed.** A check that cannot find its input, a health probe that errors, an approval that times out: each answers "no", never "skipped" or "fine". A checker that says clean while the problem stands is worse than a noisy one.
- **One source per fact.** When two copies must exist (a mirrored list, a rule in code and in a config), a test compares them; separate tests for each copy let them drift.
- **Observe, don't infer.** Read state from the system that holds it, and say when. A green suite against a stub proves the stub; a real dependency gets a check against the real thing.
- **Non-production never reaches a real person.** Mail, push and messages from dev or beta are blocked by a check keyed on something environments never share.
- **Identifiers are permanent.** An id, slug or link once assigned, printed or shared is never reused or moved; when unsure whether two records are one, keep two.
- **Loops that spend need a stop and a pulse.** A background or paid loop stops itself after unproductive rounds, and shows it is alive; a silent crash looks like a quiet idle.
- **Amend the rule, not the margin.** When a decision changes, rewrite its rule; a note on top is what the next reader skips.
<!-- /base:principles -->
