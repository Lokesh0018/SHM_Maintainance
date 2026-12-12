import {
  ASSET_TYPES,
  ASSET_TYPE_LABELS,
  PERMISSIONS,
  type AssetType,
  type ExpiringReportDto,
} from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Download, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { downloadCsv, toCsv } from '@/lib/csv';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ExpiryBadge } from './common';
import { RenewDialog } from './forms';

const HORIZONS = [30, 90, 180, 365];

export function RenewalsPage() {
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.INFRA_WRITE);
  const [days, setDays] = useState(90);
  const [type, setType] = useState<AssetType | ''>('');
  const [renewing, setRenewing] = useState<ExpiringReportDto['assets'][number] | null>(null);
  const q = useQuery({
    queryKey: ['infra', 'expiring', days, type],
    queryFn: () =>
      api.get<ExpiringReportDto>(
        `/infrastructure/expiring?days=${days}${type ? `&type=${type}` : ''}`,
      ),
  });

  const exportCsv = (d: ExpiringReportDto) =>
    downloadCsv(
      `renewals_${d.asOf}.csv`,
      toCsv(
        ['Type', 'Name', 'Website', 'Client', 'Expires', 'Days left', 'Auto-renew', 'Cost'],
        d.assets.map((a) => [
          ASSET_TYPE_LABELS[a.type],
          a.name,
          a.website?.name ?? '',
          a.client?.name ?? '',
          a.expiresOn,
          a.daysLeft,
          a.autoRenew ? 'yes' : 'no',
          a.cost ?? '',
        ]),
      ),
    );

  return (
    <>
      <PageHeader
        title="Renewals & Expiry"
        description="Domains, hosting, SSL certificates and servers due for renewal, soonest first. Reminders go to the notification centre."
        actions={
          q.data && (
            <Button variant="secondary" onClick={() => exportCsv(q.data)}>
              <Download aria-hidden /> Export CSV
            </Button>
          )
        }
      />
      {q.data && (
        <div className="mb-4 grid gap-3 sm:grid-cols-4">
          <Count label="Expired" value={q.data.counts.expired} danger />
          <Count label="Within 7 days" value={q.data.counts.within7} danger />
          <Count label="Within 30 days" value={q.data.counts.within30} />
          <Count label="Within 90 days" value={q.data.counts.within90} />
        </div>
      )}
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Asset type">
            {(['', ...ASSET_TYPES] as const).map((t) => (
              <Button
                key={t || 'all'}
                size="sm"
                variant={type === t ? 'secondary' : 'ghost'}
                aria-pressed={type === t}
                onClick={() => setType(t)}
              >
                {t ? `${ASSET_TYPE_LABELS[t]}s` : 'All'}
              </Button>
            ))}
          </div>
          <div className="ml-auto flex gap-1" role="group" aria-label="Horizon">
            {HORIZONS.map((h) => (
              <Button
                key={h}
                size="sm"
                variant={days === h ? 'secondary' : 'ghost'}
                aria-pressed={days === h}
                onClick={() => setDays(h)}
              >
                {h} days
              </Button>
            ))}
          </div>
        </div>
        {q.isPending ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.assets.length === 0 ? (
          <EmptyState
            icon={<CalendarClock className="size-5" aria-hidden />}
            title={`Nothing due in the next ${days} days`}
            description="Everything tracked is renewed beyond this horizon."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    Item
                  </th>
                  <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">
                    Website · client
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    Expires
                  </th>
                  <th
                    scope="col"
                    className="hidden px-4 py-2.5 text-right font-medium sm:table-cell"
                  >
                    Cost
                  </th>
                  <th scope="col" className="px-4 py-2.5">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {q.data.assets.map((a) => (
                  <tr key={`${a.type}-${a.id}`} className="border-t hover:bg-surface/60">
                    <td className="px-4 py-2.5">
                      <p className="font-medium">{a.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {ASSET_TYPE_LABELS[a.type]}
                        {a.detail && ` · ${a.detail}`}
                        {a.autoRenew && ' · auto-renews'}
                      </p>
                    </td>
                    <td className="hidden px-4 py-2.5 md:table-cell">
                      {a.website && (
                        <Link
                          to={`/infrastructure/websites/${a.website.id}`}
                          className="hover:underline"
                        >
                          {a.website.name}
                        </Link>
                      )}
                      {a.client && <p className="text-xs text-muted-foreground">{a.client.name}</p>}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="num">{formatDate(a.expiresOn)}</span>
                        <ExpiryBadge daysLeft={a.daysLeft} status={a.status} />
                      </span>
                    </td>
                    <td className="hidden px-4 py-2.5 text-right sm:table-cell">
                      {a.cost ? <Money value={a.cost} /> : '—'}
                    </td>
                    <td className="px-4 py-1.5 text-right">
                      {canWrite && (
                        <Button size="sm" variant="ghost" onClick={() => setRenewing(a)}>
                          <RefreshCw aria-hidden /> Renew
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {renewing && (
        <RenewDialog
          type={renewing.type}
          id={renewing.id}
          name={renewing.name}
          currentExpiry={renewing.expiresOn}
          onClose={() => setRenewing(null)}
        />
      )}
    </>
  );
}

function Count({ label, value, danger }: { label: string; value: number; danger?: boolean }) {
  return (
    <div className="rounded-lg border bg-surface-raised px-4 py-3 shadow-xs">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn('num mt-1 text-2xl font-semibold', danger && value > 0 && 'text-danger')}>
        {value}
      </p>
    </div>
  );
}
