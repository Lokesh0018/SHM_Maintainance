# BusinessOS — API

- Base path: `/api/v1` (same origin as the web app; Vite proxies it in development, Nginx in production).
- OpenAPI 3.1: generated from the route registry; snapshot in [`docs/openapi.json`](openapi.json) (`pnpm --filter @businessos/api openapi`). Live at `/api/v1/openapi.json` and Swagger UI at `/api/v1/docs` **outside production only**.

## Conventions

```jsonc
// success
{ "data": { ... }, "meta": { "page": 1, "pageSize": 25, "total": 240 } }   // meta only on lists
// error
{ "error": { "code": "VALIDATION_FAILED", "message": "…", "details": [{ "path": "email", "message": "…" }], "requestId": "…" } }
```

| Status  | Code(s)                                                  |
| ------- | -------------------------------------------------------- |
| 400     | `VALIDATION_FAILED` (details = field issues)             |
| 401     | `UNAUTHENTICATED`, `INVALID_CREDENTIALS`, `MFA_REQUIRED` |
| 403     | `FORBIDDEN`, `CSRF_FAILED`, `PASSWORD_CHANGE_REQUIRED`   |
| 404     | `NOT_FOUND`                                              |
| 409     | `CONFLICT`                                               |
| 413     | `PAYLOAD_TOO_LARGE`                                      |
| 422     | `BUSINESS_RULE`                                          |
| 429     | `RATE_LIMITED`, `ACCOUNT_LOCKED`                         |
| 500/503 | `INTERNAL_ERROR` / readiness failure                     |

- Money is a string with two decimals (`"12500.00"`); business dates are `YYYY-MM-DD`; timestamps are ISO-8601 UTC.
- Every response carries `X-Request-Id` (also echoed in error bodies and audit records).
- API responses are `Cache-Control: no-store`.

## Authentication

1. `POST /auth/login` → sets the `bos_session` cookie (`__Host-bos_session` in production; HttpOnly, SameSite=Strict, Secure in production) and returns `{ status, user?, csrfToken }`.
2. If `status` is `mfa_required`: `POST /auth/2fa/verify` with `{ code }` or `{ recoveryCode }`.
3. Send `X-CSRF-Token: <csrfToken>` on every POST/PUT/PATCH/DELETE. `GET /auth/me` returns the current token after a page reload.
4. Unsafe requests with a foreign `Origin` are rejected (403 `CSRF_FAILED`).

## Defining routes

Routes are declared with `defineRoute()` (`apps/api/src/http/route.ts`) with an explicit `access` rule:
`public` (allow-listed in `src/routes.ts`), `session`, or `permission`. The middleware chain (rate limit → access → CSRF → Zod validation → handler → envelope) is generated from the declaration, and a unit test fails if any non-allow-listed route is public or answers anonymous requests with anything but 401.

## Endpoints (Phase 1)

| Method    | Path                    | Access                             | Purpose                                                                       |
| --------- | ----------------------- | ---------------------------------- | ----------------------------------------------------------------------------- |
| GET       | `/health`               | public                             | Liveness                                                                      |
| GET       | `/ready`                | public                             | Readiness (DB ping, 2 s timeout; 503 if down)                                 |
| POST      | `/auth/login`           | public, auth rate limit            | Sign in                                                                       |
| POST      | `/auth/2fa/verify`      | MFA-pending session                | Complete sign-in                                                              |
| POST      | `/auth/logout`          | session                            | Sign out                                                                      |
| GET       | `/auth/me`              | session                            | Auth state + CSRF token                                                       |
| POST      | `/auth/change-password` | session                            | Change password; revokes all sessions, issues a new one                       |
| POST      | `/auth/2fa/setup`       | session                            | Start TOTP setup (QR code + secret)                                           |
| POST      | `/auth/2fa/enable`      | session                            | Confirm TOTP; returns 10 one-time recovery codes                              |
| POST      | `/auth/2fa/disable`     | session                            | Disable TOTP (password + code)                                                |
| GET       | `/system/status`        | `system:status:read`               | API/DB status, business date, FY                                              |
| GET / PUT | `/settings/company`     | `settings:read` / `settings:write` | Company profile (audited with before/after)                                   |
| GET       | `/audit-logs`           | `audit:read`                       | Paginated audit log (`page`, `pageSize ≤ 100`, `action` prefix, `entityType`) |

## Endpoints (Phase 2: ledger)

