# Org member delete: the contract step

**Priority:** medium
**Landed:** dev
**Gate:** soak:minSupported reaches 1.14.0, the first release carrying removeOrgMember via changeOrgMemberRole remove:true
**Next:** tighten organizations/{id}/members delete to owner/app admin, Breaking-Client-Exempt once drained

**Goal:** removing someone else from a group goes only through the audited `changeOrgMemberRole` callable, so the rule stops letting an admin delete another integrante's member doc directly.

## Context

This is the *contract* step of an expand → migrate → contract change ([breaking-change-and-hard-wall.md](../../decisions/breaking-change-and-hard-wall.md)).

- **Expand (done, on dev):** `removeOrgMember` in `packages/shared/src/services/orgMemberService.ts` now calls `changeOrgMemberRole` with `remove: true` (e6fa0da1). The callable checks authority (group admin, admin of its home village, or app admin), refuses to leave a group without an admin, and appends a `removed` event to `membershipEvents/`. `leaveOrg` stays the one client delete: leaving yourself.
- **Migrate (waiting):** installed binaries before that release still delete the member doc directly, and `firestore.rules` (`organizations/{orgId}/members/{userId}`, `allow delete`) still lets `isOrgAdmin`, `isVillageAdmin(orgMunicipalityId)` and `isAppAdmin` do it. Tightening now would reject a write those binaries make, which is breaking.
- **Contract (next):** once `config/appVersion.minSupported` is at or above the first release carrying the callable path (1.14.0 if it is the next cut), narrow `allow delete` to `isOwner(userId) || isAppAdmin()`, mirroring the village members rule. Every client that can still write is then on the callable, so the commit carries `Breaking-Client-Exempt:` naming that version, plus a `test:rules` case that an org admin's direct delete of another member is denied.

## Open questions

- Keep `isAppAdmin()` on the client delete, as the village rule does, or route app admins through the callable too?
