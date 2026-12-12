import { QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

export const AUTH_QUERY_KEY = ['auth', 'me'] as const;

export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => {
        // A 401 anywhere means the session ended (expired, revoked): re-check auth state.
        if (error instanceof ApiError && error.status === 401) {
          void client.invalidateQueries({ queryKey: AUTH_QUERY_KEY });
        }
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: true,
        retry: (count, error) => {
          if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
          return count < 2;
        },
      },
      mutations: { retry: false },
    },
  });
  return client;
}
