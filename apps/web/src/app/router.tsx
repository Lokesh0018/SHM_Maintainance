import { PERMISSIONS } from '@businessos/shared';
import { createBrowserRouter, Navigate } from 'react-router';
import { RouteError } from '@/components/route-error';
import { RequireAuth, RequirePermission } from './guards';
import { AppShell, type RouteHandle } from './shell/app-shell';

const crumb = (label: string): RouteHandle => ({ crumb: label });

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
    handle: crumb('Overview'),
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
            children: [
              { index: true, element: <Navigate to="journals" replace /> },
              ...(
                [
                  [
                    'accounts',
                    'Chart of Accounts',
                    () => import('@/features/finance/accounts-page').then((m) => m.AccountsPage),
                  ],
                  [
                    'journals',
                    'Journal Entries',
                    () => import('@/features/finance/journals-page').then((m) => m.JournalsPage),
                  ],
                  [
                    'general-ledger',
                    'General Ledger',
                    () =>
                      import('@/features/finance/general-ledger-page').then(
                        (m) => m.GeneralLedgerPage,
                      ),
                  ],
                  [
                    'trial-balance',
                    'Trial Balance',
                    () =>
                      import('@/features/finance/trial-balance-page').then(
                        (m) => m.TrialBalancePage,
                      ),
                  ],
                  [
                    'periods',
                    'Periods',
                    () => import('@/features/finance/periods-page').then((m) => m.PeriodsPage),
                  ],
                ] as const
              ).map(([path, label, load]) => ({
                path,
                handle: crumb(label),
                lazy: async () => {
                  const Page = await load();
                  return {
                    Component: () => (
                      <RequirePermission permission={PERMISSIONS.LEDGER_READ}>
                        <Page />
                      </RequirePermission>
                    ),
                  };
                },
              })),
              ...(['journals/new', 'journals/:id'] as const).map((path) => ({
                path,
                handle: crumb(path === 'journals/new' ? 'New journal' : 'Journal entry'),
                lazy: async () => {
                  const { JournalPage } = await import('@/features/finance/journal-page');
                  return {
                    Component: () => (
                      <RequirePermission permission={PERMISSIONS.LEDGER_READ}>
                        <JournalPage />
                      </RequirePermission>
                    ),
                  };
                },
              })),
            ],
          },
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
