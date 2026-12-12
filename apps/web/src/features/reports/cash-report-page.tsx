import { CASH_CATEGORY_LABELS, type CashReportDto } from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Download } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { currentFyRange, DateRangeFields, type DateRange } from '@/components/finance/date-range';
import { KpiTile } from '@/components/finance/kpi-tile';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import { downloadCsv, toCsv } from '@/lib/csv';

export function CashReportPage() {
  const [params, setParams] = useSearchParams();
  const fy = currentFyRange();
  const range: DateRange = { from: params.get('from') ?? fy.from, to: params.get('to') ?? fy.to };
  const q = useQuery({
    queryKey: ['reports', 'cash', range.from, range.to],
    queryFn: () => api.get<CashReportDto>(`/reports/cash${toQueryString({ ...range })}`),
  });

  const exportCsv = (d: CashReportDto) =>
    downloadCsv(
      `cash-receipts-payments_${d.from}_${d.to}.csv`,
      toCsv(
        ['Category', 'Money in', 'Money out'],
        [
          ...d.categories.map((c) => [CASH_CATEGORY_LABELS[c.category], c.inflow, c.outflow]),
          ['Opening balance', d.openingBalance, ''],
          ['Closing balance', d.closingBalance, ''],
        ],
      ),
    );

  return (
    <>
      <PageHeader
        title="Cash Receipts & Payments"
        description="Actual money in and out of bank and cash accounts. Transfers between your own accounts are shown separately and do not count as receipts or payments."
        actions={
          q.data && (
            <Button variant="secondary" onClick={() => exportCsv(q.data)}>
              <Download aria-hidden /> Export CSV
            </Button>
          )
        }
      />
      <Card className="mb-4">
        <div className="flex flex-wrap items-end gap-3 px-4 py-3">
          <DateRangeFields
            value={range}
            onChange={(r) => setParams({ from: r.from, to: r.to }, { replace: true })}
          />
          {q.data &&
            (q.data.reconciled ? (
              <Badge tone="success" className="ml-auto">
                <CheckCircle2 aria-hidden /> Reconciled to ledger
              </Badge>
            ) : (
              <Badge tone="danger" className="ml-auto">
                <AlertTriangle aria-hidden /> Differs from ledger
              </Badge>
            ))}
        </div>
      </Card>
      {q.isPending ? (
        <Skeleton className="h-96" />
      ) : q.isError ? (
        <Card>
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        </Card>
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiTile label="Opening balance" value={q.data.openingBalance} />
            <KpiTile label="Received" value={q.data.totalReceived} />
            <KpiTile label="Paid" value={q.data.totalPaid} />
            <KpiTile label="Closing balance" value={q.data.closingBalance} />
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>By category</CardTitle>
              </CardHeader>
              <table className="w-full text-sm">
                <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-5 py-2 font-medium">
                      Category
                    </th>
                    <th scope="col" className="px-5 py-2 text-right font-medium">
                      Money in
                    </th>
                    <th scope="col" className="px-5 py-2 text-right font-medium">
                      Money out
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {q.data.categories.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-5 py-6 text-center text-muted-foreground">
                        No cash movements in this period.
                      </td>
                    </tr>
                  )}
                  {q.data.categories.map((c) => (
                    <tr key={c.category} className="border-t">
                      <td className="px-5 py-2">{CASH_CATEGORY_LABELS[c.category]}</td>
                      <td className="px-5 py-2 text-right">
                        <Money value={c.inflow} />
                      </td>
                      <td className="px-5 py-2 text-right">
                        <Money value={c.outflow} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 font-semibold">
                    <td className="px-5 py-2.5">Net movement</td>
                    <td colSpan={2} className="px-5 py-2.5 text-right">
                      <Money value={q.data.netMovement} dashZero={false} />
                    </td>
                  </tr>
                </tfoot>
              </table>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>By account</CardTitle>
              </CardHeader>
              <table className="w-full text-sm">
                <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-5 py-2 font-medium">
                      Account
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      Opening
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      In
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      Out
                    </th>
                    <th scope="col" className="px-5 py-2 text-right font-medium">
                      Closing
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {q.data.accounts.map((a) => (
                    <tr key={a.accountId} className="border-t">
                      <td className="px-5 py-2">
                        <span className="num mr-2 font-mono text-xs text-muted-foreground">
                          {a.code}
                        </span>
                        {a.name}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Money value={a.opening} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Money value={a.inflow} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Money value={a.outflow} />
                      </td>
                      <td className="px-5 py-2 text-right font-medium">
                        <Money value={a.closing} dashZero={false} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
