import { z } from 'zod';

const booleanFromString = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

/** Empty means "not set", so a blank line in .env does not count as a credential. */
const optionalSecret = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v === '' ? undefined : v));

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    /** Exact browser origin of the web app, e.g. https://os.shmtechnologies.in */
    APP_ORIGIN: z.url(),
    DATABASE_URL: z
      .string()
      .min(1)
      .refine((v) => v.startsWith('mysql://'), { error: 'DATABASE_URL must be a mysql:// URL' }),
    DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    /** Number of reverse-proxy hops in front of the API (Nginx = 1). */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    SESSION_IDLE_MINUTES: z.coerce
      .number()
      .int()
      .min(5)
      .max(24 * 60)
      .default(30),
    SESSION_ABSOLUTE_HOURS: z.coerce
      .number()
      .int()
      .min(1)
      .max(7 * 24)
      .default(12),
    /** HMAC key for CSRF tokens. At least 32 random characters. */
    CSRF_SECRET: z.string().min(32),
    /** 32-byte key, base64 encoded, for AES-256-GCM application-level encryption. */
    DATA_ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, 'base64').length === 32, {
      error: 'DATA_ENCRYPTION_KEY must be 32 bytes, base64 encoded',
    }),
    DATA_ENCRYPTION_KEY_VERSION: z.coerce.number().int().min(1).default(1),
    MFA_ISSUER: z.string().min(1).max(60).default('BusinessOS'),
    ENABLE_API_DOCS: booleanFromString.optional(),
    LOGIN_MAX_FAILURES: z.coerce.number().int().min(3).max(20).default(5),
    LOGIN_LOCKOUT_MINUTES: z.coerce
      .number()
      .int()
      .min(1)
      .max(24 * 60)
      .default(15),
    /** Private directory for uploaded files (must not be web-served). Relative paths resolve from the API directory. */
    ATTACHMENTS_DIR: z.string().min(1).default('storage/attachments'),
    /** How often the background worker runs scheduled jobs. */
    /**
     * Shared hosting (one Node.js process per site): run the background loops inside the web
     * process instead of a separate worker, and serve the built web app from SERVE_WEB_DIR.
     */
    RUN_WORKER_IN_PROCESS: booleanFromString.default(false),
    SERVE_WEB_DIR: z.string().min(1).optional(),
    WORKER_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(1440).default(60),
    /** How often the worker processes queued Razorpay webhook events. */
    WEBHOOK_POLL_SECONDS: z.coerce.number().int().min(2).max(3600).default(15),
    /** Razorpay (Phase 5). Test and live keys are separate; live needs explicit owner approval. */
    RAZORPAY_MODE: z.enum(['test', 'live']).default('test'),
    RAZORPAY_KEY_ID: optionalSecret.pipe(
      z
        .string()
        .regex(/^rzp_(test|live)_[A-Za-z0-9]+$/, { error: 'Must be a Razorpay key ID' })
        .optional(),
    ),
    RAZORPAY_KEY_SECRET: optionalSecret,
    RAZORPAY_WEBHOOK_SECRET: optionalSecret,
    RAZORPAY_LIVE_APPROVED: booleanFromString.default(false),
    /** Outgoing email (Phase 8). Optional: without SMTP_HOST, email notifications stay off. */
    SMTP_HOST: optionalSecret,
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    /** true = implicit TLS (port 465); false = STARTTLS upgrade (587), which is required. */
    SMTP_SECURE: booleanFromString.default(false),
    SMTP_USER: optionalSecret,
    SMTP_PASSWORD: optionalSecret,
    EMAIL_FROM: optionalSecret.pipe(
      z.email({ error: 'EMAIL_FROM must be an email address' }).optional(),
    ),
  })
  .superRefine((env, ctx) => {
    if ((env.RAZORPAY_KEY_ID === undefined) !== (env.RAZORPAY_KEY_SECRET === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['RAZORPAY_KEY_SECRET'],
        message: 'Set both RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET, or neither',
      });
    }
    if (env.RAZORPAY_KEY_ID && !env.RAZORPAY_KEY_ID.startsWith(`rzp_${env.RAZORPAY_MODE}_`)) {
      ctx.addIssue({
        code: 'custom',
        path: ['RAZORPAY_KEY_ID'],
        message: `RAZORPAY_MODE is ${env.RAZORPAY_MODE} but the key is not a ${env.RAZORPAY_MODE} key`,
      });
    }
    if (env.SMTP_HOST && !env.EMAIL_FROM) {
      ctx.addIssue({
        code: 'custom',
        path: ['EMAIL_FROM'],
        message: 'Set EMAIL_FROM when SMTP_HOST is set',
      });
    }
    if (env.RAZORPAY_MODE === 'live' && !env.RAZORPAY_LIVE_APPROVED) {
      ctx.addIssue({
        code: 'custom',
        path: ['RAZORPAY_LIVE_APPROVED'],
        message: 'Live Razorpay keys need owner approval: set RAZORPAY_LIVE_APPROVED=true',
      });
    }
    if (env.NODE_ENV === 'production') {
      if (!env.APP_ORIGIN.startsWith('https://')) {
        ctx.addIssue({
          code: 'custom',
          path: ['APP_ORIGIN'],
          message: 'Must be https in production',
        });
      }
      if (env.ENABLE_API_DOCS === true) {
        ctx.addIssue({
          code: 'custom',
          path: ['ENABLE_API_DOCS'],
          message: 'API docs must not be served in production',
        });
      }
    }
  });

export type Env = z.output<typeof envSchema> & { isProduction: boolean; apiDocsEnabled: boolean };

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  const env = parsed.data;
  return {
    ...env,
    isProduction: env.NODE_ENV === 'production',
    apiDocsEnabled: env.ENABLE_API_DOCS ?? env.NODE_ENV !== 'production',
  };
}
