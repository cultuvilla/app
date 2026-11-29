// Pure validators for the village censo profile form.
// No Firestore access — scanMembers stays in updateCenso.ts.

import { HttpsError } from 'firebase-functions/v2/https';
import {
  CUSTOM_FIELD_KEY_PATTERN,
  FieldTypeSchema,
  OptionsSourceSchema,
  isPredefinedFieldKey,
  type CustomProfileFormField,
  type ProfileFormField,
} from '@cultuvilla/shared/models';

export type { ProfileFormField };

/** What the transition check reads from a stored field. */
export type PrevField = Pick<ProfileFormField, 'source' | 'key'> &
  Partial<Pick<CustomProfileFormField, 'type' | 'options' | 'optionsSource'>>;

export interface UsedValuesByKey {
  [key: string]: Set<string | number | boolean>;
}

export function ensureValidFieldShape(f: unknown): asserts f is ProfileFormField {
  if (!f || typeof f !== 'object') throw new HttpsError('invalid-argument', 'Campo inválido.');
  const r = f as Partial<ProfileFormField>;
  if (r.source !== 'predefined' && r.source !== 'custom') {
    throw new HttpsError('invalid-argument', 'source debe ser predefined o custom.');
  }
  if (typeof r.key !== 'string' || !r.key) {
    throw new HttpsError('invalid-argument', 'key requerida.');
  }
  if (typeof r.required !== 'boolean') {
    throw new HttpsError('invalid-argument', 'required debe ser boolean.');
  }
  if (r.source === 'predefined') {
    if (!isPredefinedFieldKey(r.key)) {
      throw new HttpsError('invalid-argument', `Campo predefinido desconocido: ${String(r.key)}`);
    }
    return;
  }
  const c = r as Partial<CustomProfileFormField>;
  if (typeof c.label !== 'string' || !c.label.trim()) {
    throw new HttpsError('invalid-argument', 'label requerida en campos custom.');
  }
  if (!FieldTypeSchema.safeParse(c.type).success) {
    throw new HttpsError('invalid-argument', `Tipo inválido: ${String(c.type)}`);
  }
  if (!CUSTOM_FIELD_KEY_PATTERN.test(c.key as string)) {
    throw new HttpsError('invalid-argument', `Clave personalizada inválida: ${String(c.key)}`);
  }
  const isChoice = c.type === 'select' || c.type === 'multiselect';
  const hasStatic = Array.isArray(c.options) && c.options.length > 0;
  const hasSource = c.optionsSource !== undefined;
  if (hasSource && !OptionsSourceSchema.safeParse(c.optionsSource).success) {
    throw new HttpsError('invalid-argument', `optionsSource inválido: ${String(c.optionsSource)}`);
  }
  if (hasSource && !isChoice) {
    throw new HttpsError('invalid-argument', `optionsSource solo válido en select/multiselect.`);
  }
  if (isChoice) {
    if (hasStatic && hasSource) {
      throw new HttpsError('invalid-argument', `El campo ${String(c.key)} no puede tener opciones y optionsSource a la vez.`);
    }
    if (!hasStatic && !hasSource) {
      throw new HttpsError('invalid-argument', `El campo ${String(c.key)} requiere opciones.`);
    }
  }
}

export function validateTransition(
  prev: PrevField[],
  next: ProfileFormField[],
  used: UsedValuesByKey,
): void {
  const seen = new Set<string>();
  for (const f of next) {
    if (seen.has(f.key)) {
      throw new HttpsError('failed-precondition', `Clave duplicada: ${f.key}`);
    }
    seen.add(f.key);
  }

  const nextByKey = new Map(next.map((f) => [f.key, f]));
  for (const prevField of prev) {
    const nextField = nextByKey.get(prevField.key);
    if (!nextField) {
      // Removal is always allowed. If the field had answers, updateCenso
      // erases them from member docs in the same batch (see updateCenso.ts).
      continue;
    }
    if (prevField.source !== nextField.source) {
      throw new HttpsError(
        'failed-precondition',
        `No se puede cambiar el origen del campo "${prevField.key}".`,
      );
    }
    if (prevField.source === 'custom' && nextField.source === 'custom') {
      if (prevField.type && prevField.type !== nextField.type) {
        throw new HttpsError(
          'failed-precondition',
          `No se puede cambiar el tipo del campo "${prevField.key}".`,
        );
      }
      if (nextField.optionsSource === undefined && prevField.optionsSource === undefined) {
        const prevOpts = new Set(prevField.options ?? []);
        const nextOpts = new Set(nextField.options ?? []);
        const removed = [...prevOpts].filter((o) => !nextOpts.has(o));
        const usedValues = used[prevField.key] ?? new Set();
        for (const r of removed) {
          if (usedValues.has(r)) {
            throw new HttpsError(
              'failed-precondition',
              `No se puede eliminar la opción "${r}" del campo "${prevField.key}" porque ya está en uso.`,
            );
          }
        }
      }
    }
  }
}
