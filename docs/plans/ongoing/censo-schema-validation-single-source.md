# Censo schema validation: one copy, on the server, built from the shared model

**Priority:** medium — two validators for the same censo rule have already diverged, and every new field type or answer source has to be added in three places
**Landed:** dev
**Gate:** release:1.14.0
**Next:** retire once a release carrying #833 (functions `updateCenso` validator) is live in prod

**Goal:** Delete the client copy of the censo schema-transition validator that nothing calls, and have `updateCenso`'s validator take its vocabularies (field types, answer sources, predefined keys, the custom-key pattern) from `@cultuvilla/shared` models, so the next censo change is made once.

## Context

As of `4ef17908` (2026-11-28):

- **Two validators for one rule.** `packages/shared/src/services/censoService.ts` exports `validateSchemaTransition` (returns violation codes); `functions/src/helpers/profileFormValidation.ts` has `ensureValidFieldShape` + `validateTransition` (throws `HttpsError`), used by `functions/src/census/updateCenso.ts`. Only the server one runs: `validateSchemaTransition` has no caller outside `packages/shared/test/services/censoService.test.ts` (grep over `apps/`, `functions/src/`, `packages/shared/src/`). The mobile editor (`apps/mobile/components/feature/CensoSchemaEditor.tsx`) only calls `updateCensoSchema`.
- **They already disagree.** `00e5e11a feat(functions): allow removing an answered censo field` (2026-06-23) made the server allow removing a field members have answered (`updateCenso` erases the answers in the same batch). The shared copy still reports `field_removed_with_answers`, and its test (`censoService.test.ts`, "field removed with answers") still asserts the old rule. `_services-map.md` advertises `validateSchemaTransition` as part of the service.
- **The same feature was built twice.** `62c9075c feat(shared): validate optionsSource transitions in censo schema` and `ed6d1981 feat(functions): validate optionsSource in updateCenso transitions` landed the same day for the same rule. `5cdde5cd feat(censo): allow events, festival posters, and news as answer sources` had to extend the answer-source list in `CensoTypes.ts` (`OptionsSourceSchema`) and twice more in `profileFormValidation.ts` (the `optionsSource?:` union on `CustomField` and on `PrevField`, plus `VALID_OPTION_SOURCES`).
- **Re-declared vocabularies in functions.** `profileFormValidation.ts` redeclares `FieldType` + `VALID_FIELD_TYPES` (= `FieldTypeSchema`), the answer sources (= `OptionsSourceSchema`), `ProfileFormField` (= `ProfileFormFieldSchema`), `PREDEFINED_KEYS` (= the keys of `PREDEFINED_FIELDS` in `packages/shared/src/models/municipality/profileFieldRegistry.ts`, today the same six), and the custom-key regex `/^[a-z0-9_]{1,40}$/` (also inline in `validateSchemaTransition`). `functions` already imports `@cultuvilla/shared` from 116 non-test files (89 of them from `@cultuvilla/shared/models`, which re-exports `CensoTypes` and `profileFieldRegistry`), and esbuild bundles the workspace package into the deploy, so nothing stops it importing these.
- Same pattern, smaller, in `functions/src/helpers/registerToEventValidation.ts`: `MAX_ANSWERS_PER_REGISTRANT = 10` with the comment "Mirrors MAX_SIGNUP_FIELDS" (`packages/shared/src/models/event/SignupFieldModel.ts`), and `export type RegistrationStatus = 'confirmed' | 'waitlisted'` (= `RegistrationStatusSchema` in `RegistrationDataModel.ts`).

## Design

The server is the only place a censo schema is validated: the app writes it only through `updateCensoSchema` → `updateCenso`, and `_services-map.md` records that a client-side write would bypass the validation. (The rules do not stop a village admin writing `community.profileForm` directly; only `community.organizerId` is diff-locked. That gap is out of scope here.) So the server keeps the one validator, and the shared package keeps the one vocabulary.

- Delete `validateSchemaTransition` and its violation types from `censoService.ts`, its tests, and its entry in `_services-map.md`. `missingRequiredAnswers`, `isCensoComplete` and `updateCensoSchema` stay; they have callers.
- `profileFormValidation.ts` imports `FieldTypeSchema`, `OptionsSourceSchema`, `ProfileFormField`, `CustomProfileFormField` and `isPredefinedFieldKey` from the shared censo model and drops its own copies. Move the custom-key pattern next to `slugifyFieldKey` in `CensoTypes.ts` as one exported constant. The `HttpsError` messages the editor shows stay word for word.
- `registerToEventValidation.ts` uses `MAX_SIGNUP_FIELDS` and the shared `RegistrationStatus`.

Illustrative: `if (!OptionsSourceSchema.safeParse(c.optionsSource).success) throw new HttpsError('invalid-argument', …)` in place of `VALID_OPTION_SOURCES.has(...)`.

**Alternatives considered:** a single pure validator in `packages/shared` returning codes, mapped to `HttpsError` by the function — it would let the editor pre-validate, but the editor's only pre-check today is its own small `fieldErrors` (empty label, missing options) in `apps/mobile/components/feature/censo/censoEditorReducer.ts`, and it would mean rewriting a working, tested validator rather than deleting a dead one; keeping both and adding a parity test — tests two copies to stop them drifting instead of removing the second.

**Testing strategy:** `functions/src/__tests__/helpers/profileFormValidation.test.ts` (24 cases) is the contract and stays; add one case each proving a new `OptionsSourceSchema` member and a new `PREDEFINED_FIELDS` key are accepted without editing the helper. The `validateSchemaTransition` cases in `censoService.test.ts` go with the function.

## Paths

`packages/shared/src/services/censoService.ts`, `packages/shared/src/services/_services-map.md`, `packages/shared/src/models/municipality/CensoTypes.ts`, `packages/shared/test/services/censoService.test.ts`, `functions/src/helpers/profileFormValidation.ts`, `functions/src/census/updateCenso.ts` (type imports), `functions/src/__tests__/helpers/profileFormValidation.test.ts`, `functions/src/helpers/registerToEventValidation.ts`.

## Approval

Pre-approved — "consolidating duplicates into one source of truth — where the copies disagree, only if the surviving behaviour is the documented or tested one". The surviving behaviour is the server's, the only one that runs, tested by `profileFormValidation.test.ts`; the deleted copy has no caller. No callable contract, rule or stored shape changes, and the editor's error messages stay the same.

## Out of scope

Changing any censo rule (what may be removed or retyped), client-side pre-validation in the editor (including `fieldErrors`), the censo editor's copy, and locking `community.profileForm` in `firestore.rules`.
