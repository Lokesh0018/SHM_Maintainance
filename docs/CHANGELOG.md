# Changelog

All notable changes to BusinessOS are recorded here. Format based on [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

### Verified (Phase 1 gate, 2026-12-12)

- Migration applied to MySQL 8.0.43 with no schema drift; 18 integration and 8 E2E (desktop + mobile) tests passing.

### Fixed

- Sign-out crashed into the error boundary and then failed to redirect (auth state handling).
- Audit and session IPs stored as IPv4-mapped IPv6.
- Integration test setup no longer uses the destructive `prisma migrate reset`.

### Added (Phase 1, 2026-12-12)

- pnpm workspace: `apps/api`, `apps/web`, `packages/shared`; strict TypeScript 6, ESLint 10 (type-checked), Prettier.
- Pinned versions: TypeScript 6.0.3 (typescript-eslint supports < 6.1), Prisma 7.10.1 (npm `latest` currently points to an 8.0 release candidate), Express 5.3, React 19.3, React Router 8.5, Vite 8.4, Tailwind 4.3, Zod 4.6, Vitest 5.1.
- API foundation: env validation, Pino logging, health/readiness, Prisma 7 + MariaDB adapter, initial migration, idempotent seed.
- Authentication: Argon2id, DB sessions (hashed tokens), rotation, idle/absolute expiry, lockout, rate limits, CSRF, forced password change, TOTP 2FA with recovery codes.
- Company settings, audit log and system status APIs and screens; OpenAPI 3.1 generation.
- Web application shell and design system based on the SHM brand.
- Unit (61), integration (17, DB-dependent) and Playwright E2E (DB-dependent) tests.
- Docs: DATABASE.md, API.md, openapi.json; README setup finalized.

### Added (Phase 0, 2026-12-11)

- Planning documents: master plan, architecture, accounting rules, security, implementation status.
- README with project overview and drafted local setup.
- Root repository config: `.gitignore`, `.editorconfig`, `.gitattributes`, `.nvmrc` (Node 24).
- `scripts/db/dev-bootstrap.sql` for creating local MySQL databases and the application user.
- Git repository initialized (no commits yet).