| Method       | Path                                    | Permission                | Purpose                                                           |
| ------------ | --------------------------------------- | ------------------------- | ----------------------------------------------------------------- |
| GET          | `/ledger/accounts`                      | `ledger:read`             | Chart of accounts (with roles, `hasPostings`)                     |
| POST         | `/ledger/accounts`                      | `ledger:accounts:manage`  | Create account                                                    |
| PUT          | `/ledger/accounts/:id`                  | `ledger:accounts:manage`  | Update (type/group fixed once posted or system)                   |
| GET          | `/ledger/verticals`                     | `ledger:read`             | Business verticals                                                |
| GET          | `/ledger/journals`                      | `ledger:read`             | List (`status`, `from`, `to`, `q`, `sourceType`, pagination)      |
| GET          | `/ledger/journals/:id`                  | `ledger:read`             | Entry with lines and reversal links                               |
| POST         | `/ledger/journals`                      | `ledger:journals:write`   | Create manual draft (validated for balance)                       |
| PUT / DELETE | `/ledger/journals/:id`                  | `ledger:journals:write`   | Edit / delete a draft (409 `LEDGER_IMMUTABLE` if posted)          |
| POST         | `/ledger/journals/:id/post`             | `ledger:journals:post`    | Post a draft                                                      |
| POST         | `/ledger/journals/:id/reverse`          | `ledger:journals:reverse` | Exact-mirror reversal `{ reversalDate, reason }`                  |
| GET          | `/ledger/periods`                       | `ledger:read`             | Periods of a financial year (`fiscalYear=2026-27`)                |
| POST         | `/ledger/periods/:id/close` · `/reopen` | `ledger:periods:manage`   | With `{ reason }`; audited                                        |
| GET          | `/ledger/trial-balance`                 | `ledger:read`             | `from`, `to`                                                      |
| GET          | `/ledger/general-ledger`                | `ledger:read`             | `accountId`, `from`, `to` (≤ 2,000 lines; totals always complete) |

Ledger error codes: `JOURNAL_UNBALANCED` (422, details include `difference`), `PERIOD_CLOSED` (422), `DUPLICATE_POSTING` (409), `LEDGER_IMMUTABLE` (409).

## Endpoints (Phase 3)

| Method                              | Path                                                     | Permission                         | Purpose                                                                                           |
| ----------------------------------- | -------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------- |
| GET/POST                            | `/clients`, `/vendors`                                   | `clients:*` / `vendors:*`          | List (q, status, pagination) / create                                                             |
| GET/PUT                             | `/clients/:id`, `/vendors/:id`                           | read / write                       | Detail with outstanding and advance / update                                                      |
| POST                                | `/clients/:id/archive` · `/restore` (and vendors)        | write                              | Archive keeps history                                                                             |
| GET/POST                            | `/invoices`                                              | `sales:read` / `sales:write`       | List (status, partyId, from, to, open, q) / create draft                                          |
| GET/PUT/DELETE                      | `/invoices/:id`                                          | read / write                       | Detail / edit draft / delete draft                                                                |
| POST                                | `/invoices/:id/issue` · `/void`                          | `sales:post`                       | Issue (number + posting) / cancel `{ date, reason }`                                              |
| (same)                              | `/bills…` with `/post`                                   | `purchases:*`                      | Same lifecycle for vendor bills                                                                   |
| GET/POST                            | `/payments`                                              | `payments:read` / `payments:write` | List / record `{ direction, partyId, paymentDate, amount, bankAccountId, method, allocations[] }` |
| POST                                | `/payments/:id/allocations`                              | `payments:write`                   | Apply an advance `{ allocationDate, allocations[] }`                                              |
| POST                                | `/payments/:id/void`                                     | `payments:write`                   | Void `{ date, reason }`                                                                           |
| GET/POST/PUT                        | `/bank-accounts`, `/bank-accounts/:id`                   | `banking:*`                        | Accounts with ledger balances; create (opening balance) / update                                  |
| GET/POST                            | `/transfers`, POST `/transfers/:id/void`                 | `banking:*`                        | Internal transfers                                                                                |
| GET/POST                            | `/bank-accounts/:id/statement-lines`                     | `banking:*`                        | Statement lines (signed amount)                                                                   |
| DELETE · POST `/match` · `/unmatch` | `/statement-lines/:id`                                   | `banking:write`                    | Remove / match `{ journalLineId }` / unmatch                                                      |
| GET                                 | `/bank-accounts/:id/reconciliation?asOf=`                | `banking:read`                     | Ledger balance, statement total, unmatched items                                                  |
| GET                                 | `/reports/receivables?asOf=` · `/reports/payables?asOf=` | `reports:read`                     | Ageing with ledger reconciliation flag                                                            |
| GET                                 | `/reports/profit-loss?from&to` · `/reports/cash?from&to` | `reports:read`                     | Accrual P&L · cash receipts and payments                                                          |
| GET                                 | `/dashboard/overview?from&to`                            | `reports:read`                     | KPIs, monthly series, breakdowns, ageing, recent postings                                         |

