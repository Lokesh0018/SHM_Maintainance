import { createReadStream } from 'node:fs';
import type { RequestHandler, Router } from 'express';
import multer from 'multer';
import { AppError } from '../lib/errors.js';
import type { AppDeps } from '../deps.js';
import { enforceAccess, requireCsrf } from '../middleware/access.js';
import { requestMeta } from './request-meta.js';
import { sessionOrThrow, type AnyRoute } from './route.js';
import { parseOrThrow } from './validate.js';

export function mountRoutes(
  router: Router,
  routes: readonly AnyRoute[],
  deps: AppDeps,
  limiters: { auth: RequestHandler },
): void {
  const csrf = requireCsrf(deps.env);

  for (const route of routes) {
    const chain: RequestHandler[] = [];
    if (route.rateLimit === 'auth') chain.push(limiters.auth);
    chain.push(enforceAccess(route.access), csrf);
    if (route.upload) {
      const single = multer({
        storage: multer.memoryStorage(),
        limits: { fileSize: route.upload.maxBytes, files: 1, fields: 10, fieldSize: 10_000 },
      }).single(route.upload.field);
      chain.push((req, res, next) => {
        single(req, res, (err: unknown) => {
          if (err instanceof multer.MulterError) {
            next(
              err.code === 'LIMIT_FILE_SIZE'
                ? new AppError(413, 'PAYLOAD_TOO_LARGE', 'The file is too large.')
                : new AppError(400, 'VALIDATION_FAILED', 'The upload is not valid.'),
            );
            return;
          }
          next(err);
        });
      });
    }

    chain.push(async (req, res) => {
      const body = route.body ? parseOrThrow(route.body, req.body, 'body') : undefined;
      const query = route.query ? parseOrThrow(route.query, req.query, 'query') : undefined;
      const params = route.params
        ? parseOrThrow(route.params, req.params, 'parameters')
        : undefined;

      const result = await route.handler({
        req,
        res,
        deps,
        body,
        query,
        params,
        meta: requestMeta(req),
        auth: req.auth,
        session: () => sessionOrThrow(req.auth),
      });

      res.setHeader('Cache-Control', 'no-store');
      if ('file' in result) {
        const { file } = result;
        res.setHeader('Content-Type', file.mimeType);
        res.setHeader('Content-Length', String(file.size));
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        // RFC 6266/5987: ASCII fallback plus UTF-8 name; always a download, never rendered inline.
        const ascii = file.fileName.replace(/[^\x20-\x7e]|["\\]/g, '_');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
        );
        await new Promise<void>((resolve, reject) => {
          createReadStream(file.path)
            .on('error', reject)
            .pipe(res)
            .on('finish', resolve)
            .on('error', reject);
        });
        return;
      }
      if ('noContent' in result) {
        res.status(204).end();
        return;
      }
      res
        .status(result.status ?? 200)
        .json(result.meta ? { data: result.data, meta: result.meta } : { data: result.data });
    });

    router[route.method](route.path, ...chain);
  }
}
