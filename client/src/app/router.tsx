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
const redirect = (path: string, to: string): RouteObject => ({
  path,
  element: <Navigate to={to} replace />,
});

/** Detail and form pages under /finance (their lists live on the Sales and Purchases pages). */
const financeRoutes: RouteObject[] = [
  redirect('bills', '/purchases?tab=bills'),
  ...['bills/new', 'bills/:id'].map((path) =>
    page(path, path.endsWith('new') ? 'New bill' : 'Bill', P.PURCHASES_READ, async () => {
      const [{ DocumentPage }, { BILL_CONFIG }] = await Promise.all([
        import('@/features/documents/document-page'),
        import('@/features/documents/config'),
      ]);
      return () => <DocumentPage key={path} config={BILL_CONFIG} />;
    }),
  ),
  redirect('purchase-orders', '/purchases?tab=orders'),
  page('purchase-orders/new', 'New purchase order', P.PURCHASES_WRITE, () =>
    import('@/features/purchases/purchase-order-pages').then((m) => m.NewPurchaseOrderPage),
  ),
  page('purchase-orders/:id', 'Purchase order', P.PURCHASES_READ, () =>
    import('@/features/purchases/purchase-order-pages').then((m) => m.PurchaseOrderPage),
  ),
  redirect('payables', '/purchases?tab=payables'),
  redirect('receivables', '/sales?tab=receivables'),
  redirect('payments', '/sales?tab=receipts&direction=RECEIPT'),
  page('payments/new', 'Record payment', P.PAYMENTS_WRITE, () =>
    import('@/features/payments/record-payment-page').then((m) => m.RecordPaymentPage),
  ),
  page('payments/:id', 'Payment', P.PAYMENTS_READ, () =>
    import('@/features/payments/payment-page').then((m) => m.PaymentPage),
  ),
];

const partyRoutes: RouteObject[] = [
  page('clients', 'Clients', P.CLIENTS_READ, async () => {
    const [{ PartiesPage }, { CLIENT_CONFIG }] = await Promise.all([
      import('@/features/parties/parties-page'),
      import('@/features/parties/config'),
    ]);
    return () => <PartiesPage config={CLIENT_CONFIG} />;
  }),
  ...(['clients', 'vendors'] as const).map((kind) =>
    page(
      `${kind}/:id`,
      kind === 'clients' ? 'Client' : 'Vendor',
      kind === 'clients' ? P.CLIENTS_READ : P.VENDORS_READ,
      async () => {
        const [{ PartyDetailPage }, cfg] = await Promise.all([
          import('@/features/parties/party-detail-page'),
          import('@/features/parties/config'),
        ]);
        const config = kind === 'clients' ? cfg.CLIENT_CONFIG : cfg.VENDOR_CONFIG;
        return () => <PartyDetailPage config={config} />;
      },
    ),
  ),
  redirect('vendors', '/purchases?tab=vendors'),
];

const sectionRoutes: RouteObject[] = [
  page('websites', 'Websites', P.INFRA_READ, () =>
    import('@/features/websites/websites-overview-page').then((m) => m.WebsitesOverviewPage),
  ),
  {
    path: 'infrastructure',
    handle: crumb('Websites'),
    children: [
      { index: true, element: <Navigate to="/websites" replace /> },
      page('websites', 'Manage websites', P.INFRA_READ, () =>
        import('@/features/infrastructure/websites-page').then((m) => m.WebsitesPage),
      ),
      page('websites/:id', 'Website', P.INFRA_READ, () =>
        import('@/features/infrastructure/website-page').then((m) => m.WebsitePage),
      ),
      redirect('renewals', '/websites'),
      redirect('maintenance', '/websites'),
    ],
  },
  page('sales', 'Sales', P.PAYMENTS_READ, () =>
    import('@/features/sales/sales-page').then((m) => m.SalesPage),
  ),
  {
    path: 'vouchers',
    handle: crumb('Vouchers'),
    children: [
      {
        index: true,
        lazy: async () => {
          const { VouchersPage } = await import('@/features/vouchers/vouchers-page');
          return {
            Component: () => (
              <RequirePermission permission={P.PAYMENTS_READ}>
                <VouchersPage />
              </RequirePermission>
            ),
          };
        },
      },
      page('new', 'New voucher', P.PAYMENTS_WRITE, () =>
        import('@/features/vouchers/voucher-form-page').then((m) => m.VoucherFormPage),
      ),
      page(':id', 'Voucher', P.PAYMENTS_READ, () =>
        import('@/features/vouchers/voucher-page').then((m) => m.VoucherPage),
      ),
      page(':id/edit', 'Edit voucher', P.PAYMENTS_WRITE, () =>
        import('@/features/vouchers/voucher-form-page').then((m) => m.VoucherFormPage),
      ),
    ],
  },
  page('purchases', 'Expenses & Purchases', P.PURCHASES_READ, () =>
    import('@/features/purchases/purchases-page').then((m) => m.PurchasesPage),
  ),
  page('packages', 'Packages', P.AMC_READ, () =>
    import('@/features/amc/packages-page').then((m) => m.PackagesPage),
  ),
  {
    path: 'amc',
    handle: crumb('Packages'),
    children: [
      { index: true, element: <Navigate to="/packages" replace /> },
      redirect('contracts', '/packages?tab=contracts'),
      redirect('plans', '/packages?tab=plans'),
      page('contracts/:id', 'Package', P.AMC_READ, () =>
        import('@/features/amc/contract-page').then((m) => m.ContractPage),
      ),
    ],
  },
  {
    path: 'marketing',
    handle: crumb('Digital Marketing'),
    children: [
      {
        index: true,
        lazy: async () => {
          const { MarketingPage } = await import('@/features/marketing/marketing-page');
          return {
            Component: () => (
              <RequirePermission permission={P.MARKETING_READ}>
                <MarketingPage />
              </RequirePermission>
            ),
          };
        },
      },
      redirect('contracts', '/marketing'),
      page('contracts/:id', 'Contract', P.MARKETING_READ, () =>
        import('@/features/marketing/marketing-pages').then((m) => m.MarketingContractPage),
      ),
    ],
  },
  {
    path: 'training',
    handle: crumb('Training'),
    children: [
      {
        index: true,
        lazy: async () => {
          const { TrainingPage } = await import('@/features/training/training-page');
          return {
            Component: () => (
              <RequirePermission permission={P.TRAINING_READ}>
                <TrainingPage />
              </RequirePermission>
            ),
          };
        },
      },
      redirect('batches', '/training?tab=batches'),
      redirect('catalog', '/training?tab=catalog'),
      page('batches/:id', 'Batch', P.TRAINING_READ, () =>
        import('@/features/training/training-pages').then((m) => m.BatchPage),
      ),
    ],
  },
];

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
          ...sectionRoutes,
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
