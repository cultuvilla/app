# Family tree

**Priority:** low

Decided 2026-11-28 (Álvaro): keep as an idea, rewrite on persons; not now.

**Goal:** a village's genealogy — living neighbours and their ancestors, linked as parents, children and spouses — browsable from one person outward.

## Context

An earlier draft of this idea proposed a new global `/people` collection. That collection does not exist and is not needed: `persons/` already is the global person node (`packages/shared/src/models/person/PersonDataModel.ts`):

- one doc per human, alive or not: `givenName`, `middleNames`, both surnames, `nickname`, `sex`, `birthday` and `deathDate` as partial dates, `birthPlace`, `burialPlace` (a cemetery place), `biography`, `photoURL`;
- `municipalityLinks: {municipalityId, barrioId}[]`, so one person belongs to several pueblos without being copied;
- `userId` when the person has an account; personas a user created for family members have `createdBy` and no `userId`;
- `isPublic`, already gating public read in `firestore.rules`;
- the `municipalityPeople` projection already lists a village's persons (it is how a `municipalityLinks`-scoped collection is queried; an array-of-objects field cannot be filtered on directly).

So the tree is persons plus edges between them. Nothing records an edge today.

## Design / approach

- **Edges:** a top-level `kinship/` collection (`personAId`, `personBId`, `type`: `parent-child` | `spouse`, `municipalityIds` for scoping, `createdBy`, a moderation status). A persona's creator relationship (`createdBy`) is not kinship and stays as it is.
- **Proposing and approving:** a village member proposes an ancestor (a new person doc, `userId: null`) or an edge; a village admin approves. Whether a separate "árbol" role is worth having is open.
- **Reading:** a village tree is small (hundreds to a few thousand persons), so load the village's persons and edges once and traverse on the device. A graph database pays off only for cross-village "how are we related" queries.
- **Showing:** centred on one person, N generations up and down, navigating by tapping a relative — the pattern every genealogy app uses. A native rendering library is to be chosen; the earlier draft's React Flow is web-only.

## Open questions

1. A separate árbol moderator role, or the village admins?
2. Living people: what does the public read site show — name only? `isPublic` is per person, not per field.
3. Duplicates: two members add the same great-grandmother. Detect and merge how?
4. Personas: a user's persona for their grandmother *is* her person doc, so linking is free — but who may edit it once others' edges point at it?
5. GEDCOM import/export, for families who already keep a tree elsewhere?
