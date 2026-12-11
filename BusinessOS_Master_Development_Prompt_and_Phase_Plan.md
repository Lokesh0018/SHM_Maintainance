# BusinessOS --- Master Development Blueprint & Claude Code Prompt

**Product:** BusinessOS\
**Company:** SHM Technologies\
**Purpose:** Internal company operations, maintenance, revenue, expense
and financial-control platform\
**Primary stack:** React + TypeScript + Vite, Node.js + TypeScript +
Express, MySQL 8, Prisma\
**Deployment target:** Responsive web application on a VPS or equivalent
cloud infrastructure\
**Currency / timezone:** INR (₹) / Asia-Kolkata\
**Accounting:** Cash-flow reporting and accrual-based double-entry
accounting\
**Payment gateway:** Razorpay\
**Initial user model:** One Super Admin, with architecture that can
support additional users and permissions later

------------------------------------------------------------------------

# PART A --- MASTER PROMPT FOR CLAUDE

Copy the entire section below into Claude Code after opening the project
workspace.

------------------------------------------------------------------------

## ROLE AND EXPECTATION

Act as a principal software architect, senior full-stack engineer,
product designer, database architect, security engineer and QA lead. You
are responsible for designing and implementing **BusinessOS**, a
production-oriented internal business management and financial-control
application for SHM Technologies.

Do not build a superficial dashboard or a collection of disconnected
CRUD pages. Build a coherent, maintainable application in which
operational modules feed a centralized financial accounting system.

You must work directly in the repository, inspect the existing files
before changing anything, create and maintain the planning document,
implement the application phase by phase, run the available checks, fix
errors and keep documentation synchronized with the code.

### Non-negotiable working rules

1.  **Plan before implementation.** First inspect the repository,
    identify its state, and create/update
    `docs/BUSINESSOS_MASTER_PLAN.md` using this blueprint. Do not
    overwrite useful existing work without inspection.
2.  **Work phase by phase.** Do not start the next phase until the
    current phase meets its exit criteria.
3.  **Do not fake functionality.** No decorative buttons, mock save
    operations, fake charts presented as real data, hardcoded financial
    totals, simulated payment success or placeholder API responses in
    production paths.
4.  **Do not skip foundational accounting.** Implement and test the
    chart of accounts, journal engine, posting rules, payment allocation
    and audit trail before connecting every revenue module.
5.  **Use real database persistence.** Every create, update,
    delete/archive, filter and report must work against MySQL through
    the backend.
6.  **Use database migrations.** Never rely on manual production
    database edits or Prisma `db push` as the production migration
    strategy.
7.  **Use TypeScript strictly.** Avoid `any`; use typed request/response
    contracts, validation schemas and explicit domain types.
8.  **Use transactions for financial operations.** Financial posting,
    payment allocation, invoice settlement and related balance updates
    must be atomic.
9.  **Preserve auditability.** Never silently edit or delete posted
    accounting entries. Use reversal and adjustment entries.
10. **Secure every server endpoint.** Hiding a UI control is not
    authorization. Every protected endpoint must authenticate and
    authorize server-side.
11. **No secrets in source control or frontend bundles.** Use
    environment variables or a secrets manager. Provide `.env.example`
    with placeholders only.
12. **Test every phase.** Run formatting, linting, type checks, unit
    tests, integration tests and relevant end-to-end tests. Fix failures
    before proceeding.
13. **Document decisions.** Record architecture decisions, assumptions,
    schema changes, API contracts, setup steps and known limitations.
14. **Do not claim completion without evidence.** Report the actual
    commands run and their results.
15. If a requirement is ambiguous, state the assumption in the plan and
    choose the safest reversible implementation. Ask only when a
    decision blocks implementation or could materially change
    accounting, security or data integrity.

## PRODUCT GOAL

BusinessOS is the central operating and financial-control system for SHM
Technologies. It must answer reliably:

-   How much money has actually been received?
-   How much money has actually been paid?
-   What revenue and expenses belong to a selected accounting period?
-   What is the cash position?
-   What is the accrual-based profit or loss?
-   Which customers owe money?
-   Which vendors must be paid?
-   Which domains, hosting services, SSL certificates and contracts are
    approaching expiry?
-   Which AMC subscriptions are active, due, failed or cancelled?
-   Which industrial projects are profitable or loss-making?
-   How much revenue comes from website services, AMC, industrial
    AI/CCTV, digital marketing, training and other sales?
-   What recurring revenue is contracted, invoiced and collected?

## COMPANY AND PRODUCT CONFIGURATION

-   Company: SHM Technologies.
-   Single Super Admin initially.
-   INR as base currency.
-   Asia/Kolkata for display and business scheduling.
-   Financial year: 1 April to 31 March.
-   Responsive web application; desktop-first information density,
    mobile-usable workflows.
-   Cash reporting and accrual accounting must be distinct.
-   Razorpay for payment links/subscriptions and payment collection.
-   MySQL 8 as the primary relational database.
-   React + TypeScript frontend.
-   Node.js + TypeScript + Express backend.
-   Prisma ORM with checked-in migrations.
-   Modular monolith; do not introduce microservices without a
    documented need.

------------------------------------------------------------------------

# PART B --- REQUIRED TECHNOLOGY AND ENGINEERING STANDARDS

## Frontend

Use:

-   React with TypeScript and Vite.
-   Tailwind CSS.
-   shadcn/ui or an equivalent accessible component system.
-   Lucide React icons.
-   React Router.
-   TanStack Query for server state and caching.
-   React Hook Form.
-   Zod for form and API input validation.
-   Recharts for data visualization.
-   A consistent date and currency formatting utility.
-   Error boundaries and loading/empty/error states.

