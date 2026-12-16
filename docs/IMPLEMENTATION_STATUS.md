# BusinessOS — Implementation Status

Last updated: 2026-12-16 (unused modules removed)

| Phase | Name                                       | Status          | Gate                                                 |
| ----- | ------------------------------------------ | --------------- | ---------------------------------------------------- |
| 0     | Repository audit and implementation plan   | ☑ Complete      | Reviewed; owner said to continue                     |
| 1     | Foundation and application shell           | ☑ Complete      | Gate passed 2026-12-12                               |
| 2     | Accounting foundation                      | ☑ Complete      | Gate passed 2026-12-12 · D5 before real data         |
| 3     | Income, expenses, core finance UI          | ☑ Complete      | Gate passed 2026-12-12 · D6, D7 before real invoices |
| 4     | Website and infrastructure                 | ☑ Complete      | Gate passed 2026-12-12                               |
| 5     | AMC and Razorpay                           | ◐ Code complete | Real test-mode run waits for keys (D12)              |
| 6     | Projects, marketing, training              | ☑ Complete      | Full E2E passed 2026-12-13                           |
| 7     | Sales, purchases, employees, subscriptions | ☑ Complete      | Full E2E passed 2026-12-13                           |
| 8     | Reports, exports, automation               | ☑ Complete      | Gate passed 2026-12-13                               |
| 9     | Production hardening and release           | ◐ In progress   | Live at maintenance.shmtech.in · D14, D15 open       |

