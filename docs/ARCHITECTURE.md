# BusinessOS — Architecture

Status: **Proposed (Phase 0)**. Folder structure and libraries are created in Phase 1; exact library versions are pinned then and recorded in the CHANGELOG.

---

## 1. System context

```
                    ┌──────────────────────────── VPS (Linux) ────────────────────────────┐
 Browser (admin) ──HTTPS──▶ Nginx ──▶ /            static SPA (apps/web build)          │
                    │         │                                                        │
                    │         └──▶ /api/v1/*  ──▶ Node API process (apps/api, Express)  │
 Razorpay ─HTTPS webhook──▶ /api/v1/webhooks/razorpay ──┘        │                     │
                    │                                            ▼                     │
                    │                         MySQL 8 (127.0.0.1 only) ◀── Worker process │
                    │                                            │     (jobs, reminders, │
                    │                                            │      webhook processing)
                    └────────────────────────────────────────────┼─────────────────────┘
                                                                 ▼
                                   Private object storage (attachments, backups)
                                   SMTP provider (email notifications)
```

- **Modular monolith.** One API codebase, two runtime entry points: `server` (HTTP) and `worker` (background jobs). Both share domain modules.
- The SPA is served as static files; the API is same-origin under `/api/v1`, which lets cookies use `SameSite=Strict`/`Lax` and avoids CORS in production.

---

## 2. Technology choices

| Concern             | Choice                                                                                        | Notes                                                                   |
| ------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Runtime             | Node.js 24 LTS                                                                                | `.nvmrc`                                                                |
| Monorepo            | pnpm workspaces                                                                               | No Turborepo unless build times warrant it                              |
| API framework       | Express 5                                                                                     | Native async error propagation                                          |
| ORM / migrations    | Prisma (MySQL provider), `prisma migrate` with checked-in SQL migrations                      | Raw SQL migration steps for CHECK constraints and immutability triggers |
| Validation          | Zod (shared between web and api)                                                              | Single source for request/response contracts                            |
| API docs            | OpenAPI 3.1 generated from Zod (`@asteasolutions/zod-to-openapi`)                             | Swagger UI only outside production                                      |
| Logging             | Pino + pino-http                                                                              | Redaction of cookies, auth headers, secrets, PII fields                 |
| Auth                | Server-side sessions, opaque token cookie, Argon2id (`argon2`), TOTP (`otplib` or equivalent) | See SECURITY.md                                                         |
| Security middleware | Helmet, express-rate-limit, custom CSRF middleware                                            |                                                                         |
| Money               | `decimal.js` (Prisma `Decimal`), DB `DECIMAL(15,2)`                                           | Strings on the wire                                                     |
| Dates               | `date-fns` + `@date-fns/tz`                                                                   | DATE columns for business dates; UTC `DATETIME(3)` for timestamps       |
| Jobs                | MySQL-backed queue (`jobs` table, `SKIP LOCKED`) + scheduler in worker                        | No Redis dependency                                                     |
| Frontend            | React 19 + TypeScript + Vite                                                                  |                                                                         |
| Styling             | Tailwind CSS v4 + shadcn/ui (Radix primitives)                                                | Design tokens in CSS variables                                          |
| Routing             | React Router (data router), route-level `lazy`                                                |                                                                         |
| Server state        | TanStack Query                                                                                | Query-key factories per feature                                         |
| Tables              | TanStack Table                                                                                | Server-side pagination/sort/filter                                      |
| Forms               | React Hook Form + Zod resolver                                                                |                                                                         |
| Charts              | Recharts                                                                                      |                                                                         |
| Icons               | lucide-react                                                                                  |                                                                         |
| Tests               | Vitest (unit/integration), Supertest, Playwright (E2E)                                        | Integration tests run against a real MySQL test DB                      |
| Payments            | Razorpay official Node SDK                                                                    | Phase 5                                                                 |

---