Do not put all logic in page components. Use feature-based folders,
reusable components, typed API clients and domain-specific hooks.

## Backend

Use:

-   Supported Node.js LTS release.
-   TypeScript strict mode.
-   Express.
-   Prisma ORM.
-   MySQL 8.
-   Zod request validation.
-   Pino structured logging.
-   OpenAPI/Swagger API documentation.
-   Secure cookie-based authentication.
-   Argon2id password hashing where supported.
-   Rate limiting and security headers.
-   Centralized error handling.
-   Integration and unit tests.

Use a modular architecture with controller, service,
repository/data-access, schema and test layers. Controllers should be
thin. Business rules belong in services/domain logic.

## Infrastructure

-   Nginx or equivalent reverse proxy.
-   HTTPS only in production.
-   Node process managed by systemd or PM2.
-   MySQL bound to a private network/interface.
-   Private object storage for documents.
-   Automated database and file backups.
-   Separate development, staging and production configurations.
-   Health and readiness endpoints.
-   Centralized application logs and basic uptime monitoring.

## Code quality

-   Strict TypeScript.
-   ESLint and Prettier.
-   No unexplained `any`.
-   No duplicated accounting logic.
-   No SQL assembled from untrusted strings.
-   No business-critical logic implemented only in the browser.
-   Use decimal-safe money handling. Never use JavaScript floating-point
    arithmetic for authoritative financial calculations. Use database
    `DECIMAL` and a decimal arithmetic library or integer minor units
    with a documented currency strategy.
-   Use pagination for large lists.
-   Add database indexes based on actual query patterns.
-   Use UTC timestamps consistently; present business dates in
    Asia/Kolkata.
-   Use date-only database fields for invoice dates, due dates and
    expiry dates where appropriate.

------------------------------------------------------------------------

# PART C --- HIGH-END UI/UX DESIGN SYSTEM

The application must look like a polished, modern finance/ERP product.
Avoid generic admin templates, excessive cards, excessive gradients,
huge empty spaces, noisy glassmorphism and decorative elements that
reduce information density.

## Visual direction

-   Premium, restrained enterprise aesthetic.
-   Default light theme.
-   White and soft neutral-grey surfaces.
-   Deep navy/charcoal text.
-   One restrained accent family such as blue or teal.
-   Semantic colors only for status: green success, amber warning, red
    danger, blue information.
-   Subtle borders and shadows.
-   Consistent 8px spacing rhythm.
-   Clear typography hierarchy.
-   High-quality tables and filters.
-   Responsive sidebar and top navigation.
-   Optional dark mode only after the light theme is complete.

## Application shell

Build:

-   Collapsible left navigation sidebar.
-   Company identity and BusinessOS label.
-   Main content header with page title and breadcrumb.
-   Global search where useful.
-   Date-range selector on financial dashboards.
-   Notification center.
-   User/profile menu.
-   Main content area with consistent max-width and spacing.
-   Mobile navigation drawer.
-   Persistent filter state where appropriate.

## Navigation

1.  Dashboard
2.  Finance
    -   Financial Overview
    -   Income
    -   Expenses
    -   Accounts
    -   General Ledger
    -   Journal Entries
    -   Receivables
    -   Payables
    -   Bank Reconciliation
    -   Profit & Loss
    -   Balance Sheet
    -   Cash Flow
3.  Clients
4.  Websites & Infrastructure
    -   Websites
    -   Domains
    -   Hosting
    -   SSL Certificates
    -   Servers
    -   Maintenance Logs
5.  AMC & Subscriptions
    -   Plans
    -   Contracts
    -   Subscriptions
    -   Payment History
6.  Industrial Projects
7.  Digital Marketing
8.  Training Institutions
9.  Sales & CRM
    -   Leads
    -   Quotations
    -   Sales Orders
    -   Invoices
10. Purchases & Vendors
11. Employees & Salaries
12. Software Subscriptions
13. Reports
14. Notifications
15. Audit Logs
16. Settings

Use route-level lazy loading where appropriate.

## Dashboard design

The dashboard must use live API data and support date filters:

-   Today
-   This week
-   This month
-   This quarter
-   Financial year
-   Custom range

Show separate, clearly labeled metrics:

-   Cash received
-   Cash paid
-   Net cash movement
-   Recognized revenue
-   Recognized expenses
-   Net profit/loss
-   Accounts receivable
-   Accounts payable
-   Active AMC contracts
-   Contracted MRR
-   Collected recurring payments
-   Upcoming renewals
-   Active projects

Visualizations:

-   Revenue vs expenses over time.
-   Cash flow trend.
-   Revenue by business vertical.
-   Expense by category.
-   Receivables ageing.
-   Payables ageing.
-   Project profitability.
-   Upcoming renewals and overdue actions.

Every chart must use real API data, show the selected period, support
empty states and provide accessible labels/tooltips. Do not fabricate
values.

## Standard page patterns

Every list page should support, where relevant:

-   Search.
-   Filters.
-   Sort.
-   Pagination.
-   Column visibility.
-   Row actions.
-   Bulk actions only when safe.
-   Export.
-   Loading skeleton.
-   Empty state with useful call to action.
-   Error state with retry.
-   Responsive table/card presentation.

Every form should have:

-   Clear labels and helper text.
-   Inline validation.
-   Required/optional indicators.
-   Correct input types.
-   Currency formatting.
-   Confirmation for destructive or irreversible actions.
-   Save/cancel behavior.
-   Pending and success/error feedback.

