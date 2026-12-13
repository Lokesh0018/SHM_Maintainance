# BusinessOS — Master Plan

|                         |                                                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product                 | BusinessOS, an internal operations and financial-control platform                                                                                       |
| Company                 | SHM Technologies                                                                                                                                        |
| Normative specification | [`/BusinessOS_Master_Development_Prompt_and_Phase_Plan.md`](../BusinessOS_Master_Development_Prompt_and_Phase_Plan.md) (the "Spec")                     |
| Plan version            | 0.1 (Phase 0), 2026-12-11                                                                                                                               |
| Current phase           | **Phases 0–4 and 6–8 complete; Phase 5 waits for the Razorpay test-mode run (keys); Phase 9 in progress: hardening done, deployment waits for D13–D15** |

This document turns the Spec into an executable plan. Where this plan and the Spec disagree, the Spec wins unless a deviation is recorded in [§6 Documented deviations](#6-documented-deviations-from-the-spec).

Companion documents:

- [ARCHITECTURE.md](ARCHITECTURE.md): system design, folder structure, logical data model, ADR log
- [ACCOUNTING_RULES.md](ACCOUNTING_RULES.md): chart of accounts, posting rules, invariants
- [SECURITY.md](SECURITY.md): threat model and controls
- [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md): live phase status and evidence
- [CHANGELOG.md](CHANGELOG.md)

---

## 1. Repository audit (Phase 0 findings)

| Item             | Finding                                                                                                                                                                                                                                 |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing files   | Only the Spec (`BusinessOS_Master_Development_Prompt_and_Phase_Plan.md`). No application code, so nothing needed preserving or migrating.                                                                                               |
| Git              | Not a repository at audit time. `git init -b main` was run in Phase 0. **No commits have been made**; the first commit waits for owner approval.                                                                                        |
| Node.js          | v24.16.0 (Active LTS line). Pinned via `.nvmrc` = `24`.                                                                                                                                                                                 |
| Package managers | npm 11.13.0, pnpm 11.5.3, corepack 0.35.0. Yarn is not installed.                                                                                                                                                                       |
| MySQL            | MySQL Community Server **8.0.43** running as Windows service `MySQL80` on port 3306. The `mysql` CLI is installed at `C:\Program Files\MySQL\MySQL Server 8.0\bin\` but is **not on PATH**. No application database or user exists yet. |
| MySQL bind       | Listening on `0.0.0.0:3306` (all interfaces). Fine for a dev workstation behind a firewall; production must bind privately (see SECURITY.md).                                                                                           |
| Docker           | Not installed. Plan does not depend on Docker for local development.                                                                                                                                                                    |
| Python           | 3.11.9 (not required by the app).                                                                                                                                                                                                       |
| OS               | Windows 11; scripts must work in PowerShell and Git Bash. CI and production are expected to be Linux.                                                                                                                                   |

**Prerequisite gap blocking Phase 1:** a MySQL application user and databases. A bootstrap script is provided at [`scripts/db/dev-bootstrap.sql`](../scripts/db/dev-bootstrap.sql); the owner runs it once with the root account (see README).

---

## 2. Scope summary

BusinessOS is a **modular monolith** in which every operational module (clients, websites/infrastructure, AMC, projects, marketing, training, sales, purchases, payroll records, software subscriptions) feeds one **double-entry general ledger**. The ledger is the only source of financial truth. Dashboards and reports read posted ledger data, plus operational data for non-financial metrics such as renewals and pipeline.

The system must keep the following apart and never conflate them:

| Concept                                         | Is not                                 |
| ----------------------------------------------- | -------------------------------------- |
| Cash received/paid (bank/cash account movement) | Revenue/expense                        |
| Recognized revenue/expense (accrual P&L)        | Invoice totals or bank movements       |
| Invoice issued                                  | Payment received                       |
| Vendor bill recorded                            | Bill paid                              |
| Purchase order                                  | Expense                                |
| Active subscription                             | Collected cash or earned revenue       |
| Lead/quotation/pipeline                         | Revenue                                |
| Contract value                                  | Earned revenue                         |
| Client advertising funds                        | Company revenue (they are a liability) |
| Internal bank transfer                          | Income or expense                      |

---

## 3. Assumptions (safe, reversible defaults until the owner confirms)

| #   | Assumption                    | Default chosen                                                                                                                                                                                                       | Reversible?                                      |
| --- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| A1  | Single legal entity           | One company, one set of books. Schema has a `company_settings` row, not multi-tenant.                                                                                                                                | Yes, by adding an entity key later               |
| A2  | Financial year                | 1 Apr – 31 Mar; monthly accounting periods                                                                                                                                                                           | Configurable                                     |
| A3  | Base currency                 | INR only. Foreign-currency software bills are recorded at the INR amount actually charged, with the original amount and currency kept as reference fields. No FX revaluation.                                        | Yes                                              |
| A4  | Money storage                 | `DECIMAL(15,2)` for amounts, `DECIMAL(7,4)` for rates, `DECIMAL(12,3)` for quantities. Arithmetic with `decimal.js` (Prisma `Decimal`). Money travels over JSON as **strings**.                                      | N/A (design rule)                                |
| A5  | Rounding                      | Half-up to 2 dp per line, tax computed per line then summed. Invoice total = sum of rounded lines. No paise round-off to rupee unless enabled.                                                                       | Configurable (policy flag)                       |
| A6  | Revenue recognition (initial) | Recognize on **invoice issue date** for all verticals. Deferred revenue for annual AMC and milestone percentage-of-completion are **designed for but disabled** until accountant approval (see ACCOUNTING_RULES §7). | Yes, via a policy setting and adjustment entries |
| A7  | GST                           | Tax engine supports configurable tax rates with CGST/SGST/IGST components posting to separate liability accounts. **No GST is applied** until GSTIN and treatment are confirmed (Spec Part M #1, #5).                | Yes                                              |
| A8  | Document numbering            | Per document type, per financial year, gap-free sequence from a locked counter row. Default invoice format `SHM/26-27/00001` (15 characters, which fits the GST invoice serial limit of 16 characters).              | Configurable prefix/format                       |
| A9  | Overpayment                   | The excess of a receipt over allocated invoices stays as an **unallocated customer credit** posted to _Customer Advances_ (liability) and can be allocated or refunded later.                                        | Yes                                              |
| A10 | Fixed assets                  | Equipment purchases above a configurable threshold are flagged for capitalization. Depreciation is **not** automated until policy is approved.                                                                       | Yes                                              |
| A11 | Payroll                       | Salary records and payments only. No statutory computation (PF/ESI/PT/TDS) is claimed.                                                                                                                               | N/A                                              |
| A12 | Users                         | One Super Admin. The schema includes `roles`/`permissions` from day one so more users can be added without migration rework; enforcement is permission-based even with one user.                                     | Yes                                              |
| A13 | Email                         | Provider-agnostic SMTP adapter. Emails are disabled until a provider and sender domain are confirmed; in-app notifications work regardless.                                                                          | Yes                                              |
| A14 | File storage                  | Local private directory in development; S3-compatible private object storage in production via a storage-provider interface.                                                                                         | Yes                                              |
| A15 | Background jobs               | DB-backed job queue in MySQL (`SELECT … FOR UPDATE SKIP LOCKED`), with no Redis dependency. A separate worker process from the same codebase.                                                                        | Yes; can move to BullMQ/Redis later              |
| A16 | Primary keys                  | UUIDv7 stored as `CHAR(36)`: time-ordered for index locality and not enumerable. Human-facing numbers (invoice no., entry no.) are separate unique columns.                                                          | Costly to change later, so confirm early         |

---

## 4. Decisions that need the owner (or accountant)

### 4.1 Needed before Phase 1 starts

| #   | Decision                                                                                                             | Recommendation                                                                                    |
| --- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| D1  | Create the MySQL dev user and databases by running `scripts/db/dev-bootstrap.sql` as root (you choose the password). | Required; Phase 1 cannot run migrations without it.                                               |
| D2  | Package manager and workspace layout: **pnpm workspaces** monorepo (`apps/api`, `apps/web`, `packages/shared`).      | Recommended (pnpm is already installed; strict dependency isolation).                             |
| D3  | Approve the first Git commit of Phase 0 docs, and say whether a remote (GitHub, private) should be configured.       | Commit locally now; add a private remote when ready.                                              |
| D4  | TOTP two-factor auth: build in Phase 1 (with login) or Phase 9 (hardening)?                                          | **Phase 1**: it's a single admin account controlling all company finances, and the cost is small. |

### 4.2 Needed before Phase 2/3 (accounting) is used with real data

| #   | Decision                                                                                                                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D5  | Approve the starter chart of accounts plus the proposed additional accounts in ACCOUNTING_RULES §2 (Customer Advances, Deferred Revenue, GST Input Credit, TDS, Gateway Fees, Opening Balance Equity, Retained Earnings, etc.). |
| D6  | Is SHM GST-registered? Provide GSTIN, state code and registered address (Spec Part M #1). This determines whether invoices carry GST from Phase 3.                                                                              |
| D7  | Invoice and other document number format (default `SHM/26-27/00001`).                                                                                                                                                           |
| D8  | Opening balances date and figures (cash, bank, receivables, payables, assets, liabilities, equity).                                                                                                                             |
| D9  | Revenue recognition policy for annual AMC, milestones and training (default A6 until confirmed).                                                                                                                                |
| D10 | Treatment of client advertising funds (default: _Client Funds Held_ liability).                                                                                                                                                 |
| D11 | Capitalization threshold and depreciation policy.                                                                                                                                                                               |

### 4.3 Needed before Phase 5 / Phase 9

| #   | Decision                                                                                         |
| --- | ------------------------------------------------------------------------------------------------ |
| D12 | Razorpay **test-mode** key ID/secret and webhook secret (never committed; provided via `.env`).  |
| D13 | Production host: Hostinger VPS or another provider, OS version, domain/subdomain for BusinessOS. |
| D14 | Backup destination (off-server object storage) and retention.                                    |
| D15 | Email provider and sender domain.                                                                |
| D16 | Whether bank statement import is required in the first release (default: CSV import in Phase 8). |

---

## 5. Phase checklist and exit gates

Status legend: ☐ not started · ◐ in progress · ☑ done · ⛔ blocked.
Each phase ends with: format, lint, typecheck, unit and integration tests (and E2E where applicable) passing; docs updated; IMPLEMENTATION_STATUS updated with the exact commands and results; **stop for owner review**.

### Phase 0: Repository audit and implementation plan ☑

- ☑ Inspect repository, dependencies, Git status
- ☑ Identify existing code worth preserving (none)
- ☑ Confirm Node, package manager, MySQL availability
- ☑ Define monorepo structure (ARCHITECTURE §3), created in Phase 1
- ☑ `docs/BUSINESSOS_MASTER_PLAN.md`, `ARCHITECTURE.md`, `ACCOUNTING_RULES.md`, `SECURITY.md`, `IMPLEMENTATION_STATUS.md`, `CHANGELOG.md`
- ☑ Assumptions, decisions and risks recorded
- ☑ Local setup instructions drafted (README)

**Exit:** architecture and structure documented · phase plan and acceptance criteria documented · no user work overwritten · setup drafted.

### Phase 1: Foundation and application shell ☑

Tasks:

1. pnpm workspace: `apps/api`, `apps/web`, `packages/shared`; root scripts `dev`, `build`, `lint`, `typecheck`, `test`, `format`.
2. Strict TS (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), ESLint (typescript-eslint strict-type-checked, `no-explicit-any` = error), Prettier.
3. Prisma + MySQL; `migrate dev` with an explicit shadow DB; initial migration: `users`, `roles`, `permissions`, `user_sessions`, `login_attempts`, `company_settings`, `system_settings`, `audit_logs`.
4. Env validation (Zod), failing fast on boot.
5. Pino structured logging with redaction; request IDs.
6. `/health` (liveness) and `/ready` (DB check) endpoints.
7. Admin login/logout/me/change-password; Argon2id; server-side sessions (hashed opaque token); session rotation on login and privilege change; idle and absolute timeout.
8. Login rate limiting and lockout (persistent via `login_attempts`); global rate limit; Helmet; CSRF (synchronizer token + Origin check); TOTP 2FA if D4 = Phase 1.
9. Seed script: creates the Super Admin from env-provided bootstrap credentials (one-time, forces password change).
10. Web: Vite + React + TS + Tailwind + shadcn/ui design tokens; app shell (collapsible sidebar, header with breadcrumb, profile menu, mobile drawer); route guards; login page.
11. Global error boundary, loading skeletons, empty/error states; TanStack Query client with typed API client.
12. Navigation shows **only implemented** modules. Future modules are not rendered as working links (no fake features).
13. OpenAPI generation from Zod schemas; Swagger UI in non-production only.
14. Test harness: Vitest (api + web), Supertest + real MySQL test DB, Playwright for login E2E.

**Acceptance:** app starts from documented commands · admin can log in/out · unauthenticated API calls get 401 · cookies `Secure`/`HttpOnly`/`SameSite` in production config · layout works at 375px and 1440px · no placeholder controls presented as working.

### Phase 2: Accounting foundation ☑

Tasks: chart of accounts and seed · account-role mappings (no logic tied to codes) · journal entries/lines · draft → post → reverse workflow · balanced-entry validation (app + DB `CHECK` constraints + immutability triggers) · accounting periods (OPEN/CLOSED) · posting engine with `(source_type, source_id, event)` idempotency key · invoice, vendor bill, payment and payment-allocation **schema and posting services** (UI in Phase 3) · document number sequences · trial balance and general ledger APIs + UI · audit logging of every financial mutation · unit + integration tests for every invariant in ACCOUNTING_RULES §5.

**Acceptance:** unbalanced entries cannot post · duplicate source postings rejected · posted entries cannot be edited/deleted (API and DB) · reversal links to and exactly negates original · trial balance debits = credits · posting is atomic (fault-injection test proves rollback).

### Phase 3: Income, expenses and core finance UI ☑

Tasks: clients and vendors CRUD · invoices (draft → issued → partially paid → paid / void via credit note) · vendor bills and expense categories · receipts and payments with partial allocation · cash/bank accounts · fund transfers · receivables/payables with ageing · cash receipts and payments report · accrual P&L · financial dashboard on real APIs · CSV export · reconciliation foundation (manual bank transactions, matching).

**Acceptance:** invoice ≠ payment · partial payments correct · bill ≠ payment · transfers don't touch P&L · cash and accrual reports reconcile to the ledger (automated test) · dashboard uses only real data.

### Phase 4: Website and infrastructure management ☑

Tasks: websites; multiple domains/hosting/SSL/servers per website; maintenance logs; expiry dashboard; configurable reminder windows (default 30/15/7/3 days); idempotent notification generation; attachments; encrypted credential **references** (AES-256-GCM, key outside DB) or external-vault pointer.

**Acceptance:** multiple infra records per website · one reminder per window (unique key) · renewal history kept · no plaintext secrets · linkable to clients and contracts.

### Phase 5: AMC and Razorpay recurring payments ◐ (code complete; real test-mode run waits for D12 keys)

Tasks: plan catalogue · contracts · local subscription state machine · Razorpay customer/plan/subscription via official SDK (re-verify docs first) · checkout authorization · raw-body webhook with HMAC verification · event persistence and dedupe by provider event ID · DB-queue processing with retries, out-of-order tolerance · payment → invoice mapping · posting via Razorpay Clearing · failure notifications · settlement reconciliation (gross, fee, tax, net) · test-mode E2E.

**Acceptance:** test-mode subscription created · signatures verified · duplicate events cause no duplicate receipts/entries · failed events create no receipts · active ≠ collected · reconciliation differences visible. **Live keys only after owner sign-off.**

### Phase 6: Industrial projects, marketing and training ☑

Tasks: projects (configurable types), milestones, team, cost allocation linked to source bills/expenses, milestone invoicing, profitability · marketing contracts, campaigns, client ad-fund liability ledger · training institutions/courses/batches/students/enrollments, installments, batch costs and profitability.

**Acceptance:** contract / invoiced / collected / recognized are separate figures · project costs trace to source documents · service fee ≠ client ad budget · installment balances correct · no double posting.

### Phase 7: Sales, purchases, employees and subscriptions ☑

Tasks: leads and follow-ups · quotations with revisions and items · sales orders/contracts → invoice · purchase orders → vendor bills (3-way linkage, no auto-expense) · employees, salary structures, monthly salary accrual, advances, salary payments · software subscription register with monthly/annual normalization and renewal reminders · posting rules for each.

**Acceptance:** pipeline not reported as revenue · POs not expenses · bills and payments reconcile · salary accrual ≠ payment · recurring software costs visible.

### Phase 8: Reports, exports and automation ☑

Tasks: P&L, balance sheet, cash flow (direct method from cash-account lines), trial balance, GL, ageing, revenue by vertical, expense by category, project profitability, recurring revenue (contracted MRR vs invoiced vs collected), renewal forecast · CSV/XLSX/PDF exports matching filters · email notifications · job monitoring UI · bank statement CSV import and matching.

**Acceptance:** reports reconcile to ledger · FY and period boundaries correct (Asia/Kolkata) · exports equal displayed data · jobs observable and idempotent on rerun · no duplicate notifications/postings.

### Phase 9: Production hardening and release ◐ (deployment waits for D13–D15)

Tasks: security review, `pnpm audit`, auth/session/authorization test suites, upload tests, financial-invariant suite, Razorpay test verification, index and query review (EXPLAIN on hot paths), backup automation, **restore drill**, deployment (Nginx + systemd + TLS), monitoring/alerting, runbooks, final acceptance report.

**Acceptance:** no open critical/high issues · restore tested · migrations clean from empty DB · no committed secrets · health/logs working · reports reconcile · owner signs off before live payments.

---

## 6. Documented deviations from the Spec

| #   | Deviation                                                                                                                                                                                                                                                                 | Reason                                                                                                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| X1  | `audit_logs` table and auth-event auditing are created in **Phase 1** rather than Phase 2.                                                                                                                                                                                | Login/logout/password events need auditing from the first release. Financial audit coverage still lands in Phase 2.                                                |
| X2  | Spec's logical tables `razorpay_subscriptions`, `razorpay_payments` are **folded** into `subscriptions` and `payments` (provider columns + unique provider IDs). `razorpay_events`, `razorpay_customers`, `razorpay_plans` are kept.                                      | Spec Part G asks to avoid redundant tables; one payment model avoids two sources of truth.                                                                         |
| X3  | `bank_accounts` is modelled as a 1:1 extension of a ledger `accounts` row (an account with `is_cash_account = true`), not an independent balance holder.                                                                                                                  | Balances must come from the ledger only; no stored balances to drift.                                                                                              |
| X4  | Cash-flow statement is produced by the **direct method** from cash/bank account journal lines classified by the counter-account's cash-flow category.                                                                                                                     | Matches "based on actual cash/bank movements" and reconciles to the ledger by construction.                                                                        |
| X5  | Navigation entries for unbuilt modules are hidden, not disabled placeholders.                                                                                                                                                                                             | Spec rule 3: no decorative/fake controls.                                                                                                                          |
| X6  | Invoice, vendor bill, payment and allocation tables moved from Phase 2 to Phase 3, built with their full lifecycle on the Phase 2 posting engine.                                                                                                                         | They depend on clients/vendors (Phase 3); building them earlier would have meant placeholder records.                                                              |
| X7  | `client_contacts` is not a separate table yet: each client/vendor has one primary contact. `expense_categories` are the expense accounts themselves (bills pick an expense or asset account).                                                                             | Avoids a duplicate category list that could drift from the chart of accounts; extra contacts arrive with Sales & CRM (Phase 7).                                    |
| X8  | Issued invoices and recorded bills are cancelled in full by exact reversal (only while unpaid). Partial credit notes and refunds are built with Sales (Phase 7).                                                                                                          | Full cancellation covers corrections now without inventing credit-note rules before GST treatment is confirmed (D6).                                               |
| X9  | Domains, hosting, SSL and servers are browsed through one "Renewals & Expiry" registry (filterable by type) and on each website page, instead of four separate list pages.                                                                                                | One place to see everything due; per-type pages would duplicate the same table.                                                                                    |
| X10 | Background jobs run in a separate worker process on an interval with idempotent jobs and a run log (`background_job_runs`). The general queue table with `SKIP LOCKED` (ARCHITECTURE §4.7) arrives with Razorpay webhook processing in Phase 5, where it is first needed. | Reminder generation is idempotent by a unique key, so a queue adds nothing yet.                                                                                    |
| X11 | Notifications are shared by all users (one read marker), matching the single-admin model (A12). Per-user read state is added if more users are introduced.                                                                                                                | Simplest correct model for one user.                                                                                                                               |
| X12 | Customers authorise autopay on Razorpay's hosted subscription link (`short_url`), shared by the user, instead of Razorpay Checkout embedded in BusinessOS. No Razorpay customer is created up front.                                                                      | Customers never sign in to BusinessOS. The subscription API docs (verified 2026-12-12) do not list `customer_id` on create; Razorpay fills it in at authorisation. |
| X13 | The `razorpay_events` table is the webhook queue (status, `next_attempt_at`, `SKIP LOCKED`) instead of a general `jobs` table.                                                                                                                                            | Same guarantees with one table; the stored payload is the evidence and the work item.                                                                              |
| X14 | A Razorpay cycle is invoiced when its captured charge arrives (invoice and receipt in one transaction). Manual contracts are invoiced on demand.                                                                                                                          | No invoice is raised for money that may never arrive; collected always equals receipts.                                                                            |
| X15 | Settlements are posted automatically only when they fully reconcile. Refund, adjustment and transfer lines stay "Needs review" for a manual journal.                                                                                                                      | Nothing is guessed in the ledger.                                                                                                                                  |
| X16 | One `cost_allocations` table (target: project, batch or marketing contract) instead of `project_cost_allocations` plus separate batch and marketing tables.                                                                                                               | One rule, one lock and one UI for linking costs to source bills; no duplicated logic.                                                                              |
| X17 | Each training student is billed through their own individual client record, created automatically on enrolment.                                                                                                                                                           | Installments become normal invoices and receipts, so receivables, ageing and reports include fees with no parallel ledger.                                         |
| X18 | Project recognition uses accountant-reviewed DEFER/RELEASE adjustments against Deferred Revenue; no automatic percentage-of-completion.                                                                                                                                   | The spec asks for configurable, accountant-reviewed handling; automatic POC needs reliable progress measures that don't exist yet.                                 |
| X19 | Client ad spend is recorded from a bank or cash account; vendor-bill-based ad spend is not linked to client funds yet.                                                                                                                                                    | Keeps the liability exact; bill-based spend needs a dedicated bill line rule (later phase).                                                                        |
| X20 | Salary payments and advances have their own tables (`salary_payments`, `employee_advances`) instead of reusing `payments` (which needs a client or vendor).                                                                                                               | Payroll postings stay separate and clearly typed; Salary Payable and Employee Advances are control accounts owned by payroll.                                      |
| X21 | Software subscription spend is recorded through vendor bills linked to the subscription (`vendor_bills.software_subscription_id`), not a `software_subscription_payments` table.                                                                                          | One expense path (bill → payment) for everything; no parallel postings.                                                                                            |
| X22 | Quotation revisions are separate rows (`quotation_revisions` and their lines); `quotation_items` are per revision. Sales orders invoice through draft invoices (`invoices.source_type = SALES_ORDER`).                                                                    | Every revision stays visible; revenue only ever comes from issued invoices.                                                                                        |
| X23 | Expense categories are the chart of accounts' expense accounts (configurable there) rather than a separate `expense_categories` table.                                                                                                                                    | Categories and posting accounts can never disagree.                                                                                                                |
| X24 | PDF exports use the browser's print-to-PDF from a print layout instead of server-side PDF generation; Excel exports are generated in the browser from the displayed rows.                                                                                                 | Exports are guaranteed to equal what is on screen; no extra server rendering stack.                                                                                |
| X25 | Email notifications are a worker digest with at-most-once delivery (no automatic resend after a failure).                                                                                                                                                                 | Duplicate alerts are worse than a visible failure the owner can retry.                                                                                             |

---

## 7. Risks

| Risk                                                             | Impact                            | Mitigation                                                                                                             |
| ---------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Accounting policies unconfirmed (GST, recognition, depreciation) | Wrong statutory figures           | Conservative defaults, policies as config, clear "not statutory software" labelling, accountant review before live use |
| Floating-point money errors                                      | Ledger drift                      | Decimal-only arithmetic, strings over JSON, lint rule banning `Number()` on money types, property-based tests          |
| Duplicate postings from retries/webhooks                         | Overstated revenue/cash           | Unique idempotency keys on postings, events, notifications; DB-level uniqueness, not just app checks                   |
| Razorpay API/event semantics change                              | Wrong subscription/payment states | Re-verify official docs at Phase 5 start; store raw events; reconciliation job for missed webhooks                     |
| Single admin account compromise                                  | Full financial control lost       | Argon2id, lockout, TOTP, short sessions, audit log, IP/device info on sessions                                         |
| Windows dev vs Linux prod differences                            | Deployment failures               | LF line endings, path-agnostic code, CI on Linux, staging environment                                                  |
| MySQL listening on all interfaces                                | Exposure                          | Dev only; production binds to 127.0.0.1/private network (SECURITY.md)                                                  |
| Scope size (16 modules)                                          | Quality dilution                  | Strict phase gates; smallest vertical slice first; no module starts before its accounting rules exist                  |
| No Docker locally                                                | Environment drift                 | Pinned Node via `.nvmrc`, documented MySQL version, CI matrix on MySQL 8.0                                             |
