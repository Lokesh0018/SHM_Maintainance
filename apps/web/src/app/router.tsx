import { PERMISSIONS, type Permission } from '@businessos/shared';
import type { ComponentType } from 'react';
import { createBrowserRouter, Navigate, type RouteObject } from 'react-router';
import { RouteError } from '@/components/route-error';
import { RequireAuth, RequirePermission } from './guards';
import { AppShell, type RouteHandle } from './shell/app-shell';

const crumb = (label: string): RouteHandle => ({ crumb: label });

/** A lazily loaded page guarded by a permission. */
function page(
  path: string,
  label: string,
  permission: Permission,
  load: () => Promise<ComponentType>,
): RouteObject {
  return {
    path,
    handle: crumb(label),
    lazy: async () => {
      const Page = await load();
      return {
        Component: () => (
          <RequirePermission permission={permission}>
            <Page />
          </RequirePermission>
        ),
      };
    },
  };
}

const P = PERMISSIONS;
const financeRoutes: RouteObject[] = [
  page('accounts', 'Chart of Accounts', P.LEDGER_READ, () =>
    import('@/features/finance/accounts-page').then((m) => m.AccountsPage),
  ),
  page('journals', 'Journal Entries', P.LEDGER_READ, () =>
    import('@/features/finance/journals-page').then((m) => m.JournalsPage),
  ),
  page('journals/new', 'New journal', P.LEDGER_READ, () =>
    import('@/features/finance/journal-page').then((m) => m.JournalPage),
  ),
  page('journals/:id', 'Journal entry', P.LEDGER_READ, () =>
    import('@/features/finance/journal-page').then((m) => m.JournalPage),
  ),
  page('general-ledger', 'General Ledger', P.LEDGER_READ, () =>
    import('@/features/finance/general-ledger-page').then((m) => m.GeneralLedgerPage),
  ),
  page('trial-balance', 'Trial Balance', P.LEDGER_READ, () =>
    import('@/features/finance/trial-balance-page').then((m) => m.TrialBalancePage),
  ),
  page('periods', 'Periods', P.LEDGER_READ, () =>
    import('@/features/finance/periods-page').then((m) => m.PeriodsPage),
  ),
  ...(['invoices', 'bills'] as const).flatMap((kind) => {
    const isInvoice = kind === 'invoices';
    const perm = isInvoice ? P.SALES_READ : P.PURCHASES_READ;
    const cfg = () =>
      import('@/features/documents/config').then((m) =>
        isInvoice ? m.INVOICE_CONFIG : m.BILL_CONFIG,
      );
    return [
      page(kind, isInvoice ? 'Invoices' : 'Bills', perm, async () => {
        const [{ DocumentsPage }, config] = await Promise.all([
          import('@/features/documents/documents-page'),
          cfg(),
        ]);
        return () => <DocumentsPage config={config} />;
      }),
      ...[`${kind}/new`, `${kind}/:id`].map((path) =>
        page(
          path,
          path.endsWith('new')
            ? isInvoice
              ? 'New invoice'
              : 'New bill'
            : isInvoice
              ? 'Invoice'
              : 'Bill',
          perm,
          async () => {
            const [{ DocumentPage }, config] = await Promise.all([
              import('@/features/documents/document-page'),
              cfg(),
            ]);
            return () => <DocumentPage key={path} config={config} />;
          },
        ),
      ),
    ];
  }),
  page('payments', 'Payments', P.PAYMENTS_READ, () =>
    import('@/features/payments/payments-page').then((m) => m.PaymentsPage),
  ),
  page('payments/new', 'Record payment', P.PAYMENTS_WRITE, () =>
    import('@/features/payments/record-payment-page').then((m) => m.RecordPaymentPage),
  ),
  page('payments/:id', 'Payment', P.PAYMENTS_READ, () =>
    import('@/features/payments/payment-page').then((m) => m.PaymentPage),
  ),
  page('bank-accounts', 'Bank & Cash', P.BANKING_READ, () =>
    import('@/features/banking/bank-accounts-page').then((m) => m.BankAccountsPage),
  ),
  page('bank-accounts/:id', 'Reconciliation', P.BANKING_READ, () =>
    import('@/features/banking/bank-account-page').then((m) => m.BankAccountPage),
  ),
  page('transfers', 'Transfers', P.BANKING_READ, () =>
    import('@/features/banking/transfers-page').then((m) => m.TransfersPage),
  ),
  page('receivables', 'Receivables', P.REPORTS_READ, async () => {
    const { AgeingPage } = await import('@/features/reports/ageing-page');
    return () => <AgeingPage kind="RECEIVABLES" />;
  }),
  page('payables', 'Payables', P.REPORTS_READ, async () => {
    const { AgeingPage } = await import('@/features/reports/ageing-page');
    return () => <AgeingPage kind="PAYABLES" />;
  }),
  page('profit-loss', 'Profit & Loss', P.REPORTS_READ, () =>
    import('@/features/reports/profit-loss-page').then((m) => m.ProfitLossPage),
  ),
  page('cash', 'Cash Receipts & Payments', P.REPORTS_READ, () =>
    import('@/features/reports/cash-report-page').then((m) => m.CashReportPage),
  ),
  page('purchase-orders', 'Purchase Orders', P.PURCHASES_READ, () =>
    import('@/features/purchases/purchase-order-pages').then((m) => m.PurchaseOrdersPage),
  ),
  page('purchase-orders/new', 'New purchase order', P.PURCHASES_WRITE, () =>
    import('@/features/purchases/purchase-order-pages').then((m) => m.NewPurchaseOrderPage),
  ),
  page('purchase-orders/:id', 'Purchase order', P.PURCHASES_READ, () =>
    import('@/features/purchases/purchase-order-pages').then((m) => m.PurchaseOrderPage),
  ),
  ...(
    [
      ['balance-sheet', 'Balance Sheet', 'BalanceSheetPage'],
      ['cash-flow', 'Cash Flow', 'CashFlowPage'],
      ['recurring-revenue', 'Recurring Revenue', 'RecurringRevenuePage'],
      ['renewal-forecast', 'Renewal Forecast', 'RenewalForecastPage'],
    ] as const
  ).map(([path, label, name]) =>
    page(path, label, P.REPORTS_READ, () =>
      import('@/features/reports/statements-pages').then((m) => m[name]),
    ),
  ),
  page('salary-summary', 'Salary Summary', P.HR_READ, () =>
    import('@/features/reports/statements-pages').then((m) => m.SalarySummaryPage),
  ),
  page('razorpay', 'Razorpay', P.GATEWAY_READ, () =>
    import('@/features/razorpay/razorpay-page').then((m) => m.RazorpayPage),
  ),
];

