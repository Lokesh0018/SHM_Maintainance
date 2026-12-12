import { zodResolver } from '@hookform/resolvers/zod';
import { checkPasswordPolicy, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@businessos/shared';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { applyServerErrors } from '@/lib/forms';
import { useChangePassword } from '@/app/auth';

function buildSchema(email: string) {
  return z
    .object({
      currentPassword: z.string().min(1, { error: 'Enter your current password' }),
      newPassword: z.string().max(PASSWORD_MAX_LENGTH),
      confirmPassword: z.string(),
    })
    .superRefine((v, ctx) => {
      for (const message of checkPasswordPolicy(v.newPassword, { email })) {
        ctx.addIssue({ code: 'custom', path: ['newPassword'], message });
      }
      if (v.newPassword === v.currentPassword && v.newPassword) {
        ctx.addIssue({
          code: 'custom',
          path: ['newPassword'],
          message: 'The new password must be different',
        });
      }
      if (v.confirmPassword !== v.newPassword) {
        ctx.addIssue({
          code: 'custom',
          path: ['confirmPassword'],
          message: 'Passwords do not match',
        });
      }
    });
}

type Values = z.input<ReturnType<typeof buildSchema>>;

export function ChangePasswordForm({
  email,
  onDone,
  submitLabel = 'Change password',
}: {
  email: string;
  onDone?: () => void;
  submitLabel?: string;
}) {
  const change = useChangePassword();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<Values>({
    resolver: zodResolver(buildSchema(email)),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((v) => {
    setFormError(null);
    change.mutate(
      { currentPassword: v.currentPassword, newPassword: v.newPassword },
      {
        onSuccess: () => {
          form.reset();
          onDone?.();
        },
        onError: (err) =>
          setFormError(applyServerErrors(err, form.setError, ['currentPassword', 'newPassword'])),
      },
    );
  });

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4">
      {formError && (
        <Alert tone="danger">
          <AlertCircle aria-hidden />
          <span>{formError}</span>
        </Alert>
      )}
      <FormField
        id="currentPassword"
        label="Current password"
        required
        error={errors.currentPassword?.message}
      >
        <Input
          type="password"
          autoComplete="current-password"
          {...form.register('currentPassword')}
        />
      </FormField>
      <FormField
        id="newPassword"
        label="New password"
        required
        hint={`At least ${PASSWORD_MIN_LENGTH} characters. A long passphrase is best.`}
        error={errors.newPassword?.message}
      >
        <Input type="password" autoComplete="new-password" {...form.register('newPassword')} />
      </FormField>
      <FormField
        id="confirmPassword"
        label="Confirm new password"
        required
        error={errors.confirmPassword?.message}
      >
        <Input type="password" autoComplete="new-password" {...form.register('confirmPassword')} />
      </FormField>
      <p className="text-xs text-muted-foreground">
        Changing your password signs out every other session.
      </p>
      <div>
        <Button type="submit" disabled={change.isPending}>
          {change.isPending && <Loader2 className="animate-spin" aria-hidden />} {submitLabel}
        </Button>
      </div>
    </form>
  );
}
