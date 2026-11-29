import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/firebase', () => ({ db: {}, functions: {} }));

import {
  missingRequiredAnswers,
  isCensoComplete,
} from '../../src/services/censoService';
import type { ProfileFormField } from '../../src/models/municipality/CensoTypes';
import { ProfileFormFieldSchema } from '../../src/models/municipality/CensoTypes';

// Regression: the Firebase callable serializer turns `undefined` values into
// `null` on the wire, so an entity field saved with `options: undefined` is
// stored as `options: null` (and a manual field's `optionsSource: undefined`
// as `optionsSource: null`). The read schema must treat null as "absent" or
// every municipality read throws and the pueblo screen crashes.
describe('ProfileFormFieldSchema tolerates null optional fields', () => {
  it('accepts an entity field with options: null', () => {
    const parsed = ProfileFormFieldSchema.parse({
      source: 'custom', key: 'yaya', label: 'yaya', type: 'select',
      options: null, optionsSource: 'organizations', required: true,
    });
    expect(parsed).toMatchObject({ key: 'yaya', optionsSource: 'organizations' });
    expect((parsed as { options?: unknown }).options).toBeUndefined();
  });

  it('accepts a manual choice field with optionsSource: null', () => {
    const parsed = ProfileFormFieldSchema.parse({
      source: 'custom', key: 'q', label: 'q', type: 'select',
      options: ['a', 'b'], optionsSource: null, required: false,
    });
    expect((parsed as { optionsSource?: unknown }).optionsSource).toBeUndefined();
    expect(parsed).toMatchObject({ options: ['a', 'b'] });
  });

  it.each(['events', 'festivalPosters', 'news'])('accepts an entity field sourced from %s', (source) => {
    const parsed = ProfileFormFieldSchema.parse({
      source: 'custom', key: 'q', label: 'q', type: 'select',
      options: null, optionsSource: source, required: false,
    });
    expect(parsed).toMatchObject({ optionsSource: source });
  });
});

describe('missingRequiredAnswers', () => {
  const fields: ProfileFormField[] = [
    { source: 'predefined', key: 'barrio', required: true },
    { source: 'predefined', key: 'householdSize', required: false },
    { source: 'custom', key: 'has_dog', label: 'Has dog?', type: 'boolean', required: true },
  ];

  it('returns required keys with missing answers', () => {
    expect(missingRequiredAnswers(fields, {})).toEqual(['barrio', 'has_dog']);
  });

  it('treats empty string as missing', () => {
    expect(
      missingRequiredAnswers(fields, { barrio: '   ', has_dog: false }),
    ).toEqual(['barrio']);
  });

  it('treats empty array as missing', () => {
    const f: ProfileFormField[] = [
      { source: 'custom', key: 'tags', label: 'Tags', type: 'multiselect', options: ['a'], required: true },
    ];
    expect(missingRequiredAnswers(f, { tags: [] })).toEqual(['tags']);
  });

  it('treats false as a valid answer (boolean fields)', () => {
    expect(
      missingRequiredAnswers(fields, { barrio: 'Centro', has_dog: false }),
    ).toEqual([]);
  });

  it('treats 0 as a valid answer (number fields)', () => {
    const f: ProfileFormField[] = [
      { source: 'predefined', key: 'arrivalYear', required: true },
    ];
    expect(missingRequiredAnswers(f, { arrivalYear: 0 })).toEqual([]);
  });

  it('ignores non-required fields', () => {
    expect(
      missingRequiredAnswers(fields, { barrio: 'Centro', has_dog: true }),
    ).toEqual([]);
  });
});

describe('isCensoComplete', () => {
  it('returns true when no required fields are missing', () => {
    const fields: ProfileFormField[] = [
      { source: 'predefined', key: 'barrio', required: true },
    ];
    expect(isCensoComplete(fields, { barrio: 'Centro' })).toBe(true);
  });

  it('returns false when a required field is missing', () => {
    const fields: ProfileFormField[] = [
      { source: 'predefined', key: 'barrio', required: true },
    ];
    expect(isCensoComplete(fields, {})).toBe(false);
  });

  it('returns true when schema has no required fields, even with no answers', () => {
    const fields: ProfileFormField[] = [
      { source: 'predefined', key: 'barrio', required: false },
    ];
    expect(isCensoComplete(fields, {})).toBe(true);
  });
});