const sales = () => import('@/features/sales/sales-pages');
const people = () => import('@/features/people/people-pages');
const resourceRoutes: RouteObject[] = [
  {
    path: 'sales',
    handle: crumb('Sales'),
    children: [
      { index: true, element: <Navigate to="pipeline" replace /> },
      page('pipeline', 'Pipeline', P.CRM_READ, () => sales().then((m) => m.PipelinePage)),
      page('leads/:id', 'Lead', P.CRM_READ, () => sales().then((m) => m.LeadPage)),
      page('quotations', 'Quotations', P.CRM_READ, () => sales().then((m) => m.QuotationsPage)),
      page('quotations/new', 'New quotation', P.CRM_WRITE, () =>
        sales().then((m) => m.NewQuotationPage),
      ),
      page('quotations/:id', 'Quotation', P.CRM_READ, () => sales().then((m) => m.QuotationPage)),
      page('orders', 'Sales Orders', P.CRM_READ, () => sales().then((m) => m.SalesOrdersPage)),
      page('orders/:id', 'Sales order', P.CRM_READ, () => sales().then((m) => m.SalesOrderPage)),
    ],
  },
  {
    path: 'people',
    handle: crumb('People'),
    children: [
      { index: true, element: <Navigate to="employees" replace /> },
      page('employees', 'Employees', P.HR_READ, () => people().then((m) => m.EmployeesPage)),
      page('employees/:id', 'Employee', P.HR_READ, () => people().then((m) => m.EmployeePage)),
      page('payroll', 'Payroll', P.HR_READ, () => people().then((m) => m.PayrollPage)),
    ],
  },
  page('system/jobs', 'Background Jobs', P.SYSTEM_STATUS_READ, () =>
    import('@/features/system/jobs-page').then((m) => m.JobsPage),
  ),
  page('software', 'Software', P.SOFTWARE_READ, () =>
    import('@/features/software/software-page').then((m) => m.SoftwarePage),
  ),
];