## 3. Repository structure (to be created in Phase 1)

```
/
├── apps/
│   ├── api/
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   ├── migrations/              # checked in, never edited after apply
│   │   │   └── seed/                    # deterministic seeds (CoA, roles, settings)
│   │   ├── src/
│   │   │   ├── server.ts                # HTTP entry point
│   │   │   ├── worker.ts                # background worker entry point
│   │   │   ├── app.ts                   # express app factory (testable)
│   │   │   ├── config/                  # env schema (zod), config object
│   │   │   ├── lib/                     # db client, logger, money, dates, errors, crypto
│   │   │   ├── middleware/              # auth, csrf, rate-limit, request-id, error handler
│   │   │   ├── jobs/                    # queue, scheduler, job handlers
│   │   │   ├── modules/
│   │   │   │   ├── auth/
│   │   │   │   ├── ledger/              # accounts, journals, posting engine, periods
│   │   │   │   ├── sales/               # invoices, credit notes, quotations, orders, leads
│   │   │   │   ├── purchasing/          # vendors, POs, vendor bills, expenses
│   │   │   │   ├── payments/            # payments, allocations, transfers
│   │   │   │   ├── banking/             # bank accounts, bank txns, reconciliation
│   │   │   │   ├── clients/
│   │   │   │   ├── infrastructure/      # websites, domains, hosting, ssl, servers, logs
│   │   │   │   ├── maintenance/         # AMC plans, contracts, subscriptions
│   │   │   │   ├── razorpay/            # SDK adapter, webhooks, reconciliation
│   │   │   │   ├── projects/
│   │   │   │   ├── marketing/
│   │   │   │   ├── training/
│   │   │   │   ├── hr/                  # employees, salaries
│   │   │   │   ├── software-subscriptions/
│   │   │   │   ├── reports/
│   │   │   │   ├── dashboard/
│   │   │   │   ├── notifications/
│   │   │   │   ├── attachments/
│   │   │   │   ├── audit/
│   │   │   │   └── settings/
│   │   │   │       (each module: *.routes.ts, *.controller.ts, *.service.ts,
│   │   │   │        *.repository.ts, *.schemas.ts, *.posting.ts?, __tests__/)
│   │   │   └── openapi/
│   │   └── test/                        # integration helpers, DB reset, factories
│   └── web/
│       ├── src/
│       │   ├── app/                     # providers, router, shell layout
│       │   ├── components/ui/           # shadcn/ui primitives (owned code)
│       │   ├── components/              # shared composites: DataTable, MoneyCell, PageHeader…
│       │   ├── features/<module>/       # api.ts, hooks.ts, components/, pages/
│       │   ├── lib/                     # api client, formatters, query client
│       │   └── styles/
│       └── e2e/                         # Playwright specs
├── packages/
│   └── shared/                          # zod contracts, enums, money/date helpers, types
├── scripts/
│   └── db/                              # bootstrap SQL, backup/restore scripts
├── docs/
├── .env.example                         # per app, placeholders only
└── pnpm-workspace.yaml
```

**Layering rule (API):** `routes → controller (parse/validate, map HTTP) → service (business rules, transactions) → repository (Prisma queries)`. Services in other modules **never** write journal entries directly. They call `ledger.postingService.post(tx, PostingRequest)`, which is the single place that writes to `journal_entries`/`journal_lines`.

**Dependency rule:** modules depend on `ledger`, `audit`, `attachments`, `notifications`; `ledger` depends on nothing domain-specific. Enforced with ESLint `import/no-restricted-paths`.

---

## 4. Cross-cutting design

### 4.1 Money

