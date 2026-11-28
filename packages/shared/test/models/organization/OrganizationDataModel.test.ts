import { describe, it, expect } from 'vitest';
import {
  ORG_TYPE_QUERY,
  OrganizationDataSchema,
  OrganizationTypeSchema,
  PROPOSABLE_ORGANIZATION_TYPES,
  orgHubRow,
  orgTypeFromQuery,
  showsTypeInsteadOfCount,
  buildOrganizationData,
  canBeInSeveralVillages,
  canViewOrgRoster,
  otherVillageIds,
} from '../../../src/models/organization/OrganizationDataModel';

const validOrg = {
  name: 'Peña X',
  description: null,
  images: [] as string[],
  type: 'peña' as const,
  status: 'pending' as const,
  municipalityId: 'm-1', villageSlug: 'villa',
  requestedBy: 'u-1',
  reviewedBy: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  reviewedAt: null,
  commentCount: 0,
  readCount: 0,
  memberCount: 0,
  membersPublic: true,
};

describe('OrganizationDataSchema', () => {
  it('parses a complete valid organization', () => {
    expect(() => OrganizationDataSchema.parse(validOrg)).not.toThrow();
  });

  it('rejects a missing required field', () => {
    const { name: _name, ...rest } = validOrg;
    expect(() => OrganizationDataSchema.parse(rest)).toThrow();
  });

  it('rejects an unknown status value', () => {
    expect(() => OrganizationDataSchema.parse({ ...validOrg, status: 'archived' })).toThrow();
  });

  it('parses a comisión de festejos', () => {
    expect(OrganizationDataSchema.parse({ ...validOrg, type: 'comisión' }).type).toBe('comisión');
  });

  // An installed binary must not blank a village's group list over a type added after it.
  it('reads a type it does not know as otros', () => {
    expect(OrganizationDataSchema.parse({ ...validOrg, type: 'cofradía' }).type).toBe('otros');
  });

  it('requires images on the persisted shape', () => {
    const { images: _omit, ...rest } = validOrg;
    expect(() => OrganizationDataSchema.parse(rest)).toThrow();
  });

  it('rejects more than 5 images at the schema boundary', () => {
    expect(() =>
      OrganizationDataSchema.parse({ ...validOrg, images: ['1', '2', '3', '4', '5', '6'] }),
    ).toThrow();
  });
});

describe('PROPOSABLE_ORGANIZATION_TYPES', () => {
  it('offers the comisión de festejos and never the ayuntamiento', () => {
    expect(PROPOSABLE_ORGANIZATION_TYPES).toContain('comisión');
    expect(PROPOSABLE_ORGANIZATION_TYPES).not.toContain('ayuntamiento');
  });
});

describe('buildOrganizationData', () => {
  it('defaults status pending and decision fields null', () => {
    const o = buildOrganizationData({
      name: 'Peña X',
      type: 'peña',
      requestedBy: 'u1',
      municipalityId: 'v1', villageSlug: 'villa',
    });
    expect(o.name).toBe('Peña X');
    expect(o.municipalityId).toBe('v1');
    expect(o.status).toBe('pending');
    expect(o.description).toBeNull();
    expect(o.images).toEqual([]);
    expect(o.reviewedBy).toBeNull();
    expect(o.reviewedAt).toBeNull();
    expect(o.createdAt).toBeInstanceOf(Date);
    expect(o.readCount).toBe(0);
    expect(o.commentCount).toBe(0);
    expect(o.memberCount).toBe(0);
    expect('reactionCounts' in o).toBe(false);
    expect(() => OrganizationDataSchema.parse(o)).not.toThrow();
  });
});

describe('membersPublic', () => {
  it('rejects an org missing membersPublic', () => {
    const { membersPublic: _omit, ...rest } = validOrg;
    expect(() => OrganizationDataSchema.parse(rest)).toThrow();
  });

  it('buildOrganizationData defaults membersPublic to true', () => {
    const o = buildOrganizationData({
      name: 'Peña X', type: 'peña', requestedBy: 'u1', municipalityId: 'v1', villageSlug: 'villa',
    });
    expect(o.membersPublic).toBe(true);
    expect(() => OrganizationDataSchema.parse(o)).not.toThrow();
  });

  it('buildOrganizationData honours an explicit membersPublic false', () => {
    const o = buildOrganizationData({
      name: 'Peña X', type: 'peña', requestedBy: 'u1', municipalityId: 'v1', villageSlug: 'villa', membersPublic: false,
    });
    expect(o.membersPublic).toBe(false);
  });
});

