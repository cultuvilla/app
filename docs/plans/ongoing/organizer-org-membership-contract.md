# Credited groups must be the author's own: the contract step

**Priority:** medium
**Landed:** dev
**Gate:** soak:minSupported reaches 1.14.0, the first release with the member-only OrganizerPicker (#852)
**Next:** rules: organizerOrgIds/contributorOrgIds new ids must be orgs the author is a member of

**Goal:** an event, news post, festival poster or place can credit only groups its author is an integrante of, enforced by the rules and not only by the picker.

## Context

The *contract* step of an expand → migrate → contract change ([breaking-change-and-hard-wall.md](../../decisions/breaking-change-and-hard-wall.md)), from the 2026-11-28 guardrail decision Q1.

- **Expand (done, on dev, #852):** `OrganizerPicker`'s «Añadir grupo» sheet lists only the user's own groups (`getUserOrgIds`). Village admins of the pueblo and app admins are exempt and still see every approved group. Groups already named stay until someone removes them. Vocabulary credits are out of scope.
- **Migrate (waiting):** installed binaries before that release (minSupported is 1.10.0 today) list every approved group of the pueblo, so a rule requiring membership now would reject their saves.
- **Contract (next):** once `minSupported` is at or above the first release carrying #852 (1.14.0 if it is the next cut), the create/update rules for `events` and `news` (`organizerOrgIds`) and `festivalPosters` and places (`contributorOrgIds`) check that every id *added* by the write (not already on the doc) is an org the author is a member of, unless the author is the pueblo's village admin or an app admin. Kept ids pass, matching the picker. Ship it with `test:rules` cases for each collection and `Breaking-Client-Exempt:` naming the version.

## Open questions

- A membership check per added id costs one `exists()` each; cap the number of ids a write may add, or rely on the list being short?
