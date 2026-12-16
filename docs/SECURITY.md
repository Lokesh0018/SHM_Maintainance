# BusinessOS — Security

Status: **Threat model and planned controls (Phase 0).** Each control is marked with the phase that implements it. Phase 9 verifies all of them.

---

## 1. Assets

| Asset                                                                | Sensitivity                            |
| -------------------------------------------------------------------- | -------------------------------------- |
| General ledger, invoices, payments, bank details                     | High: financial integrity              |
| Super Admin credentials and sessions                                 | Critical: full control                 |
| Razorpay API keys and webhook secret                                 | Critical: payment fraud/forgery        |
| Server/hosting credential references                                 | Critical: client infrastructure access |
| Client/employee personal data (names, phones, emails, GSTIN, salary) | High: privacy                          |
| Attachments (contracts, bills, IDs)                                  | High                                   |
| Backups                                                              | Same as the data they contain          |

## 2. Threats (STRIDE summary)

| Threat                 | Example                                                       | Primary controls                                                                                        |
| ---------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Spoofing               | Credential stuffing on login; forged Razorpay webhooks        | Argon2id, lockout and rate limits, TOTP, HMAC webhook verification                                      |
| Tampering              | Editing posted entries; replaying webhooks; CSRF on mutations | DB immutability triggers, idempotency keys, CSRF tokens, SameSite cookies                               |
| Repudiation            | Unclear who changed a figure                                  | Transactional audit log, append-only grants                                                             |
| Information disclosure | IDOR on attachments; secrets in logs/bundles; verbose errors  | Server-side authorization on every route, log redaction, no secrets in frontend, generic error messages |
| Denial of service      | Large uploads; webhook floods; expensive report queries       | Body/upload size limits, rate limits, pagination limits, indexed queries, query timeouts                |
| Elevation of privilege | Hidden UI routes reachable via API                            | Permission middleware on every endpoint, deny by default, authorization tests                           |

## 3. Controls

### 3.1 Authentication and sessions (Phase 1)

- Passwords: **Argon2id** (memory ≥ 19 MiB, t ≥ 2, p = 1, following current OWASP guidance; parameters reviewed in Phase 9). Minimum length 6 (owner decision, 2026-12-15; the original design was 12). No other rules: the common-password, repeated-character, email-name and "must differ from the current password" checks were removed (owner decision, 2026-12-15); no composition rules. Maximum 128 characters (a limit on hashing work). Because 6 characters is weak for an internet-facing system, two-factor sign-in is strongly recommended for every account.
- Bootstrap admin created by the seed script from env variables, flagged `must_change_password`.
- Sessions: 256-bit random token in a cookie; only its **SHA-256 hash** is stored in `user_sessions`. Cookie: `HttpOnly`, `Secure` (prod), `SameSite=Lax`, `Path=/`, `__Host-` prefix in production.
- Session rotation on login, password change and 2FA enablement; all other sessions revoked on password change.
- Idle timeout 30 min and absolute timeout 12 h (configurable). Server-side logout deletes the session.
- Login throttling: per account and per IP, persisted in `login_attempts`; progressive delay, then temporary lockout. Generic "invalid credentials" message.
- **TOTP 2FA** (RFC 6238) with recovery codes stored hashed; TOTP secret encrypted at rest (see 3.5). Timing: Phase 1 if decision D4 is approved, otherwise Phase 9.

### 3.2 Authorization (Phase 1, extended each phase)

- Deny by default. Every router mounts `requireAuth` and `requirePermission('<module>:<action>')`.
- Roles and permissions exist even with one user; the Super Admin role holds all permissions.
- Route inventory test: CI fails if any `/api/v1` route (except the allow-list: `/auth/login`, `/health`, `/ready`, `/webhooks/razorpay`) lacks auth middleware.
- Object-level checks for attachments and any future per-user data.

### 3.3 CSRF (Phase 1)

- Synchronizer token bound to the session, returned by `GET /auth/csrf` (and on login), sent in the `X-CSRF-Token` header for all unsafe methods.
- `Origin`/`Referer` must match the configured app origin for unsafe methods.
- The webhook route is exempt (no cookies are accepted there) and uses signature verification instead.

### 3.4 Transport and headers (Phase 1 / Phase 9)

- HTTPS only in production; HSTS (`max-age` ≥ 1 year after verification); HTTP → HTTPS redirect at Nginx.
- Helmet: strict CSP (`default-src 'self'`; no inline scripts; Razorpay checkout origins added only on pages that need them in Phase 5), `frame-ancestors 'none'`, `X-Content-Type-Options`, `Referrer-Policy: strict-origin-when-cross-origin`.
- `trust proxy` set to exactly one hop (Nginx) so rate limits use the real client IP.

### 3.5 Secrets and encryption (Phase 1 / Phase 4)

- All secrets come from environment variables (or a secrets manager in production), validated at boot. `.env` files are git-ignored; only `.env.example` with placeholders is committed.
- Frontend receives no secrets. Only `VITE_`-prefixed public config (e.g. the Razorpay **key ID**, which is public by design) is exposed.
- Application-level encryption for TOTP secrets and credential references: **AES-256-GCM** with a random 96-bit IV per value, key from `DATA_ENCRYPTION_KEY` (32 bytes, base64), key version stored with the ciphertext to allow rotation. The key never lives in the DB.
- **Implemented (Phase 4):** `credential_refs` stores a password-manager reference and/or an AES-256-GCM encrypted secret (key and key version from the environment). Secrets are never returned by list/detail endpoints or written to audit logs; `POST /infrastructure/credentials/:id/reveal` requires `infra:secrets:reveal`, uses the auth rate limit and is audited on every call. The UI hides revealed secrets again after 30 seconds.
- Server passwords, API tokens and private keys are **not stored** by default. The `credential_refs` table stores a pointer to an external vault/password manager entry; storing an encrypted value requires an explicit opt-in per record and is audit-logged on every reveal.
- Razorpay test and live credentials are separate variables; the app refuses to start with live keys unless `RAZORPAY_MODE=live` **and** `RAZORPAY_LIVE_APPROVED=true`.

