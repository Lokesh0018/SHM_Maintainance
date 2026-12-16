import { businessToday, type AgeingReportDto, AGEING_BUCKETS } from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import { HandCoins, Hourglass, Plus, ReceiptText, TrendingUp, Wallet } from 'lucide-react';
import { lazy } from 'react';
import { Link } from 'react-router';
import { Hub, HubStat, HubSummary, paise, rupees, useYearFigures } from '@/components/hub';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/format';

const ReceiptsTab = lazy(async () => ({
  default: (await import('@/features/payments/payments-page')).PaymentsPage,
}));
const ReceivablesTab = lazy(async () => {
  const { AgeingPage } = await import('@/features/reports/ageing-page');
  return { default: () => <AgeingPage kind="RECEIVABLES" /> };
});

/** Income: money received from clients, who still owes what, and this year's revenue. */
export function SalesPage() {
  const year = useYearFigures();
  const ar = useQuery({
    queryKey: ['sales', 'receivables', businessToday()],
    queryFn: () => api.get<AgeingReportDto>(`/reports/receivables?asOf=${businessToday()}`),
  });
  const t = ar.data?.totals;
  const overdue = t
    ? AGEING_BUCKETS.filter((b) => b !== 'current').reduce((s, b) => s + paise(t[b]), 0)
    : 0;
  const k = year.data?.kpis;
  return (
    <Hub
      title="Sales"
      description="Money received from clients, what is still owed, and this year's income."
      actions={
        <Button asChild className="cursor-pointer">
          <Link to="/finance/payments/new?direction=RECEIPT">
            <Plus aria-hidden /> Record receipt
          </Link>
        </Button>
      }
      summary={
        <HubSummary>
          <HubStat
            hero
            icon={HandCoins}
            label="Received this year"
            value={k ? formatINR(k.cashReceived) : null}
            caption="Client receipts into bank and cash"
          />
          <HubStat
            icon={TrendingUp}
            label="Revenue this year"
            value={k ? formatINR(k.revenue) : null}
            caption="All business lines, before tax"
          />
          <HubStat
            icon={Hourglass}
            label="Receivables"
            value={t ? formatINR(t.total) : null}
            caption={overdue > 0 ? `${rupees(overdue)} overdue` : 'Nothing overdue'}
            tone={overdue > 0 ? 'danger' : undefined}
          />
          <HubStat
            icon={Wallet}
            label="Advances held"
            value={ar.data ? formatINR(ar.data.totalAdvance) : null}
            caption="Received before billing"
          />
        </HubSummary>
      }
      tabs={[
        {
          value: 'receipts',
          label: 'Receipts',
          icon: ReceiptText,
          Component: ReceiptsTab,
          params: { direction: 'RECEIPT' },
        },
        { value: 'receivables', label: 'Receivables', icon: Hourglass, Component: ReceivablesTab },
      ]}
    />
  );
}