- DB: `DECIMAL(15,2)` amounts; `DECIMAL(7,4)` rates; `DECIMAL(12,3)` quantities.
- Code: `Decimal` (decimal.js) only. A branded `Money` type in `packages/shared` with `add/sub/mul/round/isZero/compare`, constructed only from strings or `Decimal`.
- JSON: money is a string with exactly 2 decimals (`"12500.00"`). Zod schema `moneyString` validates `^-?\d{1,13}\.\d{2}$`.
- UI: `formatINR()` uses `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })` for display only (lakh/crore grouping); never used for computation. Financial tables use tabular numerals.
- Totals shown in the UI come from the API, not client-side sums.

### 4.2 Dates and time

- Business dates (invoice/due/expiry/entry dates) are `DATE` columns, transported as `YYYY-MM-DD`, with no timezone conversion.
- Event timestamps are `DATETIME(3)` stored in **UTC**; the MySQL session time zone is set to `+00:00` on connection.
- "Today", FY boundaries, period ranges and reminder windows are computed in **Asia/Kolkata** in one shared helper (`businessToday()`, `fyRange(date)`).

### 4.3 API conventions

- Base path `/api/v1`. JSON. Envelope:
  ```json
  { "data": { … }, "meta": { "page": 1, "pageSize": 25, "total": 240 } }
  { "error": { "code": "JOURNAL_UNBALANCED", "message": "…", "details": [ … ], "requestId": "…" } }
  ```
- Status codes: 200/201/204, 400 validation, 401 unauthenticated, 403 forbidden/CSRF, 404, 409 conflict (duplicates, state transitions, idempotency), 422 business-rule violation, 429, 500.
- Lists: `?page&pageSize(≤100)&sort=field:asc&q=&filter[...]`. Cursor pagination for ledger lines and audit logs.
- State changes are explicit actions (`POST /invoices/:id/issue`, `/void`, `/journal-entries/:id/post`, `/reverse`), not generic PATCHes of a status field.
- Mutating endpoints accept an optional `Idempotency-Key` header for user-initiated financial actions (stored with result for 24h).

### 4.4 Identifiers

- PK: UUIDv7 `CHAR(36)`, generated in the application.
- Human numbers: `entry_number`, `invoice_number`, etc. come from a `number_sequences` table (`doc_type`, `fy`, `next_value`) incremented under `SELECT … FOR UPDATE` inside the same transaction that creates the document. Unique index on the number column as a backstop.

### 4.5 Transactions and concurrency

- Every financial use case runs in one `prisma.$transaction` (interactive) at `READ COMMITTED` with explicit row locks on rows whose balances are derived (e.g. invoice row locked before allocation).
- Optimistic concurrency (`version` column) on editable operational records to avoid lost updates.
- Deadlock/serialization errors are retried (bounded) at the service boundary.

### 4.6 Derived balances

- No stored account balances. Account balances, AR/AP and invoice outstanding amounts are derived from ledger lines and allocations.
- For performance, invoices/bills carry `amount_allocated` **maintained in the same transaction** as the allocation and verified by the invariant suite (receivables = Σ invoice outstanding). If this ever disagrees with the ledger, the ledger wins and an alert is raised.

### 4.7 Background jobs

- `jobs` table: `id, type, payload (JSON), run_at, status, attempts, max_attempts, locked_by, locked_until, last_error, dedupe_key UNIQUE`.
- Worker polls with `SELECT … FOR UPDATE SKIP LOCKED`, exponential backoff, dead-letter status after `max_attempts`.
- `background_job_runs` records each run for monitoring (Phase 8 UI).
- Scheduled jobs: daily expiry/renewal reminder scan, subscription reconciliation, Razorpay settlement fetch, session cleanup.

### 4.8 Audit

- `audit_logs`: actor, action, entity type/id, before/after JSON diff (sensitive fields redacted), request ID, IP, user agent, timestamp. Written in the same DB transaction as the change it describes.
- Append-only: the application DB user has no `UPDATE`/`DELETE` grant on `audit_logs` in production (separate grants in the deployment runbook).

### 4.9 Attachments