### 3.6 Input handling (all phases)

- Zod validation on every request body, query and param; unknown keys stripped or rejected.
- Prisma parameterized queries; any `$queryRaw` uses tagged templates only. `$queryRawUnsafe` is banned by lint rule.
- Sort/filter fields are allow-listed per endpoint.
- JSON body limit 1 MB (webhook route 256 KB raw).
- CSV export: cells beginning with `= + - @ \t \r` are prefixed with `'` to prevent formula injection.

### 3.7 File uploads (Phase 4, implemented)

- Size limit (default 15 MB), extension + magic-byte MIME allow-list (PDF, PNG, JPEG, WebP, XLSX, DOCX, CSV).
- Random storage keys; original filename stored only as metadata and sanitized on download (`Content-Disposition`).
- Served with `Content-Type` from stored metadata and `X-Content-Type-Options: nosniff`; never from a public path.
- Malware scanning (ClamAV) is an optional Phase 9 item.

### 3.8 Razorpay webhook (Phase 5, implemented)

- Dedicated route mounted **before** JSON parsing with `express.raw({ type: 'application/json', limit: '256kb' })`.
- HMAC-SHA256 of the exact raw body with the webhook secret, compared in constant time (`crypto.timingSafeEqual`) to the signature header. Exact header and event names are re-verified against the official docs before coding.
- Valid events are stored with a unique provider event ID, then acknowledged with 2xx quickly; processing happens in the worker. Invalid signature → 400, nothing stored except a rate-limited security log line.
- Payment state is always confirmed from the verified event or a server-side API fetch, never from frontend callbacks.
- **As built:**
  - The route is mounted outside the route registry (raw body), so it is not in `PUBLIC_ROUTE_ALLOWLIST`. It accepts any content type as raw bytes, reads no cookie or session, and has its own 600/min limiter.
  - Without `RAZORPAY_WEBHOOK_SECRET` it returns 503.
  - A malformed signature (not 64 hex characters) is rejected before the comparison.
  - `x-razorpay-event-id` must match `[A-Za-z0-9_.:-]{1,64}`.
  - DB triggers make `razorpay_events` payloads immutable and undeletable.
  - `GET /razorpay/events` never returns payloads.
- **Credentials:** live keys are refused at startup unless `RAZORPAY_MODE=live` and `RAZORPAY_LIVE_APPROVED=true`, and the key ID prefix must match the mode. The UI shows only a masked key ID.

### 3.8a Email (Phase 8)

- SMTP credentials live only in the API environment; STARTTLS is required unless implicit TLS (465) is configured. Email bodies escape all notification text. Test sends use the auth rate limit. Recipients are limited to 10 configured addresses; nothing is sent to clients.

### 3.9 Logging and audit (Phase 1 / Phase 2)

- Pino JSON logs with request ID; redact `authorization`, `cookie`, `set-cookie`, `password*`, `*secret*`, `*token*`, `totp*`, and bank-account numbers.
- Audit log entries for authentication events, settings changes and every financial mutation, written in the same transaction.
- Production DB grants: the app user cannot `UPDATE`/`DELETE` `audit_logs`, or `DELETE` from `journal_entries`/`journal_lines`.

### 3.10 Database and infrastructure (Phase 9)

- MySQL bound to `127.0.0.1` (or a private interface); firewall allows only 22 (restricted), 80 and 443.
- Separate DB users: `businessos_app` (DML only), `businessos_migrate` (DDL, used only by deploys and restores), `businessos_backup` (read + lock). Grants and env files: DEPLOYMENT.md §2–3. Verified 2026-12-13: the app runs and passes all tests with DML only, and cannot alter the schema or drop the immutability triggers.
- **Dev note:** the local MySQL currently listens on `0.0.0.0:3306`. Acceptable on a firewalled workstation; consider `bind-address=127.0.0.1` in `my.ini`.
- Nightly backups with checksums and retention, off-server copy via `BACKUP_UPLOAD_CMD` (D14); restore drill passed in development 2026-12-13 (RUNBOOKS.md R4–R5). `DATA_ENCRYPTION_KEY` is kept out of backups and stored separately.
- Dependency audit (`npm audit`, lockfile committed): clean on 2026-12-13 after overrides for `effect` and `minimatch`.
- Account recovery for the single admin only from a server shell (`npm run recover-account -w @businessos/server`): ends sessions, forces a new password and two-factor, audited.
- Daily financial integrity checks raise a critical alert on any failure.

## 4. Privacy

- Collect only fields needed for operations and accounting. No card or bank credentials for Razorpay payments are stored; Razorpay holds them.
- Employee salary data is restricted to a dedicated permission (`hr:salary:read`).
- Raw webhook payloads are kept for reconciliation with restricted access and a retention period to be confirmed.

## 5. Verification checklist (Phase 9)

- [x] Route inventory test: all non-public routes authenticated and permission-checked
- [x] CSRF test: unsafe requests without token/with wrong origin rejected
- [x] Session tests: rotation, idle/absolute expiry, logout invalidation, revoke on password change
- [x] Brute-force test: lockout triggers; generic messages
- [x] Webhook tests: bad signature, replay, duplicate, out-of-order, oversized body
- [x] Upload tests: type spoofing, oversize, path traversal in filename, unauthorized download
- [x] Secret scan of the repository history
- [x] `npm audit` with no unresolved high/critical issues
- [ ] Headers verified (CSP, HSTS, etc.) on staging