## Endpoints (Phase 4)

| Method                      | Path                                                                   | Permission                   | Purpose                                                                  |
| --------------------------- | ---------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------ |
| GET/POST                    | `/infrastructure/websites`                                             | `infra:read` / `infra:write` | List (q, status, clientId) / create                                      |
| GET/PUT                     | `/infrastructure/websites/:id`                                         | read / write                 | Detail with all assets and renewal history / update (archive via status) |
| POST · PUT `:id`            | `/infrastructure/domains`, `/hosting`, `/ssl-certificates`, `/servers` | `infra:write`                | Create / update assets                                                   |
| POST                        | `/infrastructure/assets/:type/:id/renew`                               | `infra:write`                | Record a renewal `{ renewedOn, newExpiry, cost, notes }`                 |
| POST                        | `/infrastructure/servers/:id/credentials`                              | `infra:write`                | Add credential (reference and/or secret)                                 |
| DELETE                      | `/infrastructure/credentials/:id`                                      | `infra:write`                | Delete credential                                                        |
| POST                        | `/infrastructure/credentials/:id/reveal`                               | `infra:secrets:reveal`       | Decrypt secret (audited; auth rate limit)                                |
| GET/POST · PUT/DELETE `:id` | `/infrastructure/maintenance-logs`                                     | read / write                 | Maintenance history                                                      |
| GET                         | `/infrastructure/expiring?days&type&includeCancelled`                  | `infra:read`                 | Expiry registry                                                          |
| GET/PUT                     | `/infrastructure/reminder-settings`                                    | read / write                 | Reminder windows `{ days: number[] }`                                    |
| POST                        | `/infrastructure/reminders/run`                                        | `infra:write`                | Run the reminder job now (idempotent)                                    |
| GET                         | `/notifications?unread&page` · `/notifications/unread-count`           | `notifications:read`         | Notifications                                                            |
| POST                        | `/notifications/:id/read` · `/notifications/read-all`                  | `notifications:read`         | Mark read                                                                |
| GET                         | `/system/jobs`                                                         | `system:status:read`         | Recent background job runs                                               |
| GET                         | `/attachments?entityType&entityId`                                     | owning module read           | List files                                                               |
| POST                        | `/attachments` (multipart: `file`, `entityType`, `entityId`)           | owning module write          | Upload (≤ 15 MB; type verified from content)                             |
| GET                         | `/attachments/:id/download`                                            | owning module read           | Download (`Content-Disposition: attachment`, `nosniff`, sandbox CSP)     |
| DELETE                      | `/attachments/:id`                                                     | owning module write          | Soft delete (audited)                                                    |

## Endpoints (Phase 5)