Accessibility requirements:

-   Keyboard navigation.
-   Visible focus states.
-   Proper labels and semantic controls.
-   Sufficient contrast.
-   Dialog focus management.
-   Avoid color as the only status indicator.

------------------------------------------------------------------------

# PART D --- BUSINESS MODULE SPECIFICATION

## 1. Dashboard and analytics

Provide a centralized view of company performance. All financial values
must come from accounting/reporting APIs, not independently calculated
UI totals.

Include:

-   Cash and accrual KPIs.
-   Revenue and expense charts.
-   Cash flow.
-   Profit/loss trend.
-   Revenue by vertical.
-   Expense by category.
-   Outstanding receivables and payables.
-   Renewal alerts.
-   Subscription payment failures.
-   Project status and profitability.
-   Recently recorded transactions.

## 2. Clients

Fields:

-   Client/business name.
-   Client type.
-   Primary contact.
-   Email and phone.
-   Billing address.
-   GSTIN and tax details when applicable.
-   Notes.
-   Status.
-   Created and updated timestamps.

Features:

-   Client detail page.
-   Websites and domains.
-   Projects and contracts.
-   Quotations and invoices.
-   Payments and outstanding balance.
-   Maintenance subscriptions.
-   Activity history.
-   Attachments.

## 3. Website and infrastructure management

A client may own multiple websites. A website may have multiple domains,
hosting services, servers and SSL certificates. Model these as separate
related records.

Website fields:

-   Client.
-   Website/project name.
-   Primary URL.
-   Technology/stack.
-   Environment.
-   Status.
-   Notes.

Domain fields:

-   Domain name.
-   Registrar.
-   Purchase/registration date.
-   Expiry date.
-   Auto-renew status.
-   Renewal cost.
-   DNS provider.
-   Status.

Hosting fields:

-   Provider.
-   Plan.
-   Start date.
-   Renewal/expiry date.
-   Cost.
-   Billing cycle.
-   Status.

SSL fields:

-   Domain/website relationship.
-   Issuer.
-   Valid-from and valid-to dates.
-   Certificate status.

Server fields:

-   Provider.
-   Environment.
-   Host identifier/IP where necessary.
-   Region.
-   Plan.
-   Renewal date.
-   Restricted encrypted credentials reference.

Features:

-   Expiry dashboard.
-   Reminders at configurable intervals, initially 30, 15, 7 and 3 days.
-   Renewal history.
-   Maintenance logs.
-   Document attachments.
-   Optional uptime/SSL checks as a later phase.

Never store server passwords, API tokens or private keys in plain text.
Prefer a secrets manager; if application storage is necessary, use
authenticated encryption with keys outside the database.

## 4. AMC and recurring subscriptions

Separate:

-   Maintenance plan catalogue.
-   Customer maintenance contract.
-   Razorpay subscription.
-   Billing-cycle invoice.
-   Payment record.
-   Maintenance service history.

Support monthly, quarterly and annual plans, configurable prices and
contract dates.

Track:

-   Customer and website.
-   Plan and agreed price.
-   Billing interval.
-   Start/end date.
-   Auto-renew preference.
-   Razorpay plan/subscription identifiers.
-   Current status.
-   Next billing date.
-   Failed payment count.
-   Cancellation/pause history.
-   Collected and outstanding amount.

Do not equate active subscription status with collected cash or
recognized revenue.

## 5. Industrial projects and AI CCTV systems

Project types should be configurable. Initial examples:

-   AI CCTV/video analytics.
-   CCTV installation.
-   Access control.
-   Network and server infrastructure.
-   Fire/security systems.
-   Custom software/automation.
-   Other industrial work.

Track:

-   Client.
-   Project scope and location.
-   Contract value.
-   Project dates and status.
-   Quotations and contract documents.
-   Milestones and milestone due dates.
-   Milestone invoices and payments.
-   Hardware and software costs.
-   Installation and travel costs.
-   Labour and subcontractor costs.
-   Project team allocation.
-   Estimated vs actual cost.
-   Recognized revenue.
-   Project margin.

Do not treat the full contract amount as earned revenue automatically.
Provide configurable milestone/recognition handling and allow
accountant-reviewed adjustments.

## 6. Digital marketing

Track:

-   Client.
-   Service package.
-   SEO/social media/ads/content/branding/lead-generation service.
-   Service fee.
-   Client advertising budget.
-   Campaign dates.
-   Advertising spend.
-   Agency/vendor costs.
-   Invoices and receipts.
-   Remaining client-funded advertising balance.
-   Contract renewal date.

Client advertising funds must not automatically be classified as company
revenue. Model client funds held/payable or another accountant-approved
treatment.

## 7. Training institutions

Track:

-   Institution.
-   Courses.
-   Batches.
-   Students/enrollments.
-   Course fee.
-   Installments.
-   Payments.
-   Trainer costs.
-   Materials and other batch costs.
-   Batch profitability.

Keep the first version focused on financial and batch management, not a
full LMS.

## 8. Sales and CRM

Workflow:

Lead → Contacted → Qualified → Quotation → Negotiation → Won/Lost →
Sales Order/Contract → Invoice → Payment.

Track:

-   Lead source and status.
-   Follow-up date.
-   Customer.
-   Quotation revisions.
-   Quotation items.
-   Tax and discounts.
-   Approval/acceptance.
-   Sales order.
-   Contract.
-   Invoice.
-   Payment and outstanding balance.

A lead or unsigned quotation is pipeline/forecast, not actual revenue.

