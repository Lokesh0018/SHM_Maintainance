import {
  AMC_INTERVAL_LABELS,
  CONTRACT_STATUSES,
  PERMISSIONS,
  type ContractStatus,
  type ContractSummaryDto,
} from '@businessos/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, FileSignature, Plus, Search } from 'lucide-react';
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
import { ContractStatusBadge, SubscriptionBadge } from './common';
import { ContractDialog } from './forms';

const STATUS_LABEL: Record<ContractStatus, string> = {
  ACTIVE: 'Active',
  PAUSED: 'Paused',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
};

export function ContractsPage() {
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.AMC_WRITE);
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<ContractStatus | ''>('ACTIVE');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const q = useQuery({
    queryKey: ['amc', 'contracts', page, status, search],
    queryFn: () =>
      api.list<ContractSummaryDto>(
        `/maintenance/contracts${toQueryString({ page, pageSize: 25, status, q: search })}`,
      ),
    placeholderData: keepPreviousData,
  });
  const total = q.data?.meta?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / 25));
  return (
    <>
      <PageHeader
        title="AMC Contracts"
        description="Maintenance agreements, their billing and Razorpay autopay status."
        actions={
          canWrite && (
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden /> New contract
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              aria-label="Search contracts"
              placeholder="Number, client or service"
              className="pl-8"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Status">
            {(['', ...CONTRACT_STATUSES] as const).map((s) => (
              <Button
                key={s || 'all'}
                size="sm"
                variant={status === s ? 'secondary' : 'ghost'}
                aria-pressed={status === s}
                onClick={() => {
                  setStatus(s);
                  setPage(1);
                }}
              >
                {s ? STATUS_LABEL[s] : 'All'}
              </Button>
            ))}
          </div>
        </div>
        {q.isPending ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.data.length === 0 ? (
          <EmptyState
            icon={<FileSignature className="size-5" aria-hidden />}
            title={search || status ? 'No contracts match' : 'No contracts yet'}
            description="Create a contract from a maintenance plan, then invoice it manually or set up Razorpay autopay."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Contract</th>
                    <th className="px-4 py-2.5 font-medium">Client</th>
                    <th className="hidden px-4 py-2.5 font-medium lg:table-cell">Plan</th>
                    <th className="px-4 py-2.5 text-right font-medium">Per cycle</th>
                    <th className="hidden px-4 py-2.5 font-medium md:table-cell">Next billing</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {q.data.data.map((c) => (
                    <tr key={c.id} className="hover:bg-muted/30">
                      <td className="px-4 py-2.5">
                        <Link
                          to={`/amc/contracts/${c.id}`}
                          className="num font-medium text-primary hover:underline"
                        >
                          {c.contractNumber}
                        </Link>
                        <span className="block text-xs text-muted-foreground">
                          {c.description}
                          {c.website && ` · ${c.website.name}`}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">{c.client.name}</td>
                      <td className="hidden px-4 py-2.5 lg:table-cell">
                        {c.plan.name}
                        <span className="block text-xs text-muted-foreground">
                          {AMC_INTERVAL_LABELS[c.interval]} ·{' '}
                          {c.billingMethod === 'RAZORPAY' ? 'Razorpay autopay' : 'Manual invoices'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Money value={c.cycleTotal} />
                      </td>
                      <td className="num hidden px-4 py-2.5 md:table-cell">
                        {c.nextBillingDate ? formatDate(c.nextBillingDate) : '–'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="flex flex-wrap gap-1">
                          <ContractStatusBadge status={c.status} />
                          {c.billingMethod === 'RAZORPAY' && c.subscriptionStatus && (
                            <SubscriptionBadge status={c.subscriptionStatus} />
                          )}
                        </span>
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
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronLeft aria-hidden /> Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page >= pageCount}
                  onClick={() => setPage(page + 1)}
                >
                  Next <ChevronRight aria-hidden />
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>
      {creating && (
        <ContractDialog
          contract={null}
          onClose={() => setCreating(false)}
          onSaved={(c) => void navigate(`/amc/contracts/${c.id}`)}
        />
      )}
    </>
  );
}
