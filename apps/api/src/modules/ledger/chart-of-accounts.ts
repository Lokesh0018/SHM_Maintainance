import type {
  AccountRole,
  AccountType,
  BusinessVerticalKey,
  CashFlowCategory,
} from '@businessos/shared';

/**
 * Starter chart of accounts (docs/ACCOUNTING_RULES.md §2). Seeded once; afterwards accounts are
 * managed in the app (the seed never overwrites renamed or renumbered accounts).
 * Accounts marked `proposed` await accountant approval (decision D5).
 */
export interface SeedAccount {
  code: string;
  name: string;
  type: AccountType;
  parent?: string;
  group?: boolean;
  cash?: boolean;
  cashFlow?: CashFlowCategory;
  roles?: AccountRole[];
  proposed?: boolean;
}

const PROPOSED = 'Proposed: pending accountant approval (decision D5).';
export const proposedNote = PROPOSED;

export const CHART_OF_ACCOUNTS: SeedAccount[] = [
  // Groups
  { code: '1', name: 'Assets', type: 'ASSET', group: true },
  { code: '2', name: 'Liabilities', type: 'LIABILITY', group: true },
  { code: '3', name: 'Equity', type: 'EQUITY', group: true, cashFlow: 'FINANCING' },
  { code: '4', name: 'Income', type: 'INCOME', group: true },
  { code: '5', name: 'Expenses', type: 'EXPENSE', group: true },

  // Assets
  { code: '1000', name: 'Cash', type: 'ASSET', parent: '1', cash: true, cashFlow: 'CASH' },
  { code: '1010', name: 'Bank', type: 'ASSET', parent: '1', cash: true, cashFlow: 'CASH' },
  {
    code: '1020',
    name: 'Razorpay Clearing',
    type: 'ASSET',
    parent: '1',
    roles: ['RAZORPAY_CLEARING'],
  },
  {
    code: '1100',
    name: 'Accounts Receivable',
    type: 'ASSET',
    parent: '1',
    roles: ['ACCOUNTS_RECEIVABLE'],
  },
  {
    code: '1110',
    name: 'TDS Receivable',
    type: 'ASSET',
    parent: '1',
    roles: ['TDS_RECEIVABLE'],
    proposed: true,
  },
  {
    code: '1200',
    name: 'Prepaid Expenses',
    type: 'ASSET',
    parent: '1',
    roles: ['PREPAID_EXPENSES'],
  },
  {
    code: '1210',
    name: 'Vendor Advances',
    type: 'ASSET',
    parent: '1',
    roles: ['VENDOR_ADVANCES'],
    proposed: true,
  },
  {
    code: '1220',
    name: 'Employee Advances',
    type: 'ASSET',
    parent: '1',
    roles: ['EMPLOYEE_ADVANCES'],
    proposed: true,
  },
  {
    code: '1300',
    name: 'GST Input Credit',
    type: 'ASSET',
    parent: '1',
    group: true,
    proposed: true,
  },
  {
    code: '1301',
    name: 'GST Input Credit – CGST',
    type: 'ASSET',
    parent: '1300',
    roles: ['GST_INPUT_CGST'],
    proposed: true,
  },
  {
    code: '1302',
    name: 'GST Input Credit – SGST',
    type: 'ASSET',
    parent: '1300',
    roles: ['GST_INPUT_SGST'],
    proposed: true,
  },
  {
    code: '1303',
    name: 'GST Input Credit – IGST',
    type: 'ASSET',
    parent: '1300',
    roles: ['GST_INPUT_IGST'],
    proposed: true,
  },
  {
    code: '1500',
    name: 'Fixed Assets',
    type: 'ASSET',
    parent: '1',
    cashFlow: 'INVESTING',
    roles: ['FIXED_ASSETS'],
  },
  {
    code: '1510',
    name: 'Accumulated Depreciation',
    type: 'ASSET',
    parent: '1',
    cashFlow: 'INVESTING',
    roles: ['ACCUMULATED_DEPRECIATION'],
    proposed: true,
  },

  // Liabilities
  {
    code: '2000',
    name: 'Accounts Payable',
    type: 'LIABILITY',
    parent: '2',
    roles: ['ACCOUNTS_PAYABLE'],
  },
  { code: '2100', name: 'GST Payable', type: 'LIABILITY', parent: '2', group: true },
  {
    code: '2101',
    name: 'GST Output – CGST',
    type: 'LIABILITY',
    parent: '2100',
    roles: ['GST_OUTPUT_CGST'],
    proposed: true,
  },
  {
    code: '2102',
    name: 'GST Output – SGST',
    type: 'LIABILITY',
    parent: '2100',
    roles: ['GST_OUTPUT_SGST'],
    proposed: true,
  },
  {
    code: '2103',
    name: 'GST Output – IGST',
    type: 'LIABILITY',
    parent: '2100',
    roles: ['GST_OUTPUT_IGST'],
    proposed: true,
  },
  {
    code: '2150',
    name: 'TDS Payable',
    type: 'LIABILITY',
    parent: '2',
    roles: ['TDS_PAYABLE'],
    proposed: true,
  },
  {
    code: '2200',
    name: 'Client Funds Held',
    type: 'LIABILITY',
    parent: '2',
    roles: ['CLIENT_FUNDS_HELD'],
  },
  {
    code: '2300',
    name: 'Customer Advances',
    type: 'LIABILITY',
    parent: '2',
    roles: ['CUSTOMER_ADVANCES'],
    proposed: true,
  },
  {
    code: '2400',
    name: 'Salary Payable',
    type: 'LIABILITY',
    parent: '2',
    roles: ['SALARY_PAYABLE'],
    proposed: true,
  },
  {
    code: '2500',
    name: 'Deferred Revenue',
    type: 'LIABILITY',
    parent: '2',
    roles: ['DEFERRED_REVENUE'],
    proposed: true,
  },

  // Equity
  {
    code: '3000',
    name: "Owner's Capital",
    type: 'EQUITY',
    parent: '3',
    cashFlow: 'FINANCING',
    roles: ['OWNER_CAPITAL'],
  },
  {
    code: '3100',
    name: 'Retained Earnings',
    type: 'EQUITY',
    parent: '3',
    cashFlow: 'FINANCING',
    roles: ['RETAINED_EARNINGS'],
    proposed: true,
  },
  {
    code: '3200',
    name: "Owner's Drawings",
    type: 'EQUITY',
    parent: '3',
    cashFlow: 'FINANCING',
    roles: ['OWNER_DRAWINGS'],
    proposed: true,
  },
  {
    code: '3900',
    name: 'Opening Balance Equity',
    type: 'EQUITY',
    parent: '3',
    cashFlow: 'FINANCING',
    roles: ['OPENING_BALANCE_EQUITY'],
    proposed: true,
  },

  // Income
  { code: '4000', name: 'Website Revenue', type: 'INCOME', parent: '4' },
  { code: '4010', name: 'AMC Revenue', type: 'INCOME', parent: '4' },
  { code: '4020', name: 'Industrial Project Revenue', type: 'INCOME', parent: '4' },
  { code: '4030', name: 'Digital Marketing Revenue', type: 'INCOME', parent: '4' },
  { code: '4040', name: 'Training Revenue', type: 'INCOME', parent: '4' },
  { code: '4050', name: 'Other Sales Revenue', type: 'INCOME', parent: '4' },
  {
    code: '4900',
    name: 'Other Income',
    type: 'INCOME',
    parent: '4',
    roles: ['OTHER_INCOME'],
    proposed: true,
  },

  // Expenses
  {
    code: '5000',
    name: 'Salary Expenses',
    type: 'EXPENSE',
    parent: '5',
    roles: ['SALARY_EXPENSE'],
  },
  { code: '5010', name: 'Software Expenses', type: 'EXPENSE', parent: '5' },
  { code: '5020', name: 'Hosting Expenses', type: 'EXPENSE', parent: '5' },
  { code: '5030', name: 'Office Expenses', type: 'EXPENSE', parent: '5' },
  { code: '5040', name: 'Project Expenses', type: 'EXPENSE', parent: '5' },
  { code: '5050', name: 'Marketing Expenses', type: 'EXPENSE', parent: '5' },
  { code: '5060', name: 'Purchase/Operating Expenses', type: 'EXPENSE', parent: '5' },
  {
    code: '5070',
    name: 'Payment Gateway Fees',
    type: 'EXPENSE',
    parent: '5',
    roles: ['GATEWAY_FEES'],
    proposed: true,
  },
  {
    code: '5080',
    name: 'Bank Charges',
    type: 'EXPENSE',
    parent: '5',
    roles: ['BANK_CHARGES'],
    proposed: true,
  },
  {
    code: '5090',
    name: 'Depreciation Expense',
    type: 'EXPENSE',
    parent: '5',
    roles: ['DEPRECIATION_EXPENSE'],
    proposed: true,
  },
  { code: '5100', name: 'Travel Expenses', type: 'EXPENSE', parent: '5', proposed: true },
  { code: '5110', name: 'Electricity & Internet', type: 'EXPENSE', parent: '5', proposed: true },
  { code: '5120', name: 'Professional Fees', type: 'EXPENSE', parent: '5', proposed: true },
  {
    code: '5130',
    name: 'Rates, Taxes & Statutory Payments',
    type: 'EXPENSE',
    parent: '5',
    proposed: true,
  },
  {
    code: '5990',
    name: 'Rounding Differences',
    type: 'EXPENSE',
    parent: '5',
    roles: ['ROUNDING'],
    proposed: true,
  },
];

export const VERTICALS: { key: BusinessVerticalKey; name: string; revenueCode: string }[] = [
  { key: 'WEBSITE', name: 'Website services', revenueCode: '4000' },
  { key: 'AMC', name: 'AMC & maintenance', revenueCode: '4010' },
  { key: 'INDUSTRIAL', name: 'Industrial projects & AI CCTV', revenueCode: '4020' },
  { key: 'MARKETING', name: 'Digital marketing', revenueCode: '4030' },
  { key: 'TRAINING', name: 'Training institutions', revenueCode: '4040' },
  { key: 'OTHER', name: 'Other sales', revenueCode: '4050' },
];
