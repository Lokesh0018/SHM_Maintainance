import {
  CASH_FLOW_SECTION_LABELS,
  businessToday,
  type BalanceSheetDto,
  type CashFlowDto,
  type RecurringRevenueDto,
  type RenewalForecastDto,
  type SalarySummaryDto,
  type StatementLine,
} from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { ExportButtons } from '@/components/export-buttons';
import { BarList } from '@/components/finance/bar-list';
import { currentFyRange, DateRangeFields, type DateRange } from '@/components/finance/date-range';
import { KpiTile } from '@/components/finance/kpi-tile';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import { formatDate } from '@/lib/format';

function Check({ ok, okText, badText }: { ok: boolean; okText: string; badText: string }) {
  return ok ? (
    <Badge tone="success">
      <CheckCircle2 aria-hidden /> {okText}
    </Badge>
  ) : (
    <Badge tone="danger">
      <AlertTriangle aria-hidden /> {badText}
    </Badge>
  );
}

function Lines({ title, lines, total }: { title: string; lines: StatementLine[]; total: string }) {
  return (
    <>
      <tr className="bg-muted/40">
        <th
          colSpan={2}
          className="px-4 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {title}
        </th>
      </tr>
      {lines.map((l) => (
        <tr key={l.accountId}>
          <td className="px-4 py-1.5">
            <Link
              to={`/finance/general-ledger?accountId=${l.accountId}`}
              className="hover:underline"
            >
              <span className="num text-muted-foreground">{l.code}</span> {l.name}
            </Link>
          </td>
          <td className="px-4 py-1.5 text-right">
            <Money value={l.amount} />
          </td>
        </tr>
      ))}
      <tr className="border-t font-semibold">
        <td className="px-4 py-2">Total {title.toLowerCase()}</td>
        <td className="px-4 py-2 text-right">
          <Money value={total} dashZero={false} />
        </td>
      </tr>
    </>
  );
}

function Loading({
  q,
}: {
  q: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };
}) {
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.isError)
    return (
      <Card>
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      </Card>
    );
  return null;
}

export function BalanceSheetPage() {
  const [params, setParams] = useSearchParams();
  const asOf = params.get('asOf') ?? businessToday();
  const q = useQuery({
    queryKey: ['reports', 'bs', asOf],
    queryFn: () => api.get<BalanceSheetDto>(`/reports/balance-sheet?asOf=${asOf}`),
  });
  const d = q.data;
  const rows: (string | null)[][] = d
    ? [
        ...d.assets.map((l) => ['Assets', l.code, l.name, l.amount]),
        ['Assets', '', 'Total assets', d.totalAssets],
        ...d.liabilities.map((l) => ['Liabilities', l.code, l.name, l.amount]),
        ['Liabilities', '', 'Total liabilities', d.totalLiabilities],
        ...d.equity.map((l) => ['Equity', l.code, l.name, l.amount]),
        ['Equity', '', 'Current year earnings', d.currentYearEarnings],
        ['Equity', '', 'Earlier years (not yet closed)', d.priorYearsUnclosed],
        ['Equity', '', 'Total equity', d.totalEquity],
        ['', '', 'Total liabilities and equity', d.totalLiabilitiesAndEquity],
      ]
    : [];
  return (
    <>
      <PageHeader
        title="Balance Sheet"
        description="What the company owns and owes on a date, from posted ledger balances."
        actions={
          d && (
            <ExportButtons
              fileBase={`balance-sheet_${asOf}`}
              title="Balance sheet"
              filters={`As of ${asOf} (FY ${d.financialYear})`}
              columns={[
                { header: 'Section' },
                { header: 'Code' },
                { header: 'Account' },
                { header: 'Amount', kind: 'money' },
              ]}
              rows={rows}
            />
          )
        }
      />
      <Card className="mb-4 print:hidden">
        <div className="flex flex-wrap items-end gap-3 px-4 py-3">
          <div className="space-y-1">
            <Label htmlFor="bs-asof">As of</Label>
            <Input
              id="bs-asof"
              type="date"
              value={asOf}
              onChange={(e) => setParams({ asOf: e.target.value }, { replace: true })}
            />
          </div>
          {d && (
            <Check
              ok={d.balanced}
              okText="Assets = liabilities + equity"
              badText="Does not balance"
            />
          )}
        </div>
      </Card>
      <Loading q={q} />
      {d && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Assets · {formatDate(d.asOf)}</CardTitle>
            </CardHeader>
            <table className="w-full text-sm">
              <tbody>
                <Lines title="Assets" lines={d.assets} total={d.totalAssets} />
              </tbody>
            </table>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Liabilities and equity</CardTitle>
            </CardHeader>
            <table className="w-full text-sm">
              <tbody>
                <Lines title="Liabilities" lines={d.liabilities} total={d.totalLiabilities} />
                <Lines title="Equity accounts" lines={d.equity} total={d.totalEquityAccounts} />
                <tr>
                  <td className="px-4 py-1.5">Current year earnings (FY {d.financialYear})</td>
                  <td className="px-4 py-1.5 text-right">
                    <Money value={d.currentYearEarnings} dashZero={false} />
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-1.5">Earlier years, not yet closed</td>
                  <td className="px-4 py-1.5 text-right">
                    <Money value={d.priorYearsUnclosed} dashZero={false} />
                  </td>
                </tr>
                <tr className="border-t text-base font-semibold">
                  <td className="px-4 py-2">Total liabilities and equity</td>
                  <td className="px-4 py-2 text-right">
                    <Money value={d.totalLiabilitiesAndEquity} dashZero={false} />
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
        </div>
      )}
    </>
  );
}