const opsRoutes: RouteObject[] = [
  page('projects', 'Projects', P.PROJECTS_READ, () =>
    import('@/features/projects/projects-page').then((m) => m.ProjectsPage),
  ),
  page('projects/:id', 'Project', P.PROJECTS_READ, () =>
    import('@/features/projects/project-page').then((m) => m.ProjectPage),
  ),
  {
    path: 'marketing',
    handle: crumb('Marketing'),
    children: [
      { index: true, element: <Navigate to="contracts" replace /> },
      page('contracts', 'Contracts', P.MARKETING_READ, () =>
        import('@/features/marketing/marketing-pages').then((m) => m.MarketingContractsPage),
      ),
      page('contracts/:id', 'Contract', P.MARKETING_READ, () =>
        import('@/features/marketing/marketing-pages').then((m) => m.MarketingContractPage),
      ),
    ],
  },
  {
    path: 'training',
    handle: crumb('Training'),
    children: [
      { index: true, element: <Navigate to="batches" replace /> },
      page('batches', 'Batches', P.TRAINING_READ, () =>
        import('@/features/training/training-pages').then((m) => m.BatchesPage),
      ),
      page('batches/:id', 'Batch', P.TRAINING_READ, () =>
        import('@/features/training/training-pages').then((m) => m.BatchPage),
      ),
      page('catalog', 'Institutions & Courses', P.TRAINING_READ, () =>
        import('@/features/training/training-pages').then((m) => m.TrainingCatalogPage),
      ),
    ],
  },
];

const amcRoutes: RouteObject[] = [
  page('contracts', 'Contracts', P.AMC_READ, () =>
    import('@/features/amc/contracts-page').then((m) => m.ContractsPage),
  ),
  page('contracts/:id', 'Contract', P.AMC_READ, () =>
    import('@/features/amc/contract-page').then((m) => m.ContractPage),
  ),
  page('plans', 'Maintenance Plans', P.AMC_READ, () =>
    import('@/features/amc/plans-page').then((m) => m.PlansPage),
  ),
];

const infrastructureRoutes: RouteObject[] = [
  page('websites', 'Websites', P.INFRA_READ, () =>
    import('@/features/infrastructure/websites-page').then((m) => m.WebsitesPage),
  ),
  page('websites/:id', 'Website', P.INFRA_READ, () =>
    import('@/features/infrastructure/website-page').then((m) => m.WebsitePage),
  ),
  page('renewals', 'Renewals & Expiry', P.INFRA_READ, () =>
    import('@/features/infrastructure/renewals-page').then((m) => m.RenewalsPage),
  ),
  page('maintenance', 'Maintenance Logs', P.INFRA_READ, () =>
    import('@/features/infrastructure/maintenance-page').then((m) => m.MaintenancePage),
  ),
];

