import { zodResolver } from '@hookform/resolvers/zod';
import {
  ASSET_TYPE_LABELS,
  businessToday,
  maintenanceLogInputSchema,
  renewSchema,
  websiteInputSchema,
  WEBSITE_STATUSES,
  type AssetType,
  type ClientDto,
  type DomainDto,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useForm, type FieldValues, type Path, type Resolver } from 'react-hook-form';
import type { z } from 'zod';
import { toast } from 'sonner';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
import { api } from '@/lib/api';
import { applyServerErrors } from '@/lib/forms';
import { cn } from '@/lib/utils';
import { ASSET_FORMS, CATEGORY_OPTIONS, ENV_OPTIONS, type FieldDef } from './common';

const selectClass =
  'h-10 w-full cursor-pointer rounded-full border border-input bg-white/90 px-4 text-sm';

type DynamicValues = Record<string, unknown>;
/**
 * These dialogs are generated from field configs, so their values are a plain record. Validation
 * still runs through the shared (server-identical) Zod schema; only the static type is widened here.
 */
function dynamicResolver(schema: z.ZodType<FieldValues, FieldValues>): Resolver<DynamicValues> {
  return zodResolver(schema);
}
const textareaClass = 'w-full rounded-2xl border border-input bg-white/90 px-4 py-2.5 text-sm';

/** Renders config-driven fields with labels, hints and inline errors. */
function Fields<T extends FieldValues>({
  fields,
  form,
  domains,
}: {
  fields: FieldDef[];
  form: ReturnType<typeof useForm<T>>;
  domains?: DomainDto[];
}) {
  const errors = form.formState.errors as Record<string, { message?: string } | undefined>;
  return (
    <>
      {fields.map((f) => {
        const id = `f-${f.name}`;
        const reg = form.register(f.name as Path<T>);
        if (f.kind === 'checkbox') {
          return (
            <label key={f.name} className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--primary)]" {...reg} />{' '}
              {f.label}
            </label>
          );
        }
        const control =
          f.kind === 'select' ? (
            <select className={selectClass} {...reg}>
              {f.options?.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : f.kind === 'domainSelect' ? (
            <select className={selectClass} {...reg}>
              <option value="">Not linked</option>
              {domains?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          ) : f.kind === 'textarea' ? (
            <textarea rows={3} className={textareaClass} {...reg} />
          ) : (
            <Input
              type={f.kind === 'date' ? 'date' : 'text'}
              inputMode={f.kind === 'money' ? 'decimal' : undefined}
              className={cn(f.kind === 'money' && 'num text-right')}
              {...reg}
            />
          );
        return (
          <div key={f.name} className={cn(f.wide && 'sm:col-span-2')}>
            <FormField
              id={id}
              label={f.label}
              required={f.required ?? false}
              {...(f.hint ? { hint: f.hint } : {})}
              error={errors[f.name]?.message}
            >
              {control}
            </FormField>
          </div>
        );
      })}
    </>
  );
}

function asFormValues(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(obj).map(([k, v]) => [k, v ?? (k === 'autoRenew' ? false : '')]),
  );
}

