# BusinessOS

Internal operations, maintenance, revenue, expense and financial-control platform for **SHM Technologies**.

> **Status: Phases 0–4 and 6–8 complete. Phase 5 (AMC and Razorpay) is code complete and waits for a real Razorpay test-mode run (needs test keys). Phase 9 (production hardening) is in progress: hardening, tests, backups and runbooks are done; deployment waits for the server and domain (D13–D15).**
> BusinessOS is not statutory accounting or GST software; see [docs/ACCOUNTING_RULES.md](docs/ACCOUNTING_RULES.md).

## What it does

- Double-entry general ledger as the single financial source of truth (accrual books, separate cash reporting)
- Invoicing, receipts, vendor bills, payments, transfers, receivables/payables, bank reconciliation
- Website, domain, hosting, SSL and server register with expiry reminders
- AMC plans, contracts and Razorpay recurring subscriptions
- Industrial projects, digital marketing contracts, training batches, sales pipeline, purchases, employees and salaries, software subscriptions
- Financial dashboard and reports (P&L, balance sheet, cash flow, trial balance, ageing, revenue by vertical)

## Stack

React 19 + TypeScript + Vite + Tailwind + shadcn/ui · Node.js 24 + Express 5 + TypeScript · Prisma + MySQL 8 · Vitest, Supertest, Playwright · Razorpay. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Documentation

| Document                                                                                                         | Purpose                                           |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| [BusinessOS_Master_Development_Prompt_and_Phase_Plan.md](BusinessOS_Master_Development_Prompt_and_Phase_Plan.md) | Normative product specification                   |
| [docs/BUSINESSOS_MASTER_PLAN.md](docs/BUSINESSOS_MASTER_PLAN.md)                                                 | Plan, assumptions, decisions, phase gates         |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)                                                                     | Architecture, structure, data model, ADRs         |
| [docs/ACCOUNTING_RULES.md](docs/ACCOUNTING_RULES.md)                                                             | Chart of accounts, posting rules, invariants      |
| [docs/SECURITY.md](docs/SECURITY.md)                                                                             | Threat model and controls                         |
| [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md)                                                   | Phase status and evidence                         |
| [docs/DATABASE.md](docs/DATABASE.md)                                                                             | Schema, conventions, migrations                   |
| [docs/API.md](docs/API.md)                                                                                       | API conventions and endpoints                     |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)                                                                         | Server setup, release, TLS, monitoring, backups   |
| [docs/ACCEPTANCE_REPORT.md](docs/ACCEPTANCE_REPORT.md)                                                           | Release acceptance against the Definition of Done |
| [docs/RUNBOOKS.md](docs/RUNBOOKS.md)                                                                             | Incident and operations procedures                |
| [docs/CHANGELOG.md](docs/CHANGELOG.md)                                                                           | Notable changes                                   |

## Local setup

### Prerequisites

- Node.js 24 LTS (`.nvmrc`)
- pnpm 11 (`corepack enable` or `npm i -g pnpm`)
- MySQL 8.0+ running locally

### 1. Create the development databases (one time)

```powershell
Copy-Item scripts/db/dev-bootstrap.sql scripts/db/dev-bootstrap.local.sql
# Edit the .local.sql copy: replace CHANGE_ME_DEV_PASSWORD with a strong password
& "C:\Program Files\MySQL\MySQL Server 8.0in\mysql.exe" -u root -p -e "source scripts/db/dev-bootstrap.local.sql"
```

This creates `businessos_dev`, `businessos_test`, `businessos_shadow` and the `businessos` user. `*.local.sql` files are git-ignored.

### 2. Install and configure

```bash
pnpm install                                   # also generates the Prisma client
cp apps/api/.env.example apps/api/.env         # then edit it (see below)
```

In `apps/api/.env`:

- Put the DB password into `DATABASE_URL`, `SHADOW_DATABASE_URL` and `TEST_DATABASE_URL` (URL-encode special characters).
- Generate `CSRF_SECRET` and `DATA_ENCRYPTION_KEY` with the commands shown in the file.
- Set `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_NAME` and a temporary `BOOTSTRAP_ADMIN_PASSWORD` (12+ characters).

```bash
pnpm --filter @businessos/api db:deploy        # apply checked-in migrations
pnpm --filter @businessos/api db:seed          # permissions, roles, company row, Super Admin
# now delete BOOTSTRAP_ADMIN_PASSWORD from apps/api/.env
pnpm dev                                       # API :4000, background worker, web http://localhost:5173
```

Sign in at http://localhost:5173. You'll be asked to replace the temporary password, then you can turn on two-step verification under **Settings → Security**.

### 3. Quality checks

```bash
pnpm check                 # format:check + lint + typecheck + unit tests
pnpm test:integration      # API against the real MySQL test database (resets businessos_test)
pnpm --filter @businessos/web exec playwright install chromium   # once
pnpm test:e2e              # browser tests (desktop + mobile) on an isolated stack: API :4100 on the TEST DB, web :5174
pnpm build                 # production builds
```

## Repository layout

```
apps/api         Express 5 API (Prisma 7, MySQL)       → see docs/API.md, docs/DATABASE.md
apps/web         React 19 SPA (Vite, Tailwind, Radix)
packages/shared  Zod contracts, money/date helpers, permissions (used by both)
scripts/db       Database bootstrap scripts
docs             Plan, architecture, accounting rules, security, status
```

## Security

Never commit `.env` files, real credentials, Razorpay secrets or customer payment data. See [docs/SECURITY.md](docs/SECURITY.md).