function useRange(): [DateRange, (r: DateRange) => void] {
  const [params, setParams] = useSearchParams();
  const fy = currentFyRange();
  return [
    { from: params.get('from') ?? fy.from, to: params.get('to') ?? fy.to },
    (r) => setParams({ from: r.from, to: r.to }, { replace: true }),
  ];
}

export function CashFlowPage() {
  const [range, setRange] = useRange();
  const q = useQuery({
    queryKey: ['reports', 'cf', range.from, range.to],
    queryFn: () => api.get<CashFlowDto>(`/reports/cash-flow${toQueryString({ ...range })}`),
  });
  const d = q.data;
  const rows: (string | null)[][] = d
    ? [
        ['', '', 'Opening cash and bank', d.openingCash],
        ...d.sections.flatMap((s) => [
          ...s.lines.map((l) => [CASH_FLOW_SECTION_LABELS[s.section], l.code, l.name, l.amount]),
          [CASH_FLOW_SECTION_LABELS[s.section], '', 'Net', s.net],
        ]),
        ['', '', 'Net change in cash', d.netChange],
        ['', '', 'Closing cash and bank', d.closingCash],
      ]
    : [];
  return (
    <>
      <PageHeader
        title="Cash Flow Statement"
        description="Direct method: actual cash and bank movements, classified by what they were for. Transfers between your own accounts are excluded."
        actions={
          d && (
            <ExportButtons
              fileBase={`cash-flow_${range.from}_${range.to}`}
              title="Cash flow statement"
              filters={`${range.from} to ${range.to}`}
              columns={[
                { header: 'Activity' },
                { header: 'Code' },
                { header: 'Account' },
                { header: 'Amount', kind: 'money' },
              ]}
              rows={rows}
            />
          )
        }
      />
      <Card className="mb-4 print:hidden">
        <div className="flex flex-wrap items-end gap-3 px-4 py-3">
          <DateRangeFields value={range} onChange={setRange} />
          {d && (
            <Check
              ok={d.reconciled}
              okText="Reconciled to cash balances"
              badText="Does not reconcile"
            />
          )}
        </div>
      </Card>
      <Loading q={q} />
      {d && (
        <Card>
          <table className="w-full text-sm">
            <tbody>
              <tr className="font-semibold">
                <td className="px-4 py-2">Opening cash and bank · {formatDate(d.from)}</td>
                <td className="px-4 py-2 text-right">
                  <Money value={d.openingCash} dashZero={false} />
                </td>
              </tr>
              {d.sections.map((s) => (
                <Lines
                  key={s.section}
                  title={CASH_FLOW_SECTION_LABELS[s.section]}
                  lines={s.lines}
                  total={s.net}
                />
              ))}
              <tr className="border-t font-semibold">
                <td className="px-4 py-2">Net change in cash</td>
                <td className="px-4 py-2 text-right">
                  <Money value={d.netChange} dashZero={false} />
                </td>
              </tr>
              <tr className="text-base font-semibold">
                <td className="px-4 py-2">Closing cash and bank · {formatDate(d.to)}</td>
                <td className="px-4 py-2 text-right">
                  <Money value={d.closingCash} dashZero={false} />
                </td>
              </tr>
            </tbody>
          </table>
          <p className="border-t px-4 py-2 text-xs text-muted-foreground">
            Positive = cash in. Razorpay settlements appear when money reaches the bank.
          </p>
        </Card>
      )}
    </>
  );
}