## 9. Income and invoicing

Support income from all business verticals.

Invoice fields:

-   Unique invoice number.
-   Client.
-   Issue date.
-   Due date.
-   Line items.
-   Quantity and unit price.
-   Discounts.
-   Tax components.
-   Total.
-   Amount paid.
-   Outstanding amount.
-   Status.
-   Source module/reference.
-   Notes and attachments.

Support partial payments, overpayment handling policy, credit notes,
refunds and payment allocation.

Invoice numbers must be unique and generated safely under concurrent
requests.

## 10. Expenses and purchases

Expense categories include:

-   Salaries.
-   Software/AI subscriptions.
-   Hosting and domains.
-   Office rent and maintenance.
-   Electricity and internet.
-   Travel.
-   Marketing.
-   Project installation.
-   Hardware and equipment.
-   Professional services.
-   Taxes and statutory payments.
-   Other configurable categories.

Separate expense bills from payments. Separate purchase orders from
vendor bills. Purchases of equipment may need capitalization as assets
rather than immediate expense recognition.

Track vendor, bill number, bill date, due date, tax, amount paid,
outstanding, payment account and attachments.

## 11. Employees and salaries

First version:

-   Employee profile.
-   Designation.
-   Joining date.
-   Salary structure.
-   Monthly salary record.
-   Advances.
-   Incentives/deductions.
-   Payment history.
-   Project allocation.

Do not claim full payroll/statutory compliance unless the required rules
are implemented and reviewed.

## 12. Software subscriptions

Track Claude, ChatGPT, Astra and other company tools:

-   Provider/product.
-   Account owner.
-   Plan.
-   Amount.
-   Currency.
-   Billing interval.
-   Start/renewal date.
-   Payment method.
-   Cost centre/project allocation.
-   Cancellation status.
-   Invoice/receipt attachment.

Support monthly/annual cost normalization for reporting.

## 13. Reports

Initial reports:

-   Cash receipts and payments.
-   Accrual profit and loss.
-   Balance sheet.
-   Cash flow statement.
-   General ledger.
-   Trial balance.
-   Receivables ageing.
-   Payables ageing.
-   Revenue by vertical.
-   Expenses by category.
-   Project profitability.
-   Recurring revenue.
-   Subscription collections and failures.
-   Domain/hosting/SSL renewal forecast.
-   Software subscription cost.
-   Salary summary.

Support period filters and CSV/XLSX/PDF exports as appropriate. Reports
must reconcile to the posted ledger.

------------------------------------------------------------------------

# PART E --- ACCOUNTING ENGINE: CRITICAL DESIGN

Implement double-entry accounting as the financial source of truth.

## Core tables

### `accounts`

Suggested fields:

-   `id`
-   `code`
-   `name`
-   `account_type` (ASSET, LIABILITY, EQUITY, INCOME, EXPENSE)
-   `parent_id`
-   `is_system`
-   `is_active`
-   `created_at`
-   `updated_at`

### `journal_entries`

Suggested fields:

-   `id`
-   `entry_number`
-   `entry_date`
-   `description`
-   `source_type`
-   `source_id`
-   `status` (DRAFT, POSTED, REVERSED)
-   `reversal_of_id`
-   `created_by`
-   `posted_at`
-   `created_at`

### `journal_lines`

Suggested fields:

-   `id`
-   `journal_entry_id`
-   `account_id`
-   `debit`
-   `credit`
-   `description`
-   Optional dimensions: client, project, vertical, department.

### Accounting invariants

1.  Every posted journal entry has at least two lines.
2.  Sum of debit equals sum of credit exactly.
3.  Debit and credit cannot both be positive on one line.
4.  Posted entries cannot be edited/deleted.
5.  Reverse a posted entry with a linked reversal.
6.  Use database transactions for posting.
7.  Enforce period-close rules.
8.  Maintain source references for traceability.
9.  Prevent duplicate postings with unique source/event constraints.
10. Reports read posted entries only, unless explicitly labeled as
    draft/forecast.

## Starter chart of accounts

Use configurable account codes, not hardcoded logic tied to codes.

-   1000 Cash
-   1010 Bank
-   1020 Razorpay Clearing
-   1100 Accounts Receivable
-   1200 Prepaid Expenses
-   1500 Fixed Assets
-   2000 Accounts Payable
-   2100 GST Payable
-   2200 Client Funds Held
-   3000 Owner's Capital
-   4000 Website Revenue
-   4010 AMC Revenue
-   4020 Industrial Project Revenue
-   4030 Digital Marketing Revenue
-   4040 Training Revenue
-   4050 Other Sales Revenue
-   5000 Salary Expenses
-   5010 Software Expenses
-   5020 Hosting Expenses
-   5030 Office Expenses
-   5040 Project Expenses
-   5050 Marketing Expenses
-   5060 Purchase/Operating Expenses

Create seed data for the chart of accounts. Allow an accountant/admin to
add accounts safely later.

## Example postings

### Issue a ₹10,000 service invoice, no tax for illustration

-   Debit Accounts Receivable ₹10,000.
-   Credit relevant Revenue ₹10,000.

### Receive customer payment

-   Debit Bank or Razorpay Clearing.
-   Credit Accounts Receivable.

Do not credit revenue again.

### Record a ₹2,000 unpaid software bill

-   Debit Software Expense.
-   Credit Accounts Payable.

### Pay the bill

-   Debit Accounts Payable.
-   Credit Bank.

### Razorpay settlement

