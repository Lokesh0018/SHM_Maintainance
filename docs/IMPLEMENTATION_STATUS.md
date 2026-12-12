# BusinessOS — Implementation Status

Last updated: 2026-12-12

| Phase | Name                                       | Status          | Gate                                                                             |
| ----- | ------------------------------------------ | --------------- | -------------------------------------------------------------------------------- |
| 0     | Repository audit and implementation plan   | ☑ Complete      | Reviewed; owner said to continue                                                 |
| 1     | Foundation and application shell           | ◐ Code complete | **Blocked on D1:** migrations, integration and E2E tests need the MySQL dev user |
| 2     | Accounting foundation                      | ☐ Not started   | Needs Phase 1 gate · D5 before real data                                         |
| 3     | Income, expenses, core finance UI          | ☐ Not started   | D6, D7 before real invoices                                                      |
| 4     | Website and infrastructure                 | ☐ Not started   |                                                                                  |
| 5     | AMC and Razorpay                           | ☐ Not started   | D12 test credentials                                                             |
| 6     | Projects, marketing, training              | ☐ Not started   |                                                                                  |
| 7     | Sales, purchases, employees, subscriptions | ☐ Not started   |                                                                                  |
| 8     | Reports, exports, automation               | ☐ Not started   |                                                                                  |
| 9     | Production hardening and release           | ☐ Not started   | D13–D15                                                                          |

