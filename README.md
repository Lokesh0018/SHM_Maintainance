# BusinessOS

Internal operations, maintenance, revenue, expense and financial-control platform for **SHM Technologies**.

> **Status: Phase 0 (planning) complete.** No application code exists yet. See [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md).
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

| Document | Purpose |
|---|---|
| [BusinessOS_Master_Development_Prompt_and_Phase_Plan.md](BusinessOS_Master_Development_Prompt_and_Phase_Plan.md) | Normative product specification |
| [docs/BUSINESSOS_MASTER_PLAN.md](docs/BUSINESSOS_MASTER_PLAN.md) | Plan, assumptions, decisions, phase gates |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Architecture, structure, data model, ADRs |
| [docs/ACCOUNTING_RULES.md](docs/ACCOUNTING_RULES.md) | Chart of accounts, posting rules, invariants |
| [docs/SECURITY.md](docs/SECURITY.md) | Threat model and controls |
| [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md) | Phase status and evidence |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | Notable changes |

## Local setup (draft; finalized in Phase 1)

### Prerequisites
- Node.js 24 LTS (`.nvmrc`)
- pnpm 11 (`corepack enable` or `npm i -g pnpm`)
- MySQL 8.0+ running locally

### 1. Create the development databases (one time)

```powershell
Copy-Item scripts/db/dev-bootstrap.sql scripts/db/dev-bootstrap.local.sql
# Edit the .local.sql copy: replace CHANGE_ME_DEV_PASSWORD with a strong password
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p -e "source scripts/db/dev-bootstrap.local.sql"
```

This creates `businessos_dev`, `businessos_test`, `businessos_shadow` and the `businessos` user. `*.local.sql` files are git-ignored.

### 2. Install and configure (available from Phase 1)

```bash
pnpm install
cp apps/api/.env.example apps/api/.env     # fill in DB password, session secret, bootstrap admin
cp apps/web/.env.example apps/web/.env
pnpm --filter api prisma migrate dev
pnpm --filter api db:seed
pnpm dev                                    # api on :4000, web on :5173
```

### 3. Quality checks (available from Phase 1)

```bash
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test
pnpm test:e2e
```

## Security

Never commit `.env` files, real credentials, Razorpay secrets or customer payment data. See [docs/SECURITY.md](docs/SECURITY.md).
