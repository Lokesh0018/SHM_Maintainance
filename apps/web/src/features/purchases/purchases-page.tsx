import {
  AGEING_BUCKETS,
  businessToday,
  type AgeingReportDto,
  type PartyDto,
  type PurchaseOrderSummaryDto,
} from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import { ClipboardCheck, FileInput, Plus, Receipt, ReceiptText, Truck, Wallet } from 'lucide-react';
import { lazy } from 'react';
import { Link } from 'react-router';
import { Hub, HubStat, HubSummary, paise, rupees, useYearFigures } from '@/components/hub';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/format';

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
const PaymentsTab = lazy(async () => ({
  default: (await import('@/features/payments/payments-page')).PaymentsPage,
}));
const PayablesTab = lazy(async () => {
  const { AgeingPage } = await import('@/features/reports/ageing-page');
  return { default: () => <AgeingPage kind="PAYABLES" /> };
});

/** Expenses and purchases: bills, purchase orders, vendors, vendor payments and what is owed. */
export function PurchasesPage() {
  const year = useYearFigures();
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
  const k = year.data?.kpis;

  return (
    <Hub
      title="Expenses & Purchases"
      description="Vendor bills, purchase orders, vendors, payments made and what you still owe."
      actions={
        <>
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
        </>
      }
      summary={
        <HubSummary>
          <HubStat
            hero
            icon={Receipt}
            label="Expenses this year"
            value={k ? formatINR(k.expenses) : null}
            caption="Recognised from bills, before tax"
          />
          <HubStat
            icon={Wallet}
            label="Payables outstanding"
            value={t ? formatINR(t.total) : null}
            caption={overdue > 0 ? `${rupees(overdue)} overdue` : 'Nothing overdue'}
            tone={overdue > 0 ? 'danger' : undefined}
          />
          <HubStat
            icon={ClipboardCheck}
            label="Open purchase orders"
            value={orders.data ? String(open.length) : null}
            caption={open.length ? `${rupees(toBill)} still to be billed` : 'None open'}
          />
          <HubStat
            icon={Truck}
            label="Vendors"
            value={
              vendors.data ? String(vendors.data.meta?.total ?? vendors.data.data.length) : null
            }
            caption={k ? `${formatINR(k.cashPaid)} paid this year` : undefined}
          />
        </HubSummary>
      }
      tabs={[
        { value: 'bills', label: 'Bills', icon: FileInput, Component: BillsTab },
        { value: 'orders', label: 'Purchase orders', icon: ClipboardCheck, Component: OrdersTab },
        { value: 'vendors', label: 'Vendors', icon: Truck, Component: VendorsTab },
        {
          value: 'payments',
          label: 'Payments made',
          icon: ReceiptText,
          Component: PaymentsTab,
          params: { direction: 'DISBURSEMENT' },
        },
        { value: 'payables', label: 'Payables', icon: Wallet, Component: PayablesTab },
      ]}
    />
  );
}