Decision IDs (D#) refer to [BUSINESSOS_MASTER_PLAN.md §4](BUSINESSOS_MASTER_PLAN.md#4-decisions-that-need-the-owner-or-accountant).

---

## Phase 1: Foundation and application shell

**Status:** code complete and verified without a database. The exit gate is **not yet met**: the acceptance items that need MySQL (migrations applied, login against a real DB, integration and E2E suites) cannot run until the owner creates the dev database user (decision D1).

### Decisions applied

- D2 pnpm workspaces monorepo: implemented.
- D3 remote: `origin` = GitHub `Lokesh0018/SHM_Maintainance`, branch `main`.
- D4 TOTP 2FA: implemented in Phase 1 (recommended option).

### Delivered

**Workspace:** `apps/api`, `apps/web`, `packages/shared`; strict TypeScript 6.0 (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`); ESLint 10 + typescript-eslint `strict-type-checked` (`no-explicit-any` and `$queryRawUnsafe` banned); Prettier.

**Shared (`packages/shared`):** decimal-safe money (`decimal.js`, half-up, string wire format), Asia/Kolkata business date and April–March FY helpers, Zod contracts for auth, settings and audit, permission catalogue, password policy.

**API (`apps/api`):**

- Prisma 7.10 + `@prisma/adapter-mariadb`; schema for users, roles, permissions, sessions, login attempts, TOTP, company/system settings, audit logs; checked-in initial migration with CHECK constraints; idempotent seed with a one-time bootstrap Super Admin.
- Zod env validation (fails fast; production rules: https origin, no API docs).
- Pino structured logs with redaction and request IDs.
- `/health` (liveness) and `/ready` (DB ping, 2 s timeout).
- Auth: Argon2id; server-side sessions (only the SHA-256 token hash stored); `SameSite=Strict` HttpOnly cookie with the `__Host-` prefix in production; rotation on login, MFA, password change and 2FA enable; idle (30 min) and absolute (12 h) expiry; per-account lockout persisted in `login_attempts`; IP rate limits; HMAC synchronizer CSRF token plus Origin checks; forced first-login password change; TOTP with replay protection, encrypted secret (AES-256-GCM) and Argon2id-hashed recovery codes.
- Declarative route registry with deny-by-default access rules, generated middleware chain and OpenAPI 3.1 document.
- Company settings (audited before/after), audit log listing, system status.
- Helmet headers (CSP, frame-ancestors none, HSTS in production), body size limits, consistent error envelope.

**Web (`apps/web`):** React 19, React Router 8 (lazy routes), TanStack Query, RHF + Zod, Tailwind 4 design tokens from the SHM brand, Radix-based UI primitives. Split-screen login with TOTP/recovery step; forced password change; responsive shell (collapsible sidebar persisted, mobile drawer, breadcrumbs, profile menu, skip link); overview (security checklist, company profile completeness, live system status); company settings form; security settings (password, 2FA setup with QR and recovery codes, disable); audit log (URL-persisted filter and pagination, expandable before/after). Route error boundary, loading skeletons, empty and error states with retry. Navigation lists only working modules.

### Commands executed and results (2026-12-12)

| Command                                                                    | Result                                                                   |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `pnpm format:check`                                                        | ✅ All files formatted                                                   |
| `pnpm lint`                                                                | ✅ 0 problems                                                            |
| `pnpm -r typecheck` / `tsc --noEmit` (api, web, shared)                    | ✅ No errors                                                             |
| `pnpm -r test`                                                             | ✅ 61 passed: shared 14, api 37, web 10                                  |
| `pnpm --filter @businessos/shared build` / `api build` / `web build`       | ✅ Built; web entry chunk 24 kB, vendor chunks split                     |
| `node apps/api/dist/server.js` (no env)                                    | ✅ Exits with readable env validation errors                             |
| `prisma validate` / `prisma generate` / `prisma migrate diff --from-empty` | ✅ Valid; client generated; 11 tables in the migration                   |
| `pnpm --filter @businessos/api openapi`                                    | ✅ `docs/openapi.json` (13 paths)                                        |
| `pnpm test:integration`                                                    | ⏳ **Not run:** needs `TEST_DATABASE_URL` (D1)                           |
| `pnpm test:e2e`                                                            | ⏳ **Not run:** needs DB, seeded admin and `playwright install chromium` |

Unit tests cover, without a database: every protected route returns 401 to anonymous requests; the public-route allow-list; foreign-Origin and cross-site rejection; validation before DB access; malformed and oversized bodies; 404 envelope; readiness 503 when the DB is down; security headers; env rules; AES-GCM tamper detection and key versions; TOTP replay rejection; recovery code format; OpenAPI coverage; money rounding; FY and IST boundaries; password policy; login UI validation and the CSRF header on MFA verification.

Integration suite written (`apps/api/test/integration`, 17 tests): hardened cookie and hash-only token storage, generic errors, lockout, session rotation, CSRF enforcement, idle and absolute expiry, permission denial, deactivated users, forced password change revoking other sessions, 2FA end to end (encrypted secret, MFA gate, replay rejection, single-use recovery codes), audited settings update, GSTIN/PIN validation, audit pagination, readiness with DB.

### Bugs found and fixed during verification

- `/ready` hung for more than 20 s when MySQL was unreachable; it now times out at 2 s, with explicit pool connect and acquire timeouts.
- An "MFA pending" login was recorded as a failed attempt, which would have counted correct passwords toward lockout.
- 2FA setup dialog: render-time side effect and state lost between renders (moved to `useEffect`/`useRef`, with a one-shot guard against StrictMode double setup).
- Vendor chunk regex did not match Windows path separators.

### Known limitations

- IP rate limiting uses an in-memory store, correct for the single API process planned (documented); account lockout is persisted.
- Notification center and global search are not shown: their modules don't exist yet (no placeholder controls).
- Dark mode deferred (spec: only after the light theme is complete).

### Remaining to close the Phase 1 gate

1. Owner runs `scripts/db/dev-bootstrap.sql` (D1) and fills `apps/api/.env`.
2. `pnpm --filter @businessos/api db:deploy && pnpm --filter @businessos/api db:seed`
3. `pnpm test:integration`, then `pnpm test:e2e` (desktop and mobile).
4. Manual check of the shell at 375 px and 1440 px.

---

## Phase 0: Repository audit and implementation plan

**Status:** complete; awaiting review.

### Delivered

- Repository audit (MASTER_PLAN §1)
- `docs/BUSINESSOS_MASTER_PLAN.md`: assumptions, decisions, phase checklist with exit criteria, deviations, risks
- `docs/ARCHITECTURE.md`: system context, technology choices, folder structure, cross-cutting design, logical data model, environments, ADR log
- `docs/ACCOUNTING_RULES.md`: chart of accounts (starter + proposed), posting rules, invariants, periods, recognition policy, report definitions
- `docs/SECURITY.md`: threat model, controls by phase, verification checklist
- `docs/IMPLEMENTATION_STATUS.md` (this file), `docs/CHANGELOG.md`
- `README.md`: overview and drafted local setup
- Root config: `.gitignore`, `.editorconfig`, `.gitattributes`, `.nvmrc`
- `scripts/db/dev-bootstrap.sql`: MySQL dev databases/user bootstrap (placeholder password only)

### Commands executed

| Command                          | Result                                  |
| -------------------------------- | --------------------------------------- |
| `ls -la`, `find . -maxdepth 3`   | Only the Spec file present              |
| `git status`                     | Not a git repository                    |
| `node -v` / `npm -v` / `pnpm -v` | v24.16.0 / 11.13.0 / 11.5.3             |
| `yarn -v`, `docker --version`    | Not installed                           |
| `mysql --version`                | Not on PATH                             |
| `sc query MySQL80`               | Service RUNNING                         |
| `mysqld.exe --version`           | 8.0.43 for Win64                        |
| `netstat -an \| grep :3306`      | Listening on 0.0.0.0:3306 and [::]:3306 |
| `git init -b main`               | Repository initialized; **no commits**  |

### Tests

Not applicable: there is no code in Phase 0.

### Known limitations / open items

- No application code exists yet (by design).
- The MySQL application user/databases do not exist until the owner runs the bootstrap script.
- `docs/DATABASE.md`, `API.md`, `RAZORPAY.md`, `DEPLOYMENT.md`, `BACKUP_RESTORE.md` are created in the phases that produce their content (1, 1, 5, 9, 9).

### Next

Phase 1 (above).
