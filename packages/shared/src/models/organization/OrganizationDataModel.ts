import { z } from 'zod';
import {
  ReviewStatusSchema,
  reviewDecisionFields,
  type ReviewStatus,
} from '../core/ReviewableDataModel';
import { CosatecaSettingsSchema, DEFAULT_COSATECA_SETTINGS, type CosatecaSettings } from './CosaDataModel';
import { DEFAULT_GROUP_TRANSPARENCY, GroupTransparencySchema, type GroupTransparency } from './GroupTransparencyModel';

export const OrganizationTypeSchema = z.enum(['ayuntamiento', 'peña', 'asociación', 'otros', 'comisión']);
export type OrganizationType = z.infer<typeof OrganizationTypeSchema>;

/**
 * Organization types a client may propose without limit, in display order.
 * `ayuntamiento` is not one: a pueblo has a single one, created through the
 * requestAyuntamiento callable. The propose form adds it while the pueblo has
 * none (`hasAyuntamiento`), and no existing group can be turned into one.
 */
export const PROPOSABLE_ORGANIZATION_TYPES: readonly OrganizationType[] = [
  'peña',
  'comisión',
  'asociación',
  'otros',
] as const;

/**
 * Whether the pueblo's one ayuntamiento is taken, by an approved one or by a
 * request still waiting; a rejected request frees the place. The same rule the
 * requestAyuntamiento callable enforces in its transaction.
 */
export function hasAyuntamiento(
  orgs: readonly Pick<OrganizationData, 'type' | 'status' | 'municipalityId'>[],
  municipalityId: string,
): boolean {
  return orgs.some(
    (o) => o.type === 'ayuntamiento' && o.municipalityId === municipalityId && o.status !== 'rejected',
  );
}

/**
 * The kinds of group that may be present in pueblos other than their own. An
 * ayuntamiento and a comisión de festejos belong to one pueblo by nature.
 * See docs/decisions/multi-village-groups.md.
 */
export const MULTI_VILLAGE_ORGANIZATION_TYPES: readonly OrganizationType[] = ['peña', 'asociación', 'otros'] as const;

export function canBeInSeveralVillages(type: OrganizationType): boolean {
  return MULTI_VILLAGE_ORGANIZATION_TYPES.includes(type);
}

/** The village home and the profile give peñas their own row; every other type goes under Grupos. */
export type OrgHubRow = 'peñas' | 'grupos';

export function orgHubRow(type: OrganizationType): OrgHubRow {
  return type === 'peña' ? 'peñas' : 'grupos';
}

/**
 * ASCII spelling of each type for a URL query (`entidades?type=pena`): the
 * stored ids are accented, which a link can't carry safely.
 */
export const ORG_TYPE_QUERY: Readonly<Record<OrganizationType, string>> = {
  ayuntamiento: 'ayuntamiento',
  peña: 'pena',
  asociación: 'asociacion',
  otros: 'otros',
  comisión: 'comision',
};

export function orgTypeFromQuery(value: string | null | undefined): OrganizationType | undefined {
  if (!value) return undefined;
  return OrganizationTypeSchema.options.find((t) => ORG_TYPE_QUERY[t] === value);
}

/** A card for this type shows the type's label as its subtitle, not the member count. */
export function showsTypeInsteadOfCount(type: string | null | undefined): type is 'comisión' {
  return type === 'comisión';
}

/**
 * How someone becomes an integrante, picked by the group's admin: `approval`
 * (a join request an admin accepts — the default, and the only way into an
 * ayuntamiento) or `open` (joining on the spot). See
 * docs/decisions/org-join-policy.md.
 */
export const OrgJoinPolicySchema = z.enum(['open', 'approval']);
export type OrgJoinPolicy = z.infer<typeof OrgJoinPolicySchema>;

export const OrganizationStatusSchema = ReviewStatusSchema;
export type OrganizationStatus = ReviewStatus;

