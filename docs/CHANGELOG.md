# Changelog

All notable changes to BusinessOS are recorded here. Format based on [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

### Added (2026-12-19)

- **Vouchers** section (Business → Vouchers): payment vouchers with the fields of the paper voucher (PV No., Dated, Sum of Rupees, In Words, Paid To, On Account of, Prepared By, Received By). The PV number (PV/26-27/00001) is given on saving; the amount in words is written automatically (Indian system). Vouchers post nothing to the ledger.
- Voucher PDF (A5 landscape) with the SHM logo header. Send it to the payee on WhatsApp: the chat opens with a message and a link to the PDF (`/api/v1/public/vouchers/:token/pdf`, a 192-bit random token, no sign-in), or the PDF file itself is shared on phones.
- SHM logo as WebP (`client/public/brand/shm.webp`); the PDF uses `server/assets/shm-logo.jpg` (PDF fonts and images cannot use WebP).

### Added (Phase 9, 2026-12-13)

- Financial integrity checks (13 invariants) as a daily job, an API endpoint, a card on the Background jobs page and a server command.
- Authorization tests generated from the route registry (401 anonymous, 403 without permission on every route) and upload attack tests.
- Backup and restore scripts with checksums, retention, overwrite protection and a passed restore drill.
- Server-side account recovery command for the single administrator.
- Deployment guide (Nginx, TLS, systemd, least-privilege MySQL users, monitoring) and runbooks.

### Security (Phase 9)

- Pinned patched versions of transitive dependencies `effect` (≥3.22.1) and `minimatch` (≥11.0.8); `pnpm audit` is clean.

### Added (Phase 8, 2026-12-13)

- Balance sheet, direct-method cash-flow statement, recurring revenue, renewal forecast and salary summary, each with a ledger reconciliation check.
- CSV, Excel and PDF/print exports built from the displayed rows.
- Email notifications (SMTP, digest, at-most-once delivery) with settings, test email and retry of failures.
- Background jobs page with last run, failures and "Run now"; one job registry for worker and UI.
- Bank statement CSV import with duplicate protection, match suggestions and one-to-one auto-match.

### Added (Phase 7, 2026-12-13)

- Sales pipeline: leads, follow-ups, quotations with revisions, acceptance, sales orders and draft invoices from orders; pipeline forecast (never revenue).
- Purchase orders with draft bills from orders (PO → bill → payment).
- Employees, effective-dated salary structures, monthly payroll (prepare, accrue, pay, void), salary advances and recovery; payroll reconciliation.
- Software subscription register with normalised monthly/annual INR cost, renewals and linked bills.
- Reminders for software renewals and due follow-ups; attachments for POs, quotations, subscriptions and employees.

### Fixed (Phase 7)

- Invoice/bill editor and website form party pickers search the server (no 100-client limit).

### Added (Phase 6, 2026-12-12)

- Industrial projects: configurable types, milestones (invoiced once), team, accountant-reviewed revenue deferral/release, profitability with CSV export.
- Cost allocations from posted vendor bills to projects, training batches and marketing contracts (no second posting).
- Digital marketing contracts, campaigns, service-fee invoices and a client advertising-funds ledger held as a liability, with reconciliation.
- Training institutions, courses, batches, enrolments with installment plans, installment invoices and batch profitability.
- Reminders for marketing renewals and due milestones/installments.

### Fixed (Phase 6)

- Record-payment page client/vendor picker searches the server and always lists a preselected party.

### Added (Phase 5, 2026-12-12)

- Maintenance plans and AMC contracts with billing cycles invoiced once each, and collected/outstanding amounts taken from receipts.
- Razorpay subscriptions (official SDK, test mode): hosted authorisation link, sync, cancel; plans reused.
- Signed webhook receiver (raw body, HMAC, dedupe by event ID, immutable payloads) with a retrying queue processed by the worker.
- Exactly-once receipts into Razorpay Clearing from captured charges; failure counting and notifications; out-of-order protection.
- Settlement import and reconciliation with automatic posting only when fully matched; Razorpay page with the Clearing difference.
- AMC due-date and contract-ending reminders; expiry of ended contracts.

### Fixed (Phase 5)

- Contract form client picker searches the server instead of listing the first 100 clients.

### Added (Phase 4, 2026-12-12)

- Websites with multiple domains, hosting services, SSL certificates and servers; maintenance logs; append-only renewal history.
- Expiry registry, configurable reminder windows (default 30/15/7/3 days), reminder job that raises each window once, background worker and job-run log.
- Notification centre (header bell and page).
- Encrypted server credentials with audited reveal; private attachments with content-verified types.

### Fixed

- Test cleanup used guessed User relation names; it now uses a Prisma-typed filter so missing relations fail compilation.

### Added (Phase 3, 2026-12-12)

- Clients and vendors; invoices and vendor bills with shared line maths (discount, IGST or CGST+SGST); receipts and vendor payments with partial allocation, advances, advance application and void.
- Bank and cash accounts with opening balances, internal transfers, statement lines and reconciliation view.
- Receivables/payables ageing reconciled to the ledger, accrual profit and loss, cash receipts and payments, financial dashboard with charts and table views.
- Control accounts protected from manual journals; document integrity constraints and triggers.

### Fixed

- Web unit test timeout raised to 15 s for slow environments.

### Added (Phase 2, 2026-12-12)

- Double-entry ledger: chart of accounts (55 starter accounts, 30 posting roles, 6 business verticals), journal entries and lines, monthly accounting periods, gap-free number sequences.
- Database-enforced integrity: CHECK constraints and triggers that block unbalanced posting and any change to posted or reversed entries.
- Posting engine: transactional, idempotent by source event, period-locked, audited; manual drafts, posting, exact-mirror reversals; period close/reopen with reasons.
- Trial balance and general ledger APIs and screens; chart of accounts management; journal editor with live balance; CSV export with formula-injection protection.
- 17 ledger integration tests, 8 posting-rule unit tests, ledger E2E workflow.

### Fixed

- Ledger foreign keys use `ON UPDATE RESTRICT` (MySQL forbids CHECK constraints on columns with cascading FK actions).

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
