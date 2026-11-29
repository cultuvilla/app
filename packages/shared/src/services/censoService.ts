import { getCallable } from './callableTransport';

import type { ProfileFormField, ProfileAnswers } from '../models/municipality/CensoTypes';

/**
 * Pure: returns the list of required field keys missing from a member's answers.
 */
export function missingRequiredAnswers(
  fields: ProfileFormField[],
  answers: ProfileAnswers,
): string[] {
  return fields
    .filter((f) => f.required)
    .filter((f) => isAnswerEmpty(answers[f.key]))
    .map((f) => f.key);
}

function isAnswerEmpty(v: unknown): boolean {
  if (v === undefined || v === null) return true;
  if (typeof v === 'string') return v.trim() === '';
  if (Array.isArray(v)) return v.length === 0;
  return false;
}

/**
 * Pure: is the censo complete given the fields and answers?
 */
export function isCensoComplete(
  fields: ProfileFormField[],
  answers: ProfileAnswers,
): boolean {
  return missingRequiredAnswers(fields, answers).length === 0;
}

/**
 * Calls the updateCenso Cloud Function. The function validates the transition
 * server-side against current member answers and writes atomically.
 */
export async function updateCensoSchema(
  municipalityId: string,
  fields: ProfileFormField[],
): Promise<void> {
  const fn = getCallable<{ municipalityId: string; fields: ProfileFormField[] }, { ok: true }>('updateCenso');
  await fn({ municipalityId, fields });
}
