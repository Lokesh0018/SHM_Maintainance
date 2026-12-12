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