| Method               | Path                                                      | Permission                  | Purpose                                                                         |
| -------------------- | --------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------- |
| GET/POST · PUT `:id` | `/maintenance/plans`                                      | `amc:read` / `amc:write`    | Plan catalogue                                                                  |
| GET/POST             | `/maintenance/contracts`                                  | `amc:read` / `amc:write`    | List (q, status, clientId) / create                                             |
| GET/PUT              | `/maintenance/contracts/:id`                              | read / write                | Detail (cycles, subscription, invoiced/collected/outstanding, history) / update |
| POST                 | `/maintenance/contracts/:id/status`                       | `amc:write`                 | Pause, resume or cancel `{ status, reason }`                                    |
| POST                 | `/maintenance/contracts/:id/bill`                         | `amc:bill`                  | Invoice the next cycle (manual billing)                                         |
| POST                 | `/maintenance/contracts/:id/subscription`                 | `amc:subscriptions:manage`  | Create the Razorpay subscription (503 when not configured)                      |
| GET                  | `/subscriptions` · `/subscriptions/:id/payments`          | `amc:read`                  | Subscriptions; captured payments per subscription                               |
| POST                 | `/subscriptions/:id/sync` · `/subscriptions/:id/cancel`   | `amc:subscriptions:manage`  | Refresh from Razorpay; cancel `{ atCycleEnd, reason }`                          |
| GET                  | `/razorpay/overview`                                      | `gateway:read`              | Configuration, Clearing reconciliation, queue counts                            |
| PUT                  | `/razorpay/settings`                                      | `gateway:manage`            | Settlement bank account, GST-on-fee treatment                                   |
| GET                  | `/razorpay/events?status`                                 | `gateway:read`              | Webhook events (no payloads)                                                    |
| POST                 | `/razorpay/events/:id/retry` · `/razorpay/events/process` | `gateway:manage`            | Retry a failed event; process the queue now                                     |
| GET                  | `/razorpay/settlements`                                   | `gateway:read`              | Settlements with problems and lines                                             |
| POST                 | `/razorpay/settlements/fetch`                             | `gateway:manage`            | Import and reconcile one day `{ date }`                                         |
| POST                 | `/webhooks/razorpay`                                      | HMAC signature (no session) | Razorpay webhook receiver (not in OpenAPI; raw body)                            |

## Endpoints (Phase 6)

| Method                       | Path                                                               | Permission                                   | Purpose                                        |
| ---------------------------- | ------------------------------------------------------------------ | -------------------------------------------- | ---------------------------------------------- |
| GET/POST · DELETE `:id`      | `/cost-allocations`                                                | module read / write (by target)              | Costs per project, batch or marketing contract |
| GET                          | `/bills/:id/allocatable-lines`                                     | `purchases:read`                             | Posted bill lines with free amount             |
| GET/POST · PUT `:id`         | `/project-types`                                                   | `projects:read` / `projects:write`           | Project types                                  |
| GET/POST · GET/PUT `:id`     | `/projects`                                                        | `projects:read` / `projects:write`           | Projects with figures                          |
| POST · PUT/DELETE `:childId` | `/projects/:id/milestones`                                         | `projects:write`                             | Milestones                                     |
| POST                         | `/projects/:id/milestones/:childId/complete` · `/invoice`          | `projects:write` (+ `sales:post` to invoice) | Complete / invoice a milestone                 |
| POST · DELETE `:childId`     | `/projects/:id/team`                                               | `projects:write`                             | Team                                           |
| POST                         | `/projects/:id/revenue-adjustments`                                | `projects:write` + `ledger:journals:post`    | DEFER / RELEASE                                |
| GET/POST · GET/PUT `:id`     | `/marketing/contracts`                                             | `marketing:read` / `marketing:write`         | Marketing contracts                            |
| POST · PUT `:childId`        | `/marketing/contracts/:id/campaigns`                               | `marketing:write`                            | Campaigns                                      |
| POST                         | `/marketing/contracts/:id/fee-invoices`                            | `marketing:write` + `sales:post`             | Service-fee invoice                            |
| POST                         | `/marketing/contracts/:id/client-funds`                            | `marketing:write` + `payments:write`         | Client money received / spent / refunded       |
| POST                         | `/marketing/client-funds/:id/void`                                 | `marketing:write` + `payments:write`         | Exact reversal                                 |
| GET                          | `/marketing/client-funds/reconciliation`                           | `marketing:read`                             | Ledger vs contract balances                    |
| GET/POST · PUT `:id`         | `/training/institutions`, `/training/courses`, `/training/batches` | `training:read` / `training:write`           | Catalogue and batches                          |
| GET                          | `/training/batches/:id` · `/training/students?q`                   | `training:read`                              | Batch detail; student search                   |
| POST                         | `/training/batches/:id/enrollments`                                | `training:write`                             | Enrol (new or existing student)                |
| PUT                          | `/training/enrollments/:id/installments`                           | `training:write`                             | Reschedule uninvoiced installments             |
| POST                         | `/training/enrollments/:id/status`                                 | `training:write`                             | Active / completed / dropped                   |
| POST                         | `/training/installments/:id/invoice`                               | `training:write` + `sales:post`              | Invoice an installment                         |

## Endpoints (Phase 7)

