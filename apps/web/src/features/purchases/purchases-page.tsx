import {
  AGEING_BUCKETS,
  type AgeingReportDto,
  type PartyDto,
  type PurchaseOrderSummaryDto,
  businessToday,
} from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ClipboardCheck,
  FileInput,
  Plus,
  Receipt,
  Truck,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { Suspense, lazy, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { EmbeddedHeaderContext } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/format';
import { cn } from '@/lib/utils';

const BillsTab = lazy(async () => {
  const [{ DocumentsPage }, { BILL_CONFIG }] = await Promise.all([
    import('@/features/documents/documents-page'),
    import('@/features/documents/config'),
  ]);
  return { default: () => <DocumentsPage config={BILL_CONFIG} /> };
});
const OrdersTab = lazy(async () => ({
  default: (await import('@/features/purchases/purchase-order-pages')).PurchaseOrdersPage,
}));
const VendorsTab = lazy(async () => {
  const [{ PartiesPage }, { VENDOR_CONFIG }] = await Promise.all([
    import('@/features/parties/parties-page'),
    import('@/features/parties/config'),
  ]);
  return { default: () => <PartiesPage config={VENDOR_CONFIG} /> };
});
const PayablesTab = lazy(async () => {
  const { AgeingPage } = await import('@/features/reports/ageing-page');
  return { default: () => <AgeingPage kind="PAYABLES" /> };
});

export const PURCHASE_TABS = [
  { value: 'bills', label: 'Bills', icon: FileInput },
  { value: 'orders', label: 'Purchase orders', icon: ClipboardCheck },
  { value: 'vendors', label: 'Vendors', icon: Truck },
  { value: 'payables', label: 'Payables', icon: Receipt },
] as const;
type Tab = (typeof PURCHASE_TABS)[number]['value'];

const paise = (v: string) => Math.round(Number(v) * 100);
const rupees = (p: number) => (p / 100).toFixed(2);

/** One page for everything bought: summary, then bills, purchase orders, vendors and payables as tabs. */
export function PurchasesPage() {
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab');
  const tab: Tab = PURCHASE_TABS.some((t) => t.value === tabParam) ? (tabParam as Tab) : 'bills';

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Purchases</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Vendor bills, purchase orders, vendors and what you owe, in one place.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="secondary" className="cursor-pointer">
            <Link to="/finance/purchase-orders/new">
              <ClipboardCheck aria-hidden /> New purchase order
            </Link>
          </Button>
          <Button asChild className="cursor-pointer">
            <Link to="/finance/bills/new">
              <Plus aria-hidden /> New bill
            </Link>
          </Button>
        </div>
      </header>

      <Summary />

      <div className="rounded-2xl border border-border/70 bg-surface-raised shadow-[0_1px_2px_rgb(15_23_42/0.04),0_8px_24px_-12px_rgb(15_23_42/0.10)]">
        <div
          role="tablist"
          aria-label="Purchases"
          className="flex gap-1 overflow-x-auto border-b border-border/70 px-3 pt-3"
        >
          {PURCHASE_TABS.map((t) => {
            const active = t.value === tab;
            const Icon = t.icon;
            return (
              <button
                key={t.value}
                role="tab"
                type="button"
                aria-selected={active}
                aria-controls="purchases-panel"
                onClick={() => setParams({ tab: t.value }, { replace: true })}
                className={cn(
                  '-mb-px inline-flex shrink-0 cursor-pointer items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  active
                    ? 'border-primary text-primary'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="size-4" aria-hidden />
                {t.label}
              </button>
            );
          })}
        </div>
        <div id="purchases-panel" role="tabpanel" className="p-4 sm:p-5">
          <EmbeddedHeaderContext.Provider value>
            <Suspense fallback={<Skeleton className="h-72 rounded-xl" />}>
              {tab === 'bills' && <BillsTab />}
              {tab === 'orders' && <OrdersTab />}
              {tab === 'vendors' && <VendorsTab />}
              {tab === 'payables' && <PayablesTab />}
            </Suspense>
          </EmbeddedHeaderContext.Provider>
        </div>
      </div>
    </div>
  );
}

function Summary() {
  const payables = useQuery({
    queryKey: ['purchases', 'payables', businessToday()],
    queryFn: () => api.get<AgeingReportDto>(`/reports/payables?asOf=${businessToday()}`),
  });
  const orders = useQuery({
    queryKey: ['purchases', 'orders'],
    queryFn: () => api.list<PurchaseOrderSummaryDto>('/purchase-orders?pageSize=100'),
  });
  const vendors = useQuery({
    queryKey: ['purchases', 'vendors'],
    queryFn: () => api.list<PartyDto>('/vendors?pageSize=1'),
  });

  const t = payables.data?.totals;
  const overdue = t
    ? AGEING_BUCKETS.filter((b) => b !== 'current').reduce((s, b) => s + paise(t[b]), 0)
    : 0;
  const open = (orders.data?.data ?? []).filter((o) => o.status === 'ISSUED');
  const toBill = open.reduce((s, o) => s + paise(o.remainingToBill), 0);
  const owedTo = (payables.data?.parties ?? []).filter((p) => p.buckets.total !== '0.00').length;

  return (
    <section aria-label="Summary" className="grid grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-4">
      <div className="col-span-2 flex flex-col justify-between rounded-2xl bg-[linear-gradient(135deg,var(--primary)_0%,#174f9e_55%,var(--navy)_120%)] p-5 text-white shadow-[0_12px_32px_-12px_rgb(27_111_209/0.55)] xl:col-span-1">
        <span
          className="grid size-11 place-items-center rounded-xl bg-white text-primary"
          aria-hidden
        >
          <Wallet className="size-5" />
        </span>
        <div className="mt-4">
          <p className="text-sm font-medium text-white/85">Payables outstanding</p>
          {t ? (
            <p className="num text-[26px] font-bold leading-tight tracking-tight">
              {formatINR(t.total)}
            </p>
          ) : (
            <Skeleton className="mt-1 h-8 w-40 bg-white/20" />
          )}
          <p className="text-xs text-white/75">
            {payables.data
              ? `Owed to ${String(owedTo)} ${owedTo === 1 ? 'vendor' : 'vendors'}`
              : 'Loading…'}
          </p>
        </div>
      </div>
      <Card
        icon={AlertTriangle}
        label="Overdue"
        value={t ? formatINR(rupees(overdue)) : null}
        caption={overdue > 0 ? 'Past the bill due date' : 'Nothing overdue'}
        tone={overdue > 0 ? 'danger' : undefined}
      />
      <Card
        icon={ClipboardCheck}
        label="Open purchase orders"
        value={orders.data ? String(open.length) : null}
        caption={open.length ? `${formatINR(rupees(toBill))} still to be billed` : 'None open'}
      />
      <Card
        icon={Truck}
        label="Vendors"
        value={vendors.data ? String(vendors.data.meta?.total ?? vendors.data.data.length) : null}
        caption="Active and archived"
      />
    </section>
  );
}

function Card({
  icon: Icon,
  label,
  value,
  caption,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  value: string | null;
  caption: ReactNode;
  tone?: 'danger' | undefined;
}) {
  return (
    <div className="flex flex-col justify-between rounded-2xl border border-border/70 bg-surface-raised p-4 shadow-[0_1px_2px_rgb(15_23_42/0.04),0_8px_24px_-12px_rgb(15_23_42/0.10)] sm:p-5">
      <span
        className={cn(
          'grid size-11 place-items-center rounded-xl',
          tone === 'danger' ? 'bg-danger-soft text-danger' : 'bg-primary-soft text-primary',
        )}
        aria-hidden
      >
        <Icon className="size-5" />
      </span>
      <div className="mt-4">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        {value === null ? (
          <Skeleton className="mt-1 h-7 w-24" />
        ) : (
          <p className="num text-[22px] font-bold leading-tight tracking-tight sm:text-[26px]">
            {value}
          </p>
        )}
        <p className="text-xs text-muted-foreground">{caption}</p>
      </div>
    </div>
  );
}
