import { zodResolver } from '@hookform/resolvers/zod';
import { loginRequestSchema, recoveryCodeSchema, totpCodeSchema } from '@businessos/shared';
import { AlertCircle, ArrowLeft, Loader2, LockKeyhole } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Navigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { FormField } from '@/components/form-field';
import { FullPageLoader } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import { useAuthState, useLogin, useLogout, useVerifyMfa } from '@/app/auth';
import { safeNext } from '@/app/guards';
import { AuthLayout } from './auth-layout';

export function LoginPage() {
  const { data, isPending } = useAuthState();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));

  if (isPending) return <FullPageLoader />;
  if (data?.status === 'authenticated') {
    return <Navigate to={data.user.mustChangePassword ? '/change-password' : next} replace />;
  }

  return (
    <AuthLayout>{data?.status === 'mfa_required' ? <MfaStep /> : <PasswordStep />}</AuthLayout>
  );
}

type LoginForm = z.input<typeof loginRequestSchema>;

function PasswordStep() {
  const login = useLogin();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<LoginForm, unknown, z.output<typeof loginRequestSchema>>({
    resolver: zodResolver(loginRequestSchema),
    defaultValues: { email: '', password: '' },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    login.mutate(values, {
      onError: (err) => {
        setFormError(err instanceof ApiError ? err.message : 'Sign-in failed. Please try again.');
        form.resetField('password');
        form.setFocus('password');
      },
    });
  });

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        Use your BusinessOS administrator account.
      </p>
      <form onSubmit={(e) => void onSubmit(e)} className="mt-8 flex flex-col gap-4" noValidate>
        {formError && (
          <Alert tone="danger">
            <AlertCircle aria-hidden />
            <span>{formError}</span>
          </Alert>
        )}
        <FormField id="email" label="Email" required error={errors.email?.message}>
          <Input
            type="email"
            autoComplete="username"
            autoFocus
            inputMode="email"
            {...form.register('email')}
          />
        </FormField>
        <FormField id="password" label="Password" required error={errors.password?.message}>
          <Input type="password" autoComplete="current-password" {...form.register('password')} />
        </FormField>
        <Button type="submit" size="lg" className="mt-2 w-full" disabled={login.isPending}>
          {login.isPending ? (
            <Loader2 className="animate-spin" aria-hidden />
          ) : (
            <LockKeyhole aria-hidden />
          )}
          {login.isPending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </>
  );
}

const totpFormSchema = z.object({ code: totpCodeSchema });
const recoveryFormSchema = z.object({ recoveryCode: recoveryCodeSchema });

function MfaStep() {
  const [useRecovery, setUseRecovery] = useState(false);
  const verify = useVerifyMfa();
  const logout = useLogout();
  const [formError, setFormError] = useState<string | null>(null);

  const totpForm = useForm<z.input<typeof totpFormSchema>>({
    resolver: zodResolver(totpFormSchema),
    defaultValues: { code: '' },
  });
  const recoveryForm = useForm<z.input<typeof recoveryFormSchema>>({
    resolver: zodResolver(recoveryFormSchema),
    defaultValues: { recoveryCode: '' },
  });

  const onError = (err: unknown) => {
    setFormError(err instanceof ApiError ? err.message : 'Verification failed.');
  };

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Two-step verification</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        {useRecovery
          ? 'Enter one of your saved recovery codes. Each code works once.'
          : 'Enter the 6-digit code from your authenticator app.'}
      </p>

      <div className="mt-8 flex flex-col gap-4">
        {formError && (
          <Alert tone="danger">
            <AlertCircle aria-hidden />
            <span>{formError}</span>
          </Alert>
        )}
        {useRecovery ? (
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(e) =>
              void recoveryForm.handleSubmit((v) => {
                setFormError(null);
                verify.mutate({ recoveryCode: v.recoveryCode }, { onError });
              })(e)
            }
          >
            <FormField
              id="recoveryCode"
              label="Recovery code"
              required
              error={recoveryForm.formState.errors.recoveryCode?.message}
            >
              <Input
                autoComplete="one-time-code"
                autoFocus
                placeholder="ABCDE-12345"
                className="font-mono uppercase"
                {...recoveryForm.register('recoveryCode')}
              />
            </FormField>
            <Button type="submit" size="lg" className="w-full" disabled={verify.isPending}>
              {verify.isPending && <Loader2 className="animate-spin" aria-hidden />} Verify
            </Button>
          </form>
        ) : (
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(e) =>
              void totpForm.handleSubmit((v) => {
                setFormError(null);
                verify.mutate(
                  { code: v.code },
                  {
                    onError: (err) => {
                      onError(err);
                      totpForm.reset({ code: '' });
                    },
                  },
                );
              })(e)
            }
          >
            <FormField
              id="code"
              label="Authentication code"
              required
              error={totpForm.formState.errors.code?.message}
            >
              <Input
                autoComplete="one-time-code"
                inputMode="numeric"
                maxLength={6}
                autoFocus
                placeholder="123456"
                className="num text-center font-mono text-lg tracking-[0.4em]"
                {...totpForm.register('code')}
              />
            </FormField>
            <Button type="submit" size="lg" className="w-full" disabled={verify.isPending}>
              {verify.isPending && <Loader2 className="animate-spin" aria-hidden />} Verify
            </Button>
          </form>
        )}
        <div className="flex items-center justify-between text-sm">
          <Button
            variant="link"
            className="h-auto px-0"
            onClick={() => {
              setFormError(null);
              setUseRecovery((v) => !v);
            }}
          >
            {useRecovery ? 'Use authenticator app' : 'Use a recovery code'}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => logout.mutate()}>
            <ArrowLeft aria-hidden /> Start over
          </Button>
        </div>
      </div>
    </>
  );
}
