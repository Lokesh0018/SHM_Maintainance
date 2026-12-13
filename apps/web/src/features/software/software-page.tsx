import {
  PAYMENT_CHANNELS,
  PERMISSIONS,
  SOFTWARE_INTERVALS,
  SOFTWARE_STATUSES,
  businessToday,
  type AccountDto,
  type PartyDto,
  type SoftwareDto,
  type SoftwareRegisterDto,
} from '@businessos/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppWindow, Pencil, Plus, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { KpiTile } from '@/components/finance/kpi-tile';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useAccounts } from '@/features/finance/api';
import { SimpleDialog } from '@/features/projects/forms';

const label = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace('_', ' ');

export function SoftwarePage() {
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.SOFTWARE_WRITE);
  const canBill = canWrite && hasPermission(user, PERMISSIONS.PURCHASES_WRITE);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const accounts = useAccounts();
  const [dialog, setDialog] = useState<
    { kind: 'edit'; item: SoftwareDto | null } | { kind: 'renew'; item: SoftwareDto } | null
  >(null);
  const q = useQuery({
    queryKey: ['software'],
    queryFn: () => api.get<SoftwareRegisterDto>('/software-subscriptions'),
  });
  const vendors = useQuery({
    queryKey: ['/vendors', 'software-options'],
    queryFn: () => api.get<PartyDto[]>('/vendors?status=ACTIVE&pageSize=100'),
    enabled: canWrite,
  });
  const expenseAccounts = (accounts.data ?? []).filter(
    (a: AccountDto) => !a.isGroup && a.isActive && a.accountType === 'EXPENSE',
  );
  return (
    <>
      <PageHeader
        title="Software Subscriptions"
        description="Company tools with their recurring cost in INR. Spend is recorded through vendor bills linked here."
        actions={
          canWrite && (
            <Button onClick={() => setDialog({ kind: 'edit', item: null })}>
              <Plus aria-hidden /> Add subscription
            </Button>
          )
        }
      />
      {q.data && (
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <KpiTile
            label="Monthly run-rate (active)"
            value={q.data.totals.monthlyInr}
            hint={`${String(q.data.totals.activeCount)} active subscriptions`}
          />
          <KpiTile label="Annualised (active)" value={q.data.totals.annualInr} />
          <KpiTile
            label="Billed in the last 12 months"
            value={q.data.totals.billed12m}
            hint="Recorded bills linked to subscriptions"
          />
        </div>
      )}
      <Card>
        {q.isPending ? (
          <div className="p-4">
            <Skeleton className="h-24" />
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.items.length === 0 ? (
          <EmptyState
            icon={<AppWindow className="size-5" aria-hidden />}
            title="No subscriptions yet"
            description="Add Claude, ChatGPT, Astra and the other tools the company pays for."
          />
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Tool</th>
                <th className="px-4 py-2.5 text-right font-medium">Price</th>
                <th className="px-4 py-2.5 text-right font-medium">Per month (₹)</th>
                <th className="hidden px-4 py-2.5 text-right font-medium md:table-cell">
                  Per year (₹)
                </th>
                <th className="px-4 py-2.5 font-medium">Renews</th>
                {canWrite && <th className="w-20" />}
              </tr>
            </thead>
            <tbody className="divide-y">
              {q.data.items.map((s) => (
                <tr key={s.id} className={s.status !== 'ACTIVE' ? 'text-muted-foreground' : ''}>
                  <td className="px-4 py-2.5">
                    <span className="font-medium">
                      {s.provider} {s.product}
                    </span>
                    {s.status !== 'ACTIVE' && <Badge className="ml-2">{label(s.status)}</Badge>}
                    <span className="block text-xs text-muted-foreground">
                      {[s.plan, s.accountOwner, label(s.paymentMethod), s.project?.name]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </td>
                  <td className="num px-4 py-2.5 text-right">
                    {s.currency} {s.amount}
                    <span className="block text-xs text-muted-foreground">
                      {label(s.billingInterval)}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Money value={s.monthlyInr} />
                  </td>
                  <td className="hidden px-4 py-2.5 text-right md:table-cell">
                    <Money value={s.annualInr} />
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="num">{formatDate(s.renewalDate)}</span>
                    {s.status === 'ACTIVE' && (
                      <Badge
                        tone={
                          s.daysToRenewal < 0
                            ? 'danger'
                            : s.daysToRenewal <= 7
                              ? 'warning'
                              : 'neutral'
                        }
                        className="ml-2"
                      >
                        {s.daysToRenewal < 0
                          ? `${String(-s.daysToRenewal)}d overdue`
                          : `${String(s.daysToRenewal)}d`}
                      </Badge>
                    )}
                  </td>
                  {canWrite && (
                    <td className="px-2 text-right">
                      {s.status !== 'CANCELLED' && (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Renew ${s.product}`}
                          onClick={() => setDialog({ kind: 'renew', item: s })}
                        >
                          <RefreshCw />
                        </Button>
                      )}
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Edit ${s.product}`}
                        onClick={() => setDialog({ kind: 'edit', item: s })}
                      >
                        <Pencil />
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {dialog?.kind === 'edit' && (
        <SimpleDialog
          title={dialog.item ? `Edit ${dialog.item.product}` : 'Add software subscription'}
          fields={[
            { name: 'provider', label: 'Provider', required: true },
            { name: 'product', label: 'Product', required: true },
            { name: 'plan', label: 'Plan' },
            { name: 'accountOwner', label: 'Account owner' },
            { name: 'amount', label: 'Price per interval', kind: 'money', required: true },
            { name: 'currency', label: 'Currency (INR, USD…)', required: true },
            { name: 'amountInr', label: 'Charged in INR (if not INR)', kind: 'money' },
            {
              name: 'billingInterval',
              label: 'Billing',
              kind: 'select',
              options: SOFTWARE_INTERVALS.map((i) => ({ value: i, label: label(i) })),
            },
            { name: 'startDate', label: 'Started', kind: 'date', required: true },
            { name: 'renewalDate', label: 'Next renewal', kind: 'date', required: true },
            {
              name: 'paymentMethod',
              label: 'Paid by',
              kind: 'select',
              options: PAYMENT_CHANNELS.map((p) => ({ value: p, label: label(p) })),
            },
            {
              name: 'vendorId',
              label: 'Vendor (for bills)',
              kind: 'select',
              options: [
                { value: '', label: 'Not set' },
                ...(vendors.data ?? []).map((v) => ({ value: v.id, label: v.name })),
              ],
            },
            {
              name: 'status',
              label: 'Status',
              kind: 'select',
              options: SOFTWARE_STATUSES.map((st) => ({ value: st, label: label(st) })),
            },
            {
              name: 'autoRenew',
              label: 'Auto-renews',
              kind: 'select',
              options: [
                { value: 'true', label: 'Yes' },
                { value: 'false', label: 'No' },
              ],
            },
            { name: 'notes', label: 'Notes', kind: 'textarea', wide: true },
          ]}
          initial={{
            provider: dialog.item?.provider ?? '',
            product: dialog.item?.product ?? '',
            plan: dialog.item?.plan ?? '',
            accountOwner: dialog.item?.accountOwner ?? '',
            amount: dialog.item?.amount ?? '',
            currency: dialog.item?.currency ?? 'INR',
            amountInr: dialog.item && dialog.item.currency !== 'INR' ? dialog.item.amountInr : '',
            billingInterval: dialog.item?.billingInterval ?? 'MONTHLY',
            startDate: dialog.item?.startDate ?? businessToday(),
            renewalDate: dialog.item?.renewalDate ?? businessToday(),
            paymentMethod: dialog.item?.paymentMethod ?? 'CARD',
            vendorId: dialog.item?.vendor?.id ?? '',
            status: dialog.item?.status ?? 'ACTIVE',
            autoRenew: String(dialog.item?.autoRenew ?? true),
            notes: dialog.item?.notes ?? '',
          }}
          onSubmit={async (v) => {
            const body = {
              ...v,
              currency: v.currency?.toUpperCase(),
              autoRenew: v.autoRenew === 'true',
              verticalId: dialog.item?.verticalId ?? '',
              projectId: dialog.item?.project?.id ?? '',
            };
            await (dialog.item
              ? api.put(`/software-subscriptions/${dialog.item.id}`, body)
              : api.post('/software-subscriptions', body));
            void qc.invalidateQueries({ queryKey: ['software'] });
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'renew' && (
        <SimpleDialog
          title={`Renew ${dialog.item.provider} ${dialog.item.product}`}
          description={`Moves the renewal date one ${dialog.item.billingInterval.toLowerCase()} interval forward. Optionally creates a draft bill for ₹${dialog.item.amountInr}.`}
          fields={[
            { name: 'renewedOn', label: 'Renewed on', kind: 'date', required: true },
            ...(canBill && dialog.item.vendor
              ? [
                  {
                    name: 'createBill',
                    label: 'Create draft bill',
                    kind: 'select' as const,
                    options: [
                      { value: 'true', label: 'Yes' },
                      { value: 'false', label: 'No' },
                    ],
                  },
                  { name: 'vendorBillNumber', label: "Vendor's invoice number" },
                  {
                    name: 'expenseAccountId',
                    label: 'Expense account',
                    kind: 'select' as const,
                    options: [
                      { value: '', label: 'Choose' },
                      ...expenseAccounts.map((a) => ({
                        value: a.id,
                        label: `${a.code} ${a.name}`,
                      })),
                    ],
                  },
                ]
              : []),
          ]}
          initial={{
            renewedOn: businessToday(),
            createBill: 'false',
            vendorBillNumber: '',
            expenseAccountId: expenseAccounts.find((a) => a.code === '5010')?.id ?? '',
          }}
          submitLabel="Record renewal"
          onSubmit={async (v) => {
            const r = await api.post<{ billId: string | null }>(
              `/software-subscriptions/${dialog.item.id}/renew`,
              { ...v, createBill: v.createBill === 'true' },
            );
            void qc.invalidateQueries();
            toast.success('Renewal recorded');
            if (r.billId) void navigate(`/finance/bills/${r.billId}`);
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
