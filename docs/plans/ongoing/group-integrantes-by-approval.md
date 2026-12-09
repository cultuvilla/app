# How someone becomes an integrante

**Priority:** medium
**Landed:** beta
**Gate:** blocked:1.13.0 is held — a breaking release, its backend and both store builds wait on the iOS app transfer (apple-team-transfer), then `pnpm release:publish`
**Next:** check on prod that `org-join-by-approval` ran and that a group's switch works, then retire this plan

Decided 2026-11-01 (user): every group starts out requiring an admin's acceptance, its
admin may open it, the ayuntamiento never opens, and any group may hold private events.
The rationale that outlives this plan is in
[org-join-policy.md](../../decisions/org-join-policy.md).

## What shipped

The switch, join requests, the rename to *integrante*, and private events in any group.
Seguidores were built too and removed the same day, before leaving dev: see the decision
record.

**No wall.** Every binary above `minSupported` (1.10.0) already understands both values,
so `org-join-by-approval` moves them by data alone. `joinPolicy` stays for good, so
there is no contract step.

## Decided

- Existing members of open groups stay integrantes.
- Existing groups all start on `approval`, once; an admin who wants it open switches it back.