export const OrganizationDataSchema = z.object({
  name: z.string(),
  description: z.string().nullable(),
  /** Public download URLs for the organization's pictures (max 5). `images[0]`
   *  is the hero/cover shown in the detail scaffold. */
  images: z.array(z.string()).max(5),
  // A type this build doesn't know reads as `otros`: one unknown type in a
  // village would otherwise make the strict converter throw and blank that
  // village's whole group list on every installed binary older than the type.
  type: OrganizationTypeSchema.catch('otros'),
  /** The group's home pueblo (its sede): its link, its audit log, and whose
   *  Equipo del pueblo backs up its admins. Never changes. */
  municipalityId: z.string(),
  /** Every pueblo the group is listed in, its home included — what a village's
   *  group list queries (`array-contains`). Function-owned: the home is written
   *  at creation and on approval, the others only by
   *  respondToOrgPresenceRequest / removeOrgPresence. Defaults because installed
   *  binaries create orgs without it; approveOrganization writes the home, and
   *  existing docs are backfilled by scripts/backfill-org-municipality-ids.mjs.
   *  So an approved group always lists its home. */
  municipalityIds: z.array(z.string()).default([]),
  /** The home pueblo's permanent URL slug, denormalized so a card can link without a read. */
  villageSlug: z.string(),
  requestedBy: z.string(),
  createdAt: z.date(),
  // Denormalized interaction counters, maintained server-side by the comments
  // Cloud Function trigger / the detail-screen view tracker. Initialized to 0
  // at create.
  commentCount: z.number().int(),
  readCount: z.number().int(),
  // Denormalized member count — kept in sync by
  // functions/src/organizations/syncOrgMemberCount.ts as members join/leave.
  // Lets the village hub order peñas/agrupaciones by size without an N+1
  // count-aggregate fan-out. Initialized to 0 at create (the founder is seeded
  // by approveOrganization, which fires the trigger).
  memberCount: z.number().int(),
  // When false, the member roster is shown only to joined members (admins
  // included); when true, it is shown to everyone. Display preference, not a
  // security boundary — member identities are world-readable. Default true.
  membersPublic: z.boolean(),
  // The admin's choice: `approval` takes join requests, `open` takes anyone on
  // the spot. A group starts on `approval`, and the ayuntamiento stays there.
  joinPolicy: OrgJoinPolicySchema.default('approval'),
  // "Los estatutos permiten ver la lista de socios": when true, socios may read
  // the roster's names (never contact data). Off unless an admin turns it on.
  // Defaults because installed binaries create orgs without it; existing docs
  // are backfilled by scripts/backfill-org-socios-list-visible.mjs.
  sociosListVisible: z.boolean().default(false),
  // "Solo la junta escribe": when true, only the group's admins write in its
  // general chat (avisos' chats stay open to their recipients). Defaults because
  // installed binaries create orgs without it; existing docs are backfilled by
  // scripts/backfill-org-chat-admins-only.mjs.
  chatAdminsOnly: z.boolean().default(false),
  // "Enviar avisos": when true, any socio of a group with a roster may send an
  // aviso to every socio — text only, in the app only (see
  // isSocioGroupMessageInput). Off unless an admin turns it on. Defaults because
  // installed binaries create orgs without it; existing docs are backfilled by
  // scripts/backfill-org-socios-send-avisos.mjs.
  sociosSendAvisos: z.boolean().default(false),
  // Whether being a socio means sharing the account's phone or email with the
  // group's admins (see socioContactMissing). Default because no installed
  // binary writes them.
  socioPhoneRequired: z.boolean().default(false),
  socioEmailRequired: z.boolean().default(false),
  // The cosateca: whether the group runs one, and whether it is for its
  // integrantes or the whole pueblo (see CosaDataModel). Defaults because
  // installed binaries create orgs without it; existing docs are backfilled by
  // scripts/backfill-org-cosateca.mjs.
  cosateca: CosatecaSettingsSchema.default(DEFAULT_COSATECA_SETTINGS),
  // Whether a group with socios runs a cuota: off hides its buttons and banner,
  // never its payments. On unless an admin turns it off, as every group had it
  // before the switch. Defaults because installed binaries create orgs without
  // it; existing docs are backfilled by scripts/backfill-org-cuota-enabled.mjs.
  cuotaEnabled: z.boolean().default(true),
  // Whether a group with socios keeps its actas and its cuentas: off hides
  // their buttons and doors, never what was written. On unless an admin turns
  // them off, as every group had them before the switches. Defaults because
  // installed binaries create orgs without them; existing docs are backfilled
  // by scripts/backfill-org-records-enabled.mjs.
  actasEnabled: z.boolean().default(true),
  cuentasEnabled: z.boolean().default(true),
  // Whether the group keeps its Charla: off hides it, never what was written.
  // On unless an admin turns it off, as every group had it before the switch.
  // Defaults because installed binaries create orgs without it; existing docs
  // are backfilled by scripts/backfill-org-chat-enabled.mjs.
  chatEnabled: z.boolean().default(true),
  // What the junta opens to every integrante: the cuota's al día list, every
  // aviso and its results, the accounts (see GroupTransparencyModel). Defaults
  // because installed binaries create orgs without it; existing docs are
  // backfilled by scripts/backfill-org-transparency.mjs.
  transparency: GroupTransparencySchema.default(DEFAULT_GROUP_TRANSPARENCY),
  // status + reviewedBy + reviewedAt
  ...reviewDecisionFields,
});
export type OrganizationData = z.infer<typeof OrganizationDataSchema>;

