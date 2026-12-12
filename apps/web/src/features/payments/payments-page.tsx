import type { PaymentSummaryDto } from '@businessos/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  HandCoins,
  Plus,
  Search,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { PaymentStatusBadge } from '@/features/documents/status';

const PAGE_SIZE = 25;

export function PaymentsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const direction = params.get('direction') ?? '';
  const search = params.get('q') ?? '';
  const [searchInput, setSearchInput] = useState(search);
  const query = { page, pageSize: PAGE_SIZE, direction, q: search };
  const q = useQuery({
    queryKey: ['payments', 'list', query],
    queryFn: () => api.list<PaymentSummaryDto>(`/payments${toQueryString(query)}`),
    placeholderData: keepPreviousData,
  });
  const set = (next: Record<string, string | number>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v === '' || (k === 'page' && v === 1)) p.delete(k);
      else p.set(k, String(v));
    }
    setParams(p);
  };
  const total = q.data?.meta?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <>
      <PageHeader
        title="Payments"
        description="Money received from clients and paid to vendors. Each one moves cash and settles receivables or payables."
        actions={
          <Button asChild>
            <Link to="/finance/payments/new">
              <Plus aria-hidden /> Record payment
            </Link>
          </Button>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <form
            className="relative min-w-56 flex-1 sm:max-w-xs"
            onSubmit={(e) => {
              e.preventDefault();
              set({ q: searchInput.trim(), page: 1 });
            }}
          >
            <Search
              className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground"
              aria-hidden
            />
            <Input
              aria-label="Search payments"
              placeholder="Number, reference or party"
              className="h-9 pl-8"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </form>
          <div className="flex gap-1" role="group" aria-label="Direction filter">
            {[
              ['', 'All'],
              ['RECEIPT', 'Received'],
              ['DISBURSEMENT', 'Paid'],
            ].map(([k, label]) => (
              <Button
                key={k === '' ? 'all' : k}
                size="sm"
                variant={direction === k ? 'secondary' : 'ghost'}
                aria-pressed={direction === k}
                onClick={() => set({ direction: k ?? '', page: 1 })}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
        {q.isPending ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-9" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.data.length === 0 ? (
          <EmptyState
            icon={<HandCoins className="size-5" aria-hidden />}
            title="No payments found"
            description="Record receipts against invoices and payments against bills."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Number
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Party
                    </th>
                    <th scope="col" className="hidden px-4 py-2.5 font-medium sm:table-cell">
                      Date
                    </th>
                    <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">
                      Account
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">
                      Amount
                    </th>
                    <th
                      scope="col"
                      className="hidden px-4 py-2.5 text-right font-medium lg:table-cell"
                    >
                      Unallocated
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className={q.isPlaceholderData ? 'opacity-60' : undefined}>
                  {q.data.data.map((p) => (
                    <tr
                      key={p.id}
                      className="cursor-pointer border-t hover:bg-surface/70"
                      onClick={() => void navigate(`/finance/payments/${p.id}`)}
                    >
                      <td className="px-4 py-2.5">
                        <span className="flex items-center gap-1.5">
                          {p.direction === 'RECEIPT' ? (
                            <ArrowDownLeft
                              className="size-3.5 text-success"
                              aria-label="Received"
                            />
                          ) : (
                            <ArrowUpRight
                              className="size-3.5 text-muted-foreground"
                              aria-label="Paid"
                            />
                          )}
                          <Link
                            to={`/finance/payments/${p.id}`}
                            className="font-mono text-xs text-primary hover:underline"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {p.paymentNumber}
                          </Link>
                        </span>
                      </td>
                      <td className="max-w-56 truncate px-4 py-2.5">{p.party.name}</td>
                      <td className="num hidden px-4 py-2.5 sm:table-cell">
                        {formatDate(p.paymentDate)}
                      </td>
                      <td className="hidden px-4 py-2.5 text-muted-foreground md:table-cell">
                        {p.bankAccount.name}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Money value={p.amount} />
                      </td>
                      <td className="hidden px-4 py-2.5 text-right lg:table-cell">
                        <Money value={p.unallocated} />
                      </td>
                      <td className="px-4 py-2.5">
                        <PaymentStatusBadge status={p.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t px-4 py-3 text-sm">
              <span className="num text-muted-foreground">
                Page {page} of {pageCount}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => set({ page: page - 1 })}
                >
                  <ChevronLeft aria-hidden /> Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page >= pageCount}
                  onClick={() => set({ page: page + 1 })}
                >
                  Next <ChevronRight aria-hidden />
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>
    </>
  );
}