describe('canViewOrgRoster', () => {
  it('public group: anyone sees the roster', () => {
    expect(canViewOrgRoster({ membersPublic: true, isMember: false })).toBe(true);
    expect(canViewOrgRoster({ membersPublic: true, isMember: true })).toBe(true);
  });
  it('private group: only members see the roster', () => {
    expect(canViewOrgRoster({ membersPublic: false, isMember: true })).toBe(true);
    expect(canViewOrgRoster({ membersPublic: false, isMember: false })).toBe(false);
  });
});

describe('the pueblos a group is in', () => {
  it('reads a doc written before municipalityIds as listed nowhere (approval and the backfill list its home)', () => {
    expect(OrganizationDataSchema.parse(validOrg).municipalityIds).toEqual([]);
  });

  it('builds a new group listed in its home alone', () => {
    const o = buildOrganizationData({ name: 'Peña X', type: 'peña', requestedBy: 'u1', municipalityId: 'v1', villageSlug: 'villa' });
    expect(o.municipalityIds).toEqual(['v1']);
  });

  it('names the other pueblos, never the home', () => {
    expect(otherVillageIds({ municipalityId: 'v1', municipalityIds: ['v1', 'v2', 'v3'] })).toEqual(['v2', 'v3']);
    expect(otherVillageIds({ municipalityId: 'v1', municipalityIds: ['v1'] })).toEqual([]);
  });

  it('lets peñas, asociaciones and otros be in several pueblos, never an ayuntamiento or a comisión', () => {
    expect(canBeInSeveralVillages('peña')).toBe(true);
    expect(canBeInSeveralVillages('asociación')).toBe(true);
    expect(canBeInSeveralVillages('otros')).toBe(true);
    expect(canBeInSeveralVillages('ayuntamiento')).toBe(false);
    expect(canBeInSeveralVillages('comisión')).toBe(false);
  });
});

describe('orgHubRow', () => {
  it('gives peñas their own row and puts every other type under Grupos', () => {
    expect(orgHubRow('peña')).toBe('peñas');
    for (const t of ['ayuntamiento', 'asociación', 'otros', 'comisión'] as const) {
      expect(orgHubRow(t)).toBe('grupos');
    }
  });
});

describe('ORG_TYPE_QUERY / orgTypeFromQuery', () => {
  it('round-trips every type through its ASCII query value', () => {
    for (const t of OrganizationTypeSchema.options) {
      expect(ORG_TYPE_QUERY[t]).toMatch(/^[a-z]+$/);
      expect(orgTypeFromQuery(ORG_TYPE_QUERY[t])).toBe(t);
    }
  });

  it('pins the values links already carry', () => {
    // AddContentSheet and Maestro flow 75 (`entidades?type=comision`) build these.
    expect(ORG_TYPE_QUERY['peña']).toBe('pena');
    expect(ORG_TYPE_QUERY['asociación']).toBe('asociacion');
    expect(ORG_TYPE_QUERY['comisión']).toBe('comision');
  });

  it('reads an unknown, accented or empty value as no type', () => {
    expect(orgTypeFromQuery('peña')).toBeUndefined();
    expect(orgTypeFromQuery('nope')).toBeUndefined();
    expect(orgTypeFromQuery('')).toBeUndefined();
    expect(orgTypeFromQuery(undefined)).toBeUndefined();
  });
});

describe('showsTypeInsteadOfCount', () => {
  it('is true only for the comisión', () => {
    expect(showsTypeInsteadOfCount('comisión')).toBe(true);
    for (const t of ['ayuntamiento', 'peña', 'asociación', 'otros'] as const) {
      expect(showsTypeInsteadOfCount(t)).toBe(false);
    }
    expect(showsTypeInsteadOfCount(null)).toBe(false);
  });
});