Record gross customer payment into Razorpay Clearing. Record gateway fee
and applicable tax as separate costs/liabilities according to the actual
settlement statement. Transfer net settlement from Razorpay Clearing to
Bank. Reconcile to the gateway settlement.

### Internal bank transfer

-   Debit destination bank account.
-   Credit source bank account.
-   No revenue or expense.

## Cash and accrual reports

Cash flow must be based on actual cash/bank movements and correctly
classified cash flows.

Accrual P&L must be based on recognized income and expenses, not invoice
totals blindly or bank movements.

Provide configurable revenue recognition and expense treatment. Deferred
revenue, prepaid expenses, fixed assets, depreciation, GST, TDS and
other statutory treatments require accountant-reviewed rules before
production use.

Do not market the application as statutory accounting/tax software until
those rules are implemented and validated.

------------------------------------------------------------------------

# PART F --- RAZORPAY INTEGRATION

Use Razorpay's official SDK and current official documentation. Do not
invent event names, parameters or API behavior. Verify implementation
against the current documentation before coding.

Official references:

-   https://razorpay.com/docs/payments/subscriptions/
-   https://razorpay.com/docs/webhooks/
-   https://razorpay.com/docs/webhooks/validate-test/

## Required integration behavior

1.  Create/reuse Razorpay customer where supported.
2.  Create or reuse a Razorpay plan.
3.  Create subscription on the backend.
4.  Return only the necessary checkout/authorization details to
    frontend.
5.  Customer authorizes recurring payment.
6.  Receive webhook at a dedicated backend endpoint.
7.  Verify signature using the exact raw request body and webhook
    secret.
8.  Store event with provider event ID and payload.
9.  Deduplicate events.
10. Process event asynchronously/reliably.
11. Update local subscription/payment status.
12. Create payment and invoice allocation records as applicable.
13. Post accounting entries exactly once.
14. Reconcile payment and settlement information.
15. Show failed/pending/authorized/active/paused/cancelled states
    correctly.

## Webhook safety

-   Use raw-body middleware for the Razorpay webhook route before JSON
    parsing alters the payload.
-   Verify webhook signature.
-   Store unique provider event ID.
-   Never trust frontend payment status.
-   Do not post duplicate events.
-   Handle events arriving out of order.
-   Implement retries for transient processing failures.
-   Preserve raw verified event payload with restricted access.
-   Add reconciliation for missed webhooks and settlement mismatches.
-   Do not expose Razorpay secret keys in the frontend.
-   Separate test and live credentials.

Do not assume every subscription event represents a captured customer
payment. Only create cash receipts from verified successful payment
evidence.

------------------------------------------------------------------------

# PART G --- DATABASE DESIGN REQUIREMENTS

Use normalized MySQL relational tables with foreign keys, indexes and
appropriate uniqueness constraints.

Expected table groups:

### Identity/configuration

-   users
-   user_sessions
-   login_attempts
-   company_settings
-   system_settings

### Customers/vendors

-   clients
-   client_contacts
-   vendors

### Website operations

-   websites
-   domains
-   hosting_services
-   ssl_certificates
-   servers
-   maintenance_logs

### AMC/payments

-   maintenance_plans
-   maintenance_contracts
-   subscriptions
-   subscription_billing_cycles

### Industrial projects

-   projects
-   project_milestones
-   project_team
-   project_cost_allocations

### Marketing/training

-   marketing_contracts
-   marketing_campaigns
-   training_institutions
-   courses
-   training_batches
-   students
-   enrollments

### Sales

-   leads
-   quotations
-   quotation_items
-   sales_orders
-   invoices
-   invoice_items
-   credit_notes

### Finance

-   accounts
-   journal_entries
-   journal_lines
-   payments
-   payment_allocations
-   expenses
-   expense_categories
-   bank_accounts
-   bank_transactions
-   vendor_bills
-   fund_transfers
-   accounting_periods

### Resources

-   purchase_orders
-   purchase_order_items
-   employees
-   salary_records
-   salary_payments
-   software_subscriptions
-   software_subscription_payments

### Integrations/system

-   razorpay_customers
-   razorpay_plans
-   razorpay_subscriptions
-   razorpay_payments
-   razorpay_events
-   notifications
-   audit_logs
-   attachments
-   background_job_runs

These are logical entities. Refine them to avoid duplicated data and
redundant tables. For example, a payment should have a clear
source/provider reference, and a single payment-allocation model should
support both customer receipts and vendor payments without confusing the
two accounting directions.

## Database rules

-   Use `DECIMAL(15,2)` or an explicitly documented minor-unit strategy
    for money.
-   Use foreign keys.
-   Add unique indexes to invoice numbers, provider IDs, event IDs and
    other idempotency keys.
-   Add indexes for dates, status, foreign keys and common filters.
-   Use soft delete/archive only for operational records where
    appropriate.
-   Never soft-delete posted ledger entries.
-   Use migrations checked into version control.
-   Include deterministic seed scripts.
-   Add migration and rollback/recovery instructions.
-   Avoid storing unnecessary personal data.
-   Store only the minimum payment/customer data needed; let Razorpay
    handle sensitive payment credentials.

------------------------------------------------------------------------

# PART H --- API DESIGN

Base path: `/api/v1`

Use a consistent response envelope and standard HTTP status codes.
Document all endpoints in OpenAPI.

## Auth

-   POST `/auth/login`
-   POST `/auth/logout`
-   GET `/auth/me`
-   POST `/auth/change-password`
-   POST `/auth/2fa/setup`
-   POST `/auth/2fa/verify`

## Dashboard

