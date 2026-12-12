import { zodResolver } from '@hookform/resolvers/zod';
import {
  CAMPAIGN_PLATFORMS,
  CAMPAIGN_STATUSES,
  CONTRACT_LIFECYCLE,
  FEE_INTERVALS,
  MARKETING_SERVICES,
  MARKETING_SERVICE_LABELS,
  PERMISSIONS,
  businessToday,
  marketingContractInputSchema,
  type BankAccountDto,
  type CampaignDto,
  type ClientFundTxnDto,
  type MarketingContractInput,
  type MarketingDto,
  type MarketingSummaryDto,
} from '@businessos/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  FileText,
  Loader2,
  Megaphone,
  Pencil,
  Plus,
  Search,
  Undo2,
  Wallet,
} from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { ClientPicker } from '@/components/client-picker';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { KpiTile } from '@/components/finance/kpi-tile';
import { Money } from '@/components/finance/money';
import { FormField } from '@/components/form-field';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api, toQueryString } from '@/lib/api';
import { applyServerErrors } from '@/lib/forms';
import { formatDate } from '@/lib/format';
import { TAX_OPTIONS } from '@/features/amc/common';
import { CostPanel } from '@/features/costs/cost-panel';
import { SimpleDialog, selectClass, textareaClass } from '@/features/projects/forms';

const INTERVAL_LABEL: Record<(typeof FEE_INTERVALS)[number], string> = {
  ONE_TIME: 'One-time',
  MONTHLY: 'Monthly',
  QUARTERLY: 'Quarterly',
  ANNUAL: 'Annual',
};
const STATUS_LABEL: Record<(typeof CONTRACT_LIFECYCLE)[number], string> = {
  ACTIVE: 'Active',
  PAUSED: 'Paused',
  ENDED: 'Ended',
};
const FIELDS = [
  'clientId',
  'packageName',
  'services',
  'serviceFee',
  'feeInterval',
  'taxType',
  'taxRate',
  'adBudget',
  'startDate',
  'endDate',
  'renewalDate',
  'status',
  'notes',
] as const;

