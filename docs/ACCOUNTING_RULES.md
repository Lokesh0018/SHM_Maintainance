# BusinessOS — Accounting Rules

Status: **Draft for accountant review (Phase 0).** Nothing in this document is a statutory or tax determination. BusinessOS must not be described as GST/statutory accounting software until the items marked **[ACCOUNTANT]** are reviewed and implemented.

---

## Implementation status

Phase 2 implements §1–§3, §5 (I1–I9) and §6 (period close/reopen). Posting rules in §4 are implemented with the modules that emit them (Phase 3 onwards). Implementation details:

- Entry numbers (`JV/26-27/000123`) are assigned **when posted**, from a row-locked counter, so posted numbers are gap-free; drafts have no number.
- System postings use `(source_type, source_id, posting_event)` as the idempotency key; manual journals use `(MANUAL_JOURNAL, <entry id>, MANUAL)`, reversals `(JOURNAL_REVERSAL, <original id>, REVERSAL)`, so an entry can be reversed only once.
- A reversal must be dated on or after the original, in an open period. Reversal entries cannot themselves be reversed (post a new entry instead).
- Reports include POSTED and REVERSED entries: a reversed original and its reversal net to zero.
- The trial balance is cumulative from the first posting until the year-end close (Phase 8).
- Accounts with postings, and system accounts, cannot change type or become groups; role-mapped accounts cannot be deactivated.

### Phase 3 implementation notes