-   GET `/dashboard/overview`
-   GET `/dashboard/revenue-breakdown`
-   GET `/dashboard/expense-breakdown`
-   GET `/dashboard/cash-flow`
-   GET `/dashboard/profit-loss`
-   GET `/dashboard/upcoming-renewals`
-   GET `/dashboard/outstanding`

## Clients

-   GET/POST `/clients`
-   GET/PATCH `/clients/:id`
-   POST `/clients/:id/archive`

## Websites

-   GET/POST `/websites`
-   GET/PATCH `/websites/:id`
-   POST `/websites/:id/domains`
-   POST `/websites/:id/hosting`
-   POST `/websites/:id/ssl`
-   GET `/websites/expiring`
-   GET `/websites/:id/maintenance-logs`

## AMC/subscriptions

-   GET/POST `/maintenance/plans`
-   GET/POST `/maintenance/contracts`
-   GET `/subscriptions`
-   POST `/subscriptions`
-   POST `/subscriptions/:id/cancel`
-   GET `/subscriptions/:id/payments`

## Finance

-   GET `/finance/accounts`
-   GET `/finance/ledger`
-   GET `/finance/journal-entries`
-   POST `/finance/journal-entries`
-   GET `/finance/trial-balance`
-   GET `/finance/profit-loss`
-   GET `/finance/balance-sheet`
-   GET `/finance/cash-flow`
-   GET `/finance/receivables`
-   GET `/finance/payables`
-   GET `/finance/reconciliation`

## Other modules

Create consistent CRUD and action endpoints for projects, milestones,
marketing contracts, training, leads, quotations, sales orders,
invoices, expenses, purchases, employees, salary and reports.

## Webhooks

-   POST `/webhooks/razorpay`

Webhook endpoint must be exempt from cookie-based user authentication
but protected by provider signature verification, strict payload
handling, rate/size controls and idempotency. It must not be generally
accessible as an administrative endpoint.

------------------------------------------------------------------------

# PART I --- PHASE-WISE DEVELOPMENT PLAN AND GATES

Implement in this exact sequence unless repository constraints require a
documented adjustment.

## PHASE 0 --- Repository audit and implementation plan

Tasks:

1.  Inspect repository, current files, dependencies and Git status.
2.  Identify existing code worth preserving.
3.  Confirm Node, package manager and MySQL availability.
4.  Create monorepo or clearly separated frontend/backend directories.
5.  Create `docs/BUSINESSOS_MASTER_PLAN.md`.
6.  Create `docs/ARCHITECTURE.md`.
7.  Create `docs/ACCOUNTING_RULES.md`.
8.  Create `docs/SECURITY.md`.
9.  Create `docs/IMPLEMENTATION_STATUS.md`.
10. Record assumptions and risks.

Exit criteria:

-   Architecture and folder structure documented.
-   Phase plan and acceptance criteria documented.
-   No existing user work overwritten.
-   Local setup instructions drafted.

## PHASE 1 --- Foundation and application shell

Tasks:

1.  Set up frontend and backend workspaces.
2.  Configure strict TypeScript, ESLint and Prettier.
3.  Configure Prisma and MySQL.
4.  Create initial migrations.
5.  Implement environment validation.
6.  Implement structured logging.
7.  Implement health/readiness endpoints.
8.  Implement secure single-admin login/session/logout.
9.  Add password hashing, session rotation, rate limiting and CSRF
    protection appropriate to cookie auth.
10. Build the responsive dashboard shell and design system.
11. Build navigation and route guards.
12. Add global error/loading/empty states.

Acceptance:

-   Application starts locally from documented commands.
-   Admin can log in and log out.
-   Unauthenticated API calls are rejected.
-   Session cookies are secure in production.
-   Layout works on desktop and mobile.
-   No placeholder controls presented as working features.

## PHASE 2 --- Accounting foundation

Tasks:

1.  Create chart of accounts and seed initial accounts.
2.  Create journal entries and journal lines.
3.  Implement draft/post/reverse workflow.
4.  Implement balanced-entry validation.
5.  Implement accounting period controls.
6.  Implement posting rules and source references.
7.  Implement invoice and payment foundations.
8.  Implement payment allocations.
9.  Implement trial balance and general ledger.
10. Add audit logging.
11. Write accounting unit and integration tests.

Acceptance:

-   Unbalanced entries cannot post.
-   Duplicate source postings are prevented.
-   Posted entries cannot be edited/deleted.
-   Reversal works and preserves history.
-   Trial balance debits equal credits.
-   All posting operations are atomic.

## PHASE 3 --- Income, expenses and core finance UI

Tasks:

1.  Client and vendor CRUD.
2.  Income/invoice creation.
3.  Expense/vendor-bill creation.
4.  Partial payment allocation.
5.  Cash/bank account management.
6.  Internal fund transfers.
7.  Receivables/payables.
8.  Cash movement reports.
9.  Accrual P&L.
10. Financial dashboard wired to real APIs.
11. CSV export.
12. Reconciliation foundation.

Acceptance:

-   Invoice and payment are distinct.
-   Partial payments calculate correctly.
-   Vendor bills and payments are distinct.
-   Internal transfers do not inflate revenue/expenses.
-   Cash and accrual reports reconcile to the ledger.
-   Dashboard uses real data only.

## PHASE 4 --- Website and infrastructure management

Tasks:

1.  Website CRUD.
2.  Multiple domains per website.
3.  Hosting records.
4.  SSL records.
5.  Server metadata.
6.  Maintenance history.
7.  Expiry dashboard.
8.  Configurable reminder schedules.
9.  Notification generation.
10. Document attachments.