function ContractDialog({
  contract,
  onClose,
  onSaved,
}: {
  contract: MarketingDto | null;
  onClose: () => void;
  onSaved?: (c: MarketingDto) => void;
}) {
  const qc = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<MarketingContractInput>({
    resolver: zodResolver(marketingContractInputSchema),
    defaultValues: contract
      ? {
          clientId: contract.client.id,
          packageName: contract.packageName,
          services: contract.services,
          serviceFee: contract.serviceFee,
          feeInterval: contract.feeInterval,
          taxType: contract.taxType,
          taxRate: contract.taxRate,
          adBudget: contract.adBudget,
          startDate: contract.startDate,
          endDate: contract.endDate ?? '',
          renewalDate: contract.renewalDate ?? '',
          status: contract.status,
          notes: contract.notes ?? '',
        }
      : {
          clientId: '',
          packageName: '',
          services: ['SEO'],
          serviceFee: '',
          feeInterval: 'MONTHLY',
          taxType: 'CGST_SGST',
          taxRate: '18',
          adBudget: '0',
          startDate: businessToday(),
          endDate: '',
          renewalDate: '',
          status: 'ACTIVE',
          notes: '',
        },
  });
  const taxType = useWatch({ control: form.control, name: 'taxType' });
  const save = useMutation({
    mutationFn: (v: MarketingContractInput) =>
      contract
        ? api.put<MarketingDto>(`/marketing/contracts/${contract.id}`, v)
        : api.post<MarketingDto>('/marketing/contracts', v),
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: ['marketing'] });
      toast.success(contract ? 'Contract updated' : `Contract ${c.contractNumber} created`);
      onSaved?.(c);
      onClose();
    },
    onError: (e) => setFormError(applyServerErrors(e, form.setError, FIELDS)),
  });
  const err = form.formState.errors;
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
              {contract ? `Edit ${contract.contractNumber}` : 'New marketing contract'}
            </DialogTitle>
            <DialogDescription>
              The service fee is your revenue. The advertising budget is the client&apos;s money and
              is tracked separately as client funds.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid max-h-[65vh] gap-4 overflow-y-auto sm:grid-cols-2">
            {formError && (
              <Alert tone="danger" className="sm:col-span-2">
                <AlertCircle aria-hidden />
                <span>{formError}</span>
              </Alert>
            )}
            <FormField id="m-client" label="Client" required error={err.clientId?.message}>
              <Controller
                control={form.control}
                name="clientId"
                render={({ field }) => (
                  <ClientPicker
                    id="m-client"
                    value={field.value}
                    onChange={field.onChange}
                    current={contract?.client}
                  />
                )}
              />
            </FormField>
            <FormField id="m-package" label="Package" required error={err.packageName?.message}>
              <Input {...form.register('packageName')} />
            </FormField>
            <fieldset className="sm:col-span-2">
              <legend className="mb-1.5 text-sm font-medium">Services</legend>
              <Controller
                control={form.control}
                name="services"
                render={({ field }) => (
                  <div className="flex flex-wrap gap-3">
                    {MARKETING_SERVICES.map((s) => (
                      <label key={s} className="flex items-center gap-1.5 text-sm">
                        <input
                          type="checkbox"
                          className="size-4 accent-[var(--primary)]"
                          checked={field.value.includes(s)}
                          onChange={(e) =>
                            field.onChange(
                              e.target.checked
                                ? [...field.value, s]
                                : field.value.filter((x) => x !== s),
                            )
                          }
                        />
                        {MARKETING_SERVICE_LABELS[s]}
                      </label>
                    ))}
                  </div>
                )}
              />
              {err.services?.message && (
                <p className="mt-1 text-xs text-danger">{err.services.message}</p>
              )}
            </fieldset>
            <FormField
              id="m-fee"
              label="Service fee (₹, before GST)"
              required
              error={err.serviceFee?.message}
            >
              <Input
                inputMode="decimal"
                className="num text-right"
                {...form.register('serviceFee')}
              />
            </FormField>
            <FormField id="m-interval" label="Fee billed" required>
              <select className={selectClass} {...form.register('feeInterval')}>
                {FEE_INTERVALS.map((i) => (
                  <option key={i} value={i}>
                    {INTERVAL_LABEL[i]}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="m-tax" label="GST on fees">
              <select className={selectClass} {...form.register('taxType')}>
                {TAX_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="m-rate" label="GST rate (%)" error={err.taxRate?.message}>
              <Input
                inputMode="decimal"
                className="num text-right"
                disabled={taxType === 'NONE'}
                {...form.register('taxRate')}
              />
            </FormField>
            <FormField
              id="m-budget"
              label="Client ad budget (₹)"
              required
              hint="A plan; money is recorded when the client sends it"
              error={err.adBudget?.message}
            >
              <Input
                inputMode="decimal"
                className="num text-right"
                {...form.register('adBudget')}
              />
            </FormField>
            <FormField id="m-status" label="Status" required>
              <select className={selectClass} {...form.register('status')}>
                {CONTRACT_LIFECYCLE.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="m-start" label="Start date" required error={err.startDate?.message}>
              <Input type="date" {...form.register('startDate')} />
            </FormField>
            <FormField id="m-end" label="End date" error={err.endDate?.message}>
              <Input type="date" {...form.register('endDate')} />
            </FormField>
            <FormField
              id="m-renew"
              label="Renewal date"
              hint="Reminded 30 days before"
              error={err.renewalDate?.message}
            >
              <Input type="date" {...form.register('renewalDate')} />
            </FormField>
            <div className="sm:col-span-2">
              <FormField id="m-notes" label="Notes" error={err.notes?.message}>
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

export function MarketingContractsPage() {
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.MARKETING_WRITE);
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const q = useQuery({
    queryKey: ['marketing', 'list', search],
    queryFn: () =>
      api.list<MarketingSummaryDto>(
        `/marketing/contracts${toQueryString({ pageSize: 100, q: search })}`,
      ),
    placeholderData: keepPreviousData,
  });
  const recon = useQuery({
    queryKey: ['marketing', 'recon'],
    queryFn: () =>
      api.get<{ ledgerBalance: string; contractBalances: string; difference: string }>(
        '/marketing/client-funds/reconciliation',
      ),
  });
  return (
    <>
      <PageHeader
        title="Digital Marketing"
        description="Service fees are revenue. Client advertising money is held for the client and never counted as revenue."
        actions={
          canWrite && (
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden /> New contract
            </Button>
          )
        }
      />
      {recon.data && (
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <KpiTile
            label="Client funds held (ledger)"
            value={recon.data.ledgerBalance}
            hint="Liability, not revenue"
          />
          <KpiTile label="Sum of contract balances" value={recon.data.contractBalances} />
          <KpiTile
            label="Difference"
            value={recon.data.difference}
            {...(recon.data.difference !== '0.00' ? { tone: 'negative' as const } : {})}
            hint={recon.data.difference === '0.00' ? 'Reconciled' : 'Investigate'}
          />
        </div>
      )}
      <Card>
        <div className="border-b px-4 py-3">
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              aria-label="Search contracts"
              placeholder="Number, package or client"
              className="pl-8"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        {q.isPending ? (
          <div className="p-4">
            <Skeleton className="h-24" />
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.data.length === 0 ? (
          <EmptyState
            icon={<Megaphone className="size-5" aria-hidden />}
            title="No marketing contracts"
            description="Create a contract with its service fee and the client's advertising budget."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Contract</th>
                  <th className="px-4 py-2.5 text-right font-medium">Fee</th>
                  <th className="hidden px-4 py-2.5 text-right font-medium md:table-cell">
                    Fees invoiced
                  </th>
                  <th className="hidden px-4 py-2.5 text-right font-medium md:table-cell">
                    Fees outstanding
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium">Client funds held</th>
                  <th className="hidden px-4 py-2.5 font-medium lg:table-cell">Renewal</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {q.data.data.map((c) => (
                  <tr key={c.id} className="hover:bg-muted/30">
                    <td className="px-4 py-2.5">
                      <Link
                        to={`/marketing/contracts/${c.id}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {c.client.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        <span className="num">{c.contractNumber}</span> · {c.packageName} ·{' '}
                        {c.services.map((s) => MARKETING_SERVICE_LABELS[s]).join(', ')}
                      </span>
                      {c.status !== 'ACTIVE' && (
                        <Badge className="mt-1">{STATUS_LABEL[c.status]}</Badge>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Money value={c.serviceFee} />
                      <span className="block text-xs text-muted-foreground">
                        {INTERVAL_LABEL[c.feeInterval]}
                      </span>
                    </td>
                    <td className="hidden px-4 py-2.5 text-right md:table-cell">
                      <Money value={c.fees.invoiced} />
                    </td>
                    <td className="hidden px-4 py-2.5 text-right md:table-cell">
                      <Money value={c.fees.outstanding} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Money value={c.funds.balance} />
                      <span className="block text-xs text-muted-foreground">
                        of {c.funds.budget} budget
                      </span>
                    </td>
                    <td className="num hidden px-4 py-2.5 lg:table-cell">
                      {c.renewalDate ? formatDate(c.renewalDate) : '–'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {creating && (
        <ContractDialog
          contract={null}
          onClose={() => setCreating(false)}
          onSaved={(c) => void navigate(`/marketing/contracts/${c.id}`)}
        />
      )}
    </>
  );
}

const FUND_LABEL: Record<ClientFundTxnDto['type'], string> = {
  DEPOSIT: 'Received from client',
  SPEND: 'Spent on ads',
  REFUND: 'Refunded to client',
};

export function MarketingContractPage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.MARKETING_WRITE);
  const canInvoice = canWrite && hasPermission(user, PERMISSIONS.SALES_POST);
  const canFunds = canWrite && hasPermission(user, PERMISSIONS.PAYMENTS_WRITE);
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<
    | { kind: 'edit' }
    | { kind: 'fee' }
    | { kind: 'fund'; type: ClientFundTxnDto['type'] }
    | { kind: 'campaign'; campaign: CampaignDto | null }
    | null
  >(null);
  const [voiding, setVoiding] = useState<ClientFundTxnDto | null>(null);
  const q = useQuery({
    queryKey: ['marketing', 'detail', id],
    queryFn: () => api.get<MarketingDto>(`/marketing/contracts/${id}`),
  });
  const banks = useQuery({
    queryKey: ['bank-accounts'],
    queryFn: () => api.get<BankAccountDto[]>('/bank-accounts'),
    enabled: canFunds,
  });
  const refresh = () => qc.invalidateQueries();
  const voidTxn = useMutation({
    mutationFn: (reason: string) =>
      api.post(`/marketing/client-funds/${voiding?.id ?? ''}/void`, {
        reason,
        date: businessToday(),
      }),
    onSuccess: () => {
      void refresh();
      setVoiding(null);
      toast.success('Transaction voided');
    },
  });
  if (q.isPending)
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-64" />
      </div>
    );
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const c = q.data;
  const bankOptions = (banks.data ?? [])
    .filter((b) => b.isActive)
    .map((b) => ({ value: b.id, label: b.name }));
  return (
    <>
      <PageHeader
        title={c.client.name}
        description={`${c.contractNumber} · ${c.packageName} · ${c.services.map((s) => MARKETING_SERVICE_LABELS[s]).join(', ')}`}
        actions={
          canWrite && (
            <Button variant="secondary" onClick={() => setDialog({ kind: 'edit' })}>
              <Pencil aria-hidden /> Edit
            </Button>
          )
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <FileText className="size-4 text-muted-foreground" aria-hidden /> Service fees
              (revenue)
            </CardTitle>
            {canInvoice && c.status !== 'ENDED' && (
              <Button size="sm" onClick={() => setDialog({ kind: 'fee' })}>
                <Plus aria-hidden /> Invoice fee
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-3">
            <dl className="grid grid-cols-3 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Fee</dt>
                <dd>
                  <Money value={c.serviceFee} />{' '}
                  <span className="text-xs">{INTERVAL_LABEL[c.feeInterval]}</span>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Invoiced</dt>
                <dd>
                  <Money value={c.fees.invoiced} />
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Outstanding</dt>
                <dd>
                  <Money value={c.fees.outstanding} />
                </dd>
              </div>
            </dl>
            <ul className="divide-y rounded-md border text-sm">
              {c.feeInvoices.length === 0 && (
                <li className="px-3 py-2 text-muted-foreground">No fee invoices yet.</li>
              )}
              {c.feeInvoices.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="min-w-0">
                    <Link
                      to={`/finance/invoices/${i.id}`}
                      className="num text-primary hover:underline"
                    >
                      {i.number}
                    </Link>
                    <span className="block truncate text-xs text-muted-foreground">
                      {formatDate(i.date)} · {i.label}
                    </span>
                  </span>
                  <span className="text-right">
                    <Money value={i.total} />
                    <span className="num block text-xs text-muted-foreground">paid {i.paid}</span>
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <Wallet className="size-4 text-muted-foreground" aria-hidden /> Client ad funds (held,
              not revenue)
            </CardTitle>
            {canFunds && (
              <span className="flex flex-wrap gap-1">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setDialog({ kind: 'fund', type: 'DEPOSIT' })}
                >
                  <ArrowDownLeft aria-hidden /> Received
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setDialog({ kind: 'fund', type: 'SPEND' })}
                >
                  <ArrowUpRight aria-hidden /> Ad spend
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setDialog({ kind: 'fund', type: 'REFUND' })}
                >
                  <Undo2 aria-hidden /> Refund
                </Button>
              </span>
            )}
          </CardHeader>
          <CardContent className="space-y-3">
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              {(
                [
                  ['Budget', c.funds.budget],
                  ['Received', c.funds.deposited],
                  ['Spent', c.funds.spent],
                  ['Balance held', c.funds.balance],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className={label === 'Balance held' ? 'font-semibold' : ''}>
                    <Money value={value} dashZero={false} />
                  </dd>
                </div>
              ))}
            </dl>
            <ul className="divide-y rounded-md border text-sm">
              {c.fundTransactions.length === 0 && (
                <li className="px-3 py-2 text-muted-foreground">Nothing received yet.</li>
              )}
              {c.fundTransactions.map((t) => (
                <li
                  key={t.id}
                  className={`flex items-center gap-2 px-3 py-2 ${t.status === 'VOID' ? 'text-muted-foreground line-through' : ''}`}
                >
                  <span className="min-w-0 flex-1">
                    {FUND_LABEL[t.type]}
                    <span className="block text-xs text-muted-foreground">
                      <span className="num">{t.number}</span> · {formatDate(t.date)} ·{' '}
                      {t.bankAccountName}
                      {t.campaignName && ` · ${t.campaignName}`}
                      {t.reference && ` · ${t.reference}`}
                    </span>
                  </span>
                  <Money value={t.type === 'DEPOSIT' ? t.amount : `-${t.amount}`} />
                  {canFunds && t.status === 'POSTED' && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Void ${t.number}`}
                      onClick={() => setVoiding(t)}
                    >
                      <Ban />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <Megaphone className="size-4 text-muted-foreground" aria-hidden /> Campaigns
            </CardTitle>
            {canWrite && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setDialog({ kind: 'campaign', campaign: null })}
              >
                <Plus aria-hidden /> Add
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {c.campaigns.length === 0 ? (
              <p className="text-sm text-muted-foreground">No campaigns yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {c.campaigns.map((x) => (
                  <li key={x.id} className="flex items-center justify-between gap-2">
                    <span>
                      {x.name} <Badge className="ml-1">{x.platform.toLowerCase()}</Badge>
                      <span className="block text-xs text-muted-foreground">
                        {x.status.toLowerCase()}
                        {x.startDate && ` · ${formatDate(x.startDate)}`}
                        {x.endDate && ` – ${formatDate(x.endDate)}`}
                      </span>
                    </span>
                    <span className="text-right">
                      <Money value={x.spent} dashZero={false} />
                      <span className="num block text-xs text-muted-foreground">of {x.budget}</span>
                    </span>
                    {canWrite && (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Edit ${x.name}`}
                        onClick={() => setDialog({ kind: 'campaign', campaign: x })}
                      >
                        <Pencil />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <CostPanel
          targetType="MARKETING_CONTRACT"
          targetId={c.id}
          costs={c.costs}
          canWrite={canWrite}
          title="Agency and vendor costs"
        />
      </div>

      {dialog?.kind === 'edit' && <ContractDialog contract={c} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'fee' && (
        <SimpleDialog
          title="Invoice the service fee"
          description="Only the fee is invoiced. Advertising money is recorded under client funds."
          fields={[
            {
              name: 'periodLabel',
              label: 'Period',
              required: true,
              hint: 'e.g. January 2027',
              wide: true,
            },
            { name: 'amount', label: 'Amount (₹, before GST)', kind: 'money', required: true },
            { name: 'issueDate', label: 'Invoice date', kind: 'date', required: true },
            { name: 'dueDate', label: 'Due date', kind: 'date', required: true },
          ]}
          initial={{
            periodLabel: '',
            amount: c.serviceFee,
            issueDate: businessToday(),
            dueDate: businessToday(),
          }}
          submitLabel="Issue invoice"
          onSubmit={async (v) => {
            await api.post(`/marketing/contracts/${id}/fee-invoices`, v);
            toast.success('Fee invoiced');
            void refresh();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'fund' && (
        <SimpleDialog
          title={FUND_LABEL[dialog.type]}
          description={
            dialog.type === 'DEPOSIT'
              ? 'Money the client sends for advertising. Held as a liability (Client Funds Held), not revenue.'
              : `Paid from the client's balance of ${c.funds.balance}. It cannot go below zero.`
          }
          fields={[
            { name: 'date', label: 'Date', kind: 'date', required: true },
            { name: 'amount', label: 'Amount (₹)', kind: 'money', required: true },
            {
              name: 'bankAccountId',
              label: dialog.type === 'DEPOSIT' ? 'Received into' : 'Paid from',
              kind: 'select',
              required: true,
              options: [{ value: '', label: 'Choose an account' }, ...bankOptions],
            },
            {
              name: 'campaignId',
              label: 'Campaign',
              kind: 'select',
              options: [
                { value: '', label: 'Not linked' },
                ...c.campaigns.map((x) => ({ value: x.id, label: x.name })),
              ],
            },
            { name: 'reference', label: 'Reference', wide: true },
          ]}
          initial={{
            date: businessToday(),
            amount: '',
            bankAccountId: '',
            campaignId: '',
            reference: '',
            notes: '',
          }}
          submitLabel="Record"
          onSubmit={async (v) => {
            await api.post(`/marketing/contracts/${id}/client-funds`, { ...v, type: dialog.type });
            toast.success('Recorded');
            void refresh();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'campaign' && (
        <SimpleDialog
          title={dialog.campaign ? 'Edit campaign' : 'Add campaign'}
          fields={[
            { name: 'name', label: 'Campaign', required: true, wide: true },
            {
              name: 'platform',
              label: 'Platform',
              kind: 'select',
              required: true,
              options: CAMPAIGN_PLATFORMS.map((p) => ({
                value: p,
                label: p.charAt(0) + p.slice(1).toLowerCase(),
              })),
            },
            {
              name: 'status',
              label: 'Status',
              kind: 'select',
              required: true,
              options: CAMPAIGN_STATUSES.map((p) => ({
                value: p,
                label: p.charAt(0) + p.slice(1).toLowerCase(),
              })),
            },
            { name: 'startDate', label: 'Start', kind: 'date' },
            { name: 'endDate', label: 'End', kind: 'date' },
            { name: 'budget', label: 'Budget (₹)', kind: 'money', required: true },
          ]}
          initial={{
            name: dialog.campaign?.name ?? '',
            platform: dialog.campaign?.platform ?? 'GOOGLE',
            status: dialog.campaign?.status ?? 'PLANNED',
            startDate: dialog.campaign?.startDate ?? '',
            endDate: dialog.campaign?.endDate ?? '',
            budget: dialog.campaign?.budget ?? '0',
          }}
          onSubmit={async (v) => {
            await (dialog.campaign
              ? api.put(`/marketing/contracts/${id}/campaigns/${dialog.campaign.id}`, v)
              : api.post(`/marketing/contracts/${id}/campaigns`, v));
            void refresh();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      <ConfirmDialog
        open={voiding !== null}
        onOpenChange={(o) => !o && setVoiding(null)}
        title={`Void ${voiding?.number ?? ''}?`}
        description="Posts an exact reversal dated today. A deposit cannot be voided while its money has been spent."
        confirmLabel="Void"
        tone="danger"
        requireReason
        pending={voidTxn.isPending}
        error={voidTxn.error instanceof ApiError ? voidTxn.error.message : null}
        onConfirm={(reason) => voidTxn.mutate(reason)}
      />
    </>
  );
}
