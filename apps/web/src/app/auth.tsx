import type { AuthState, LoginRequest, MfaVerifyRequest, SessionUser } from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, setCsrfToken } from '@/lib/api';
import { AUTH_QUERY_KEY } from '@/lib/query-client';

export type ClientAuthState = AuthState | { status: 'anonymous' };

async function fetchAuthState(): Promise<ClientAuthState> {
  try {
    const state = await api.get<AuthState>('/auth/me');
    setCsrfToken(state.csrfToken);
    return state;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      setCsrfToken(null);
      return { status: 'anonymous' };
    }
    throw err;
  }
}

export function useAuthState() {
  return useQuery({
    queryKey: AUTH_QUERY_KEY,
    queryFn: fetchAuthState,
    staleTime: 60_000,
    retry: 1,
  });
}

/** The signed-in user. Only use under <RequireAuth>, which guarantees it exists. */
export function useCurrentUser(): SessionUser {
  const { data } = useAuthState();
  if (data?.status !== 'authenticated')
    throw new Error('useCurrentUser used outside an authenticated route');
  return data.user;
}

function useApplyAuthState() {
  const qc = useQueryClient();
  return (state: ClientAuthState) => {
    setCsrfToken(state.status === 'anonymous' ? null : state.csrfToken);
    qc.setQueryData(AUTH_QUERY_KEY, state);
  };
}

export function useLogin() {
  const apply = useApplyAuthState();
  return useMutation({
    mutationFn: (input: LoginRequest) => api.post<AuthState>('/auth/login', input),
    onSuccess: apply,
  });
}

export function useVerifyMfa() {
  const apply = useApplyAuthState();
  return useMutation({
    mutationFn: (input: MfaVerifyRequest) => api.post<AuthState>('/auth/2fa/verify', input),
    onSuccess: apply,
  });
}

export function useChangePassword() {
  const apply = useApplyAuthState();
  return useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string }) =>
      api.post<AuthState>('/auth/change-password', input),
    onSuccess: apply,
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<undefined>('/auth/logout'),
    onSettled: () => {
      setCsrfToken(null);
      // Drop every cached response from the old session before showing the login page.
      qc.clear();
      qc.setQueryData(AUTH_QUERY_KEY, { status: 'anonymous' } satisfies ClientAuthState);
    },
  });
}

export function hasPermission(user: SessionUser, permission: string): boolean {
  return (user.permissions as string[]).includes(permission);
}
