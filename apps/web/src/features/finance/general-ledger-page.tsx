import type { GeneralLedgerDto } from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, Download } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { AccountSelect } from '@/components/finance/account-select';
import { currentFyRange, DateRangeFields, type DateRange } from '@/components/finance/date-range';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import { downloadCsv, toCsv } from '@/lib/csv';
import { formatDate } from '@/lib/format';
import { financeKeys, useAccounts } from './api';

export function GeneralLedgerPage() {
  const [params, setParams] = useSearchParams();
  const fy = currentFyRange();
  const range: DateRange = { from: params.get('from') ?? fy.from, to: params.get('to') ?? fy.to };
  const accountId = params.get('accountId') ?? '';
  const accounts = useAccounts();

  const update = (next: Partial<DateRange & { accountId: string }>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    setParams(p, { replace: true });
  };

  const gl = useQuery({
    queryKey: financeKeys.generalLedger(accountId, range.from, range.to),
    queryFn: () =>
      api.get<GeneralLedgerDto>(`/ledger/general-ledger${toQueryString({ accountId, ...range })}`),
    enabled: Boolean(accountId),
  });

  const exportCsv = (d: GeneralLedgerDto) =>
    downloadCsv(
      `general-ledger_${d.account.code}_${d.from}_${d.to}.csv`,
      toCsv(
        ['Date', 'Entry', 'Description', 'Line note', 'Debit', 'Credit', 'Balance'],
        [
          [d.from, '', 'Opening balance', '', '', '', d.openingBalance],
          ...d.lines.map((l) => [
            l.entryDate,
            l.entryNumber,
            l.description,
            l.lineDescription,
            l.debit,
            l.credit,
            l.balance,
          ]),
          [d.to, '', 'Closing balance', '', d.totalDebit, d.totalCredit, d.closingBalance],
        ],
      ),
    );

  return (
    <>
      <PageHeader
        title="General Ledger"
        description="Every posted line for an account, with running balance in the account's normal direction."
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b px-4 py-3">
          <div className="flex min-w-64 flex-1 flex-col gap-1 sm:max-w-sm">
            <Label htmlFor="gl-account" className="text-xs text-muted-foreground">
              Account
            </Label>
            <AccountSelect
              id="gl-account"
              accounts={accounts.data ?? []}
              postableOnly={false}
              value={accountId}
              onChange={(e) => update({ accountId: e.target.value })}
              className="h-8"
            />
          </div>
          <DateRangeFields value={range} onChange={(r) => update(r)} />
          {gl.data && (
            <Button
              size="sm"
              variant="secondary"
              className="ml-auto"
              onClick={() => exportCsv(gl.data)}
            >
              <Download aria-hidden /> Export CSV
            </Button>
          )}
        </div>
        {!accountId ? (
          <EmptyState
            icon={<BookOpen className="size-5" aria-hidden />}
            title="Choose an account"
            description="Pick an account to see its posted lines and balances."
          />
        ) : gl.isPending ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-8" />
            ))}
          </div>
        ) : gl.isError ? (
          <ErrorState error={gl.error} onRetry={() => void gl.refetch()} />
        ) : (
          <>
            {gl.data.truncated && (
              <div className="px-4 pt-3">
                <Alert tone="warning">
                  <span>
                    Showing the first 2,000 lines. Totals and closing balance cover the full range;
                    narrow the dates to see every line.
                  </span>
                </Alert>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Date
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Entry
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Description
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">
                      Debit
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">
                      Credit
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">
                      Balance
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t bg-surface/50">
                    <td className="num px-4 py-2.5 text-muted-foreground">
                      {formatDate(gl.data.from)}
                    </td>
                    <td />
                    <td className="px-4 py-2.5 font-medium">Opening balance</td>
                    <td />
                    <td />
                    <td className="px-4 py-2.5 text-right font-medium">
                      <Money value={gl.data.openingBalance} dashZero={false} />
                    </td>
                  </tr>
                  {gl.data.lines.length === 0 ? (
                    <tr className="border-t">
                      <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                        No postings in this period.
                      </td>
                    </tr>
                  ) : (
                    gl.data.lines.map((l) => (
                      <tr key={l.lineId} className="border-t hover:bg-surface/60">
                        <td className="num whitespace-nowrap px-4 py-2.5">
                          {formatDate(l.entryDate)}
                        </td>
                        <td className="px-4 py-2.5">
                          <Link
                            to={`/finance/journals/${l.entryId}`}
                            className="num font-mono text-xs text-primary hover:underline"
                          >
                            {l.entryNumber}
                          </Link>
                        </td>
                        <td className="max-w-md px-4 py-2.5">
                          <p className="truncate">{l.description}</p>
                          {l.lineDescription && (
                            <p className="truncate text-xs text-muted-foreground">
                              {l.lineDescription}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <Money value={l.debit} />
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <Money value={l.credit} />
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <Money value={l.balance} dashZero={false} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t bg-surface/60 font-semibold">
                    <td className="num px-4 py-2.5">{formatDate(gl.data.to)}</td>
                    <td />
                    <td className="px-4 py-2.5">Closing balance</td>
                    <td className="px-4 py-2.5 text-right">
                      <Money value={gl.data.totalDebit} dashZero={false} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Money value={gl.data.totalCredit} dashZero={false} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Money value={gl.data.closingBalance} dashZero={false} />
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </Card>
    </>
  );
}
