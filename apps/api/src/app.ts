import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import swaggerUi from 'swagger-ui-express';
import type { AppDeps } from './deps.js';
import { createLocalStorage, type FileStorage } from './lib/storage.js';
import { mountRoutes } from './http/mount.js';
import { requireSameOrigin } from './middleware/access.js';
import { apiNotFound, errorHandler } from './middleware/error-handler.js';
import { createRateLimiters } from './middleware/rate-limit.js';
import { loadSession } from './middleware/session.js';
import { buildOpenApiDocument } from './openapi/document.js';
import { allRoutes } from './routes.js';
import { createRazorpayGateway, type RazorpayGateway } from './modules/razorpay/gateway.js';
import { mountRazorpayWebhook } from './modules/razorpay/webhook.js';
import { createMailer, type Mailer } from './modules/email/email.service.js';

/** Monorepo root (from src/app.ts or dist/app.js): relative SERVE_WEB_DIR values resolve here. */
const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

export interface AppOptions {
  /** Disable IP rate limiting (integration tests exercise lockout logic directly). */
  disableRateLimit?: boolean;
  /** Process Razorpay events right after they arrive (default). Tests drive processing explicitly. */
  processWebhooksInline?: boolean;
}

export function createApp(
  input: Omit<AppDeps, 'storage' | 'razorpay' | 'mailer'> & {
    storage?: FileStorage;
    razorpay?: RazorpayGateway | null;
    mailer?: Mailer | null;
  },
  options: AppOptions = {},
): Express {
  const deps: AppDeps = {
    ...input,
    storage: input.storage ?? createLocalStorage(input.env.ATTACHMENTS_DIR),
    razorpay: input.razorpay === undefined ? createRazorpayGateway(input.env) : input.razorpay,
    mailer: input.mailer === undefined ? createMailer(input.env) : input.mailer,
  };
  const { env, logger } = deps;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY_HOPS);
  app.set('etag', false);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id =
          typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === '/api/v1/health' },
    }),
  );

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          // swagger-ui (non-production only) needs inline styles.
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
        },
      },
      strictTransportSecurity: env.isProduction
        ? { maxAge: 31_536_000, includeSubDomains: true }
        : false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );

  const limiters = createRateLimiters({ disabled: options.disableRateLimit === true });
  const api = express.Router();

  // Signature-authenticated, raw body: mounted BEFORE the JSON parser, cookies and sessions.
  mountRazorpayWebhook(api, deps, limiters.webhook, {
    processInline: options.processWebhooksInline !== false,
  });

  api.use(limiters.api);
  api.use(express.json({ limit: '1mb' }));
  api.use(cookieParser());
  api.use(requireSameOrigin(env));
  api.use(loadSession(deps));

  if (env.apiDocsEnabled) {
    const doc = buildOpenApiDocument(allRoutes);
    api.get('/openapi.json', (_req, res) => {
      res.json(doc);
    });
    api.use('/docs', swaggerUi.serve, swaggerUi.setup(doc));
  }

  mountRoutes(api, allRoutes, deps, limiters);
  api.use(apiNotFound());

  app.use('/api/v1', api);
  if (env.SERVE_WEB_DIR) mountWebApp(app, path.resolve(REPO_ROOT, env.SERVE_WEB_DIR));
  app.use(errorHandler(logger));
  return app;
}

/**
 * Serves the built web app when there is no Nginx in front (shared hosting): hashed assets are
 * cached for a year, every other GET outside /api falls back to index.html, never cached, so a new
 * release is picked up on the next page load. Same rules as deploy/nginx/businessos.conf.
 */
function mountWebApp(app: Express, dir: string): void {
  app.use(
    '/assets',
    express.static(path.join(dir, 'assets'), {
      index: false,
      immutable: true,
      maxAge: '365d',
    }),
  );
  // A missing asset is a plain 404, never the HTML fallback (which would break as a script).
  app.use('/assets', (_req, res) => {
    res.status(404).end();
  });
  app.use(
    express.static(dir, {
      index: false,
      setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache'),
    }),
  );
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(dir, 'index.html'));
  });
}
