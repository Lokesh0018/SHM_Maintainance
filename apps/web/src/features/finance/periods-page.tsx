import {
  PERMISSIONS,
  businessToday,
  financialYearOf,
  type AccountingPeriodDto,
} from '@businessos/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Lock, LockOpen } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/format';
import { financeKeys, usePeriods } from './api';

function shiftFy(label: string, delta: number): string {
  const start = Number(label.slice(0, 4)) + delta;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function PeriodsPage() {
  const user = useCurrentUser();
  const canManage = hasPermission(user, PERMISSIONS.PERIODS_MANAGE);
  const [fy, setFy] = useState(() => financialYearOf(businessToday()).label);
  const q = usePeriods(fy);
  const qc = useQueryClient();
  const [target, setTarget] = useState<AccountingPeriodDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const action = useMutation({
    mutationFn: ({ period, reason }: { period: AccountingPeriodDto; reason: string }) =>
      api.post<AccountingPeriodDto>(
        `/ledger/periods/${period.id}/${period.status === 'OPEN' ? 'close' : 'reopen'}`,
        { reason },
      ),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: financeKeys.periods(fy) });
      toast.success(`${p.name} ${p.status === 'CLOSED' ? 'closed' : 'reopened'}`);
      setTarget(null);
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Action failed.'),
  });

  return (
    <>
      <PageHeader
        title="Accounting Periods"
        description="Closing a month stops any further postings dated in it. Reopening is recorded in the audit log."
        actions={
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Previous financial year"
              onClick={() => setFy((f) => shiftFy(f, -1))}
            >
              <ChevronLeft />
            </Button>
            <span className="num min-w-24 text-center text-sm font-semibold">FY {fy}</span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Next financial year"
              onClick={() => setFy((f) => shiftFy(f, 1))}
            >
              <ChevronRight />
            </Button>
          </div>
        }
      />
      <Card>
        {q.isPending ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 12 }, (_, i) => (
              <Skeleton key={i} className="h-9" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Period
                </th>
                <th scope="col" className="hidden px-4 py-2.5 font-medium sm:table-cell">
                  Dates
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Status
                </th>
                <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">
                  Closed
                </th>
                <th scope="col" className="w-32 px-4 py-2.5">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="px-4 py-2.5 font-medium">{p.name}</td>
                  <td className="num hidden px-4 py-2.5 text-muted-foreground sm:table-cell">
                    {formatDate(p.startDate)} – {formatDate(p.endDate)}
                  </td>
                  <td className="px-4 py-2.5">
                    {p.status === 'OPEN' ? (
                      <Badge tone="success">
                        <LockOpen aria-hidden /> Open
                      </Badge>
                    ) : (
                      <Badge>
                        <Lock aria-hidden /> Closed
                      </Badge>
                    )}
                  </td>
                  <td className="hidden px-4 py-2.5 text-muted-foreground md:table-cell">
                    {p.closedAt ? formatDateTime(p.closedAt) : '—'}
                  </td>
                  <td className="px-4 py-1.5 text-right">
                    {canManage && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setError(null);
                          setTarget(p);
                        }}
                      >
                        {p.status === 'OPEN' ? 'Close' : 'Reopen'}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(o) => !o && setTarget(null)}
        title={target ? `${target.status === 'OPEN' ? 'Close' : 'Reopen'} ${target.name}?` : ''}
        description={
          target?.status === 'OPEN'
            ? 'No journal entries dated in this month can be posted after closing.'
            : 'Postings dated in this month will be allowed again. Reopen only to make reviewed corrections.'
        }
        confirmLabel={target?.status === 'OPEN' ? 'Close period' : 'Reopen period'}
        tone={target?.status === 'OPEN' ? 'primary' : 'danger'}
        requireReason
        pending={action.isPending}
        error={error}
        onConfirm={(reason) => target && action.mutate({ period: target, reason })}
      />
    </>
  );
}
