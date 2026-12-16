import type { ApiErrorBody } from '@businessos/shared';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from 'pino';
import { ZodError } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import { requestIdOf } from '../http/request-meta.js';
import { toFieldIssues } from '../http/validate.js';
import { AppError } from '../lib/errors.js';

function body(err: AppError, requestId: string): ApiErrorBody {
  return {
    error: {
      code: err.code,
      message: err.message,
      ...(err.details !== undefined ? { details: err.details } : {}),
      requestId,
    },
  };
}

function hasStatus(err: unknown): err is { status: number; type?: string } {
  return (
    typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number'
  );
}

export function apiNotFound(): RequestHandler {
  return (_req, _res, next) => {
    next(new AppError(404, 'NOT_FOUND', 'API endpoint not found.'));
  };
}

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err: unknown, req, res, _next) => {
    const requestId = requestIdOf(req);
    let appError: AppError;

    if (err instanceof AppError) {
      appError = err;
    } else if (err instanceof ZodError) {
      appError = new AppError(
        400,
        'VALIDATION_FAILED',
        'The request is invalid.',
        toFieldIssues(err),
      );
    } else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      appError = new AppError(409, 'CONFLICT', 'A record with these details already exists.');
    } else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
      appError = new AppError(404, 'NOT_FOUND', 'Record not found.');
    } else if (err instanceof Error && err.message.includes('LEDGER_IMMUTABLE')) {
      appError = new AppError(
        409,
        'LEDGER_IMMUTABLE',
        'Posted ledger entries cannot be changed. Reverse the entry instead.',
      );
    } else if (err instanceof Error && err.message.includes('LEDGER_INTEGRITY')) {
      appError = new AppError(
        422,
        'JOURNAL_UNBALANCED',
        'The ledger rejected this entry because it is not balanced or complete.',
      );
    } else if (hasStatus(err) && err.status === 413) {
      appError = new AppError(413, 'PAYLOAD_TOO_LARGE', 'The request body is too large.');
    } else if (hasStatus(err) && err.status === 400 && err.type === 'entity.parse.failed') {
      appError = new AppError(400, 'VALIDATION_FAILED', 'The request body is not valid JSON.');
    } else {
      logger.error({ err, requestId }, 'Unhandled error');
      appError = new AppError(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.');
    }

    if (appError.status >= 500 && err instanceof AppError) {
      logger.error({ err, requestId }, 'Server error');
    }
    res.status(appError.status).json(body(appError, requestId));
  };
}
