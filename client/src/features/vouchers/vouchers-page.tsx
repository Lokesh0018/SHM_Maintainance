import { PERMISSIONS, type VoucherDto } from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus, ReceiptText } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import { formatDate } from '@/lib/format';

const PAGE_SIZE = 25;

export function VouchersPage() {
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.PAYMENTS_WRITE);
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['/vouchers', search.trim(), page],
    queryFn: () =>
      api.list<VoucherDto>(
        `/vouchers${toQueryString({ q: search.trim(), page, pageSize: PAGE_SIZE })}`,
      ),
    placeholderData: (prev) => prev,
  });
  const total = q.data?.meta?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <PageHeader
        title="Vouchers"
        description="Payment vouchers: create, print as PDF and send to the payee on WhatsApp."
        actions={
          canWrite && (
            <Button asChild>
              <Link to="/vouchers/new">
                <Plus aria-hidden /> New voucher
              </Link>
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-col gap-3 border-b border-border/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <Input
            type="search"
            aria-label="Search vouchers"
            placeholder="Search by PV number, payee or purpose"
            className="sm:max-w-sm"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <p className="text-sm text-muted-foreground">
            {total} voucher{total === 1 ? '' : 's'}
          </p>
        </div>
        {q.isPending ? (
          <div className="flex flex-col gap-2 p-5">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.data.length === 0 ? (
          <EmptyState
            icon={<ReceiptText className="size-5" aria-hidden />}
            title={search ? 'No vouchers match' : 'No vouchers yet'}
            description={
              search ? 'Try another search.' : 'Create a payment voucher to print or send it.'
            }
            action={
              canWrite && !search ? (
                <Button asChild size="sm">
                  <Link to="/vouchers/new">
                    <Plus aria-hidden /> New voucher
                  </Link>
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-medium">
                    PV No.
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    Dated
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    Paid to
                  </th>
                  <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">
                    On account of
                  </th>
                  <th scope="col" className="px-5 py-2.5 text-right font-medium">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {q.data.data.map((v) => (
                  <tr
                    key={v.id}
                    className="cursor-pointer border-t transition-colors hover:bg-primary-soft/50"
                    onClick={() => void navigate(`/vouchers/${v.id}`)}
                  >
                    <td className="px-5 py-3">
                      <Link
                        to={`/vouchers/${v.id}`}
                        className="font-mono text-xs text-primary hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {v.voucherNumber}
                      </Link>
                    </td>
                    <td className="num whitespace-nowrap px-4 py-3">{formatDate(v.voucherDate)}</td>
                    <td className="px-4 py-3 font-medium">{v.paidTo}</td>
                    <td className="hidden max-w-xs truncate px-4 py-3 text-muted-foreground md:table-cell">
                      {v.onAccountOf}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Money value={v.amount} dashZero={false} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-end gap-2 border-t border-border/60 px-5 py-3">
            <span className="text-sm text-muted-foreground">
              Page {page} of {pages}
            </span>
            <Button
              size="icon-sm"
              variant="secondary"
              aria-label="Previous page"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              <ChevronLeft aria-hidden />
            </Button>
            <Button
              size="icon-sm"
              variant="secondary"
              aria-label="Next page"
              disabled={page >= pages}
              onClick={() => setPage((p) => p + 1)}
            >
              <ChevronRight aria-hidden />
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}
