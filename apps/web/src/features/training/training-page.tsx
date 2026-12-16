import { GraduationCap, Landmark, PieChart, TrendingUp } from 'lucide-react';
import { lazy } from 'react';
import { Hub, HubStat, HubSummary, lineRevenue, paise, useYearFigures } from '@/components/hub';
import { formatINR } from '@/lib/format';

const BatchesTab = lazy(async () => ({
  default: (await import('@/features/training/training-pages')).BatchesPage,
}));
const CatalogTab = lazy(async () => ({
  default: (await import('@/features/training/training-pages')).TrainingCatalogPage,
}));

const TRAINING = /training/i;

/** Training institutions: revenue, batches and enrolments, institutions and courses. */
export function TrainingPage() {
  const year = useYearFigures();
  const d = year.data;
  const line = d?.revenueByVertical.find((v) => TRAINING.test(v.name));
  const total = d ? paise(d.kpis.revenue) : 0;
  const pct = d
    ? total > 0
      ? ((paise(line?.amount ?? '0') / total) * 100).toFixed(0)
      : '0'
    : null;
  return (
    <Hub
      title="Training"
      description="Revenue from training institutions, with batches, enrolments, institutions and courses."
      summary={
        <HubSummary>
          <HubStat
            hero
            icon={GraduationCap}
            label="Training revenue this year"
            value={lineRevenue(d, TRAINING)}
            caption="Recognised from installment invoices"
          />
          <HubStat
            icon={PieChart}
            label="Share of revenue"
            value={pct === null ? null : `${pct}%`}
            caption="Of all revenue this year"
          />
          <HubStat
            icon={TrendingUp}
            label="All revenue this year"
            value={d ? formatINR(d.kpis.revenue) : null}
            caption="Every business line"
          />
        </HubSummary>
      }
      tabs={[
        {
          value: 'batches',
          label: 'Batches & enrolments',
          icon: GraduationCap,
          Component: BatchesTab,
        },
        {
          value: 'catalog',
          label: 'Institutions & courses',
          icon: Landmark,
          Component: CatalogTab,
        },
      ]}
    />
  );
}
