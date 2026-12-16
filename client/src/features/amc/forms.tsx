import { zodResolver } from '@hookform/resolvers/zod';
import {
  AMC_INTERVALS,
  AMC_INTERVAL_LABELS,
  businessToday,
  contractInputSchema,
  cycleTotal,
  maintenancePlanInputSchema,
  type ClientDto,
  type ContractDto,
  type ContractInput,
  type MaintenancePlanDto,
  type MaintenancePlanInput,
  type WebsiteSummaryDto,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { Money } from '@/components/finance/money';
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
import { TAX_OPTIONS } from './common';

const selectClass =
  'h-10 w-full cursor-pointer rounded-full border border-input bg-white/90 px-4 text-sm';
const textareaClass = 'w-full rounded-2xl border border-input bg-white/90 px-4 py-2.5 text-sm';

/** Preview of the amount charged per cycle, from the shared (server-identical) calculation. */
function CycleTotal({
  price,
  taxType,
  taxRate,
}: {
  price: string;
  taxType: string;
  taxRate: string;
}) {
  let total: string | null = null;
  try {
    if (/^\d{1,13}(\.\d{1,2})?$/.test(price))
      total = cycleTotal(price, taxType as 'NONE', taxType === 'NONE' ? '0' : taxRate || '0');
  } catch {
    total = null;
  }
  return (
    <p className="text-sm text-muted-foreground sm:col-span-2">
      Per cycle including GST:{' '}
      {total ? <Money value={total} className="font-medium text-foreground" /> : '–'}
    </p>
  );
}

export function PlanDialog({
  plan,
  onClose,
}: {
  plan: MaintenancePlanDto | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<MaintenancePlanInput>({
    resolver: zodResolver(maintenancePlanInputSchema),
    defaultValues: plan
      ? {
          name: plan.name,
          description: plan.description ?? '',
          interval: plan.interval,
          price: plan.price,
          taxType: plan.taxType,
          taxRate: plan.taxRate,
          isActive: plan.isActive,
        }
      : {
          name: '',
          description: '',
          interval: 'ANNUAL',
          price: '',
          taxType: 'CGST_SGST',
          taxRate: '18',
          isActive: true,
        },
  });
  const [price, taxType, taxRate] = useWatch({
    control: form.control,
    name: ['price', 'taxType', 'taxRate'],
  });
  const save = useMutation({
    mutationFn: (v: MaintenancePlanInput) =>
      plan ? api.put(`/maintenance/plans/${plan.id}`, v) : api.post('/maintenance/plans', v),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['amc'] });
      toast.success('Plan saved');
      onClose();
    },
    onError: (e) =>
      setFormError(
        applyServerErrors(e, form.setError, [
          'name',
          'description',
          'interval',
          'price',
          'taxType',
          'taxRate',
        ]),
      ),
  });
  const err = form.formState.errors;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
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
            <DialogTitle>{plan ? 'Edit plan' : 'New maintenance plan'}</DialogTitle>
            <DialogDescription>
              The catalogue price is a default. Each contract keeps its own agreed price.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4 sm:grid-cols-2">
            {formError && (
              <Alert tone="danger" className="sm:col-span-2">
                <AlertCircle aria-hidden />
                <span>{formError}</span>
              </Alert>
            )}
            <div className="sm:col-span-2">
              <FormField id="p-name" label="Plan name" required error={err.name?.message}>
                <Input {...form.register('name')} />
              </FormField>
            </div>
            <FormField id="p-interval" label="Billing interval" required>
              <select className={selectClass} {...form.register('interval')}>
                {AMC_INTERVALS.map((i) => (
                  <option key={i} value={i}>
                    {AMC_INTERVAL_LABELS[i]}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField
              id="p-price"
              label="Price per cycle (₹, before GST)"
              required
              error={err.price?.message}
            >
              <Input inputMode="decimal" className="num text-right" {...form.register('price')} />
            </FormField>
            <FormField id="p-tax" label="GST">
              <select className={selectClass} {...form.register('taxType')}>
                {TAX_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="p-rate" label="GST rate (%)" error={err.taxRate?.message}>
              <Input
                inputMode="decimal"
                className="num text-right"
                disabled={taxType === 'NONE'}
                {...form.register('taxRate')}
              />
            </FormField>
            <CycleTotal price={price} taxType={taxType} taxRate={taxRate} />
            <div className="sm:col-span-2">
              <FormField id="p-desc" label="Description" error={err.description?.message}>
                <textarea rows={2} className={textareaClass} {...form.register('description')} />
              </FormField>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-[var(--primary)]"
                {...form.register('isActive')}
              />
              Available for new contracts
            </label>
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

const CONTRACT_FIELDS = [
  'clientId',
  'websiteId',
  'planId',
  'description',
  'interval',
  'agreedPrice',
  'taxType',
  'taxRate',
  'startDate',
  'endDate',
  'billingMethod',
  'notes',
] as const;

export function ContractDialog({
  contract,
  locked,
  onClose,
  onSaved,
}: {
  contract: ContractDto | null;
  /** Billing terms are fixed (cycles invoiced or a live mandate). */
  locked?: { billing: boolean; reason: string } | undefined;
  onClose: () => void;
  onSaved?: (c: ContractDto) => void;
}) {
  const qc = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const [clientSearch, setClientSearch] = useState('');
  const clients = useQuery({
    queryKey: ['/clients', 'active-options', clientSearch],
    queryFn: () =>
      api.get<ClientDto[]>(
        `/clients?status=ACTIVE&pageSize=50&q=${encodeURIComponent(clientSearch.trim())}`,
      ),
  });
  // The chosen client stays selectable even when a search no longer lists it.
  const clientOptions = [
    ...(contract && !clients.data?.some((c) => c.id === contract.client.id)
      ? [contract.client]
      : []),
    ...(clients.data ?? []),
  ];
  const plans = useQuery({
    queryKey: ['amc', 'plans'],
    queryFn: () => api.get<MaintenancePlanDto[]>('/maintenance/plans'),
  });
  const form = useForm<ContractInput>({
    resolver: zodResolver(contractInputSchema),
    defaultValues: contract
      ? {
          clientId: contract.client.id,
          websiteId: contract.website?.id ?? '',
          planId: contract.plan.id,
          description: contract.description,
          interval: contract.interval,
          agreedPrice: contract.agreedPrice,
          taxType: contract.taxType,
          taxRate: contract.taxRate,
          startDate: contract.startDate,
          endDate: contract.endDate ?? '',
          autoRenew: contract.autoRenew,
          billingMethod: contract.billingMethod,
          notes: contract.notes ?? '',
        }
      : {
          clientId: '',
          websiteId: '',
          planId: '',
          description: 'Website annual maintenance',
          interval: 'ANNUAL',
          agreedPrice: '',
          taxType: 'CGST_SGST',
          taxRate: '18',
          startDate: businessToday(),
          endDate: '',
          autoRenew: true,
          billingMethod: 'MANUAL',
          notes: '',
        },
  });
  const [clientId, agreedPrice, taxType, taxRate] = useWatch({
    control: form.control,
    name: ['clientId', 'agreedPrice', 'taxType', 'taxRate'],
  });
  const sites = useQuery({
    queryKey: ['infra', 'client-websites', clientId],
    queryFn: () =>
      api.get<WebsiteSummaryDto[]>(`/infrastructure/websites?clientId=${clientId}&pageSize=100`),
    enabled: Boolean(clientId),
  });
  const applyPlan = (planId: string) => {
    const p = plans.data?.find((x) => x.id === planId);
    if (!p || contract) return;
    form.setValue('interval', p.interval);
    form.setValue('agreedPrice', p.price);
    form.setValue('taxType', p.taxType);
    form.setValue('taxRate', p.taxRate);
  };
  const save = useMutation({
    mutationFn: (v: ContractInput) =>
      contract
        ? api.put<ContractDto>(`/maintenance/contracts/${contract.id}`, v)
        : api.post<ContractDto>('/maintenance/contracts', v),
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: ['amc'] });
      toast.success(contract ? 'Contract updated' : `Contract ${c.contractNumber} created`);
      onSaved?.(c);
      onClose();
    },
    onError: (e) => setFormError(applyServerErrors(e, form.setError, CONTRACT_FIELDS)),
  });
  const err = form.formState.errors;
  const fixed = locked?.billing === true;
  const planReg = form.register('planId');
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
              {contract ? `Edit ${contract.contractNumber}` : 'New contract'}
            </DialogTitle>
            <DialogDescription>
              {fixed
                ? locked.reason
                : 'Each billing cycle is invoiced once: manually, or automatically when a Razorpay charge succeeds.'}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid max-h-[65vh] gap-4 overflow-y-auto sm:grid-cols-2">
            {formError && (
              <Alert tone="danger" className="sm:col-span-2">
                <AlertCircle aria-hidden />
                <span>{formError}</span>
              </Alert>
            )}
            {!contract && (
              <div className="sm:col-span-2">
                <FormField id="c-client-search" label="Find client">
                  <Input
                    type="search"
                    placeholder="Type part of the name"
                    value={clientSearch}
                    onChange={(e) => setClientSearch(e.target.value)}
                  />
                </FormField>
              </div>
            )}
            <FormField id="c-client" label="Client" required error={err.clientId?.message}>
              <select className={selectClass} disabled={fixed} {...form.register('clientId')}>
                <option value="">
                  {clients.isFetching
                    ? 'Loading…'
                    : `Choose a client (${String(clients.data?.length ?? 0)} shown)`}
                </option>
                {clientOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="c-site" label="Website" error={err.websiteId?.message}>
              <select className={selectClass} {...form.register('websiteId')}>
                <option value="">Not linked</option>
                {sites.data?.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="c-plan" label="Plan" required error={err.planId?.message}>
              <select
                className={selectClass}
                {...planReg}
                onChange={(e) => {
                  void planReg.onChange(e);
                  applyPlan(e.target.value);
                }}
              >
                <option value="">Choose a plan</option>
                {plans.data
                  ?.filter((p) => p.isActive || p.id === contract?.plan.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </FormField>
            <FormField id="c-method" label="Billing" required>
              <select className={selectClass} disabled={fixed} {...form.register('billingMethod')}>
                <option value="MANUAL">Manual invoices</option>
                <option value="RAZORPAY">Razorpay autopay</option>
              </select>
            </FormField>
            <div className="sm:col-span-2">
              <FormField
                id="c-desc"
                label="Service description (on invoices)"
                required
                error={err.description?.message}
              >
                <Input {...form.register('description')} />
              </FormField>
            </div>
            <FormField id="c-interval" label="Billing interval" required>
              <select className={selectClass} disabled={fixed} {...form.register('interval')}>
                {AMC_INTERVALS.map((i) => (
                  <option key={i} value={i}>
                    {AMC_INTERVAL_LABELS[i]}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField
              id="c-price"
              label="Agreed price per cycle (₹, before GST)"
              required
              error={err.agreedPrice?.message}
            >
              <Input
                inputMode="decimal"
                className="num text-right"
                disabled={fixed}
                {...form.register('agreedPrice')}
              />
            </FormField>
            <FormField id="c-tax" label="GST">
              <select className={selectClass} disabled={fixed} {...form.register('taxType')}>
                {TAX_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="c-rate" label="GST rate (%)" error={err.taxRate?.message}>
              <Input
                inputMode="decimal"
                className="num text-right"
                disabled={fixed || taxType === 'NONE'}
                {...form.register('taxRate')}
              />
            </FormField>
            <CycleTotal price={agreedPrice} taxType={taxType} taxRate={taxRate} />
            <FormField
              id="c-start"
              label="Start date (first cycle)"
              required
              error={err.startDate?.message}
            >
              <Input type="date" disabled={fixed} {...form.register('startDate')} />
            </FormField>
            <FormField
              id="c-end"
              label="End date"
              hint="Leave empty for an open-ended contract"
              error={err.endDate?.message}
            >
              <Input type="date" {...form.register('endDate')} />
            </FormField>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                className="size-4 accent-[var(--primary)]"
                {...form.register('autoRenew')}
              />
              Customer prefers to auto-renew (you are reminded before the end date)
            </label>
            <div className="sm:col-span-2">
              <FormField id="c-notes" label="Notes" error={err.notes?.message}>
                <textarea rows={2} className={textareaClass} {...form.register('notes')} />
              </FormField>
            </div>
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