export interface OrganizationDataInput {
  /** Optional caller-minted doc id (see newOrganizationId) — lets an image be
   * uploaded to the org's storage path before the doc is created. */
  id?: string;
  name: string;
  description?: string | null;
  images?: string[];
  type: OrganizationType;
  status?: OrganizationStatus;
  municipalityId: string;
  /** Defaults to the home pueblo alone. */
  municipalityIds?: string[];
  villageSlug: string;
  requestedBy: string;
  reviewedBy?: string | null;
  createdAt?: Date;
  reviewedAt?: Date | null;
  membersPublic?: boolean;
  joinPolicy?: OrgJoinPolicy;
  sociosListVisible?: boolean;
  chatAdminsOnly?: boolean;
  sociosSendAvisos?: boolean;
  socioPhoneRequired?: boolean;
  socioEmailRequired?: boolean;
  cosateca?: CosatecaSettings;
  cuotaEnabled?: boolean;
  actasEnabled?: boolean;
  cuentasEnabled?: boolean;
  chatEnabled?: boolean;
  transparency?: GroupTransparency;
}

export function buildOrganizationData(input: OrganizationDataInput): OrganizationData {
  return {
    name: input.name,
    description: input.description ?? null,
    images: input.images ?? [],
    type: input.type,
    status: input.status ?? 'pending',
    municipalityId: input.municipalityId,
    municipalityIds: input.municipalityIds ?? [input.municipalityId],
    villageSlug: input.villageSlug,
    requestedBy: input.requestedBy,
    reviewedBy: input.reviewedBy ?? null,
    createdAt: input.createdAt ?? new Date(),
    reviewedAt: input.reviewedAt ?? null,
    commentCount: 0,
    readCount: 0,
    memberCount: 0,
    membersPublic: input.membersPublic ?? true,
    joinPolicy: input.joinPolicy ?? 'approval',
    sociosListVisible: input.sociosListVisible ?? false,
    chatAdminsOnly: input.chatAdminsOnly ?? false,
    sociosSendAvisos: input.sociosSendAvisos ?? false,
    socioPhoneRequired: input.socioPhoneRequired ?? false,
    socioEmailRequired: input.socioEmailRequired ?? false,
    cosateca: input.cosateca ?? { ...DEFAULT_COSATECA_SETTINGS },
    cuotaEnabled: input.cuotaEnabled ?? true,
    actasEnabled: input.actasEnabled ?? true,
    cuentasEnabled: input.cuentasEnabled ?? true,
    chatEnabled: input.chatEnabled ?? true,
    transparency: input.transparency ?? { ...DEFAULT_GROUP_TRANSPARENCY },
  };
}

/** The pueblos a group is present in besides its home, in stored order. */
export function otherVillageIds(org: Pick<OrganizationData, 'municipalityId' | 'municipalityIds'>): string[] {
  return org.municipalityIds.filter((id) => id !== org.municipalityId);
}

/**
 * Whether a given viewer may see an org's member roster. Public groups are
 * visible to everyone; private groups only to joined members (admins are
 * members, so they always see it). Pure — the UI-level display gate.
 */
export function canViewOrgRoster({
  membersPublic,
  isMember,
}: {
  membersPublic: boolean;
  isMember: boolean;
}): boolean {
  return membersPublic || isMember;
}
