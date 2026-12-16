import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError } from './api';

/**
 * Maps server-side validation issues onto form fields. Returns the message for issues that don't
 * match a field (to show in a form-level alert).
 */
export function applyServerErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
): string | null {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.';
  let unmatched = false;
  for (const issue of error.fieldIssues) {
    const field = fields.find((f) => f === issue.path);
    if (field) setError(field, { type: 'server', message: issue.message });
    else unmatched = true;
  }
  return error.fieldIssues.length === 0 || unmatched ? error.message : null;
}
