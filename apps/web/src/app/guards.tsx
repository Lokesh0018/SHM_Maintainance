import type { Permission } from '@businessos/shared';
import { ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { EmptyState, ErrorState, FullPageLoader } from '@/components/states';
import { CurrentUserContext, hasPermission, useAuthState, useCurrentUser } from './auth';

/** Client-side route guard. The server enforces the same rules on every API call. */
export function RequireAuth({
  children,
  allowPasswordChange = false,
}: {
  children: ReactNode;
  allowPasswordChange?: boolean;
}) {
  const { data, error, refetch, isPending } = useAuthState();
  const location = useLocation();

  if (isPending) return <FullPageLoader />;
  if (error) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <ErrorState error={error} onRetry={() => void refetch()} title="Cannot reach BusinessOS" />
      </div>
    );
  }
  if (data.status !== 'authenticated') {
    const next = location.pathname + location.search;
    return (
      <Navigate to={next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`} replace />
    );
  }
  if (data.user.mustChangePassword && !allowPasswordChange) {
    return <Navigate to="/change-password" replace />;
  }
  return <CurrentUserContext value={data.user}>{children}</CurrentUserContext>;
}

export function RequirePermission({
  permission,
  children,
}: {
  permission: Permission;
  children: ReactNode;
}) {
  const user = useCurrentUser();
  if (!hasPermission(user, permission)) {
    return (
      <EmptyState
        icon={<ShieldAlert className="size-5" aria-hidden />}
        title="You don't have access to this page"
        description="Ask an administrator for the required permission."
      />
    );
  }
  return <>{children}</>;
}

/** Only allow a safe in-app redirect target (prevents open redirects via ?next=). */
export function safeNext(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\'))
    return '/';
  return value;
}
