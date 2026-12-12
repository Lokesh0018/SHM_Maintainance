import type { RequestHandler, Router } from 'express';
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
