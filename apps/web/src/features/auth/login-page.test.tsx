import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/lib/query-client';
import { LoginPage } from './login-page';

type Handler = (url: string, init?: RequestInit) => { status: number; body?: unknown };

function json(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

let handler: Handler;
const calls: { url: string; init?: RequestInit }[] = [];

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      calls.push({ url, ...(init ? { init } : {}) });
      const r = handler(url, init);
      return Promise.resolve(json(r.status, r.body));
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function renderLogin() {
  const router = createMemoryRouter(
    [
      { path: '/login', element: <LoginPage /> },
      { path: '/', element: <p>Overview page</p> },
    ],
    { initialEntries: ['/login'] },
  );
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const anonymous = {
  status: 401,
  body: { error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } },
};

describe('LoginPage', () => {
  it('validates fields on the client before calling the API', async () => {
    handler = () => anonymous;
    renderLogin();
    await userEvent.click(await screen.findByRole('button', { name: /sign in/i }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
    expect(calls.filter((c) => c.url.endsWith('/auth/login'))).toHaveLength(0);
  });

  it('shows the server error for bad credentials', async () => {
    handler = (url) =>
      url.endsWith('/auth/login')
        ? {
            status: 401,
            body: { error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' } },
          }
        : anonymous;
    renderLogin();
    await userEvent.type(await screen.findByLabelText(/email/i), 'admin@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'wrong-password');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.');
  });

  it('moves to the two-step verification step when required', async () => {
    handler = (url) =>
      url.endsWith('/auth/login')
        ? { status: 200, body: { data: { status: 'mfa_required', csrfToken: 't' } } }
        : anonymous;
    renderLogin();
    await userEvent.type(await screen.findByLabelText(/email/i), 'admin@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'a-long-passphrase');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(
      await screen.findByRole('heading', { name: /two-step verification/i }),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/authentication code/i)).toHaveFocus());
  });

  it('sends the CSRF token on the verification request', async () => {
    handler = (url) => {
      if (url.endsWith('/auth/login'))
        return { status: 200, body: { data: { status: 'mfa_required', csrfToken: 'csrf-123' } } };
      if (url.endsWith('/auth/2fa/verify'))
        return {
          status: 400,
          body: { error: { code: 'VALIDATION_FAILED', message: 'That code is not valid.' } },
        };
      return anonymous;
    };
    renderLogin();
    await userEvent.type(await screen.findByLabelText(/email/i), 'admin@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'a-long-passphrase');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await userEvent.type(await screen.findByLabelText(/authentication code/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /verify/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That code is not valid.');
    const verify = calls.find((c) => c.url.endsWith('/auth/2fa/verify'));
    expect((verify?.init?.headers as Record<string, string>)['X-CSRF-Token']).toBe('csrf-123');
  });
});
