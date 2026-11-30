# Grupos — money members report themselves

**Priority:** high — the gap La Anduela's 2026 accounts keep falling into
**Landed:** dev
**Gate:** release:1.14.0
**Next:** retire once live on prod; witness the QA entries in docs/qa/pending (group-member-reported-money.md, group-member-expenses.md)

> Built on the shipped [group-toolkit](group-toolkit.md) Phases 3 and 5. The
> requirements come from the La Anduela treasurer's private record (`la-anduela`
> repo): what is quoted here is the *shape* of its problems, never its data.

## Why

Only an org admin could record a cuota payment or an income/expense, but real money
in a village asociación moves through many hands: socios pay by Bizum and nobody
writes it down, cash is collected by whoever is there, and neighbours advance
expenses whose tickets get lost. WhatsApp cannot keep "who paid, who holds it, what
backs it"; the app can.

## Shipped

- **#853 (merged 2026-11-29):** «He pagado» on the member's cuota card, for their
  own row or a persona they answer for; «He cobrado» for integrantes the junta
  enables (`cuotaCollectors/`); cash custody (`heldBy`) until an admin marks it
  ingresado; private receipts; custody columns in the cuota export. Additive:
  `source` / `heldBy` / `hasReceipt` have Zod defaults, no backfill.
- **#854 (merged 2026-11-29):** gastos adelantados (`expenseClaims/`): an integrante
  submits an expense, an admin approves it into a `ledgerEntries` expense in the same
  batch, and it shows «Pendiente de devolver a …» until marked repaid.

How it works is in the cuota row of `packages/shared/src/services/_services-map.md`.

## Decisions

- Decided 2026-10-31 (Álvaro): a reported payment counts right away; any admin can
  reverse it (`rev_<paymentId>`), and reminders skip anyone *al día*.
- Decided 2026-11-28 (Álvaro): «He cobrado» is the junta's plus the integrantes an
  admin enables; an advanced expense needs approval before it counts; Cuentas is every
  integrante's button while the group keeps accounts.
