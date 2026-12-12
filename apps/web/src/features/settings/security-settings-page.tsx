import { zodResolver } from '@hookform/resolvers/zod';
import { totpCodeSchema, type AuthState, type MfaSetupResponse } from '@businessos/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Loader2,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { useCurrentUser } from '@/app/auth';
import { ChangePasswordForm } from '@/features/auth/change-password-form';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ApiError, api, setCsrfToken } from '@/lib/api';
import { AUTH_QUERY_KEY } from '@/lib/query-client';

export function SecuritySettingsPage() {
  const user = useCurrentUser();
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="size-4 text-primary" aria-hidden /> Password
            </CardTitle>
            <CardDescription>Use a long, unique passphrase.</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm
            email={user.email}
            onDone={() => toast.success('Password changed. Other sessions were signed out.')}
          />
        </CardContent>
      </Card>
      <TwoFactorCard />
    </div>
  );
}

function useApplyState() {
  const qc = useQueryClient();
  return (state: AuthState) => {
    setCsrfToken(state.csrfToken);
    qc.setQueryData(AUTH_QUERY_KEY, state);
  };
}

function TwoFactorCard() {
  const user = useCurrentUser();
  const [setupOpen, setSetupOpen] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" aria-hidden /> Two-step verification
          </CardTitle>
          <CardDescription>
            Require a code from an authenticator app at every sign-in.
          </CardDescription>
        </div>
        {user.mfaEnabled ? (
          <Badge tone="success">
            <CheckCircle2 aria-hidden /> On
          </Badge>
        ) : (
          <Badge tone="warning">
            <AlertCircle aria-hidden /> Off
          </Badge>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          Works with Google Authenticator, Microsoft Authenticator, 1Password and other TOTP apps.
          You get ten single-use recovery codes for when your phone is unavailable.
        </p>
        <div>
          {user.mfaEnabled ? (
            <Button variant="secondary" onClick={() => setDisableOpen(true)}>
              <ShieldOff aria-hidden /> Turn off
            </Button>
          ) : (
            <Button onClick={() => setSetupOpen(true)}>
              <ShieldCheck aria-hidden /> Set up two-step verification
            </Button>
          )}
        </div>
      </CardContent>
      {setupOpen && <SetupDialog onClose={() => setSetupOpen(false)} />}
      {disableOpen && <DisableDialog onClose={() => setDisableOpen(false)} />}
    </Card>
  );
}

const codeSchema = z.object({ code: totpCodeSchema });

function SetupDialog({ onClose }: { onClose: () => void }) {
  const applyState = useApplyState();
  const [setup, setSetup] = useState<MfaSetupResponse | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.input<typeof codeSchema>>({
    resolver: zodResolver(codeSchema),
    defaultValues: { code: '' },
  });
  // New auth state from /2fa/enable is applied only after the user confirms the codes are saved,
  // so this dialog stays mounted while they are shown.
  const pendingState = useRef<AuthState | null>(null);

  const start = useMutation({
    mutationFn: () => api.post<MfaSetupResponse>('/auth/2fa/setup'),
    onSuccess: setSetup,
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not start setup.'),
  });
  const enable = useMutation({
    mutationFn: (code: string) =>
      api.post<{ state: AuthState; recoveryCodes: string[] }>('/auth/2fa/enable', { code }),
    onSuccess: (res) => {
      setRecoveryCodes(res.recoveryCodes);
      setCsrfToken(res.state.csrfToken);
      pendingState.current = res.state;
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : 'Verification failed.');
      form.reset({ code: '' });
    },
  });

  const finish = () => {
    if (pendingState.current) applyState(pendingState.current);
    else void api.get<AuthState>('/auth/me').then(applyState);
    toast.success('Two-step verification is on');
    onClose();
  };

  // Start exactly once (StrictMode double-runs effects; a second call would replace the secret).
  const started = useRef(false);
  const { mutate: startSetup } = start;
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    startSetup();
  }, [startSetup]);

  const codesText = recoveryCodes?.join('\n') ?? '';

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !recoveryCodes) onClose();
      }}
    >
      <DialogContent onInteractOutside={(e) => e.preventDefault()}>
        {recoveryCodes ? (
          <>
            <DialogHeader>
              <DialogTitle>Save your recovery codes</DialogTitle>
              <DialogDescription>
                Each code signs you in once if you lose your authenticator. They will not be shown
                again.
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-4">
              <ul
                className="grid grid-cols-2 gap-2 rounded-md border bg-surface p-4 font-mono text-sm"
                aria-label="Recovery codes"
              >
                {recoveryCodes.map((c) => (
                  <li key={c} className="num text-center">
                    {c}
                  </li>
                ))}
              </ul>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(codesText)
                      .then(() => toast.success('Copied'))
                  }
                >
                  <Copy aria-hidden /> Copy
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const url = URL.createObjectURL(
                      new Blob([`BusinessOS recovery codes\n\n${codesText}\n`], {
                        type: 'text/plain',
                      }),
                    );
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'businessos-recovery-codes.txt';
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                >
                  <Download aria-hidden /> Download
                </Button>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--primary)]"
                  checked={saved}
                  onChange={(e) => setSaved(e.target.checked)}
                />
                I have stored these codes somewhere safe
              </label>
            </DialogBody>
            <DialogFooter>
              <Button disabled={!saved} onClick={finish}>
                Done
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form
            noValidate
            onSubmit={(e) =>
              void form.handleSubmit((v) => {
                setError(null);
                enable.mutate(v.code);
              })(e)
            }
          >
            <DialogHeader>
              <DialogTitle>Set up two-step verification</DialogTitle>
              <DialogDescription>
                Scan the QR code with your authenticator app, then enter the 6-digit code it shows.
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-4">
              {error && (
                <Alert tone="danger">
                  <AlertCircle aria-hidden />
                  <span>{error}</span>
                </Alert>
              )}
              {setup ? (
                <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
                  <img
                    src={setup.qrCodeDataUrl}
                    alt="QR code for your authenticator app"
                    className="size-44 rounded-md border bg-white p-1"
                  />
                  <div className="min-w-0 text-sm">
                    <p className="text-muted-foreground">Can't scan? Enter this key manually:</p>
                    <p className="mt-1 break-all rounded-md bg-muted px-2 py-1.5 font-mono text-xs">
                      {setup.secret}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex h-44 items-center justify-center" role="status">
                  <Loader2
                    className="size-5 animate-spin text-muted-foreground"
                    aria-label="Preparing"
                  />
                </div>
              )}
              <FormField
                id="setup-code"
                label="Code from the app"
                required
                error={form.formState.errors.code?.message}
              >
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  className="num font-mono tracking-[0.3em]"
                  {...form.register('code')}
                />
              </FormField>
            </DialogBody>
            <DialogFooter>
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={!setup || enable.isPending}>
                {enable.isPending && <Loader2 className="animate-spin" aria-hidden />} Verify and
                turn on
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