- Control accounts (roles `ACCOUNTS_RECEIVABLE`, `ACCOUNTS_PAYABLE`, `CUSTOMER_ADVANCES`, `VENDOR_ADVANCES`) accept postings only from documents; manual journals to them are rejected. This keeps I11/I12 true by construction, and the ageing reports verify it on every run.
- Receipts: Dr bank · Cr AR (allocated) · Cr Customer Advances (unallocated). Later application: Dr Customer Advances · Cr AR. Vendor payments mirror this with AP and Vendor Advances.
- Cancelling an invoice or bill posts the exact reversal of its issue/record entry; it is allowed only when nothing is allocated to it. Voiding a payment reverses its posting and any advance applications and releases its allocations.
- Allocations cannot be dated before the document or the payment, and cannot exceed the document's outstanding amount or the payment's available amount.
- Bank account opening balances post Dr bank · Cr Opening Balance Equity.
- Cash report categories come from the originating document (reversals inherit the original's category); transfers and opening balances are excluded from "received" and "paid".

## 1. Principles

1. **Double entry is the source of truth.** All financial figures (P&L, balance sheet, cash flow, AR, AP, dashboard KPIs) are derived from **POSTED** journal lines. Draft entries and operational data (pipeline, contract values) are never presented as actuals.
2. **Accrual books, cash reports.** The ledger is accrual-based. Cash reports are views over movements on cash-type accounts only.
3. **Immutability.** A posted entry is never edited or deleted. Corrections are made with a **reversal** (exact mirror) and, if needed, a new correcting entry.
4. **One posting path.** Only `ledger.postingService` writes journal entries. Modules submit a `PostingRequest` built by their own `*.posting.ts` rule; the engine validates, numbers, persists and audits it.
5. **Idempotency.** Every system posting carries `(source_type, source_id, posting_event)`, unique in the DB. Retrying the same business event cannot create a second entry.
6. **Roles, not codes.** Posting rules reference **account roles** (e.g. `ACCOUNTS_RECEIVABLE`), resolved through `account_roles` to configurable accounts. Account codes can be renumbered without code changes.
7. **Atomicity.** The business document change, its journal entry, allocations, number sequence increment and audit log are committed in one DB transaction or not at all.

---

## 2. Chart of accounts

### 2.1 Starter accounts (from the Spec)

| Code | Name                        | Type      | Role(s)                       | Cash-flow class                |
| ---- | --------------------------- | --------- | ----------------------------- | ------------------------------ |
| 1000 | Cash                        | ASSET     | —                             | CASH                           |
| 1010 | Bank                        | ASSET     | —                             | CASH                           |
| 1020 | Razorpay Clearing           | ASSET     | `RAZORPAY_CLEARING`           | OPERATING (funds in transit) ¹ |
| 1100 | Accounts Receivable         | ASSET     | `ACCOUNTS_RECEIVABLE`         | OPERATING                      |
| 1200 | Prepaid Expenses            | ASSET     | `PREPAID_EXPENSES`            | OPERATING                      |
| 1500 | Fixed Assets                | ASSET     | `FIXED_ASSETS`                | INVESTING                      |
| 2000 | Accounts Payable            | LIABILITY | `ACCOUNTS_PAYABLE`            | OPERATING                      |
| 2100 | GST Payable                 | LIABILITY | parent of output tax accounts | OPERATING                      |
| 2200 | Client Funds Held           | LIABILITY | `CLIENT_FUNDS_HELD`           | OPERATING                      |
| 3000 | Owner's Capital             | EQUITY    | `OWNER_CAPITAL`               | FINANCING                      |
| 4000 | Website Revenue             | INCOME    | vertical WEBSITE              | OPERATING                      |
| 4010 | AMC Revenue                 | INCOME    | vertical AMC                  | OPERATING                      |
| 4020 | Industrial Project Revenue  | INCOME    | vertical INDUSTRIAL           | OPERATING                      |
| 4030 | Digital Marketing Revenue   | INCOME    | vertical MARKETING            | OPERATING                      |
| 4040 | Training Revenue            | INCOME    | vertical TRAINING             | OPERATING                      |
| 4050 | Other Sales Revenue         | INCOME    | vertical OTHER                | OPERATING                      |
| 5000 | Salary Expenses             | EXPENSE   | `SALARY_EXPENSE`              | OPERATING                      |
| 5010 | Software Expenses           | EXPENSE   | category default              | OPERATING                      |
| 5020 | Hosting Expenses            | EXPENSE   | category default              | OPERATING                      |
| 5030 | Office Expenses             | EXPENSE   | category default              | OPERATING                      |
| 5040 | Project Expenses            | EXPENSE   | category default              | OPERATING                      |
| 5050 | Marketing Expenses          | EXPENSE   | category default              | OPERATING                      |
| 5060 | Purchase/Operating Expenses | EXPENSE   | category default              | OPERATING                      |

¹ Razorpay Clearing holds customer money captured by the gateway but not yet settled to the bank. **Decision for accountant [ACCOUNTANT]:** treat it as a cash equivalent (receipts recognized at capture) or as a receivable (cash recognized at settlement). Default: **cash recognized when settled to Bank**; the cash report shows Razorpay Clearing separately as "in transit", so cash is never double-counted.

### 2.2 Proposed additional accounts (needed by the posting rules below) [ACCOUNTANT]

| Code      | Name                                  | Type           | Role                       | Why                                         |
| --------- | ------------------------------------- | -------------- | -------------------------- | ------------------------------------------- |
| 1110      | TDS Receivable                        | ASSET          | `TDS_RECEIVABLE`           | Customers deducting TDS on payments         |
| 1210      | Vendor Advances                       | ASSET          | `VENDOR_ADVANCES`          | Payments to vendors before a bill           |
| 1220      | Employee Advances                     | ASSET          | `EMPLOYEE_ADVANCES`        | Salary advances (Spec §11)                  |
| 1301–1303 | GST Input Credit – CGST / SGST / IGST | ASSET          | `GST_INPUT_*`              | Input tax on bills, if eligible             |
| 1510      | Accumulated Depreciation              | ASSET (contra) | `ACCUMULATED_DEPRECIATION` | When depreciation is enabled                |
| 2101–2103 | GST Output – CGST / SGST / IGST       | LIABILITY      | `GST_OUTPUT_*`             | Children of 2100                            |
| 2150      | TDS Payable                           | LIABILITY      | `TDS_PAYABLE`              | TDS deducted on vendor/salary payments      |
| 2300      | Customer Advances                     | LIABILITY      | `CUSTOMER_ADVANCES`        | Unallocated receipts / overpayments         |
| 2400      | Salary Payable                        | LIABILITY      | `SALARY_PAYABLE`           | Accrual ≠ payment (Spec Phase 7)            |
| 2500      | Deferred Revenue                      | LIABILITY      | `DEFERRED_REVENUE`         | Annual AMC / advance billing (when enabled) |
| 3100      | Retained Earnings                     | EQUITY         | `RETAINED_EARNINGS`        | FY close                                    |
| 3200      | Owner's Drawings                      | EQUITY         | `OWNER_DRAWINGS`           | Owner withdrawals (not expenses)            |
| 3900      | Opening Balance Equity                | EQUITY         | `OPENING_BALANCE_EQUITY`   | Go-live opening balances                    |
| 4900      | Other Income                          | INCOME         | `OTHER_INCOME`             | Interest, misc.                             |
| 5070      | Payment Gateway Fees                  | EXPENSE        | `GATEWAY_FEES`             | Razorpay fees                               |
| 5080      | Bank Charges                          | EXPENSE        | `BANK_CHARGES`             |                                             |
| 5090      | Depreciation Expense                  | EXPENSE        | `DEPRECIATION_EXPENSE`     | When enabled                                |
| 5100      | Travel Expenses                       | EXPENSE        | category default           | Spec expense category                       |
| 5110      | Electricity & Internet                | EXPENSE        | category default           | Spec expense category                       |
| 5120      | Professional Fees                     | EXPENSE        | category default           | Spec expense category                       |
| 5130      | Rates, Taxes & Statutory Payments     | EXPENSE        | category default           | Spec expense category                       |
| 5990      | Rounding Differences                  | EXPENSE        | `ROUNDING`                 | Invoice round-off if enabled                |

Rules for the chart of accounts:

- `is_system = true` accounts (all with a role) cannot be deleted or have their type changed; they can be renamed/renumbered.
- Accounts with posted lines can be deactivated but never deleted.
- Posting is allowed only to **leaf** accounts; parent accounts aggregate.
- Each account has `account_type`, `normal_balance` (derived: ASSET/EXPENSE = debit; LIABILITY/EQUITY/INCOME = credit), `cash_flow_category`, `is_cash_account`.

---

## 3. Journal model

- `journal_entries`: `entry_number` (unique, per-FY sequence, e.g. `JV/26-27/000123`), `entry_date` (DATE, business date in Asia/Kolkata), `description`, `source_type`, `source_id`, `posting_event`, `status` (DRAFT | POSTED | REVERSED), `reversal_of_id`, `reversed_by_id`, `period_id`, `created_by`, `posted_by`, `posted_at`.
- `journal_lines`: `account_id`, `debit`, `credit` (`DECIMAL(15,2)`, both ≥ 0), `description`, dimensions `client_id`, `vendor_id`, `project_id`, `vertical_id`, `cost_center`, `employee_id`.
- Manual journals: created as DRAFT (editable/deletable), then posted. System postings are created directly as POSTED.

---

## 4. Posting rules

Notation: **Dr** account role (amount). All amounts are rounded to 2 dp per line before posting. Tax lines appear only when a tax rate applies (A7: none until GST is confirmed).

### 4.1 Sales

| Event (`posting_event`)                                       | Entry                                                                                                                                                |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Invoice issued (`INVOICE_ISSUED`)                             | Dr `ACCOUNTS_RECEIVABLE` (invoice total) · Cr revenue account of each line's vertical (line net of discount) · Cr `GST_OUTPUT_*` (tax per component) |
| Invoice with deferral, when enabled (`INVOICE_ISSUED`)        | Dr AR · Cr `DEFERRED_REVENUE` (deferrable portion) · Cr revenue (rest) · Cr GST output                                                               |
| Deferred revenue recognition (`REVENUE_RECOGNIZED:<yyyy-mm>`) | Dr `DEFERRED_REVENUE` · Cr vertical revenue                                                                                                          |
| Credit note issued (`CREDIT_NOTE_ISSUED`)                     | Dr revenue (per line) · Dr `GST_OUTPUT_*` · Cr AR (applied to the invoice) — or Cr `CUSTOMER_ADVANCES` if the invoice is already settled             |
| Invoice cancellation                                          | **Not supported as an edit.** An issued invoice is cancelled by a full credit note. Draft invoices can be deleted (no posting exists).               |

### 4.2 Customer receipts

| Event                                              | Entry                                                                                                       |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Receipt to bank/cash (`RECEIPT_RECORDED`)          | Dr cash account (amount received) · Cr AR (allocated part) · Cr `CUSTOMER_ADVANCES` (unallocated remainder) |
| Receipt with TDS deducted by customer [ACCOUNTANT] | Dr cash account (net) · Dr `TDS_RECEIVABLE` (TDS) · Cr AR (gross allocated)                                 |
| Later allocation of an advance (`ADVANCE_APPLIED`) | Dr `CUSTOMER_ADVANCES` · Cr AR                                                                              |
| Customer refund (`REFUND_PAID`)                    | Dr `CUSTOMER_ADVANCES` · Cr cash account                                                                    |

**Never** credit revenue on receipt. Receipts settle receivables; revenue was recognized on the invoice.

### 4.3 Purchases and expenses

| Event                                         | Entry                                                                                                                                                                                                               |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vendor bill recorded (`BILL_RECORDED`)        | Dr expense account of each line's category (or `FIXED_ASSETS` / `PREPAID_EXPENSES` when the line is flagged as capital/prepaid) · Dr `GST_INPUT_*` if input credit is eligible [ACCOUNTANT] · Cr `ACCOUNTS_PAYABLE` |
| Vendor payment (`VENDOR_PAYMENT_RECORDED`)    | Dr AP (allocated) · Dr `VENDOR_ADVANCES` (unallocated) · Cr cash account                                                                                                                                            |
| Vendor payment with TDS withheld [ACCOUNTANT] | Dr AP (gross) · Cr cash (net) · Cr `TDS_PAYABLE`                                                                                                                                                                    |
| Paid-on-the-spot expense                      | Recorded as **two** postings in one transaction: `BILL_RECORDED` then `VENDOR_PAYMENT_RECORDED`. Bill and payment stay distinct records.                                                                            |
| Purchase order created/approved               | **No posting.** POs are commitments, not expenses.                                                                                                                                                                  |

### 4.4 Banking

| Event                                  | Entry                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------ |
| Internal transfer (`FUND_TRANSFER`)    | Dr destination cash account · Cr source cash account. No income/expense. |
| Bank charges / interest from statement | Dr `BANK_CHARGES` · Cr bank, or Dr bank · Cr `OTHER_INCOME`              |
| Owner capital introduced               | Dr bank · Cr `OWNER_CAPITAL`                                             |
| Owner drawings                         | Dr `OWNER_DRAWINGS` · Cr bank                                            |

### 4.5 Razorpay

| Event                                                                              | Entry                                                                                                                                                                   |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verified captured payment against an invoice (`RZP_PAYMENT_CAPTURED:<payment_id>`) | Dr `RAZORPAY_CLEARING` (gross) · Cr AR (allocated) / Cr `CUSTOMER_ADVANCES` (unallocated)                                                                               |
| Settlement (`RZP_SETTLEMENT:<settlement_id>`)                                      | Dr bank (net settled) · Dr `GATEWAY_FEES` (fee) · Dr `GST_INPUT_IGST` or fee expense (GST on fee) [ACCOUNTANT] · Cr `RAZORPAY_CLEARING` (gross of the settled payments) |
| Refund via Razorpay                                                                | Dr `CUSTOMER_ADVANCES` (or AR via credit note first) · Cr `RAZORPAY_CLEARING`                                                                                           |
| Failed / pending / authorized-only payment                                         | **No posting.** Only verified captured payments create receipts.                                                                                                        |

After all settlements, `RAZORPAY_CLEARING` should equal the sum of captured-but-unsettled payments; any other balance is a reconciliation difference surfaced in the UI.

**Implementation notes (Phase 5):**

- Source of money: only `subscription.charged` whose payment has `status = captured`. Each Razorpay payment ID becomes exactly one receipt (unique key on `razorpay_payments.provider_payment_id`). Amounts are converted from paise exactly (`fromPaise`).
- A charged cycle first issues its AMC invoice (Dr AR · Cr 4010 AMC revenue · Cr GST output, dated the payment date), then records the receipt into the GATEWAY banking record of Razorpay Clearing (`INVOICE_ISSUED` and `RECEIPT_RECORDED`, as in §4.1 and §4.2). Any excess, or a second charge for an already-invoiced cycle, is held in `CUSTOMER_ADVANCES`.
- Settlement (`RAZORPAY_SETTLEMENT` / `SETTLEMENT_POSTED`):
  - Bank is debited with Σ credit; `GATEWAY_FEES` with Σ(fee − tax); GST on fees goes to `GATEWAY_FEES` (default, `EXPENSE`) or `GST_INPUT_IGST` (setting `INPUT_IGST`) **[ACCOUNTANT]**; Razorpay Clearing is credited with Σ amount.
  - It posts only if every line is a recorded, not-yet-settled payment with the same amount, no debit, and `amount − fee = credit`. Razorpay's recon report gives fee and tax in paise, with tax included in fee.
- Cash is recognised when the money reaches the bank (the settlement); Razorpay Clearing is not a cash account (the default in footnote ¹ of the chart of accounts).
- Revenue for AMC cycles is recognised when the cycle invoice is issued, as for every invoice (§7). Deferring annual AMC revenue over the service period is an accountant decision for Phase 8.

### 4.6 Payroll (records only; no statutory computation)

| Event                                                          | Entry                                                                                                                                                                 |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Monthly salary accrual (`SALARY_ACCRUED:<employee>:<yyyy-mm>`) | Dr `SALARY_EXPENSE` (gross incl. incentives) · Cr `SALARY_PAYABLE` (net) · Cr `EMPLOYEE_ADVANCES` (advance recovery) · Cr `TDS_PAYABLE`/other deductions [ACCOUNTANT] |
| Salary payment                                                 | Dr `SALARY_PAYABLE` · Cr cash account                                                                                                                                 |
| Salary advance paid                                            | Dr `EMPLOYEE_ADVANCES` · Cr cash account                                                                                                                              |

**Implementation notes (Phase 7):**

- Salary record: expense = gross + incentives − unpaid leave; net = expense − TDS − advance recovery. `SALARY_RECORD`/`SALARY_ACCRUED` posts Dr `SALARY_EXPENSE` (expense) · Cr `SALARY_PAYABLE` (net) · Cr `TDS_PAYABLE` (TDS) · Cr `EMPLOYEE_ADVANCES` (recovery), dated the month end (or today if earlier). There is no bank line.
- `SALARY_PAYMENT`/`SALARY_PAID`: Dr `SALARY_PAYABLE` · Cr bank, at most net − paid. `EMPLOYEE_ADVANCE`/`ADVANCE_PAID`: Dr `EMPLOYEE_ADVANCES` · Cr bank. Voids are exact reversals; an accrual with payments, or an advance already recovered, cannot be voided.
- `SALARY_PAYABLE` and `EMPLOYEE_ADVANCES` are control accounts (manual journals refused). Unpaid-leave treatment, PF/ESI/PT and other statutory deductions need accountant rules before use **[ACCOUNTANT]**.
- Leads, quotations, sales orders and purchase orders never post. A purchase order's bill posts the expense through the normal bill rule (§4.3).

### 4.7 Client advertising funds (digital marketing)

| Event                           | Entry                                                                                     |
| ------------------------------- | ----------------------------------------------------------------------------------------- |
| Client deposits ad budget       | Dr cash account · Cr `CLIENT_FUNDS_HELD` (dimension: client, contract)                    |
| Ad spend on the client's behalf | Dr `CLIENT_FUNDS_HELD` · Cr cash account / AP                                             |
| Refund of unused budget         | Dr `CLIENT_FUNDS_HELD` · Cr cash account                                                  |
| Service/management fee          | A normal invoice to `Digital Marketing Revenue`; it is never netted against client funds. |

### 4.8 Projects

- Contract value is stored on the project and **never posted**.
- Milestone invoices use the standard invoice rule with `project_id` and vertical INDUSTRIAL dimensions.
- Default recognition = on milestone invoice issue. Percentage-of-completion or other methods are applied as accountant-reviewed adjustment journals (`PROJECT_REVENUE_ADJUSTMENT`) [ACCOUNTANT].

**Implementation notes (Phase 6):**

- Milestones total ≤ contract value; each milestone is invoiced once (`invoices.source_type = PROJECT_MILESTONE`). Marketing fees use `MARKETING_CONTRACT`; training installments use `ENROLLMENT_INSTALLMENT`; all go through the standard invoice posting (§4.1) on their business line.
- `PROJECT_REVENUE_ADJUSTMENT`: DEFER = Dr INDUSTRIAL revenue (4020) · Cr `DEFERRED_REVENUE`; RELEASE = Dr `DEFERRED_REVENUE` · Cr 4020. DEFER ≤ recognised (invoiced before GST − net deferred); RELEASE ≤ deferred. Append-only (DB triggers).
- Recognised revenue (project) = Σ issued milestone invoices before GST − net deferred. Margin = recognised − allocated cost.
- **Cost allocations post nothing.** They assign part of a posted vendor bill line (before GST) to a project, batch or marketing contract; Σ allocations per line ≤ the line amount before GST (row lock). Voided bills drop out. Whether non-claimable GST should be added to allocated cost is an accountant decision **[ACCOUNTANT]**.
- Client advertising funds (§4.7) as built: `CLIENT_FUND` with events `CLIENT_FUND_DEPOSIT|SPEND|REFUND`; void = exact reversal; per-contract balance ≥ 0 always; `CLIENT_FUNDS_HELD` is a control account (manual journals refused).
- Project costs come from vendor bill lines and salary allocations tagged with `project_id`. Project profitability is the sum of tagged income minus tagged expense lines from the ledger.

### 4.9 Opening balances

- One opening journal dated the day before go-live, posted to `OPENING_BALANCE_EQUITY` for the balancing amount.
- Opening receivables/payables are entered as **opening invoices/bills** (flag `is_opening = true`) posting Dr AR / Cr `OPENING_BALANCE_EQUITY` (and the reverse for AP), so sub-ledgers and control accounts agree from day one.

---

## 5. Invariants (enforced and tested)

| #   | Invariant                                                                                                                   | Enforced by                                     |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| I1  | Posted entry has ≥ 2 lines                                                                                                  | posting engine                                  |
| I2  | Σ debit = Σ credit exactly (Decimal comparison)                                                                             | posting engine; invariant test over all entries |
| I3  | Each line: debit ≥ 0, credit ≥ 0, exactly one of them > 0                                                                   | posting engine + MySQL `CHECK` constraints      |
| I4  | POSTED/REVERSED entries and their lines cannot be updated or deleted (except setting `status`/`reversed_by_id` on reversal) | service layer + `BEFORE UPDATE/DELETE` triggers |
| I5  | Reversal = same accounts and dimensions with debit/credit swapped, linked both ways; an entry can be reversed once          | posting engine + unique `reversal_of_id`        |
| I6  | No posting into a CLOSED period                                                                                             | posting engine (period lookup with row lock)    |
| I7  | `(source_type, source_id, posting_event)` unique                                                                            | unique index                                    |
| I8  | Posting only to active leaf accounts                                                                                        | posting engine                                  |
| I9  | Trial balance: Σ debits = Σ credits for any date range                                                                      | invariant test                                  |
| I10 | Σ allocations of a payment ≤ payment amount; Σ allocations to a document ≤ document total                                   | service with row locks + test                   |
| I11 | AR control balance = Σ outstanding invoice balances − Σ unapplied credits (and AR sub-ledger by client)                     | invariant test                                  |
| I12 | AP control balance = Σ outstanding bill balances                                                                            | invariant test                                  |
| I13 | Fund transfers change no INCOME/EXPENSE account                                                                             | invariant test                                  |
| I14 | Razorpay settlement does not touch revenue accounts                                                                         | invariant test                                  |
| I15 | Every financial mutation has an audit log row in the same transaction                                                       | service pattern + test                          |

The invariant suite runs in CI against a seeded scenario database and is exposed as an admin "Ledger health check" (Phase 8).

---

## 6. Periods and closing

- Monthly `accounting_periods` (OPEN | CLOSED) generated per financial year (1 Apr – 31 Mar).
- Posting to a CLOSED period is rejected (HTTP 422 `PERIOD_CLOSED`). Reversals of entries in closed periods are dated on the first day of the earliest open period.
- Re-opening a period requires a reason and is audit-logged.
- Year-end: until the closing procedure is approved, the balance sheet shows "Current year profit/loss" computed from income/expense accounts. A formal closing entry (income/expense → `RETAINED_EARNINGS`) is implemented in Phase 8 [ACCOUNTANT].

---

## 7. Revenue and expense recognition policy (configurable)

| Item                             | Default (A6)                               | Alternative (needs approval)                         |
| -------------------------------- | ------------------------------------------ | ---------------------------------------------------- |
| Website projects                 | On invoice issue                           | Milestone-based                                      |
| AMC monthly/quarterly            | On invoice issue                           | —                                                    |
| AMC annual billed upfront        | On invoice issue                           | Deferred, recognized monthly over the service period |
| Industrial projects              | On milestone invoice                       | Percentage of completion via adjustment journals     |
| Training                         | On invoice/installment issue               | Deferred over batch duration                         |
| Software subscriptions (expense) | Expense on bill date                       | Annual plans → prepaid, amortized monthly            |
| Equipment                        | Expense below threshold, capitalized above | Depreciation schedule                                |

Policy settings are versioned with an effective date, so a policy change doesn't restate history silently.

---

## 8. Reports: definitions

| Report                     | Definition                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Accrual P&L                | Σ(credit − debit) on INCOME accounts minus Σ(debit − credit) on EXPENSE accounts, posted lines with `entry_date` in range                                          |
| Balance sheet              | Cumulative balances of ASSET, LIABILITY, EQUITY to a date, plus current-year earnings                                                                              |
| Cash receipts and payments | Lines on `is_cash_account` accounts in range, grouped by counter-account; transfers between cash accounts shown separately and excluded from net receipts/payments |
| Cash-flow statement        | Direct method: cash-account movements classified by the counter-account's `cash_flow_category` (operating/investing/financing)                                     |
| Trial balance              | Per-account debit and credit totals and closing balance for a range                                                                                                |
| General ledger             | Lines per account with running balance                                                                                                                             |
| Revenue by vertical        | Income lines grouped by `vertical_id`                                                                                                                              |
| AR/AP ageing               | Outstanding documents bucketed by days past due date (current, 1–30, 31–60, 61–90, 90+) as of a date                                                               |

All reports must reconcile: P&L net = change in equity from operations, and the cash report's closing balance = Σ cash-account balances in the trial balance.

**Implementation notes (Phase 8):**

- Balance sheet: equity shows equity accounts plus current-year earnings (income − expenses from 1 April of the as-of date's FY) and earlier years' earnings not yet closed. Assets = liabilities + equity is checked on every request.
- Cash flow (direct): for each posted entry with a cash-account line, the entry's non-cash lines (credit − debit) are summed by `cash_flow_category`; this equals the entry's cash movement exactly, so Σ sections = closing − opening cash. Transfers between cash accounts have no non-cash lines. Razorpay Clearing is OPERATING, so settlements appear when money reaches the bank. Opening Balance Equity is FINANCING by seed **[ACCOUNTANT: confirm]**.
- Recurring revenue: contracted MRR = Σ agreed price before GST ÷ months in interval (active contracts); it is a commitment and never added to revenue. Collected = receipt allocations dated in the period to that module's invoices.
- Salary summary reconciles Σ accrued expense to Dr Salary Expense on `SALARY_RECORD`/`SALARY_ACCRUED` entries for those records.
