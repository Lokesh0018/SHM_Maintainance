import type { RecurringRevenueDto } from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import { HandCoins, Megaphone, Repeat, TrendingUp } from 'lucide-react';
import { lazy } from 'react';
import { presetRange } from '@/components/finance/period-picker';
import { Hub, HubStat, HubSummary, lineRevenue, useYearFigures } from '@/components/hub';
import { api, toQueryString } from '@/lib/api';
import { formatINR } from '@/lib/format';

const ContractsTab = lazy(async () => ({
  default: (await import('@/features/marketing/marketing-pages')).MarketingContractsPage,
}));

const MARKETING = /marketing/i;

/** Digital marketing: fee revenue, active retainers and client ad funds. */
export function MarketingPage() {
  const year = useYearFigures();
  const range = presetRange('fy');
  const rec = useQuery({
    queryKey: ['marketing', 'recurring', range.from, range.to],
    queryFn: () =>
      api.get<RecurringRevenueDto>(`/reports/recurring-revenue${toQueryString({ ...range })}`),
  });
  const m = rec.data?.marketing;
  return (
    <Hub
      title="Digital Marketing"
      description="Fee revenue from marketing clients, active retainers and client ad funds."
      summary={
        <HubSummary>
          <HubStat
            hero
            icon={Megaphone}
            label="Marketing revenue this year"
            value={lineRevenue(year.data, MARKETING)}
            caption="Recognised management fees (ad budgets are client funds, not revenue)"
          />
          <HubStat
            icon={Repeat}
            label="Active retainers"
            value={m ? String(m.activeContracts) : null}
            caption={m ? `${formatINR(m.mrr)} per month` : undefined}
          />
          <HubStat
            icon={TrendingUp}
            label="Fees billed this year"
            value={m ? formatINR(m.invoicedTaxable) : null}
            caption="Before tax"
          />
          <HubStat
            icon={HandCoins}
            label="Collected this year"
            value={m ? formatINR(m.collected) : null}
          />
        </HubSummary>
      }
      tabs={[{ value: 'contracts', label: 'Contracts', icon: Megaphone, Component: ContractsTab }]}
    />
  );
}