- `attachments` metadata (owner entity, filename, mime, size, sha256, storage key). Binary in private storage (local dir outside web root in dev, S3-compatible in prod).
- Upload: size limit, MIME allow-list verified by magic bytes, random storage keys. Download only through an authenticated, authorized endpoint (streamed) or short-lived signed URLs.

### 4.10 Frontend architecture

- `features/<module>` owns its API functions, query hooks, forms and pages. Pages compose; they don't fetch ad hoc.
- A shared `DataTable` provides server-side pagination/sort/filter, column visibility (persisted to localStorage), row actions, CSV export of the current filter, skeletons and empty/error states.
- Forms: RHF + the same Zod schemas from `packages/shared`; server validation errors are mapped back to fields.
- Filter and date-range state lives in URL search params so it persists and is shareable.

### 4.11 Design system (summary; tokens defined in Phase 1)

- Light theme first. Neutral surfaces (`white`, `slate-50/100`), text `slate-900`/navy, one accent family (blue/indigo-600), semantic success/warning/danger/info. Status is always icon/label **plus** color.
- 8px spacing scale, 14px base for dense data views, Inter (or system UI fallback) with tabular figures for numbers.
- Shell: collapsible sidebar (icon rail when collapsed), top bar with breadcrumb, page title, global search (Phase 3+), notification bell, profile menu; mobile drawer under 1024px.
- Accessibility: Radix primitives for focus management, visible focus rings, labelled controls, contrast ≥ 4.5:1, keyboard-navigable tables and menus.

---

## 5. Logical data model (refined from Spec Part G)

Physical columns are defined in Prisma in each phase and documented in `docs/DATABASE.md` (created in Phase 1).