const disableSchema = z.object({
  password: z.string().min(1, { error: 'Enter your password' }),
  code: totpCodeSchema,
});

function DisableDialog({ onClose }: { onClose: () => void }) {
  const applyState = useApplyState();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.input<typeof disableSchema>>({
    resolver: zodResolver(disableSchema),
    defaultValues: { password: '', code: '' },
  });
  const disable = useMutation({
    mutationFn: (v: z.output<typeof disableSchema>) => api.post<AuthState>('/auth/2fa/disable', v),
    onSuccess: (state) => {
      applyState(state);
      toast.success('Two-step verification is off');
      onClose();
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : 'Could not turn off two-step verification.'),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form
          noValidate
          onSubmit={(e) =>
            void form.handleSubmit((v) => {
              setError(null);
              disable.mutate(v);
            })(e)
          }
        >
          <DialogHeader>
            <DialogTitle>Turn off two-step verification?</DialogTitle>
            <DialogDescription>
              Your account will be protected by your password only. Confirm with your password and a
              current code.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            {error && (
              <Alert tone="danger">
                <AlertCircle aria-hidden />
                <span>{error}</span>
              </Alert>
            )}
            <FormField
              id="disable-password"
              label="Password"
              required
              error={form.formState.errors.password?.message}
            >
              <Input
                type="password"
                autoComplete="current-password"
                {...form.register('password')}
              />
            </FormField>
            <FormField
              id="disable-code"
              label="Authentication code"
              required
              error={form.formState.errors.code?.message}
            >
              <Input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                className="num font-mono"
                {...form.register('code')}
              />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={disable.isPending}>
              {disable.isPending && <Loader2 className="animate-spin" aria-hidden />} Turn off
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