export function RecurringRevenuePage() {
  const [range, setRange] = useRange();
  const q = useQuery({
    queryKey: ['reports', 'rr', range.from, range.to],
    queryFn: () =>
      api.get<RecurringRevenueDto>(`/reports/recurring-revenue${toQueryString({ ...range })}`),
  });
  const d = q.data;
  const rows: (string | number | null)[][] = d
    ? [
        ['AMC', 'Active contracts', d.amc.activeContracts],
        ['AMC', 'Contracted MRR (before GST)', d.amc.mrr],
        ['AMC', 'Contracted ARR (before GST)', d.amc.arr],
        ...d.amc.byMethod.map((b) => [
          'AMC',
          `MRR · ${b.method.toLowerCase()} billing (${String(b.contracts)})`,
          b.mrr,
        ]),
        ['AMC', 'Invoiced in period (before GST)', d.amc.invoicedTaxable],
        ['AMC', 'Collected in period', d.amc.collected],
        ['Marketing', 'Active recurring contracts', d.marketing.activeContracts],
        ['Marketing', 'Service-fee MRR (before GST)', d.marketing.mrr],
        ['Marketing', 'Fees invoiced in period (before GST)', d.marketing.invoicedTaxable],
        ['Marketing', 'Fees collected in period', d.marketing.collected],
        ['Razorpay', 'Payments captured', d.razorpay.capturedCount],
        ['Razorpay', 'Amount captured', d.razorpay.capturedAmount],
        ['Razorpay', 'Failed charges', d.razorpay.failedCharges],
        ['Razorpay', 'Halted mandates', d.razorpay.haltedSubscriptions],
      ]
    : [];
  return (
    <>
      <PageHeader
        title="Recurring Revenue"
        description="Contracted recurring value (a commitment) next to what was invoiced and actually collected."
        actions={
          d && (
            <ExportButtons
              fileBase={`recurring-revenue_${range.from}_${range.to}`}
              title="Recurring revenue"
              filters={`${range.from} to ${range.to}`}
              columns={[
                { header: 'Area' },
                { header: 'Measure' },
                { header: 'Value', kind: 'money' },
              ]}
              rows={rows}
            />
          )
        }
      />
      <Card className="mb-4 print:hidden">
        <div className="px-4 py-3">
          <DateRangeFields value={range} onChange={setRange} />
        </div>
      </Card>
      <Loading q={q} />
      {d && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiTile
              label="AMC contracted MRR"
              value={d.amc.mrr}
              hint={`${String(d.amc.activeContracts)} active · ARR ${d.amc.arr}`}
            />
            <KpiTile
              label="AMC invoiced (period)"
              value={d.amc.invoicedTaxable}
              hint="Revenue, before GST"
            />
            <KpiTile label="AMC collected (period)" value={d.amc.collected} tone="positive" />
            <KpiTile
              label="Marketing fee MRR"
              value={d.marketing.mrr}
              hint={`${String(d.marketing.activeContracts)} recurring contracts`}
            />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Contracted MRR by billing method</CardTitle>
              </CardHeader>
              <CardContent>
                <BarList
                  items={d.amc.byMethod.map((b) => ({
                    label: `${b.method === 'RAZORPAY' ? 'Razorpay autopay' : 'Manual invoices'} (${String(b.contracts)})`,
                    value: b.mrr,
                  }))}
                  emptyText="No active contracts."
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Autopay collections and failures (period)</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p>
                  Captured: <strong>{d.razorpay.capturedCount}</strong> payments ·{' '}
                  <Money value={d.razorpay.capturedAmount} dashZero={false} />
                </p>
                <p>
                  Failed charges: <strong>{d.razorpay.failedCharges}</strong> · halted mandates:{' '}
                  <strong>{d.razorpay.haltedSubscriptions}</strong>
                </p>
                <p className="text-muted-foreground">
                  Mandates:{' '}
                  {d.razorpay.subscriptionsByStatus
                    .map((x) => `${x.status.toLowerCase()} ${String(x.count)}`)
                    .join(' · ') || 'none'}
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

const KIND_LABEL: Record<RenewalForecastDto['items'][number]['kind'], string> = {
  DOMAIN: 'Domain',
  HOSTING: 'Hosting',
  SSL: 'SSL',
  SERVER: 'Server',
  SOFTWARE: 'Software',
  AMC_CONTRACT_END: 'AMC ends',
};

export function RenewalForecastPage() {
  const [params, setParams] = useSearchParams();
  const months = Number(params.get('months') ?? 6);
  const q = useQuery({
    queryKey: ['reports', 'forecast', months],
    queryFn: () =>
      api.get<RenewalForecastDto>(`/reports/renewal-forecast?months=${String(months)}`),
  });
  const d = q.data;
  return (
    <>
      <PageHeader
        title="Renewal Forecast"
        description="Domains, hosting, SSL, servers, software and AMC contract ends coming up, with reference costs."
        actions={
          d && (
            <ExportButtons
              fileBase={`renewal-forecast_${String(months)}m`}
              title="Renewal forecast"
              filters={`Next ${String(months)} months from ${businessToday()}`}
              columns={[
                { header: 'Date' },
                { header: 'Type' },
                { header: 'Item' },
                { header: 'For' },
                { header: 'Estimated cost', kind: 'money' },
              ]}
              rows={d.items.map((i) => [
                i.date,
                KIND_LABEL[i.kind],
                i.name,
                i.context,
                i.estimatedCost,
              ])}
            />
          )
        }
      />
      <Card className="mb-4 print:hidden">
        <div className="flex gap-1 px-4 py-3" role="group" aria-label="Horizon">
          {[3, 6, 12, 24].map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={months === n}
              onClick={() => setParams({ months: String(n) }, { replace: true })}
              className={`rounded-md px-3 py-1.5 text-sm ${months === n ? 'bg-secondary font-medium' : 'hover:bg-muted'}`}
            >
              {n} months
            </button>
          ))}
        </div>
      </Card>
      <Loading q={q} />
      {d && (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>By month (estimated cost)</CardTitle>
            </CardHeader>
            <CardContent>
              <BarList
                items={d.buckets
                  .filter((b) => b.count > 0)
                  .map((b) => ({
                    label: `${b.month} (${String(b.count)})`,
                    value: b.estimatedCost,
                  }))}
                emptyText="Nothing due."
              />
              <p className="mt-3 text-sm">
                Total <Money value={d.totalEstimatedCost} dashZero={false} />
              </p>
            </CardContent>
          </Card>
          <Card>
            <ul className="divide-y">
              {d.items.map((i, idx) => (
                <li
                  key={`${i.kind}-${i.name}-${i.date}-${String(idx)}`}
                  className="flex items-center gap-3 px-4 py-2 text-sm"
                >
                  <span className="num w-24 shrink-0">{formatDate(i.date)}</span>
                  <Badge>{KIND_LABEL[i.kind]}</Badge>
                  <span className="min-w-0 flex-1">
                    <Link to={i.link} className="hover:underline">
                      {i.name}
                    </Link>
                    {i.context && <span className="text-muted-foreground"> · {i.context}</span>}
                  </span>
                  {i.estimatedCost ? (
                    <Money value={i.estimatedCost} />
                  ) : (
                    <span className="text-xs text-muted-foreground">no cost set</span>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </>
  );
}

export function SalarySummaryPage() {
  const [params, setParams] = useSearchParams();
  const fy = currentFyRange();
  const from = params.get('from') ?? fy.from.slice(0, 7);
  const to = params.get('to') ?? businessToday().slice(0, 7);
  const q = useQuery({
    queryKey: ['reports', 'salary', from, to],
    queryFn: () => api.get<SalarySummaryDto>(`/reports/salary-summary?from=${from}&to=${to}`),
  });
  const d = q.data;
  return (
    <>
      <PageHeader
        title="Salary Summary"
        description="Accrued salary by month, with TDS, advance recovery, payments and what is still payable."
        actions={
          d && (
            <ExportButtons
              fileBase={`salary-summary_${from}_${to}`}
              title="Salary summary"
              filters={`${from} to ${to}`}
              columns={[
                { header: 'Month' },
                { header: 'Employees', kind: 'number' },
                { header: 'Expense', kind: 'money' },
                { header: 'TDS', kind: 'money' },
                { header: 'Advance recovered', kind: 'money' },
                { header: 'Net', kind: 'money' },
                { header: 'Paid', kind: 'money' },
                { header: 'Outstanding', kind: 'money' },
              ]}
              rows={d.months.map((r) => [
                r.month,
                r.employees,
                r.expense,
                r.tds,
                r.advanceRecovered,
                r.net,
                r.paid,
                r.outstanding,
              ])}
            />
          )
        }
      />
      <Card className="mb-4 print:hidden">
        <div className="flex flex-wrap items-end gap-3 px-4 py-3">
          <div className="space-y-1">
            <Label htmlFor="ss-from">From</Label>
            <Input
              id="ss-from"
              type="month"
              value={from}
              onChange={(e) => setParams({ from: e.target.value, to }, { replace: true })}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ss-to">To</Label>
            <Input
              id="ss-to"
              type="month"
              value={to}
              onChange={(e) => setParams({ from, to: e.target.value }, { replace: true })}
            />
          </div>
          {d && (
            <Check
              ok={d.reconciled}
              okText={`Matches ledger (${d.ledgerExpense})`}
              badText="Differs from the ledger"
            />
          )}
        </div>
      </Card>
      <Loading q={q} />
      {d && (
        <Card>
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Month</th>
                <th className="px-4 py-2 text-right font-medium">People</th>
                <th className="px-4 py-2 text-right font-medium">Expense</th>
                <th className="hidden px-4 py-2 text-right font-medium md:table-cell">TDS</th>
                <th className="px-4 py-2 text-right font-medium">Net</th>
                <th className="px-4 py-2 text-right font-medium">Paid</th>
                <th className="px-4 py-2 text-right font-medium">Outstanding</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {d.months.map((r) => (
                <tr key={r.month}>
                  <td className="num px-4 py-2">{r.month}</td>
                  <td className="num px-4 py-2 text-right">{r.employees}</td>
                  <td className="px-4 py-2 text-right">
                    <Money value={r.expense} />
                  </td>
                  <td className="hidden px-4 py-2 text-right md:table-cell">
                    <Money value={r.tds} />
                  </td>
                  <td className="px-4 py-2 text-right">
                    <Money value={r.net} />
                  </td>
                  <td className="px-4 py-2 text-right">
                    <Money value={r.paid} />
                  </td>
                  <td className="px-4 py-2 text-right">
                    <Money value={r.outstanding} />
                  </td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="px-4 py-2" colSpan={2}>
                  Total
                </td>
                <td className="px-4 py-2 text-right">
                  <Money value={d.totals.expense} dashZero={false} />
                </td>
                <td className="hidden md:table-cell" />
                <td className="px-4 py-2 text-right">
                  <Money value={d.totals.net} dashZero={false} />
                </td>
                <td className="px-4 py-2 text-right">
                  <Money value={d.totals.paid} dashZero={false} />
                </td>
                <td className="px-4 py-2 text-right">
                  <Money value={d.totals.outstanding} dashZero={false} />
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
