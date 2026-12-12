import { ACCOUNT_TYPES, type TrialBalanceDto } from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Download } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ACCOUNT_TYPE_LABEL } from '@/components/finance/account-select';
import { currentFyRange, DateRangeFields, type DateRange } from '@/components/finance/date-range';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import { downloadCsv, toCsv } from '@/lib/csv';
import { formatDate } from '@/lib/format';
import { financeKeys } from './api';

export function TrialBalancePage() {
  const [params, setParams] = useSearchParams();
  const fy = currentFyRange();
  const range: DateRange = { from: params.get('from') ?? fy.from, to: params.get('to') ?? fy.to };
  const [hideZero, setHideZero] = useState(true);

  const q = useQuery({
    queryKey: financeKeys.trialBalance(range.from, range.to),
    queryFn: () => api.get<TrialBalanceDto>(`/ledger/trial-balance${toQueryString({ ...range })}`),
  });

  const isZero = (v: string) => v === '0.00';
  const rows = (q.data?.rows ?? []).filter(
    (r) =>
      !hideZero || !(isZero(r.openingBalance) && isZero(r.periodDebit) && isZero(r.periodCredit)),
  );

  const exportCsv = (d: TrialBalanceDto) =>
    downloadCsv(
      `trial-balance_${d.from}_${d.to}.csv`,
      toCsv(
        [
          'Code',
          'Account',
          'Type',
          'Opening (Dr-Cr)',
          'Period debit',
          'Period credit',
          'Closing debit',
          'Closing credit',
        ],
        [
          ...rows.map((r) => [
            r.code,
            r.name,
            r.accountType,
            r.openingBalance,
            r.periodDebit,
            r.periodCredit,
            r.closingDebit,
            r.closingCredit,
          ]),
          [
            '',
            'Total',
            '',
            '',
            d.totals.periodDebit,
            d.totals.periodCredit,
            d.totals.closingDebit,
            d.totals.closingCredit,
          ],
        ],
      ),
    );

  return (
    <>
      <PageHeader
        title="Trial Balance"
        description="Totals of posted entries per account. Debits must equal credits."
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b px-4 py-3">
          <DateRangeFields
            value={range}
            onChange={(r) => setParams({ from: r.from, to: r.to }, { replace: true })}
          />
          <label className="flex items-center gap-2 pb-1.5 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-[var(--primary)]"
              checked={hideZero}
              onChange={(e) => setHideZero(e.target.checked)}
            />
            Hide accounts with no activity
          </label>
          {q.data && (
            <div className="ml-auto flex items-center gap-2">
              {q.data.balanced ? (
                <Badge tone="success">
                  <CheckCircle2 aria-hidden /> Balanced
                </Badge>
              ) : (
                <Badge tone="danger">
                  <AlertTriangle aria-hidden /> Out of balance
                </Badge>
              )}
              <Button size="sm" variant="secondary" onClick={() => exportCsv(q.data)}>
                <Download aria-hidden /> Export CSV
              </Button>
            </div>
          )}
        </div>
        {q.isPending ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 10 }, (_, i) => (
              <Skeleton key={i} className="h-8" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <caption className="sr-only">
                Trial balance from {formatDate(q.data.from)} to {formatDate(q.data.to)}
              </caption>
              <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    Account
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">
                    Opening
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">
                    Debit
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">
                    Credit
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">
                    Closing Dr
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">
                    Closing Cr
                  </th>
                </tr>
              </thead>
              {ACCOUNT_TYPES.map((type) => {
                const group = rows.filter((r) => r.accountType === type);
                if (group.length === 0) return null;
                return (
                  <tbody key={type}>
                    <tr className="border-t bg-surface/70">
                      <th
                        scope="rowgroup"
                        colSpan={6}
                        className="px-4 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                      >
                        {ACCOUNT_TYPE_LABEL[type]}
                      </th>
                    </tr>
                    {group.map((r) => (
                      <tr key={r.accountId} className="border-t hover:bg-surface/60">
                        <td className="px-4 py-2">
                          <Link
                            to={`/finance/general-ledger?accountId=${r.accountId}&from=${q.data.from}&to=${q.data.to}`}
                            className="hover:underline"
                          >
                            <span className="num mr-2 font-mono text-xs text-muted-foreground">
                              {r.code}
                            </span>
                            {r.name}
                          </Link>
                        </td>
                        <td className="px-4 py-2 text-right">
                          <Money value={r.openingBalance} />
                        </td>
                        <td className="px-4 py-2 text-right">
                          <Money value={r.periodDebit} />
                        </td>
                        <td className="px-4 py-2 text-right">
                          <Money value={r.periodCredit} />
                        </td>
                        <td className="px-4 py-2 text-right">
                          <Money value={r.closingDebit} />
                        </td>
                        <td className="px-4 py-2 text-right">
                          <Money value={r.closingCredit} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                );
              })}
              <tfoot>
                <tr className="border-t-2 bg-surface/80 font-semibold">
                  <td className="px-4 py-2.5">Total</td>
                  <td />
                  <td className="px-4 py-2.5 text-right">
                    <Money value={q.data.totals.periodDebit} dashZero={false} />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Money value={q.data.totals.periodCredit} dashZero={false} />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Money value={q.data.totals.closingDebit} dashZero={false} />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Money value={q.data.totals.closingCredit} dashZero={false} />
                  </td>
                </tr>
              </tfoot>
            </table>
            {rows.length === 0 && (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                No postings in this period.
              </p>
            )}
          </div>
        )}
      </Card>
      <p className="mt-3 text-xs text-muted-foreground">
        Balances are cumulative from the first posting; the year-end closing entry is introduced
        with the financial statements (Phase 8).
      </p>
    </>
  );
}
