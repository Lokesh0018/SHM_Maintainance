import type { ProfitLossDto } from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { ExportButtons } from '@/components/export-buttons';
import { currentFyRange, DateRangeFields, type DateRange } from '@/components/finance/date-range';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

export function ProfitLossPage() {
  const [params, setParams] = useSearchParams();
  const fy = currentFyRange();
  const range: DateRange = { from: params.get('from') ?? fy.from, to: params.get('to') ?? fy.to };
  const q = useQuery({
    queryKey: ['reports', 'pl', range.from, range.to],
    queryFn: () => api.get<ProfitLossDto>(`/reports/profit-loss${toQueryString({ ...range })}`),
  });

  const exportRows = (d: ProfitLossDto): (string | null)[][] => [
    ...d.income.map((l) => ['Income', l.code, l.name, l.amount]),
    ['Income', '', 'Total income', d.totalIncome],
    ...d.expenses.map((l) => ['Expenses', l.code, l.name, l.amount]),
    ['Expenses', '', 'Total expenses', d.totalExpenses],
    ['', '', 'Net profit / (loss)', d.netProfit],
    ...d.revenueByVertical.map((v) => ['Revenue by business line', '', v.name, v.amount]),
  ];

  return (
    <>
      <PageHeader
        title="Profit & Loss"
        description="Accrual basis: revenue when invoiced, expenses when billed. Not a cash view."
        actions={
          q.data && (
            <ExportButtons
              fileBase={`profit-loss_${q.data.from}_${q.data.to}`}
              title="Profit and loss"
              filters={`${q.data.from} to ${q.data.to} (accrual basis)`}
              columns={[
                { header: 'Section' },
                { header: 'Code' },
                { header: 'Account' },
                { header: 'Amount', kind: 'money' },
              ]}
              rows={exportRows(q.data)}
            />
          )
        }
      />
      <Card className="mb-4">
        <div className="px-4 py-3">
          <DateRangeFields
            value={range}
            onChange={(r) => setParams({ from: r.from, to: r.to }, { replace: true })}
          />
        </div>
      </Card>
      {q.isPending ? (
        <Skeleton className="h-96" />
      ) : q.isError ? (
        <Card>
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
          <Card>
            <CardHeader>
              <CardTitle>
                {formatDate(q.data.from)} – {formatDate(q.data.to)}
              </CardTitle>
            </CardHeader>
            <table className="w-full text-sm">
              <tbody>
                <Section
                  title="Income"
                  lines={q.data.income}
                  total={q.data.totalIncome}
                  totalLabel="Total income"
                  range={range}
                />
                <Section
                  title="Expenses"
                  lines={q.data.expenses}
                  total={q.data.totalExpenses}
                  totalLabel="Total expenses"
                  range={range}
                />
                <tr className="border-t-2 bg-surface/80 text-base font-semibold">
                  <td className="px-5 py-3">
                    {q.data.netProfit.startsWith('-') ? 'Net loss' : 'Net profit'}
                  </td>
                  <td
                    className={cn(
                      'px-5 py-3 text-right',
                      q.data.netProfit.startsWith('-') ? 'text-danger' : 'text-success',
                    )}
                  >
                    <Money value={q.data.netProfit} dashZero={false} />
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Revenue by business line</CardTitle>
            </CardHeader>
            <CardContent>
              {q.data.revenueByVertical.length === 0 ? (
                <p className="text-sm text-muted-foreground">No revenue in this period.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {q.data.revenueByVertical.map((v) => (
                    <li key={v.verticalId ?? 'none'} className="flex justify-between py-2">
                      <span>{v.name}</span>
                      <Money value={v.amount} />
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}

function Section({
  title,
  lines,
  total,
  totalLabel,
  range,
}: {
  title: string;
  lines: ProfitLossDto['income'];
  total: string;
  totalLabel: string;
  range: DateRange;
}) {
  return (
    <>
      <tr className="border-t bg-surface/60">
        <th
          scope="rowgroup"
          colSpan={2}
          className="px-5 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {title}
        </th>
      </tr>
      {lines.length === 0 && (
        <tr className="border-t">
          <td colSpan={2} className="px-5 py-2.5 text-muted-foreground">
            None
          </td>
        </tr>
      )}
      {lines.map((l) => (
        <tr key={l.accountId} className="border-t hover:bg-surface/60">
          <td className="px-5 py-2">
            <Link
              className="hover:underline"
              to={`/finance/general-ledger?accountId=${l.accountId}&from=${range.from}&to=${range.to}`}
            >
              <span className="num mr-2 font-mono text-xs text-muted-foreground">{l.code}</span>
              {l.name}
            </Link>
          </td>
          <td className="px-5 py-2 text-right">
            <Money value={l.amount} />
          </td>
        </tr>
      ))}
      <tr className="border-t font-semibold">
        <td className="px-5 py-2">{totalLabel}</td>
        <td className="px-5 py-2 text-right">
          <Money value={total} dashZero={false} />
        </td>
      </tr>
    </>
  );
}