Acceptance:

-   Website can have multiple infrastructure records.
-   Expiry reminders are generated once per configured reminder window.
-   Renewal history is retained.
-   Sensitive credentials are not stored in plain text.
-   Website operations can be linked to clients and contracts.

## PHASE 5 --- AMC and Razorpay recurring payments

Tasks:

1.  Maintenance plan catalogue.
2.  Customer contracts.
3.  Subscription local state model.
4.  Razorpay customer/plan/subscription integration.
5.  Checkout/authorization flow.
6.  Raw-body webhook endpoint.
7.  Signature verification.
8.  Webhook event persistence and deduplication.
9.  Reliable event processing.
10. Payment/invoice mapping.
11. Accounting postings.
12. Subscription failure notifications.
13. Settlement reconciliation.
14. Test-mode end-to-end tests.

Acceptance:

-   Test-mode subscription can be created.
-   Webhook signatures are verified.
-   Duplicate events do not duplicate receipts or journal entries.
-   Failed events do not create successful receipts.
-   Active subscription does not imply collected payment.
-   Reconciliation differences are visible.

Do not switch to live Razorpay credentials until the test-mode
acceptance suite passes and the owner approves production setup.

## PHASE 6 --- Industrial projects, marketing and training

Tasks:

1.  Industrial project CRUD.
2.  Milestone setup and tracking.
3.  Project cost allocation.
4.  Milestone invoices and receipts.
5.  Project profitability report.
6.  Marketing contracts and campaign budgets.
7.  Client advertising-fund liability tracking.
8.  Training institutions, courses, batches and enrollments.
9.  Installment tracking.
10. Batch cost and profitability.

Acceptance:

-   Project contract value, invoiced, collected and recognized revenue
    are separate.
-   Project costs link to source expenses.
-   Marketing service fee is separate from client ad budget.
-   Training installment balances are correct.
-   No duplicated expense or income postings.

## PHASE 7 --- Sales, purchases, employees and subscriptions

Tasks:

1.  Leads and follow-ups.
2.  Quotations and revisions.
3.  Sales orders/contracts.
4.  Vendor purchase orders.
5.  Vendor bills and payment tracking.
6.  Employee records.
7.  Salary calculations and payments.
8.  Software subscription register.
9.  Renewal reminders.
10. Related financial posting rules.

Acceptance:

-   Pipeline values are not reported as realized revenue.
-   Purchase orders are not automatically treated as paid expenses.
-   Vendor bills and payments reconcile.
-   Salary accrual and payment are distinct.
-   Software recurring costs are visible.

## PHASE 8 --- Reports, exports and operational automation

Tasks:

1.  Profit and loss.
2.  Balance sheet.
3.  Cash flow.
4.  Trial balance.
5.  General ledger.
6.  Receivable/payable ageing.
7.  Revenue by vertical.
8.  Expense by category.
9.  Project profitability.
10. Recurring revenue metrics.
11. Renewal forecast.
12. XLSX/CSV/PDF exports as appropriate.
13. Email notifications.
14. Background job monitoring.
15. Bank statement import/reconciliation improvements.

Acceptance:

-   Reports reconcile to posted ledger.
-   Date filters and financial-year boundaries are correct.
-   Exports match displayed filtered data.
-   Background jobs are observable and safe to rerun.
-   No duplicate notifications or postings from retries.

## PHASE 9 --- Production hardening and release

Tasks:

1.  Security review.
2.  Dependency and vulnerability audit.
3.  Authentication/session tests.
4.  API authorization tests.
5.  Input validation and file-upload tests.
6.  Financial invariants test suite.
7.  Razorpay test-mode verification.
8.  Database indexes and query performance review.
9.  Backup automation.
10. Restore drill.
11. Production deployment.
12. Monitoring and alerting.
13. Runbook and recovery documentation.
14. Final acceptance report.

Acceptance:

-   No known critical/high security issue left unaddressed.
-   Backup restore has been tested.
-   Migrations work from a clean database.
-   Production secrets are not committed.
-   Health checks and logs work.
-   Financial reports reconcile.
-   Owner signs off before live payment processing.

------------------------------------------------------------------------

# PART J --- TESTING STRATEGY

## Unit tests

Test:

-   Money calculations.
-   Tax calculations where configured.
-   Invoice totals.
-   Partial payment allocation.
-   Subscription billing dates.
-   Expiry reminder windows.
-   Journal balancing.
-   Revenue recognition rules.
-   Expense recognition rules.
-   Project margin calculations.
-   Cash flow classification.

## Integration tests

Test:

-   API + MySQL persistence.
-   Authentication/session behavior.
-   Journal posting transactions.
-   Invoice-to-payment lifecycle.
-   Vendor bill-to-payment lifecycle.
-   Razorpay webhook verification.
-   Webhook idempotency.
-   Duplicate invoice number protection.
-   Background jobs.
-   File access authorization.

## End-to-end tests

At minimum:

1.  Admin login.
2.  Create client.
3.  Create website.
4.  Add domain and expiry.
5.  Create maintenance plan.
6.  Create maintenance contract.
7.  Create test Razorpay subscription.
8.  Process a successful test payment webhook.
9.  Confirm one payment and one accounting posting.
10. Create an invoice and partial payment.
11. Create a vendor bill and pay it.
12. Create industrial project and milestone.
13. View dashboard.
14. Verify P&L and cash flow.
15. Export a report.

## Financial invariants

Run automated checks that:

