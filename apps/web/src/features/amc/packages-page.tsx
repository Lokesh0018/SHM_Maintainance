import type { RecurringRevenueDto } from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarSync,
  ClipboardList,
  FileSignature,
  HandCoins,
  Package,
  Repeat,
} from 'lucide-react';
import { lazy } from 'react';
import { presetRange } from '@/components/finance/period-picker';
import { Hub, HubStat, HubSummary } from '@/components/hub';
import { api, toQueryString } from '@/lib/api';
import { formatINR } from '@/lib/format';

const ContractsTab = lazy(async () => ({
  default: (await import('@/features/amc/contracts-page')).ContractsPage,
}));
const PlansTab = lazy(async () => ({
  default: (await import('@/features/amc/plans-page')).PlansPage,
}));

/** Website and app maintenance packages: plans, client subscriptions and recurring income. */
export function PackagesPage() {
  const range = presetRange('fy');
  const q = useQuery({
    queryKey: ['packages', 'recurring', range.from, range.to],
    queryFn: () =>
      api.get<RecurringRevenueDto>(`/reports/recurring-revenue${toQueryString({ ...range })}`),
  });
  const a = q.data?.amc;
  return (
    <Hub
      title="Packages"
      description="Website and app maintenance packages: plans, client subscriptions and recurring income."
      summary={
        <HubSummary>
          <HubStat
            hero
            icon={Repeat}
            label="Recurring income per year"
            value={a ? formatINR(a.arr) : null}
            caption="Active packages, before tax"
          />
          <HubStat
            icon={Package}
            label="Active packages"
            value={a ? String(a.activeContracts) : null}
            caption={
              a
                ? a.byMethod
                    .map(
                      (m) =>
                        `${String(m.contracts)} ${m.method === 'RAZORPAY' ? 'auto-billed' : 'manual'}`,
                    )
                    .join(' · ') || 'None yet'
                : undefined
            }
          />
          <HubStat
            icon={CalendarSync}
            label="Monthly value"
            value={a ? formatINR(a.mrr) : null}
            caption="Contracted per month, before tax"
          />
          <HubStat
            icon={HandCoins}
            label="Collected this year"
            value={a ? formatINR(a.collected) : null}
            caption={a ? `${formatINR(a.invoiced)} billed` : undefined}
          />
        </HubSummary>
      }
      tabs={[
        {
          value: 'contracts',
          label: 'Client packages',
          icon: FileSignature,
          Component: ContractsTab,
        },
        { value: 'plans', label: 'Plans', icon: ClipboardList, Component: PlansTab },
      ]}
    />
  );
}