export function AssetDialog({
  type,
  websiteId,
  asset,
  domains,
  onClose,
}: {
  type: AssetType;
  websiteId: string;
  asset: Record<string, unknown> | null;
  domains: DomainDto[];
  onClose: () => void;
}) {
  const cfg = ASSET_FORMS[type];
  const qc = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const defaults = asset
    ? asFormValues(Object.fromEntries(Object.keys(cfg.defaults).map((k) => [k, asset[k]])))
    : cfg.defaults;
  const form = useForm<DynamicValues>({
    resolver: dynamicResolver(cfg.schema),
    defaultValues: { ...defaults, websiteId },
  });
  const save = useMutation({
    mutationFn: (v: Record<string, unknown>) =>
      asset
        ? api.put(`/infrastructure/${cfg.path}/${asset.id as string}`, v)
        : api.post(`/infrastructure/${cfg.path}`, v),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['infra'] });
      toast.success(`${ASSET_TYPE_LABELS[type]} saved`);
      onClose();
    },
    onError: (e) =>
      setFormError(
        applyServerErrors(
          e,
          form.setError,
          cfg.fields.map((f) => f.name),
        ),
      ),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <form
          noValidate
          onSubmit={(e) =>
            void form.handleSubmit((v) => {
              setFormError(null);
              save.mutate(v);
            })(e)
          }
        >
          <DialogHeader>
            <DialogTitle>
              {asset
                ? `Edit ${ASSET_TYPE_LABELS[type].toLowerCase()}`
                : `Add ${ASSET_TYPE_LABELS[type].toLowerCase()}`}
            </DialogTitle>
            <DialogDescription>
              {asset
                ? 'To record a renewal, use Renew so the history is kept.'
                : 'Reminders are raised automatically before the expiry date.'}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid max-h-[65vh] gap-4 overflow-y-auto sm:grid-cols-2">
            {formError && (
              <Alert tone="danger" className="sm:col-span-2">
                <AlertCircle aria-hidden />
                <span>{formError}</span>
              </Alert>
            )}
            <Fields fields={cfg.fields} form={form} domains={domains} />
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RenewDialog({
  type,
  id,
  name,
  currentExpiry,
  onClose,
}: {
  type: AssetType;
  id: string;
  name: string;
  currentExpiry: string | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const suggested = currentExpiry
    ? new Date(Date.parse(`${currentExpiry}T00:00:00Z`) + 365 * 86_400_000)
        .toISOString()
        .slice(0, 10)
    : '';
  const form = useForm<DynamicValues>({
    resolver: dynamicResolver(renewSchema),
    defaultValues: { renewedOn: businessToday(), newExpiry: suggested, cost: '', notes: '' },
  });
  const fields: FieldDef[] = [
    { name: 'renewedOn', label: 'Renewed on', kind: 'date', required: true },
    {
      name: 'newExpiry',
      label: 'New expiry date',
      kind: 'date',
      required: true,
      ...(currentExpiry ? { hint: `Currently ${currentExpiry}` } : {}),
    },
    {
      name: 'cost',
      label: 'Renewal cost (₹)',
      kind: 'money',
      hint: 'Reference only; record the payment as a vendor bill.',
    },
    { name: 'notes', label: 'Notes', kind: 'text' },
  ];
  const save = useMutation({
    mutationFn: (v: Record<string, unknown>) =>
      api.post(`/infrastructure/assets/${type}/${id}/renew`, v),
    onSuccess: () => {
      void qc.invalidateQueries();
      toast.success('Renewal recorded');
      onClose();
    },
    onError: (e) =>
      setFormError(
        applyServerErrors(e, form.setError, ['renewedOn', 'newExpiry', 'cost', 'notes']),
      ),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form
          noValidate
          onSubmit={(e) =>
            void form.handleSubmit((v) => {
              setFormError(null);
              save.mutate(v);
            })(e)
          }
        >
          <DialogHeader>
            <DialogTitle>Renew {name}</DialogTitle>
            <DialogDescription>
              The previous expiry is kept in the renewal history, and reminders restart for the new
              date.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4 sm:grid-cols-2">
            {formError && (
              <Alert tone="danger" className="sm:col-span-2">
                <AlertCircle aria-hidden />
                <span>{formError}</span>
              </Alert>
            )}
            <Fields fields={fields} form={form} />
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Record renewal
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function WebsiteDialog({
  website,
  onClose,
  onSaved,
}: {
  website: Record<string, unknown> | null;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const qc = useQueryClient();
  const [clientSearch, setClientSearch] = useState('');
  const clients = useQuery({
    queryKey: ['/clients', 'active-options', clientSearch],
    queryFn: () =>
      api.get<ClientDto[]>(
        `/clients?status=ACTIVE&pageSize=50&q=${encodeURIComponent(clientSearch.trim())}`,
      ),
  });
  const currentClient =
    (website?.client as { id: string; name: string } | null | undefined) ?? null;
  const [formError, setFormError] = useState<string | null>(null);
  const defaults = {
    clientId: '',
    name: '',
    primaryUrl: '',
    techStack: '',
    environment: 'PRODUCTION',
    status: 'ACTIVE',
    notes: '',
  };
  const form = useForm<DynamicValues>({
    resolver: dynamicResolver(websiteInputSchema),
    defaultValues: website
      ? {
          ...asFormValues(Object.fromEntries(Object.keys(defaults).map((k) => [k, website[k]]))),
          clientId: (website.client as { id: string } | null)?.id ?? '',
        }
      : defaults,
  });
  const fields: FieldDef[] = [
    { name: 'name', label: 'Website / project name', kind: 'text', required: true },
    {
      name: 'clientId',
      label: 'Client',
      kind: 'select',
      options: [
        { value: '', label: 'Internal (no client)' },
        ...(currentClient && !clients.data?.some((c) => c.id === currentClient.id)
          ? [{ value: currentClient.id, label: currentClient.name }]
          : []),
        ...(clients.data ?? []).map((c) => ({ value: c.id, label: c.name })),
      ],
    },
    { name: 'primaryUrl', label: 'Primary URL', kind: 'text', hint: 'https://…' },
    {
      name: 'techStack',
      label: 'Technology / stack',
      kind: 'text',
      hint: 'e.g. WordPress, Next.js',
    },
    {
      name: 'environment',
      label: 'Environment',
      kind: 'select',
      options: ENV_OPTIONS,
      required: true,
    },
    {
      name: 'status',
      label: 'Status',
      kind: 'select',
      options: WEBSITE_STATUSES.map((s) => ({
        value: s,
        label: s.charAt(0) + s.slice(1).toLowerCase(),
      })),
      required: true,
    },
    { name: 'notes', label: 'Notes', kind: 'textarea', wide: true },
  ];
  const save = useMutation({
    mutationFn: (v: Record<string, unknown>) =>
      website
        ? api.put<{ id: string }>(`/infrastructure/websites/${website.id as string}`, v)
        : api.post<{ id: string }>('/infrastructure/websites', v),
    onSuccess: (w) => {
      void qc.invalidateQueries({ queryKey: ['infra'] });
      toast.success('Website saved');
      onSaved?.(w.id);
      onClose();
    },
    onError: (e) =>
      setFormError(
        applyServerErrors(
          e,
          form.setError,
          fields.map((f) => f.name),
        ),
      ),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <form
          noValidate
          onSubmit={(e) =>
            void form.handleSubmit((v) => {
              setFormError(null);
              save.mutate(v);
            })(e)
          }
        >
          <DialogHeader>
            <DialogTitle>{website ? 'Edit website' : 'New website'}</DialogTitle>
            <DialogDescription>
              Domains, hosting, SSL and servers are added on the website page.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4 sm:grid-cols-2">
            <Input
              type="search"
              className="sm:col-span-2"
              aria-label="Find client"
              placeholder="Type to find the client, then choose it below"
              value={clientSearch}
              onChange={(e) => setClientSearch(e.target.value)}
            />
            {formError && (
              <Alert tone="danger" className="sm:col-span-2">
                <AlertCircle aria-hidden />
                <span>{formError}</span>
              </Alert>
            )}
            <Fields fields={fields} form={form} />
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Save website
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function MaintenanceDialog({
  websiteId,
  websites,
  log,
  onClose,
}: {
  websiteId?: string;
  websites?: { id: string; name: string }[];
  log: Record<string, unknown> | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const defaults = {
    websiteId: websiteId ?? '',
    performedOn: businessToday(),
    category: 'UPDATE',
    summary: '',
    details: '',
    durationMinutes: '',
    performedBy: '',
  };
  const form = useForm<DynamicValues>({
    resolver: dynamicResolver(maintenanceLogInputSchema),
    defaultValues: log
      ? asFormValues(Object.fromEntries(Object.keys(defaults).map((k) => [k, log[k]])))
      : defaults,
  });
  const fields: FieldDef[] = [
    ...(websites
      ? [
          {
            name: 'websiteId',
            label: 'Website',
            kind: 'select' as const,
            required: true,
            options: [
              { value: '', label: 'Select…' },
              ...websites.map((w) => ({ value: w.id, label: w.name })),
            ],
          },
        ]
      : []),
    { name: 'performedOn', label: 'Date', kind: 'date', required: true },
    {
      name: 'category',
      label: 'Category',
      kind: 'select',
      options: CATEGORY_OPTIONS,
      required: true,
    },
    { name: 'summary', label: 'Summary', kind: 'text', required: true, wide: true },
    { name: 'details', label: 'Details', kind: 'textarea', wide: true },
    { name: 'durationMinutes', label: 'Time spent (minutes)', kind: 'text' },
    { name: 'performedBy', label: 'Performed by', kind: 'text' },
  ];
  const save = useMutation({
    mutationFn: (v: Record<string, unknown>) => {
      const body = { ...v, durationMinutes: v.durationMinutes === '' ? null : v.durationMinutes };
      return log
        ? api.put(`/infrastructure/maintenance-logs/${log.id as string}`, body)
        : api.post('/infrastructure/maintenance-logs', body);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['infra'] });
      toast.success('Maintenance logged');
      onClose();
    },
    onError: (e) =>
      setFormError(
        applyServerErrors(
          e,
          form.setError,
          fields.map((f) => f.name),
        ),
      ),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <form
          noValidate
          onSubmit={(e) =>
            void form.handleSubmit((v) => {
              setFormError(null);
              save.mutate(v);
            })(e)
          }
        >
          <DialogHeader>
            <DialogTitle>{log ? 'Edit maintenance entry' : 'Log maintenance'}</DialogTitle>
            <DialogDescription>
              Keeps the service history for the client and the AMC contract.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4 sm:grid-cols-2">
            {formError && (
              <Alert tone="danger" className="sm:col-span-2">
                <AlertCircle aria-hidden />
                <span>{formError}</span>
              </Alert>
            )}
            <Fields fields={fields} form={form} />
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