| Group          | Tables                                                                                                                                                                                                                     | Key relationships / constraints                                                                                  |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Identity       | `users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `user_sessions`, `login_attempts`, `user_totp`                                                                                                          | session token stored as SHA-256 hash, unique                                                                     |
| Config         | `company_settings` (single row), `system_settings` (key/value typed), `number_sequences`, `business_verticals`, `tax_rates`                                                                                                |                                                                                                                  |
| Parties        | `clients`, `client_contacts`, `vendors`, `vendor_contacts`                                                                                                                                                                 | GSTIN format-validated, unique when present                                                                      |
| Ledger         | `accounts`, `account_roles` (role key → account), `accounting_periods`, `journal_entries`, `journal_lines`                                                                                                                 | unique `(source_type, source_id, posting_event)`; CHECK on lines; triggers block UPDATE/DELETE of POSTED entries |
| Sales          | `leads`, `lead_activities`, `quotations`, `quotation_items`, `sales_orders`, `sales_order_items`, `invoices`, `invoice_items`, `credit_notes`, `credit_note_items`                                                         | `invoice_number` unique; quotation revisions via `revision_of_id`                                                |
| Purchasing     | `vendors`, `purchase_orders`, `purchase_order_items`, `vendor_bills`, `vendor_bill_items`, `expense_categories` (each → default expense account)                                                                           | unique `(vendor_id, vendor_bill_number)`                                                                         |
| Payments       | `payments` (direction RECEIPT/DISBURSEMENT, party, cash account, method, provider refs), `payment_allocations` (payment → exactly one of invoice / vendor_bill / salary_record / credit_note), `fund_transfers`, `refunds` | allocation amount > 0; Σ allocations ≤ payment amount; CHECK exactly one target                                  |
| Banking        | `bank_accounts` (1:1 with cash-type `accounts`), `bank_transactions` (imported/manual), `bank_reconciliations`, `reconciliation_matches`                                                                                   | unique import hash per bank txn                                                                                  |
| Infrastructure | `websites`, `domains`, `hosting_services`, `ssl_certificates`, `servers`, `maintenance_logs`, `renewal_events`, `credential_refs`                                                                                          | reminders unique `(entity, entity_id, expiry_date, window_days)`                                                 |
| AMC            | `maintenance_plans`, `maintenance_contracts`, `subscriptions`, `subscription_billing_cycles`, `subscription_state_history`                                                                                                 | provider subscription ID unique                                                                                  |
| Razorpay       | `razorpay_customers`, `razorpay_plans`, `razorpay_events` (event ID unique, raw payload, status), `razorpay_settlements`, `razorpay_settlement_items`                                                                      |                                                                                                                  |
| Projects       | `project_types`, `projects`, `project_milestones`, `project_team`, `project_cost_allocations` (→ source bill/expense line)                                                                                                 |                                                                                                                  |
| Marketing      | `marketing_contracts`, `marketing_campaigns`, `ad_fund_movements`                                                                                                                                                          |                                                                                                                  |
| Training       | `training_institutions`, `courses`, `training_batches`, `students`, `enrollments`, `enrollment_installments`, `batch_costs`                                                                                                |                                                                                                                  |
| HR             | `employees`, `salary_structures`, `salary_records` (monthly accrual), `employee_advances`                                                                                                                                  | salary payments are `payments` with party = employee                                                             |
| Software       | `software_subscriptions`, `software_subscription_charges` (→ vendor bill)                                                                                                                                                  |                                                                                                                  |
| System         | `notifications`, `notification_deliveries`, `audit_logs`, `attachments`, `jobs`, `background_job_runs`, `idempotency_keys`                                                                                                 |                                                                                                                  |

Removed/merged versus the Spec's list: `razorpay_subscriptions` → `subscriptions`; `razorpay_payments` → `payments`; `salary_payments` → `payments` + allocations; `software_subscription_payments` → vendor bills + `payments`; `expenses` → vendor bills (an "expense" is a bill that may be paid immediately). See MASTER_PLAN §6.

---

## 6. Environments

|            | Development                      | Test                              | Staging                              | Production               |
| ---------- | -------------------------------- | --------------------------------- | ------------------------------------ | ------------------------ |
| DB         | `businessos_dev`                 | `businessos_test` (reset per run) | separate instance/schema             | private MySQL            |
| Razorpay   | test keys                        | none (signed fixture payloads)    | test keys                            | live keys after sign-off |
| Cookies    | `Secure` off on http://localhost | n/a                               | Secure                               | Secure, `__Host-` prefix |
| Swagger UI | on                               | on                                | auth-protected                       | off                      |
| Email      | log transport                    | log transport                     | real provider, restricted recipients | real                     |

Config is loaded from environment variables only, validated by Zod at boot. Each app has an `.env.example` with placeholders.

---

## 7. Architecture Decision Records

| ADR | Decision                                                                                         | Status         |
| --- | ------------------------------------------------------------------------------------------------ | -------------- |
| 001 | Modular monolith with separate API and worker entry points                                       | Proposed       |
| 002 | pnpm workspaces monorepo (`apps/api`, `apps/web`, `packages/shared`)                             | Proposed (D2)  |
| 003 | Ledger is the only financial source of truth; no stored balances                                 | Proposed       |
| 004 | Decimal arithmetic + `DECIMAL(15,2)` + money as JSON strings                                     | Proposed       |
| 005 | UUIDv7 `CHAR(36)` primary keys; separate human document numbers                                  | Proposed (A16) |
| 006 | Server-side DB sessions with opaque cookie token (not JWT)                                       | Proposed       |
| 007 | MySQL-backed job queue instead of Redis                                                          | Proposed (A15) |
| 008 | DB-level CHECK constraints and triggers enforce ledger immutability in addition to service rules | Proposed       |
| 009 | Account behaviour keyed by **account roles**, not account codes                                  | Proposed       |
| 010 | Direct-method cash-flow statement from cash-account journal lines                                | Proposed       |

ADRs move to "Accepted" when the owner approves Phase 0. Later ADRs get their own files under `docs/adr/` once there are more than a handful.