-   Every posted journal entry balances.
-   Trial balance balances.
-   No payment is allocated beyond available amount.
-   No source transaction posts twice.
-   Reversal entries exactly reverse the original amounts/accounts.
-   Bank transfers do not change profit.
-   Payment settlement does not duplicate income.
-   Receivables equal invoice balances after allocations/credit
    adjustments.
-   Payables equal vendor bill balances after payments/adjustments.

------------------------------------------------------------------------

# PART K --- REQUIRED DOCUMENTATION

Maintain these files:

-   `README.md` --- setup and project overview.
-   `docs/BUSINESSOS_MASTER_PLAN.md` --- this complete plan and phase
    status.
-   `docs/ARCHITECTURE.md` --- system architecture and decisions.
-   `docs/DATABASE.md` --- schema and relationships.
-   `docs/API.md` --- API overview/OpenAPI instructions.
-   `docs/ACCOUNTING_RULES.md` --- posting rules and accounting
    assumptions.
-   `docs/RAZORPAY.md` --- credentials, webhooks, test-mode and
    reconciliation.
-   `docs/SECURITY.md` --- threat model and controls.
-   `docs/DEPLOYMENT.md` --- staging/production deployment.
-   `docs/BACKUP_RESTORE.md` --- backup and recovery.
-   `docs/IMPLEMENTATION_STATUS.md` --- completed/in-progress/blocked
    phases.
-   `docs/CHANGELOG.md` --- notable changes.

Never put real secrets, passwords, private keys, customer payment
details or production credentials in documentation.

------------------------------------------------------------------------

# PART L --- EXECUTION PROTOCOL FOR CLAUDE

Follow this protocol throughout the task.

## At the beginning

1.  Inspect the repository and Git status.
2.  Summarize the existing project state.
3.  Identify missing prerequisites.
4.  Create the master plan document.
5.  Create a phase checklist with explicit exit criteria.
6.  Propose the initial directory structure.
7.  Do not start building all modules in one unreviewed pass.

## During each phase

1.  State the phase objective.
2.  List the files/components/database changes to be made.
3.  Implement the smallest coherent vertical slice.
4.  Run migrations against a development database.
5.  Run formatting, lint, type-check and tests.
6.  Fix all failures introduced by the phase.
7.  Update documentation and implementation status.
8.  Summarize completed functionality and known limitations.
9.  Stop at the phase gate and request review/approval before the next
    phase if the environment or workflow allows it.

If operating autonomously with explicit permission to complete the full
project, continue phase by phase without skipping gates, but preserve
the same verification and documentation requirements.

## When blocked

-   Do not fabricate credentials or integration results.
-   Do not replace real behavior with a fake success response.
-   Build a clearly labeled test-mode or local-development path where
    appropriate.
-   Document exactly what requires the owner, such as Razorpay
    credentials, DNS, hosting access, GST details or accountant-approved
    accounting rules.
-   Continue with independent work that does not depend on the missing
    input.

## Final delivery report

At the end of each phase, report:

-   Phase and status.
-   Features implemented.
-   Database migrations added.
-   APIs added.
-   UI screens completed.
-   Commands executed.
-   Test results.
-   Security considerations.
-   Remaining issues.
-   Exact next phase.

At final release, include setup commands, environment variable list,
deployment steps, backup/restore steps, test report and outstanding
production prerequisites.

## FIRST TASK

Start with **PHASE 0 only**:

-   Inspect the repository.
-   Do not delete or overwrite existing work.
-   Create `docs/BUSINESSOS_MASTER_PLAN.md` from this specification.
-   Create the supporting architecture, accounting, security and status
    documents.
-   Present the proposed folder structure and phase checklist.
-   Identify any decisions that must be confirmed before implementation.

Do not claim that the application is built. Do not jump to Phase 1 until
Phase 0 has been completed and reviewed.

------------------------------------------------------------------------

# PART M --- IMPLEMENTATION DECISIONS AND RISKS TO CONFIRM

Before live deployment, the owner/accountant must confirm:

1.  SHM's exact legal entity name, registered address and GSTIN, if
    applicable.
2.  Whether the books should be maintained for one legal entity only.
3.  Opening balances for cash, bank, receivables, payables, assets,
    liabilities and equity.
4.  Approved chart of accounts and accounting policies.
5.  GST treatment for each service category and invoice type.
6.  Revenue recognition policy for annual AMC, subscriptions, milestones
    and training.
7.  Treatment of client advertising funds.
8.  Fixed asset capitalization and depreciation policy.
9.  Razorpay account, approved products, plan intervals and webhook
    secrets.
10. Email provider and sender domain.
11. Hosting/VPS and database backup destination.
12. Whether bank statement import is required in the first release.

Do not invent these values. Use clearly labeled configuration
placeholders until confirmed.

------------------------------------------------------------------------

# PART N --- DEFINITION OF DONE

BusinessOS is ready for an initial production release only when:

-   The application is deployed over HTTPS.
-   Admin authentication and session controls work.
-   Every operational module persists to MySQL.
-   Financial postings are double-entry and balanced.
-   Cash and accrual reports are distinct and reconcile.
-   Invoice/payment and bill/payment lifecycles work.
-   Razorpay test-mode flow and webhook idempotency pass.
-   Domain/hosting/SSL reminders work.
-   Project and business-vertical reporting works.
-   Audit logs capture financial changes.
-   Database and document backups are automated.
-   A restore test has succeeded.
-   No known critical security issue remains.
-   Setup, deployment and recovery documentation is complete.
-   Live Razorpay processing is enabled only after owner approval.

**End of master specification.**
