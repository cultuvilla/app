# One layout for the transactional emails

**Priority:** low — five hand-copied email shells (in four files) with the same palette; each new email copies ~60 lines of table HTML
**Landed:** dev
**Gate:** release:1.14.0
**Next:** retire once a release carrying #837 is live in prod

**Goal:** Give the five transactional email HTML renderers one shared shell (page, card, header bar, button, footer), one palette and one `escapeHtml`, so a new email writes only its content and a brand change is one edit.

## Context

As of `4ef17908` (2026-11-28):

- Five HTML renderers in four files render the same table-based shell by hand: `packages/shared/src/email/registrationEmailTemplate.ts` (267 lines; also renders the cancellation mail), `cuotaReminderEmailTemplate.ts` (166), `groupMessageEmailTemplate.ts` (115) and `functions/src/auth/authEmailTemplate.ts` (156, two shells: `renderAuthEmailHtml` and `renderAuthOtpEmailHtml`). All four files carry the same six colours (`#2f5233`, `#f4f1ec`, `#2b2b2b`, `#5a5a5a`, `#8a8a8a`, `#ffffff`); three declare `BRAND_GREEN` and `PAGE_BG` as their own constants, the auth one inlines them. The copies have already drifted cosmetically: the header cell is `padding:24px` in registration/auth and `padding:20px 24px` in cuota/group-message, and the button is `14px 28px`/16px vs `12px 24px`/15px.
- `escapeHtml` exists in `packages/shared/src/email/html.ts`, again in `functions/src/auth/authEmailTemplate.ts` (identical), and in `functions/src/web/escape.ts` (read site; different escaping set, documented there — not part of this plan).
- Each new email so far copied the shell: `c2184263 feat(shared): group messages model, rules, service and the per-group push mute` and `988c9ed5 feat(shared): cuota de socios model, status, ledger rules and service` each added a full template.
- The email green `#2f5233` is not in the design-system palette (`packages/shared/src/design-system/tokens/colors.ts`: terracotta, olive `#566047`, cream `#f9f0e8`…), so the emails are off-brand today — a product question this plan does not answer, but one a single palette would make a one-line change.

## Design

`packages/shared/src/email/layout.ts` (new): an `EMAIL_PALETTE` constant and `renderEmailShell({ header, body, cta?, footer })` plus small helpers (`emailParagraph`, `emailButton`) returning the exact markup the templates emit today — so the shell takes a size variant (`'large' | 'compact'`) for the header padding and button that have drifted, rather than silently unifying them (unifying is a visible change, out of scope). Each template keeps its own copy and content blocks and calls the shell; `authEmailTemplate.ts` imports `escapeHtml` (which `index.ts` does not export today) and the shell from `@cultuvilla/shared/email`.

**Alternatives considered:** a JSX email library (react-email) — new dependency and build step for four emails, and the templates were hand-written on purpose to survive Gmail/Outlook stripping (header of `authEmailTemplate.ts`); only a shared palette constant — removes the hex copies but not the ~60-line shell each new email copies.

**Testing strategy:** before the refactor, snapshot each template's rendered HTML for its existing test inputs (`packages/shared/test/email/*.test.ts`, the auth template's tests in `functions/`); the refactor must keep the snapshots byte-identical, which is the proof that no recipient sees a change. Then drop the snapshots in favour of the existing content assertions plus one shell test.

## Paths

`packages/shared/src/email/layout.ts` (new), `packages/shared/src/email/index.ts`, `packages/shared/src/email/{registration,cuotaReminder,groupMessage}EmailTemplate.ts`, `functions/src/auth/authEmailTemplate.ts`, `packages/shared/test/email/`, `functions/src/__tests__/auth/authEmailTemplate.test.ts`. Open PR #828 edits `authEmailTemplate.ts`'s header comment; rebase after it lands.

## Approval

Pre-approved — "debt and refactors that change nothing observable" and "consolidating duplicates into one source of truth"; the copies agree, and byte-identical output is the gate.

## Out of scope

Changing the emails' colours to the design-system palette, their copy, or adding a logo (`docs/plans/ideas/logo-svg.md`); the read site's `escapeHtml`.
