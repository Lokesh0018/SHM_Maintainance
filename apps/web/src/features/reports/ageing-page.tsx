import {
  AGEING_BUCKETS,
  AGEING_LABELS,
  businessToday,
  type AgeingReportDto,
} from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Download } from 'lucide-react';
import { Fragment, useState } from 'react';
import { Link } from 'react-router';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { downloadCsv, toCsv } from '@/lib/csv';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

export function AgeingPage({ kind }: { kind: 'RECEIVABLES' | 'PAYABLES' }) {
  const isAr = kind === 'RECEIVABLES';
  const [asOf, setAsOf] = useState(businessToday());
  const [open, setOpen] = useState<Set<string>>(new Set());
  const q = useQuery({
    queryKey: ['reports', kind, asOf],
    queryFn: () =>
      api.get<AgeingReportDto>(`/reports/${isAr ? 'receivables' : 'payables'}?asOf=${asOf}`),
  });
  // Bills open their page; invoice pages were removed (2026-12-15), so invoices show as text.
  const docRoute = isAr ? null : '/finance/bills';
  const partyRoute = isAr ? '/clients' : '/vendors';

  const exportCsv = (d: AgeingReportDto) =>
    downloadCsv(
      `${isAr ? 'receivables' : 'payables'}_${d.asOf}.csv`,
      toCsv(
        [
          isAr ? 'Client' : 'Vendor',
          'Document',
          'Date',
          'Due',
          'Days overdue',
          'Total',
          'Outstanding',
          'Bucket',
        ],
        d.parties.flatMap((p) =>
          p.documents.map((doc) => [
            p.partyName,
            doc.number,
            doc.date,
            doc.dueDate,
            doc.daysOverdue,
            doc.total,
            doc.outstanding,
            AGEING_LABELS[doc.bucket],
          ]),
        ),
      ),
    );

  return (
    <>
      <PageHeader
        title={isAr ? 'Receivables' : 'Payables'}
        description={
          isAr
            ? 'What clients owe, by how overdue it is.'
            : 'What you owe vendors, by how overdue it is.'
        }
        actions={
          q.data && (
            <Button variant="secondary" onClick={() => exportCsv(q.data)}>
              <Download aria-hidden /> Export CSV
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b px-4 py-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="asof" className="text-xs text-muted-foreground">
              As of
            </Label>
            <Input
              id="asof"
              type="date"
              className="h-8 w-40"
              value={asOf}
              onChange={(e) => e.target.value && setAsOf(e.target.value)}
            />
          </div>
          {q.data && (
            <div className="ml-auto flex items-center gap-2 text-sm">
              {q.data.reconciled ? (
                <Badge tone="success">
                  <CheckCircle2 aria-hidden /> Reconciled to ledger
                </Badge>
              ) : (
                <Badge tone="danger">
                  <AlertTriangle aria-hidden /> Differs from ledger
                </Badge>
              )}
            </div>
          )}
        </div>
        {q.isPending ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-9" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.parties.length === 0 ? (
          <EmptyState
            title="Nothing outstanding"
            description={`No open ${isAr ? 'invoices' : 'bills'} or advances as of ${formatDate(asOf)}.`}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    {isAr ? 'Client' : 'Vendor'}
                  </th>
                  {AGEING_BUCKETS.map((b) => (
                    <th key={b} scope="col" className="px-3 py-2.5 text-right font-medium">
                      {AGEING_LABELS[b]}
                    </th>
                  ))}
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Total
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">
                    Advance
                  </th>
                </tr>
              </thead>
              <tbody>
                {q.data.parties.map((p) => {
                  const expanded = open.has(p.partyId);
                  return (
                    <Fragment key={p.partyId}>
                      <tr className="border-t hover:bg-surface/60">
                        <td className="px-4 py-2">
                          <button
                            type="button"
                            className="mr-1 inline-flex size-6 items-center justify-center rounded hover:bg-muted"
                            aria-expanded={expanded}
                            aria-label={
                              expanded
                                ? `Hide documents for ${p.partyName}`
                                : `Show documents for ${p.partyName}`
                            }
                            onClick={() =>
                              setOpen((s) => {
                                const n = new Set(s);
                                if (n.has(p.partyId)) n.delete(p.partyId);
                                else n.add(p.partyId);
                                return n;
                              })
                            }
                          >
                            {expanded ? (
                              <ChevronDown className="size-4" />
                            ) : (
                              <ChevronRight className="size-4" />
                            )}
                          </button>
                          <Link
                            to={`${partyRoute}/${p.partyId}`}
                            className="font-medium hover:underline"
                          >
                            {p.partyName}
                          </Link>
                        </td>
                        {AGEING_BUCKETS.map((b) => (
                          <td
                            key={b}
                            className={cn(
                              'px-3 py-2 text-right',
                              b !== 'current' && p.buckets[b] !== '0.00' && 'text-danger',
                            )}
                          >
                            <Money value={p.buckets[b]} />
                          </td>
                        ))}
                        <td className="px-3 py-2 text-right font-semibold">
                          <Money value={p.buckets.total} />
                        </td>
                        <td className="px-4 py-2 text-right">
                          <Money value={p.advance} />
                        </td>
                      </tr>
                      {expanded &&
                        p.documents.map((d) => (
                          <tr key={d.id} className="border-t bg-surface/40 text-xs">
                            <td className="py-1.5 pl-14 pr-4">
                              {docRoute ? (
                                <Link
                                  to={`${docRoute}/${d.id}`}
                                  className="font-mono text-primary hover:underline"
                                >
                                  {d.number}
                                </Link>
                              ) : (
                                <span className="font-mono">{d.number}</span>
                              )}
                              <span className="ml-2 text-muted-foreground">
                                due {formatDate(d.dueDate)}
                                {d.daysOverdue > 0 && ` · ${d.daysOverdue} days overdue`}
                              </span>
                            </td>
                            {AGEING_BUCKETS.map((b) => (
                              <td key={b} className="px-3 py-1.5 text-right">
                                {d.bucket === b ? <Money value={d.outstanding} /> : ''}
                              </td>
                            ))}
                            <td className="px-3 py-1.5 text-right">
                              <Money value={d.outstanding} />
                            </td>
                            <td />
                          </tr>
                        ))}
                    </Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 bg-surface/80 font-semibold">
                  <td className="px-4 py-2.5">Total</td>
                  {AGEING_BUCKETS.map((b) => (
                    <td key={b} className="px-3 py-2.5 text-right">
                      <Money value={q.data.totals[b]} />
                    </td>
                  ))}
                  <td className="px-3 py-2.5 text-right">
                    <Money value={q.data.totals.total} dashZero={false} />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Money value={q.data.totalAdvance} />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
      {q.data && (
        <p className="mt-3 text-xs text-muted-foreground">
          Ledger check:{' '}
          {isAr
            ? 'Accounts Receivable less Customer Advances'
            : 'Accounts Payable less Vendor Advances'}{' '}
          = <Money value={q.data.ledgerControlBalance} dashZero={false} />. Cancelled documents and
          voided payments are excluded.
        </p>
      )}
    </>
  );
}