Decision IDs (D#) refer to [BUSINESSOS_MASTER_PLAN.md §4](BUSINESSOS_MASTER_PLAN.md#4-decisions-that-need-the-owner-or-accountant).

---

## Modules removed (2026-12-16)

**Owner decision 2026-12-16:** BusinessOS keeps only the dashboard, websites and infrastructure (domains, subdomains, hosting, SSL, servers, renewals, reminders, SSL auto-refresh), clients, vendors, digital marketing, training, purchases (vendor bills, purchase orders, payables), income and receipts (payments, allocations, receivables), AMC packages (maintenance plans, contracts, Razorpay subscriptions, webhooks, settlements), notifications, settings (company, security/2FA, email, reminders) and sign-in. Everything else was deleted server-side so it no longer has to be maintained, secured or tested.

- **Deleted modules:** sales pipeline / CRM (leads, follow-ups, quotations, sales orders), HR and payroll (employees, salary structures, salary records and payments, advances), software subscriptions, industrial projects (types, projects, milestones, team, revenue adjustments).
- **Deleted routes of removed pages** (services other modules use are kept): manual journals, periods, account create/edit, trial balance and general ledger (`GET /ledger/accounts` and `GET /ledger/verticals` stay for the bill and receipt forms); transfers, statement lines, reconciliation, statement import and matching (bank-account list/create/edit stay); the profit and loss, cash, balance sheet, cash-flow, renewal-forecast and salary-summary reports (the dashboard, receivables, payables and recurring-revenue reports stay); `/system/integrity`, `/system/jobs/status`, `/system/jobs/:name/run`; `/audit-logs`. Every job, including the daily integrity check, still runs in the worker; every module still writes the audit log.
- **Database:** migration `20261216120000_remove_unused_modules` drops `leads`, `lead_activities`, `quotations`, `quotation_revisions`, `quotation_lines`, `sales_orders`, `sales_order_lines`, `employees`, `salary_structures`, `salary_records`, `salary_payments`, `employee_advances`, `software_subscriptions`, `project_types`, `projects`, `project_milestones`, `project_team`, `project_revenue_adjustments`, `fund_transfers` and `bank_statement_lines`; drops `vendor_bills.software_subscription_id`; deletes project cost allocations (none existed) and restricts allocation targets to training batches and marketing contracts; soft-deletes attachments of removed record types; removes the `projects:*`, `crm:*`, `hr:*` and `software:*` permissions. Journal entries posted by the removed modules stay in the ledger untouched, so every balance is unchanged. The seed now also removes retired permissions.
- **Kept on purpose:** invoices (AMC, marketing fees and training installments create them), the ledger posting service and accounting periods (created automatically on posting), cost allocations (used by marketing and training), the chart of accounts including the salary and project accounts (they may hold history), the job registry and job runs (`GET /system/jobs` still lists recent runs), the balance-sheet, profit-and-loss and cash services (used by the integrity job and the dashboard).
- **Tests:** CRM, payroll, software, project, transfer, statement and removed-report tests were deleted; ledger tests now drive the posting service directly; cost-allocation coverage moved to marketing contracts.

---

## Phase 9: Production hardening and release

**Status:** ◐ in progress. Hardening was done and verified on 2026-12-13. **Deployed to production on 2026-12-15** at https://maintenance.shmtech.in (Hostinger shared hosting, D13). Still open: D14 (off-site backup target), D15 (email provider), the Phase 5 Razorpay test-mode run, and owner sign-off.

### Production deployment (2026-12-15)

- **Target:** Hostinger shared hosting, chosen by the owner over a VPS. The database is MariaDB 12.3. The app was changed to run there (commit `f0def0e`):
  - one process serves the web app and runs the background jobs (`RUN_WORKER_IN_PROCESS`, `SERVE_WEB_DIR`);
  - every connection sets strict SQL mode, UTC and a matching collation;
  - the Razorpay queue uses the app's clock, not the database's.
- **Bugs found by running the suite against Hostinger's MariaDB, all fixed:**
  - every text search failed (collation error 1267);
  - the server's non-strict mode would have silently adjusted invalid values;
  - the database clock is a fraction of a second behind the app's, so due webhook events were skipped.

  Result: 109/110 remotely. The one failure was a 20 s transaction limit exceeded by WAN latency from the developer's machine; in production the app sits next to the database.

- **Release:**
  - production database created; 14 migrations and reference data applied from the developer's machine through a temporary remote-access rule, removed afterwards;
  - code deployed as an archive of `main` (GitHub is not linked in hPanel yet);
  - build on Hostinger: Node 24, pnpm, about 1 minute.
- **Verified on the live site:**
  - health and readiness (database reachable);
  - HTTPS with HSTS and CSP; HTTP redirects to HTTPS;
  - source paths return the app's page, not files; `.env` is denied (403);
  - API docs are off; anonymous API calls get 401;
  - the admin can sign in, and a password change is forced;
  - background jobs ran in-process ("Job succeeded"); no errors or warnings in the runtime log.
- **Follow-ups done:**
  - source maps are no longer published;
  - the backup and restore scripts now run on shared hosting: MariaDB's `mysqldump` (no `--set-gtid-purged`), parsing the database URL without Node (not on the cron PATH), and restoring into an existing empty database (`RESTORE_EXISTING=yes`);
  - nightly backup cron job;
  - DEPLOYMENT.md §10 and RUNBOOKS R4 cover shared hosting.
- **Idle stop:** Hostinger stops a Node.js app after 5 minutes without requests, which would also stop the in-process background jobs. A keep-alive cron job calls `/api/v1/health` every 4 minutes.
- **SSL auto-refresh (2026-12-15):** a new background job, `infrastructure.ssl_refresh`, runs before the expiry reminders. For each active SSL entry marked auto-renewing, it reads the certificate the site serves (port 443, SNI). When the certificate is trusted, covers the name and expires later than recorded, the job records the renewal the same way a manual Renew does: history entry, audit record (system actor), and old reminders cleared. Untrusted or mismatched certificates are reported in the job summary and change nothing. Tested with 2 unit cases and an integration case (renewal recorded once; untrusted, wrong-name and manual entries untouched; idempotent), and against the live SABSN sites.
- **Menu (owner decision, 2026-12-15):** Pipeline, Employees, Payroll, AMC Contracts and Maintenance Plans are hidden from the sidebar. "People & Tools" is now "Tools". The pages and their APIs are unchanged and still open from links in notifications, reports and payments.
- **Removed completely (owner decision, 2026-12-15):** the Quotations, Sales Orders and Invoices pages and every link to them. Clients no longer show an invoice list or a "New invoice" button. Invoice numbers still appear as plain text on AMC contracts, projects, marketing, training, receipts and receivables. The server side is unchanged: AMC billing, Razorpay, receivables and the reports still create and read invoices. Browser tests rewritten (income: client, then a receipt held as an advance; sales: lead to client).
- **Websites page (2026-12-15):** a new page at `/websites`, second in the menu after Dashboard. ("Websites" under Websites & Infrastructure is now "Manage Websites".)
  - Data: `GET /infrastructure/portfolio` returns every website with its domains, hosting, SSL and servers (never server credentials), plus server-computed totals: yearly running cost per website and overall (monthly ×12, quarterly ×4, biennial ÷2; one-time excluded), renewals due in 30 days and their cost, expired, and manual renewals.
  - Page: summary cards; search; filters (All, Due in 30 days, Expired, Manual renewal); one card per website listing its domains with subdomains, hosting, servers and SSL, each with price per cycle, expiry, days-left badge and renewal mode; and a renewal schedule, soonest first.
  - Grouped by domain family (2026-12-16). Each registered domain is one card, holding its registration, hosting and servers, and a tree of sites: the main site, then subdomains indented beneath it, each with its SSL status. A site joins the registered domain it sits under (longest match), otherwise its name-based root (second-level suffixes such as .co.in handled). A domain record always joins its own family. Families are sorted by soonest expiry. Unit tests cover the grouping.
  - Integration test: yearly cost rules and no credentials in the response.
- **Dashboard redesign (2026-12-15):**
  - Layout follows the owner's reference in the BusinessOS theme: a brand hero card, and KPI cards with month-on-month change chips computed from real monthly figures.
  - Charts: revenue-mix rings, rounded paired bars, a gradient cash-flow area chart, upcoming renewals, receivables ageing, top expenses and recent postings.
  - A table view remains available for every chart.
- **First client recorded (2026-12-15):** SABSN (contact Kumara swamy Uppada), with 3 websites, the sabsn.com domain, Hostinger hosting and 3 SSL certificates. Prices and dates come from Hostinger's API; certificate dates come from the live sites.
- **Admin account:** at the owner's request, the sign-in email was changed to `admin@shmtechnologies.com`, with an audit record. At the owner's explicit request the password was set to one below the policy, for this account only, with an audit record. The owner then lowered the minimum password length from 12 to 6 and removed every other password rule (SECURITY.md). Two-factor sign-in is strongly recommended.

### Delivered

- **Dependency audit:** `pnpm audit` reported 1 high (`effect` ≤3.22.0, via Prisma's config loader) and 2 moderate (`minimatch` <11.0.8, via the Excel export's archiver). Fixed with pinned overrides in `pnpm-workspace.yaml`; `pnpm audit` now reports no known vulnerabilities.
- **Secret scan** of the working tree and full git history: no real secrets (only test-only passphrases in tests).
- **Authorization suite generated from the route registry** (`authorization.test.ts`): every non-public route returns 401 to an anonymous caller, and every permission-protected route returns 403 to a signed-in user with no permissions. New routes are covered automatically.
- **Upload attack tests:** SVG with script disguised as PNG, HTML disguised as PDF, and binary disguised as text are all rejected by content sniffing.
- **Financial integrity checks** (`system/integrity.service.ts`), 13 invariants over the whole database:
  - every posted entry balances, and the trial balance debits equal credits;
  - the balance sheet balances;
  - invoice and bill paid amounts equal their payment allocations, and no payment is over-allocated;
  - receivables and payables sub-ledgers equal their control accounts;
  - Razorpay Clearing, Client Funds Held, Salary Payable and Employee Advances equal their sub-ledgers;
  - journal numbers are gap-free per financial year.

  They run as a daily worker job (one critical alert per failing check per day), at `GET /system/integrity`, on the Background jobs page, and as a server command (`pnpm --filter @businessos/api integrity`). A test runs them over everything the other integration tests posted.

- **Query review:** `EXPLAIN` on the hot paths (P&L and balance aggregation, account balance as of a date, webhook queue claim, unread notifications, overdue invoices, email claim) — every one uses an index; no full scans.
- **Backup and restore scripts** (`scripts/backup/`): consistent `mysqldump --single-transaction` with triggers, attachments archive, SHA-256 checksums, manifest, retention, optional off-site upload command. Credentials go through a temporary 0600 options file, never command-line arguments or logs. The restore script verifies checksums first and refuses to overwrite the protected (production) database unless explicitly allowed.
- **Server account recovery** (`pnpm recover-account`): for the single-admin setup, resets the password and/or two-factor from a shell on the server, ends all sessions, forces a password change, and writes an audit record. Not reachable over the web.
- **Deployment guide** ([DEPLOYMENT.md](DEPLOYMENT.md)) and templates in `deploy/`: Nginx with TLS, HSTS and rate limiting; hardened systemd units for the API and worker; nightly backup timer; least-privilege MySQL users (app: rows only; migrate; read-only backup); release layout with symlink rollback; post-deploy checks; monitoring and alerting.
- **Runbooks** ([RUNBOOKS.md](RUNBOOKS.md)): site down, webhook failures, integrity failure, restore, quarterly restore drill, release/rollback, compromise or secret leak, admin lockout, email, failing jobs.

### Commands executed and results (2026-12-13)

| Command / check                                                                                 | Result                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm audit`                                                                                    | ✅ No known vulnerabilities (after overrides)                                                                                                                                                                                                                                               |
| Lint, typecheck, Prettier                                                                       | ✅ clean                                                                                                                                                                                                                                                                                    |
| Unit tests (`pnpm --filter @businessos/api test`, web)                                          | ✅ 274 API + 17 web                                                                                                                                                                                                                                                                         |
| Integration suite (MySQL)                                                                       | ✅ 108 passed (7 new: authorization ×4, uploads, account recovery, integrity)                                                                                                                                                                                                               |
| Browser tests (reports spec incl. integrity card)                                               | ✅ passed                                                                                                                                                                                                                                                                                   |
| Production build: `pnpm build`, then `node dist/server.js`                                      | ✅ starts; `/api/v1/health` OK                                                                                                                                                                                                                                                              |
| **Clean-database migration:** empty database → `prisma migrate deploy` → seed                   | ✅ 14 migrations, 81 tables, 36 triggers, 85 check constraints; `migrate diff` against the schema: no difference; 13/13 integrity checks OK                                                                                                                                                 |
| **Least-privilege MySQL users** (throwaway database, three users with the DEPLOYMENT.md grants) | ✅ migrate + seed as migrate user; 108/108 integration tests, 13/13 integrity checks as the rows-only app user; backup with all 36 triggers as the backup user; app user denied DROP TRIGGER, CREATE, ALTER, DROP; test database and users removed                                          |
| **Restore drill** (test database: 984 journal entries, 2,282 lines)                             | ✅ backup → checksum verify → restore into another database: 81/81 tables and 7,488/7,488 rows identical, identical checksum over all journal lines, 36 triggers, migrations up to date, 13/13 integrity checks OK; attachments 7/7 files; overwrite protection refused the source database |

### Issues found and fixed

- GNU tar on Windows read `C:` in the backup path as a remote host; the scripts now pass `--force-local` (harmless on Linux).
- The deployment guide needs `log_bin_trust_function_creators = 1` on MySQL with binary logging, or migrations that create triggers fail without SUPER (error 1419); the local server already had it.
- "Run now" on the jobs page refreshed every cached query (the same rate-limit risk fixed in Phase 8); it now refreshes only job, integrity and notification data.
- The first draft of the runbooks described user-management screens and an admin password reset that don't exist (one admin by design, A12). Replaced with the server recovery command, which is now built and tested.

### Remaining to close the Phase 9 gate

- [x] D13: deployed on Hostinger shared hosting at https://maintenance.shmtech.in (2026-12-15); headers, TLS, health checks and logs verified on the host.
- [ ] Rotate the production database password: it passed through the Hostinger API in a chat session.
- [x] Least-privilege MySQL users verified locally (2026-12-13).
- [x] Nightly on-server backup (cron 21:30 UTC, 14 days) plus Hostinger account backups. First run verified on the server on 2026-12-15: checksum OK, 81 tables and 36 triggers in the dump.
- [ ] D14: off-site backup target and retention → set `BACKUP_UPLOAD_CMD`; first restore drill from a production backup.
- [ ] D15: email provider → test email and digest from the server.
- [ ] Phase 5 Razorpay test-mode run with real test keys and the public webhook URL.
- [ ] Owner sign-off before live payments (`RAZORPAY_LIVE_APPROVED=true`).
- [ ] Final acceptance report: drafted in [ACCEPTANCE_REPORT.md](ACCEPTANCE_REPORT.md) (11 of 15 conditions met); completed and signed after deployment.

---

## Phase 8: Reports, exports and operational automation

**Status:** ☑ complete. Verified against MySQL 8.0.43 on 2026-12-13.

### Delivered

- **Balance sheet** as of any date, with a check that assets equal liabilities plus equity:
  - assets, liabilities and equity accounts;
  - **current-year earnings** from 1 April of that date's financial year;
  - **earlier years not yet closed**.
- **Cash-flow statement** (direct method). Each cash or bank movement is classified by its counter-account's cash-flow category (operating, investing or financing). Transfers between own accounts drop out. Opening cash plus net change is checked against closing cash.
- **Recurring revenue:**
  - AMC contracted MRR/ARR (a commitment), split by manual or autopay billing, next to AMC invoiced and collected in the period;
  - marketing fee MRR and collections;
  - Razorpay captured payments, failed charges, halted mandates and mandates by status.
- **Renewal forecast** (3/6/12/24 months): domains, hosting, SSL, servers, every software renewal falling in the horizon, and AMC contract ends, with reference costs by month.
- **Salary summary** by month: expense, TDS, advance recovery, net, paid and outstanding, reconciled to the salary-accrual postings.
- **Existing reports** covering the remaining spec items: P&L (with revenue by business line and expenses by account), cash receipts and payments, trial balance, general ledger, receivables and payables ageing, project profitability (Projects list), and software cost (Software register).
- **Exports:**
  - **CSV, Excel (.xlsx) and PDF/print** on the balance sheet, cash flow, recurring revenue, renewal forecast, salary summary and P&L, built from the same rows the page shows.
  - The Excel file carries the title and filters.
  - Print hides the app chrome.
- **Email notifications:**
  - SMTP with TLS required; recipients, minimum severity and on/off in Settings → Email.
  - New alerts go out as a digest by the worker.
  - **Each alert is emailed at most once:** rows are claimed under `SKIP LOCKED` and marked SENDING before sending; a failed send is marked FAILED and never resent automatically (manual "retry failed").
  - Turning email on never sends the backlog; a test-email button is included.
- **Background jobs page:** every job with its last run, last success and failures in 7 days, plus "Run now". The worker and the page share one job registry; all jobs are idempotent.
- **Bank statement import:**
  - The CSV is parsed in the browser: quoted fields, Indian date formats (DD/MM/YYYY, 13 Dec 2026…), grouped amounts, Dr/Cr and brackets, separate withdrawal/deposit columns.
  - Columns are mapped automatically and can be adjusted, with a preview.
  - **Re-imports never duplicate:** a content hash per row and occurrence, unique per account. Genuinely identical transactions in one file are kept.
  - **Match suggestions** (same amount within ±3 days) and **auto-match of unambiguous pairs only**.

### Acceptance criteria

| Criterion                                           | Evidence                                                                                                                                                                                                                                                               |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reports reconcile to the posted ledger              | Integration: balance sheet balanced and its current-year earnings equal P&L net from FY start; cash flow net change equals the cash report's movement; salary summary equals the accrual postings; renewal buckets sum to the total; UI shows the reconciliation badge |
| Date filters and FY boundaries are correct          | Integration: on 1 April, current-year earnings restart (equal to that day's P&L) and last year's earnings move to "earlier years" with the total unchanged; reports use Asia/Kolkata business dates                                                                    |
| Exports match displayed filtered data               | Exports are built from the rendered rows and named with the filter (E2E checks the file names); the Excel file states the filters                                                                                                                                      |
| Background jobs are observable and safe to rerun    | Integration: running the reminder job twice adds nothing; job status shows the last run; unknown job 404; E2E "Run now"                                                                                                                                                |
| No duplicate notifications or postings from retries | Integration: the email job twice sends one email; a failed send is not resent until retried by hand; statement re-import adds 0; auto-match only links one-to-one pairs                                                                                                |

### Commands executed and results

| Command                                    | Result                                                                       |
| ------------------------------------------ | ---------------------------------------------------------------------------- |
| `prisma migrate deploy` (dev and test)     | ✅ 1 migration; no drift                                                     |
| `pnpm -r test`                             | ✅ shared 33, api 273, web 17                                                |
| `pnpm test:integration`                    | ✅ 101 passed (8 new)                                                        |
| `pnpm test:e2e`                            | ✅ full suite: 21 passed, 13 skipped by design (mobile runs navigation only) |
| `pnpm lint`, typecheck, `prettier --check` | ✅ clean                                                                     |

### Issues found and fixed

- The full browser run hit the API's 300-requests-per-minute limit after a statement import, because the page refreshed every cached query. The import now refreshes only banking data, and the per-address limit is 600/min; the login and webhook limits are unchanged.
- A payroll E2E selector matched two "accrued" labels (test fix).

### Known limitations

- Email needs SMTP settings in the API environment (D15: provider and sender domain are still open). Until then alerts stay in the notification centre.
- PDF is the browser's "Save as PDF" from a print layout, not a server-generated file.
- Opening balances entered at go-live appear under financing activities in the cash-flow statement (seeded category of Opening Balance Equity) **[ACCOUNTANT]**.
- No year-end closing entry yet: earlier years' earnings appear as "not yet closed" in equity until the closing procedure is approved **[ACCOUNTANT]**.
- Statement import is CSV only (no PDF or bank API feeds).

---

## Phase 7: Sales pipeline, purchases, employees and software subscriptions

**Status:** ☑ complete. The full browser suite passed on 2026-12-13 (21 passed, 13 skipped by design), after two earlier runs were stopped by low system memory.

### Delivered

- **Sales pipeline:**
  - **Leads** (`LEAD/26-27/00001`) with source, stage (New → Contacted → Qualified → Quotation → Negotiation → Won/Lost), business line, estimated value, expected close date, next follow-up and lost reason.
  - **Follow-ups** are logged, set the next date, and move a new lead to Contacted. Any lead can be converted into a client.
- **Quotations** (`QUO/…`) are kept with every revision:
  - A draft is edited in place; changing a sent quotation creates a new revision.
  - Sent → accepted or rejected; acceptance needs a client and marks the lead Won.
  - Lines use the shared invoice calculation (discount, GST).
- **Sales orders** (`SO/…`):
  - Created from an accepted quotation (once) or directly.
  - "Create invoice draft" copies the lines into a normal draft invoice linked to the order.
  - The order shows order value, invoiced, collected and remaining.
  - It can't be cancelled once invoiced.
- **Pipeline view:** open pipeline, open quotations and won this FY, labelled as forecast; stage bars; follow-ups due. **Nothing in the pipeline posts or counts as revenue.**
- **Purchase orders** (`PO/…`):
  - Draft → issued → closed or cancelled.
  - "Record vendor bill" creates a draft bill from the order's lines, linked to the order.
  - The order shows ordered, billed, paid and left to bill.
  - **The expense is posted only when the bill is recorded.**
- **Employees** (`EMP-0001`) with designation, department, dates and status. **Salary structures** are effective-dated (history kept); project team members can link to employees.
- **Payroll:**
  - **Prepare drafts** for a month from the salary structures (idempotent; one live record per employee and month).
  - **Edit** incentives, unpaid leave, TDS and advance recovery.
  - **Accrue:** Dr salary expense · Cr Salary Payable · Cr TDS Payable · Cr Employee Advances. No bank line.
  - **Pay** separately (Dr Salary Payable · Cr bank, never more than is payable), and **void** by exact reversal. Accrued records are immutable (DB trigger).
- **Salary advances:** Dr Employee Advances · Cr bank, recovered through salaries; recovery can't exceed the outstanding advance. Salary Payable and Employee Advances are now control accounts. A reconciliation compares each ledger balance with the payroll records.
- **Software subscription register:**
  - Records provider, product, plan, owner, price, currency, INR charged, interval, start and renewal dates, payment method, vendor, project and status.
  - **Normalised monthly and annual INR** cost, plus **billed in the last 12 months** from linked recorded bills.
  - **Renew** moves the renewal date forward and can create a linked draft bill.
- **Reminders:** software renewals within 7 days, and lead follow-ups that are due.
- **Attachments** for purchase orders, quotations, software subscriptions and employees.
- **Client and party pickers:** the invoice/bill editor and the website form now search the server and keep the chosen party listed. This closes the 100-client limit from Phases 3–4.

### Acceptance criteria

| Criterion                                                      | Evidence                                                                                                                                                                                                                                   |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pipeline values are not reported as realised revenue           | Integration: lead, follow-up, quotation with revisions, acceptance, sales order and draft invoice create no journal entries; the issued invoice creates the only one; pipeline labelled forecast; E2E                                      |
| Purchase orders are not automatically treated as paid expenses | Integration: issued PO and draft bill post nothing; AP moves only when the bill is recorded                                                                                                                                                |
| Vendor bills and payments reconcile                            | Integration: PO → bill → payment; AP back to its starting balance; PO shows billed = paid = ₹1,00,000; bill PAID                                                                                                                           |
| Salary accrual and payment are distinct                        | Integration: accrual lines (5000 ₹36,000 / 2400 −₹30,500 / 2150 −₹1,500 / 1220 −₹4,000) have no bank line and leave the bank unchanged; payment is a separate entry; overpayment refused; payroll reconciliation difference unchanged; E2E |
| Software recurring costs are visible                           | Integration: USD ₹1,700/month → ₹20,400/year; ₹24,000/year → ₹2,000/month; renewal bill shows in billed spend; reminder raised once                                                                                                        |

### Commands executed and results

| Command                                    | Result                                                                                                         |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `prisma migrate deploy` (dev and test)     | ✅ 2 new migrations; no drift                                                                                  |
| `pnpm -r test`                             | ✅ shared 33, api 259, web 14                                                                                  |
| `pnpm test:integration`                    | ✅ 93 passed (4 new)                                                                                           |
| `pnpm test:e2e`                            | ◐ New Phase 7 workflows (2) and screenshots passed individually; full-suite rerun stopped by low system memory |
| `pnpm lint`, typecheck, `prettier --check` | ✅ clean                                                                                                       |

### Known limitations

- Credit notes are not built yet (Spec Part G list). Reductions are handled by cancelling and re-issuing invoices.
- Sales-order invoicing copies all lines into a draft; part-invoicing is done by editing that draft (the order shows what is left).
- Payroll is records and postings only: no statutory PF/ESI/PT calculation or payslips **[ACCOUNTANT]**.
- Software costs in foreign currency use the INR amount the user enters (no exchange-rate feed).
- Expense categories are the expense accounts of the chart of accounts (bills choose the account per line).

---

## Phase 6: Industrial projects, digital marketing and training

**Status:** ☑ complete. The full browser suite passed on 2026-12-13 (21 passed, 13 skipped by design), after an earlier run was stopped by low system memory.

### Delivered

- **Industrial projects:**
  - **Project types** are configurable; the spec's seven examples are seeded.
  - **Projects** (`PRJ/26-27/00001`) record client, type, scope, location, contract value, estimated cost, GST, dates and status.
  - **Milestones** can never exceed the contract value. Each is invoiced once (INDUSTRIAL business line) and can be marked complete.
  - **Team:** named members with role and allocation %.
  - **Recognition adjustments** are accountant-reviewed DEFER / RELEASE journals to Deferred Revenue, limited to what is recognised or deferred, and append-only.
  - **Profitability list** shows contract, invoiced, collected, outstanding, recognised, deferred, estimated cost, actual cost and margin, with CSV export.
- **Cost allocations (shared):**
  - Any line of a recorded vendor bill can be allocated, in part or whole, to a project, a training batch or a marketing contract, by category, before GST.
  - The bill line is locked, so allocations never exceed it.
  - Nothing is posted, because the bill already posted the expense.
  - Allocations of voided bills drop out of every total. Each cost links back to its bill.
- **Digital marketing:**
  - **Contracts** (`MKT/26-27/00001`) record package, services, service fee and interval, GST, the client's advertising budget, dates and renewal date.
  - **Campaigns** have a budget and track their spend.
  - **Service-fee invoices** go to the MARKETING line.
  - **Client ad funds:** money received, spent or refunded posts only between bank and **Client Funds Held**, never revenue. Spends and refunds cannot exceed what was received, voids are exact reversals, and a deposit cannot be voided once its money has been spent.
  - Client Funds Held is now a control account, so manual journals cannot touch it. A reconciliation compares its ledger balance with the sum of contract balances.
- **Training:**
  - **Institutions and courses:** default fee and GST per course.
  - **Batches:** trainer, seats and status.
  - **Enrolment:** a new student automatically gets an individual client record for billing. Installments must add up to the agreed fee exactly; un-invoiced installments can be rescheduled; students can be marked completed or dropped.
  - Each **installment is invoiced once** (TRAINING line) and paid through the normal receipts.
  - **Balances** per student: total incl. GST, invoiced, paid, outstanding and not yet invoiced. **Batch profitability** is revenue minus allocated trainer and batch costs. Capacity is enforced.
- **Reminders** (worker, one per record and date): marketing renewals within 30 days; milestones and installments due within 7 days and not yet invoiced.
- **Usability fix:** client pickers in the new forms, and on the record-payment page, now search on the server, and a client preselected from an invoice is always listed.

### Acceptance criteria

| Criterion                                                                       | Evidence                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project contract value, invoiced, collected and recognised revenue are separate | Integration: creating the project posts nothing; the milestone invoice credits 4020 with ₹2,00,000; figures show ₹5,00,000 / ₹2,36,000 / ₹1,00,000 / ₹2,00,000; deferral changes only recognised revenue; E2E checks the page |
| Project costs link to source expenses                                           | Integration: an allocation shows its bill; over-allocation and wrong categories are refused; voiding the bill removes the cost                                                                                                |
| Marketing service fee is separate from client ad budget                         | Integration: the fee credits 4030; a deposit credits 2200 with no income line; overspend refused; reconciliation difference ₹0.00; manual journal to 2200 refused; E2E                                                        |
| Training installment balances are correct                                       | Integration: ₹30,000 + 18% GST over 3 installments gives ₹35,400 total; after invoicing one and receiving ₹5,000: invoiced ₹11,800, paid ₹5,000, outstanding ₹6,800, not invoiced ₹23,600; rescheduling keeps the total       |
| No duplicated expense or income postings                                        | Integration: allocations create no journal entries; milestones and installments cannot be invoiced twice (409); posting idempotency keys unchanged                                                                            |

### Commands executed and results

| Command                                    | Result                                                                                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `prisma migrate deploy` (dev and test)     | ✅ 2 new migrations; no drift                                                                                                               |
| `pnpm --filter @businessos/api db:seed`    | ✅ 42 permissions; 7 project types                                                                                                          |
| `pnpm -r test`                             | ✅ shared 33, api 214, web 14                                                                                                               |
| `pnpm test:integration`                    | ✅ 89 passed (8 new)                                                                                                                        |
| `pnpm test:e2e`                            | ◐ New Phase 6 workflows (3) and screenshots passed individually; the full-suite rerun was stopped by low system memory and must be repeated |
| `pnpm lint`, typecheck, `prettier --check` | ✅ clean                                                                                                                                    |

### Known limitations

- Ad spend paid through a vendor bill (rather than straight from a bank or card) is not linked to client funds yet. Record it as a SPEND from the account that paid it.
- Marketing fees and training installments are invoiced on demand; there is no automatic recurring invoicing.
- Project team members are names. They link to employees when employees arrive in Phase 7.
- Allocated costs exclude GST (assumes input credit is claimed) **[ACCOUNTANT]**.
- The invoice and website forms still list only the first 100 clients (from Phases 3–4). Fixed in the new forms and on the record-payment page; the remaining forms move to the shared picker in Phase 7.

---

## Phase 5: AMC and Razorpay recurring payments

**Status:** ◐ code complete and verified against MySQL with a stand-in Razorpay client and correctly signed webhooks. **Still open:** creating a subscription against the real Razorpay test API, which needs the owner's test keys (D12). Live mode stays off until the owner approves it.

### Delivered

- **Maintenance plans** (monthly, quarterly, annual; price before GST, GST type and rate) and **contracts** (client, optional website, agreed price fixed per contract, start/end dates, auto-renew preference, billing method). Contract numbers look like `AMC/26-27/00001`.
- **Billing cycles:** each cycle is invoiced once (unique on contract and period start) as an AMC-line invoice with GST. Manual contracts are billed with "Invoice next cycle" up to 30 days before the cycle starts. Razorpay contracts are invoiced automatically when a charge is captured.
- **Collected and outstanding** amounts come from the cycle invoices and receipts, never from the subscription status. The UI states that autopay status is the mandate, not money.
- **Razorpay subscriptions** use the official SDK (`razorpay` 2.9.8). Plans are reused for the same period, amount and name. The subscription returns a hosted authorisation link for the customer, and supports sync (to recover missed webhooks) and cancel (now or at cycle end).
- **Webhook** `POST /api/v1/webhooks/razorpay`:
  - takes the raw body (256 KB cap) before JSON parsing, with its own rate limit and no cookies or session;
  - verifies HMAC-SHA256 of the exact raw body in constant time;
  - dedupes by `x-razorpay-event-id`;
  - stores the verified payload, which DB triggers make immutable;
  - replies 200 quickly.
- **Reliable processing:**
  - The event table is the queue: claimed with `FOR UPDATE SKIP LOCKED`, polled by the worker every 15 seconds and also processed right after arrival.
  - Failures retry with backoff (1 minute to 12 hours). After 8 attempts an event is DEAD, raises a critical notification and can be retried manually.
- **Exactly-once money:**
  - Receipts come only from `subscription.charged` with a payment whose status is `captured`.
  - Each receipt is unique per Razorpay payment ID, so a payment replayed under a new event ID is ignored.
  - A charge for a cycle that was already invoiced becomes a customer advance and raises a warning.
  - Status changes are applied only if newer than the stored state, so out-of-order events cannot roll it back.
- **Failure handling:** `subscription.pending` and `subscription.halted` increase the failed-charge count, store the reason, and add a notification and a history entry. No receipt is created.
- **Settlement reconciliation:**
  - The recon report is imported hourly (last 4 days, idempotent) or on demand.
  - A settlement posts only when every line matches a recorded payment and the amount equals fee plus credit. The posting is Dr bank net, Dr gateway fees, Dr GST on fee (expense or input IGST, a setting) and Cr Razorpay Clearing gross.
  - Anything else stays "Needs review" with the reason shown on each line.
  - The Razorpay page shows the Clearing ledger balance against captured-but-unsettled payments, and the difference between them.
- **Safety:**
  - Live keys are refused unless `RAZORPAY_MODE=live` and `RAZORPAY_LIVE_APPROVED=true`, and the key prefix must match the mode.
  - Razorpay receipts cannot be voided, and the clearing account cannot be used for manual receipts, transfers or statements.
  - Raw payloads are never sent to the browser.
- **Housekeeping job:** manual cycles due within 7 days and contracts ending within 30 days raise one notification each. Contracts past their end date with no live mandate become EXPIRED.

### Acceptance criteria

| Criterion                                                     | Evidence                                                                                                                                                                                                |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Test-mode subscription can be created                         | Integration test with the stand-in client: subscription created in test mode with an authorisation link, plan reused, second mandate refused. **The real Razorpay test API call waits for keys (D12).** |
| Webhook signatures are verified                               | Unit tests for the HMAC check; integration tests reject missing, forged and wrong-secret signatures and store nothing; 413 over 256 KB; 503 without a secret                                            |
| Duplicate events do not duplicate receipts or journal entries | Integration: the same event ID is stored once; the same payment under a new event ID is ignored; one receipt and one journal entry; re-importing a settlement does not post twice                       |
| Failed events do not create successful receipts               | Integration: `subscription.pending` and a `subscription.charged` with a failed payment create no receipt; the failure is counted and notified                                                           |
| Active subscription does not imply collected payment          | Integration: authenticated, then active, gives collected ₹0 and no invoice or receipt; E2E checks the UI wording                                                                                        |
| Reconciliation differences are visible                        | Integration: unknown payment and amount mismatch show NEEDS_REVIEW with reasons; Clearing difference stays ₹0.00; the Razorpay page shows them (screenshot reviewed)                                    |

### Commands executed and results

| Command                                    | Result                                                                                                     |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `prisma migrate deploy` (dev and test)     | ✅ 2 new migrations; no drift                                                                              |
| `pnpm -r test`                             | ✅ shared 33, api 171, web 14                                                                              |
| `pnpm test:integration`                    | ✅ 81 passed (17 new)                                                                                      |
| `pnpm test:e2e`                            | ✅ 13 passed, 5 skipped by design (workflow specs are desktop-only); new AMC workflow and screens reviewed |
| `pnpm lint`, typecheck, `prettier --check` | ✅ clean                                                                                                   |

### Issues found and fixed

- Razorpay timestamps have one-second precision, so a new subscription stamped in milliseconds made same-second webhooks look stale. States BusinessOS observes itself are now stamped at the start of the second.
- Failed events only recorded "The request is invalid." They now include the field messages (for example "This client is archived.").
- The contract form listed only the first 100 clients. It now searches on the server.

### Known limitations

- **The same 100-client limit still affects the invoice, receipt and website forms** (Phases 3–4). It will be fixed with one shared searchable party picker in Phase 7. Until then, start invoices and receipts from the client's page.
- Settlement lines other than payments (refunds, adjustments, transfers) are not posted automatically. The settlement stays "Needs review" until it is entered as a journal.
- Refunds through Razorpay are not built yet. A captured receipt cannot be voided by design.
- Pausing and resuming at Razorpay is not offered (Razorpay must enable it per account). Contracts can be paused locally once autopay is cancelled.
- GST on gateway fees defaults to expense. Claiming input IGST is a setting to confirm with the accountant.

---

## Phase 4: Website and infrastructure management

**Status:** ☑ complete. Verified against MySQL 8.0.43 on 2026-12-12.

### Delivered

- **Websites** (client-linked or internal) with any number of **domains, hosting services, SSL certificates and servers**, each with expiry, auto-renew flag, reference cost and status; SSL can link to a domain of the same website; domains are unique across the system.
- **Renewals:** one renewal path for all asset types; the previous expiry is kept in append-only `renewal_events` (DB triggers block edits and deletes); old reminders are cleared when an asset is renewed.
- **Expiry registry** ("Renewals & Expiry"): everything due within 30/90/180/365 days plus anything expired, by type, with counts and CSV export.
- **Reminders:** configurable windows (default 30, 15, 7, 3 days). The job raises one notification per (asset, expiry date, window), enforced by a unique `dedupe_key`; missed runs raise only the most urgent current window; expired assets get a critical alert. Runs hourly in a **separate worker process** and on demand; every run is recorded in `background_job_runs`.
- **Notification centre:** header bell with unread count, popover and full page; mark read / all read.
- **Server credentials:** password-manager reference and/or AES-256-GCM encrypted secret; never listed or audited in plain text; reveal requires `infra:secrets:reveal` and is audited every time.
- **Maintenance logs** per website and across all websites.
- **Attachments** (websites now; invoices, bills, clients and vendors supported by the API): private storage outside the web root with random keys, type verified from file content, 15 MB limit, sanitised names, authenticated downloads with `Content-Disposition: attachment`, `nosniff` and a sandbox CSP; soft delete; permissions inherited from the owning module.
- **Client detail** shows the client's websites with their next expiry.

### Acceptance criteria

| Criterion                                                 | Evidence                                                                                                                                                                                   |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Website can have multiple infrastructure records          | Integration: 2 domains, hosting, SSL and server on one website; E2E adds a domain                                                                                                          |
| Expiry reminders are generated once per configured window | Unit tests for window selection; integration: repeated runs create nothing new, advancing time fires the next window once, configured windows honoured; E2E shows the reminder in the bell |
| Renewal history is retained                               | Integration: history row with previous and new expiry; DB rejects UPDATE/DELETE of history; E2E renewal                                                                                    |
| Sensitive credentials are not stored in plain text        | Integration: ciphertext in DB, absent from API responses and audit logs; reveal needs permission and is audited                                                                            |
| Website operations can be linked to clients and contracts | Websites link to clients (shown on the client page). Contract links follow in Phase 5, when AMC contracts exist.                                                                           |

### Commands executed and results

| Command                                    | Result                                                                                                                                   |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `prisma migrate deploy`                    | ✅ 2 new migrations; no drift                                                                                                            |
| `pnpm --filter @businessos/api db:seed`    | ✅ 30 permissions                                                                                                                        |
| `pnpm -r test`                             | ✅ shared 28, api 144, web 14                                                                                                            |
| `pnpm test:integration`                    | ✅ 64 passed (MySQL 8.0.43)                                                                                                              |
| `pnpm test:e2e`                            | ✅ 12 passed, 4 skipped by design (workflow specs run on desktop only); screens reviewed, including websites, renewals and notifications |
| `pnpm lint`, typecheck, `prettier --check` | ✅ clean                                                                                                                                 |

### Issues found and fixed

- The test cleanup helper used guessed User relation names; it is now typed with `satisfies Prisma.UserWhereInput`, so a missing relation fails compilation.
- A credential-lock placeholder was replaced with fixed, parameterised `FOR UPDATE` queries per table.
- Filename sanitising no longer relies on a control-character regex (explicit character-code filter).

### Known limitations

- Uptime and SSL live checks are a later, optional phase (spec §3).
- Linking websites to AMC contracts arrives with contracts in Phase 5.
- Attachment UI is on website pages; other entities get the panel as their pages are touched.

---

## Phase 3: Income, expenses and core finance UI

**Status:** ☑ complete. Verified against MySQL 8.0.43 on 2026-12-12.

### Delivered

- **Clients and vendors:** create, edit, archive/restore, search; outstanding balance and unapplied advance from the sub-ledger; detail pages with documents and payments.
- **Invoices:** draft → issue (`INV/26-27/00001`, gap-free per FY, ≤ 16 characters) posting Dr AR · Cr revenue per business line · Cr GST output; cancel (exact reversal) while unpaid. Lines with quantity, price, discount, tax (none, IGST, CGST+SGST).
- **Vendor bills:** draft → record (`BILL/26-27/00001`) posting Dr expense or asset · Dr GST input · Cr AP; duplicate vendor bill numbers per vendor rejected; cash, control and income accounts rejected.
- **One shared calculation** (`packages/shared/src/documents.ts`) used by the API (authoritative) and the editor preview.
- **Payments:** receipts and vendor payments with partial allocation; unallocated amounts held as customer/vendor advances; later advance application; void reverses every related posting and restores documents. Documents are locked in a stable order, so concurrent receipts cannot over-allocate.
- **Banking:** bank and cash accounts (each a cash-type ledger account; opening balance via Opening Balance Equity; last 4 digits only), internal transfers, statement lines with 1:1 matching to ledger lines and a reconciliation view.
- **Reports:** receivables and payables ageing (by party and document, reconciled to the control accounts), accrual profit and loss with revenue by business line, cash receipts and payments (transfers and opening balances shown separately, reconciled to ledger), CSV exports.
- **Dashboard:** period presets (today, week, month, quarter, FY, custom; Asia/Kolkata), cash and accrual KPIs, revenue vs expenses and cash-flow trend (each with a table view; palette validated for colour-vision deficiency), revenue by business line, expenses by category, ageing, recent postings. All figures come from the report services; the UI never computes totals.
- **Integrity:** migration with CHECK constraints (amount paid ≤ total, payment party matches direction, one allocation target) and triggers (issued documents' lines frozen; payments, allocations and transfers cannot be deleted). Manual journals can no longer post to AR, AP or advance accounts.

### Acceptance criteria

| Criterion                                          | Evidence                                                                                                           |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Invoice and payment are distinct                   | Integration: receipts move bank and AR only; revenue unchanged by receipts                                         |
| Partial payments calculate correctly               | Integration: 4,000 + 6,000 on 10,000 → PARTIALLY_PAID then PAID; over-allocation rejected; E2E part-paid flow      |
| Vendor bills and payments are distinct             | Integration: bill posts expense/AP; payments clear AP without adding expense                                       |
| Internal transfers do not inflate revenue/expenses | Integration: P&L totals and cash received/paid unchanged by a transfer                                             |
| Cash and accrual reports reconcile to the ledger   | Integration: cash report closing = TB cash accounts; P&L = TB income/expense nets; AR/AP ageing = control accounts |
| Dashboard uses real data only                      | Integration: dashboard KPIs equal the report services; E2E renders it                                              |

### Commands executed and results

| Command                                            | Result                                                                                        |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `prisma migrate deploy`                            | ✅ 2 new migrations; 17 triggers and 26 CHECK constraints in dev; no drift                    |
| `pnpm --filter @businessos/api db:seed`            | ✅ 26 permissions; Cash and Bank linked as bank accounts                                      |
| `pnpm test:integration`                            | ✅ 52 passed (17 new finance tests, including concurrency and reconciliation)                 |
| `pnpm -r test`                                     | ✅ shared 21, api 111, web 14                                                                 |
| `pnpm test:e2e`                                    | ✅ desktop and mobile, including client → invoice → partial receipt → receivables → dashboard |
| `pnpm lint`, typecheck, `prettier --check`, builds | ✅ clean                                                                                      |

### Issues found and fixed

- A web unit test timed out at Vitest's 5 s default on the loaded machine; the timeout is now 15 s. It was committed before the run finished; the fix followed in the next commit.
- Record-payment defaults were set in effects (cascading renders); they are now derived during render.
- Ageing bars showed a stub for zero amounts; zero values now draw no bar.

### Known limitations

- Party and document pickers load up to 100 active records; a searchable picker is needed beyond that.
- Ageing uses the current allocation state; documents or payments voided after the as-of date are excluded (noted on the report).
- Bank statement lines are entered manually; CSV import is Phase 8.
- GST is supported mechanically but its treatment awaits D6; the editor shows a warning when tax is used.

---

## Phase 2: Accounting foundation

**Status:** ☑ complete. Verified against MySQL 8.0.43 on 2026-12-12.

### Delivered

- **Schema** (2 migrations): accounts (tree, roles, cash flags, cash-flow category), account roles, business verticals, monthly accounting periods, gap-free number sequences, journal entries and lines. All ledger foreign keys use RESTRICT on delete and update.
- **Database-enforced integrity:** CHECK constraints (lines non-negative, exactly one side positive; posted entries numbered) and 6 triggers. Entries can only be created as DRAFT; posting requires a period and a balanced, non-zero entry with ≥ 2 lines; posted and reversed entries and their lines cannot be changed or deleted, except the single POSTED → REVERSED link.
- **Posting engine** (`apps/api/src/modules/ledger/posting.service.ts`), the only ledger write path: decimal validation → active/postable accounts → period lock (shared lock; close takes an exclusive lock) → JV number from a row-locked counter → post → audit, in one READ COMMITTED transaction with deadlock retry. Idempotent by `(source_type, source_id, posting_event)`.
- **Workflows:** manual drafts (create, edit, delete), post, exact-mirror reversal (date ≥ original, open period, once only), period close/reopen with an audited reason.
- **Reports:** trial balance (opening, period Dr/Cr, closing Dr/Cr, balanced flag) and general ledger (opening, running balance in normal direction, complete totals even when truncated), both from posted lines only.
- **Seed:** 55-account starter chart (proposed accounts flagged for accountant approval, D5), 30 role mappings, 6 verticals, 6 new permissions.
- **UI:** Finance section with Chart of Accounts (tree, roles, create/edit with server rules), Journal Entries (filters, pagination), journal editor (live totals and balance indicator, save/post/delete with confirmation), posted view with reversal, General Ledger, Trial Balance (grouped by type, balanced badge), Accounting Periods (close/reopen with reason), CSV export.
- **Deviation X6:** invoice, bill, payment and allocation tables move to Phase 3 (see master plan §6).

### Acceptance criteria

| Criterion                                  | Evidence                                                                                                                            |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Unbalanced entries cannot post             | Unit tests; API 422 with difference; trigger rejects a direct-SQL post of an unbalanced draft                                       |
| Duplicate source postings are prevented    | Integration test: second post of same source → 409 `DUPLICATE_POSTING`, one entry                                                   |
| Posted entries cannot be edited or deleted | API 409; direct SQL UPDATE/DELETE/INSERT on posted entries and lines rejected by triggers                                           |
| Reversal works and preserves history       | Mirror lines verified; original marked REVERSED and linked; accounts net to zero; double reversal and reversal-of-reversal rejected |
| Trial balance debits = credits             | Integration test over whole ledger and FY; E2E shows "Balanced"                                                                     |
| All posting operations are atomic          | Fault-injection test: failure after posting rolls back entry and number; next posting reuses the number                             |
| Period controls                            | Closed period → 422 `PERIOD_CLOSED`; reopen → posts; both audited                                                                   |
| Gap-free numbering under concurrency       | 8 parallel postings → 8 unique consecutive numbers                                                                                  |

### Commands executed and results

| Command                                 | Result                                                                                              |
| --------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `prisma migrate deploy` (dev)           | ✅ 3 migrations applied; 6 triggers and 9 CHECK constraints present                                 |
| `pnpm --filter @businessos/api db:seed` | ✅ 55 accounts, 30 roles, 6 verticals, 11 permissions                                               |
| `pnpm test:integration`                 | ✅ 35 passed; repeat run also 35 passed (ledger data accumulates by design)                         |
| `pnpm test:e2e`                         | ✅ 10 passed (desktop + mobile), including draft → post → trial balance → general ledger → reversal |
| `pnpm check`                            | ✅ format, lint, typecheck, unit tests (see below)                                                  |

### Issues found and fixed

- MySQL rejects a CHECK constraint on a column with a cascading FK action (Prisma's default `ON UPDATE CASCADE`). Ledger relations now use `ON UPDATE RESTRICT`; the half-applied migration was rolled back on dev (its tables were verified empty first) and the integrity rules moved to a dedicated migration.
- The general ledger computed totals from displayed lines only; totals now come from SQL over the full range.
- The E2E suite timed out on a slow machine: the bundle is now built once before Playwright and served with `vite preview`.

### Known limitations

- Account selection uses a native grouped select; a searchable combobox can replace it when the chart grows.
- No year-end closing entry yet (Phase 8); the trial balance is cumulative.
- `log_bin_trust_function_creators = 1` is required to create triggers as the app's migration user; production guidance comes in Phase 9.

---

## Phase 1: Foundation and application shell

**Status:** ☑ complete. All acceptance criteria verified against MySQL 8.0.43 on 2026-12-12.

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