| Method                   | Path                                                      | Permission                                        | Purpose                                   |
| ------------------------ | --------------------------------------------------------- | ------------------------------------------------- | ----------------------------------------- |
| GET                      | `/crm/pipeline`                                           | `crm:read`                                        | Forecast by stage (never revenue)         |
| GET/POST · GET/PUT `:id` | `/crm/leads`                                              | `crm:read` / `crm:write`                          | Leads (`due=true` for follow-ups due)     |
| POST                     | `/crm/leads/:id/activities` · `/convert`                  | `crm:write` (+ `clients:write` to convert)        | Follow-up; create client                  |
| GET/POST · GET/PUT `:id` | `/crm/quotations`                                         | `crm:read` / `crm:write`                          | Quotations; PUT revises                   |
| POST                     | `/crm/quotations/:id/send` · `/decision` · `/sales-order` | `crm:write`                                       | Send; accept/reject; create order         |
| GET/POST · GET `:id`     | `/crm/sales-orders`                                       | `crm:read` / `crm:write`                          | Sales orders                              |
| POST                     | `/crm/sales-orders/:id/invoice` · `/status`               | `crm:write` (+ `sales:write` to invoice)          | Draft invoice; close/cancel               |
| GET/POST · GET/PUT `:id` | `/purchase-orders`                                        | `purchases:read` / `purchases:write`              | Purchase orders                           |
| POST                     | `/purchase-orders/:id/status` · `/bill`                   | `purchases:write`                                 | Issue/close/cancel; draft bill from order |
| GET/POST · GET/PUT `:id` | `/hr/employees`                                           | `hr:read` / `hr:write`                            | Employees                                 |
| POST                     | `/hr/employees/:id/structures`                            | `hr:write`                                        | Salary change                             |
| POST                     | `/hr/employees/:id/advances` · `/hr/advances/:id/void`    | `hr:payroll:post`                                 | Advances                                  |
| GET                      | `/hr/payroll?month` · `/hr/payroll/reconciliation`        | `hr:read`                                         | Month view; ledger vs records             |
| POST                     | `/hr/payroll/prepare`                                     | `hr:write`                                        | Draft salary records                      |
| PUT/DELETE               | `/hr/salaries/:id`                                        | `hr:write`                                        | Edit/delete a draft                       |
| POST                     | `/hr/salaries/:id/accrue` · `/void` · `/payments`         | `hr:payroll:post`                                 | Accrue; void; pay                         |
| POST                     | `/hr/salary-payments/:id/void`                            | `hr:payroll:post`                                 | Void a payment                            |
| GET/POST · PUT `:id`     | `/software-subscriptions`                                 | `software:read` / `software:write`                | Register with normalised costs            |
| POST                     | `/software-subscriptions/:id/renew`                       | `software:write` (+ `purchases:write` for a bill) | Renewal and optional draft bill           |

## Endpoints (Phase 8)

| Method  | Path                                                    | Permission                         | Purpose                                                  |
| ------- | ------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------- |
| GET     | `/reports/balance-sheet?asOf`                           | `reports:read`                     | Balance sheet (balanced flag)                            |
| GET     | `/reports/cash-flow?from&to`                            | `reports:read`                     | Direct-method cash flow (reconciled flag)                |
| GET     | `/reports/recurring-revenue?from&to`                    | `reports:read`                     | Contracted MRR vs invoiced vs collected; autopay results |
| GET     | `/reports/renewal-forecast?months`                      | `reports:read`                     | Upcoming renewals and contract ends                      |
| GET     | `/reports/salary-summary?from&to` (YYYY-MM)             | `reports:read` + `hr:read`         | Monthly salary totals reconciled to postings             |
| GET     | `/system/integrity`                                     | `system:status:read`               | Financial invariants (read-only)                         |
| GET     | `/system/jobs/status`                                   | `system:status:read`               | Jobs with last run and failures                          |
| POST    | `/system/jobs/:name/run`                                | `settings:write`                   | Run a job now (idempotent)                               |
| GET/PUT | `/settings/email`                                       | `settings:read` / `settings:write` | Email notification settings and counts                   |
| POST    | `/settings/email/test` · `/settings/email/retry-failed` | `settings:write`                   | Test email; queue failed emails again                    |
| POST    | `/bank-accounts/:id/statement/import`                   | `banking:write`                    | Import parsed statement rows (deduplicated)              |
| GET     | `/bank-accounts/:id/match-suggestions`                  | `banking:read`                     | Candidate ledger lines per statement line                |
| POST    | `/bank-accounts/:id/auto-match`                         | `banking:write`                    | Match one-to-one pairs only                              |
