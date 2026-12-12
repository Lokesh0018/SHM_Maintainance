import type { z } from 'zod';
import { Errors } from '../lib/errors.js';

export interface FieldIssue {
  path: string;
  message: string;
}

export function toFieldIssues(error: z.ZodError): FieldIssue[] {
  return error.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message }));
}

export function parseOrThrow<S extends z.ZodType>(
  schema: S,
  value: unknown,
  where: string,
): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw Errors.validation(toFieldIssues(result.error), `The request ${where} is invalid.`);
  }
  return result.data;
}
