import { zodResolver } from '@hookform/resolvers/zod';
import {
  PERMISSIONS,
  companySettingsSchema,
  type CompanySettings,
  type CompanySettingsInput,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Info, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { FormField } from '@/components/form-field';
import { ErrorState } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { applyServerErrors } from '@/lib/forms';

const FIELDS = [
  'legalName',
  'displayName',
  'gstin',
  'pan',
  'email',
  'phone',
  'addressLine1',
  'addressLine2',
  'city',
  'state',
  'stateCode',
  'postalCode',
] as const;

function toFormValues(s: CompanySettings): CompanySettingsInput {
  return {
    legalName: s.legalName,
    displayName: s.displayName,
    gstin: s.gstin ?? '',
    pan: s.pan ?? '',
    email: s.email ?? '',
    phone: s.phone ?? '',
    addressLine1: s.addressLine1 ?? '',
    addressLine2: s.addressLine2 ?? '',
    city: s.city ?? '',
    state: s.state ?? '',
    stateCode: s.stateCode ?? '',
    postalCode: s.postalCode ?? '',
  };
}

export function CompanySettingsPage() {
  const q = useQuery({
    queryKey: ['settings', 'company'],
    queryFn: () => api.get<CompanySettings>('/settings/company'),
  });
  if (q.isPending) {
    return (
      <Card>
        <CardContent className="space-y-4 py-6">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </CardContent>
      </Card>
    );
  }
  if (q.isError)
    return (
      <Card>
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      </Card>
    );
  return <CompanyForm settings={q.data} />;
}

function CompanyForm({ settings }: { settings: CompanySettings }) {
  const user = useCurrentUser();
  const canEdit = hasPermission(user, PERMISSIONS.SETTINGS_WRITE);
  const qc = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<CompanySettingsInput, unknown, z.output<typeof companySettingsSchema>>({
    resolver: zodResolver(companySettingsSchema),
    defaultValues: toFormValues(settings),
  });
  const { errors, isDirty } = form.formState;

  useEffect(() => {
    form.reset(toFormValues(settings));
  }, [settings, form]);

  const save = useMutation({
    mutationFn: (values: z.output<typeof companySettingsSchema>) =>
      api.put<CompanySettings>('/settings/company', values),
    onSuccess: (data) => {
      qc.setQueryData(['settings', 'company'], data);
      toast.success('Company profile saved');
    },
    onError: (err) => setFormError(applyServerErrors(err, form.setError, FIELDS)),
  });

  const field = (name: (typeof FIELDS)[number]) => ({ ...form.register(name), disabled: !canEdit });

  return (
    <form
      noValidate
      onSubmit={(e) =>
        void form.handleSubmit((v) => {
          setFormError(null);
          save.mutate(v);
        })(e)
      }
    >
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Company profile</CardTitle>
            <CardDescription>
              Appears on invoices, quotations and reports. Last updated{' '}
              {formatDateTime(settings.updatedAt)}.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {formError && (
            <Alert tone="danger">
              <AlertCircle aria-hidden />
              <span>{formError}</span>
            </Alert>
          )}
          <Alert tone="info">
            <Info aria-hidden />
            <span>
              Base currency <strong>INR</strong> · Time zone <strong>{settings.timezone}</strong> ·
              Financial year starts in <strong>April</strong>. These are fixed for this
              installation.
            </span>
          </Alert>

          <fieldset className="grid gap-4 md:grid-cols-2">
            <legend className="mb-3 text-sm font-semibold">Identity</legend>
            <FormField id="legalName" label="Legal name" required error={errors.legalName?.message}>
              <Input autoComplete="organization" {...field('legalName')} />
            </FormField>
            <FormField
              id="displayName"
              label="Display name"
              required
              hint="Short name shown in the app."
              error={errors.displayName?.message}
            >
              <Input {...field('displayName')} />
            </FormField>
            <FormField
              id="gstin"
              label="GSTIN"
              hint="15 characters. Leave blank if not GST-registered."
              error={errors.gstin?.message}
            >
              <Input className="font-mono uppercase" maxLength={15} {...field('gstin')} />
            </FormField>
            <FormField id="pan" label="PAN" error={errors.pan?.message}>
              <Input className="font-mono uppercase" maxLength={10} {...field('pan')} />
            </FormField>
          </fieldset>

          <fieldset className="grid gap-4 md:grid-cols-2">
            <legend className="mb-3 text-sm font-semibold">Contact</legend>
            <FormField id="email" label="Billing email" error={errors.email?.message}>
              <Input type="email" autoComplete="email" {...field('email')} />
            </FormField>
            <FormField id="phone" label="Phone" error={errors.phone?.message}>
              <Input type="tel" autoComplete="tel" {...field('phone')} />
            </FormField>
          </fieldset>

          <fieldset className="grid gap-4 md:grid-cols-2">
            <legend className="mb-3 text-sm font-semibold">Registered address</legend>
            <FormField
              id="addressLine1"
              label="Address line 1"
              error={errors.addressLine1?.message}
            >
              <Input autoComplete="address-line1" {...field('addressLine1')} />
            </FormField>
            <FormField
              id="addressLine2"
              label="Address line 2"
              error={errors.addressLine2?.message}
            >
              <Input autoComplete="address-line2" {...field('addressLine2')} />
            </FormField>
            <FormField id="city" label="City" error={errors.city?.message}>
              <Input autoComplete="address-level2" {...field('city')} />
            </FormField>
            <FormField id="state" label="State" error={errors.state?.message}>
              <Input autoComplete="address-level1" {...field('state')} />
            </FormField>
            <FormField
              id="stateCode"
              label="GST state code"
              hint="2 digits, e.g. 36 for Telangana."
              error={errors.stateCode?.message}
            >
              <Input inputMode="numeric" maxLength={2} className="num" {...field('stateCode')} />
            </FormField>
            <FormField id="postalCode" label="PIN code" error={errors.postalCode?.message}>
              <Input
                inputMode="numeric"
                autoComplete="postal-code"
                maxLength={6}
                className="num"
                {...field('postalCode')}
              />
            </FormField>
          </fieldset>
        </CardContent>
        {canEdit && (
          <CardFooter>
            <Button
              variant="secondary"
              disabled={!isDirty || save.isPending}
              onClick={() => form.reset(toFormValues(settings))}
            >
              Discard changes
            </Button>
            <Button type="submit" disabled={!isDirty || save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Save profile
            </Button>
          </CardFooter>
        )}
      </Card>
    </form>
  );
}