const partyRoutes: RouteObject[] = (['clients', 'vendors'] as const).flatMap((kind) => {
  const isClient = kind === 'clients';
  const perm = isClient ? P.CLIENTS_READ : P.VENDORS_READ;
  const cfg = () =>
    import('@/features/parties/config').then((m) => (isClient ? m.CLIENT_CONFIG : m.VENDOR_CONFIG));
  return [
    page(kind, isClient ? 'Clients' : 'Vendors', perm, async () => {
      const [{ PartiesPage }, config] = await Promise.all([
        import('@/features/parties/parties-page'),
        cfg(),
      ]);
      return () => <PartiesPage config={config} />;
    }),
    page(`${kind}/:id`, isClient ? 'Client' : 'Vendor', perm, async () => {
      const [{ PartyDetailPage }, config] = await Promise.all([
        import('@/features/parties/party-detail-page'),
        cfg(),
      ]);
      return () => <PartyDetailPage config={config} />;
    }),
  ];
});

export const router = createBrowserRouter([
  {
    path: '/login',
    lazy: async () => ({ Component: (await import('@/features/auth/login-page')).LoginPage }),
    errorElement: <RouteError />,
  },
  {
    path: '/change-password',
    lazy: async () => {
      const { ForcedPasswordChangePage } =
        await import('@/features/auth/forced-password-change-page');
      return {
        Component: () => (
          <RequireAuth allowPasswordChange>
            <ForcedPasswordChangePage />
          </RequireAuth>
        ),
      };
    },
    errorElement: <RouteError />,
  },
  {
    path: '/',
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    errorElement: <RouteError />,
    handle: crumb('Dashboard'),
    children: [
      {
        errorElement: <RouteError />,
        children: [
          {
            index: true,
            lazy: async () => ({
              Component: (await import('@/features/dashboard/dashboard-page')).DashboardPage,
            }),
          },
          {
            path: 'finance',
            handle: crumb('Finance'),
            children: [{ index: true, element: <Navigate to="/" replace /> }, ...financeRoutes],
          },
          ...partyRoutes,
          {
            path: 'infrastructure',
            handle: crumb('Infrastructure'),
            children: [
              { index: true, element: <Navigate to="websites" replace /> },
              ...infrastructureRoutes,
            ],
          },
          ...opsRoutes,
          ...resourceRoutes,
          {
            path: 'amc',
            handle: crumb('AMC'),
            children: [{ index: true, element: <Navigate to="contracts" replace /> }, ...amcRoutes],
          },
          page('notifications', 'Notifications', P.NOTIFICATIONS_READ, () =>
            import('@/features/notifications/notifications-page').then((m) => m.NotificationsPage),
          ),
          {
            path: 'audit-logs',
            handle: crumb('Audit Logs'),
            lazy: async () => {
              const { AuditLogPage } = await import('@/features/audit/audit-log-page');
              return {
                Component: () => (
                  <RequirePermission permission={PERMISSIONS.AUDIT_READ}>
                    <AuditLogPage />
                  </RequirePermission>
                ),
              };
            },
          },
          {
            path: 'settings',
            handle: crumb('Settings'),
            lazy: async () => ({
              Component: (await import('@/features/settings/settings-layout')).SettingsLayout,
            }),
            children: [
              { index: true, element: <Navigate to="company" replace /> },
              {
                path: 'company',
                handle: crumb('Company'),
                lazy: async () => ({
                  Component: (await import('@/features/settings/company-settings-page'))
                    .CompanySettingsPage,
                }),
              },
              {
                path: 'security',
                handle: crumb('Security'),
                lazy: async () => ({
                  Component: (await import('@/features/settings/security-settings-page'))
                    .SecuritySettingsPage,
                }),
              },
              {
                path: 'email',
                handle: crumb('Email'),
                lazy: async () => ({
                  Component: (await import('@/features/settings/email-settings-page'))
                    .EmailSettingsPage,
                }),
              },
              {
                path: 'reminders',
                handle: crumb('Reminders & jobs'),
                lazy: async () => ({
                  Component: (await import('@/features/settings/reminders-settings-page'))
                    .RemindersSettingsPage,
                }),
              },
            ],
          },
          {
            path: '*',
            handle: crumb('Not found'),
            lazy: async () => ({
              Component: (await import('@/features/not-found-page')).NotFoundPage,
            }),
          },
        ],
      },
    ],
  },
]);
