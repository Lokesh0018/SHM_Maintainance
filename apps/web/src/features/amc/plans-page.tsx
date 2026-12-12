import { AMC_INTERVAL_LABELS, PERMISSIONS, type MaintenancePlanDto } from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { PlanDialog } from './forms';

const TAX_LABEL = { NONE: 'No GST', IGST: 'IGST', CGST_SGST: 'CGST + SGST' } as const;

export function PlansPage() {
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.AMC_WRITE);
  const [dialog, setDialog] = useState<MaintenancePlanDto | 'new' | null>(null);
  const q = useQuery({
    queryKey: ['amc', 'plans'],
    queryFn: () => api.get<MaintenancePlanDto[]>('/maintenance/plans'),
  });
  return (
    <>
      <PageHeader
        title="Maintenance Plans"
        description="Catalogue of AMC plans. Contracts copy the price and keep it fixed."
        actions={
          canWrite && (
            <Button onClick={() => setDialog('new')}>
              <Plus aria-hidden /> New plan
            </Button>
          )
        }
      />
      <Card>
        {q.isPending ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.length === 0 ? (
          <EmptyState
            icon={<ClipboardList className="size-5" aria-hidden />}
            title="No plans yet"
            description="Create monthly, quarterly or annual maintenance plans to use in contracts."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Plan</th>
                  <th className="px-4 py-2.5 font-medium">Interval</th>
                  <th className="px-4 py-2.5 text-right font-medium">Price</th>
                  <th className="hidden px-4 py-2.5 font-medium md:table-cell">GST</th>
                  <th className="px-4 py-2.5 text-right font-medium">Per cycle</th>
                  <th className="hidden px-4 py-2.5 text-right font-medium sm:table-cell">
                    Contracts
                  </th>
                  {canWrite && <th className="w-12" />}
                </tr>
              </thead>
              <tbody className="divide-y">
                {q.data.map((p) => (
                  <tr key={p.id} className={p.isActive ? '' : 'text-muted-foreground'}>
                    <td className="px-4 py-2.5">
                      <span className="font-medium">{p.name}</span>
                      {!p.isActive && <Badge className="ml-2">Retired</Badge>}
                      {p.description && (
                        <span className="block text-xs text-muted-foreground">{p.description}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">{AMC_INTERVAL_LABELS[p.interval]}</td>
                    <td className="px-4 py-2.5 text-right">
                      <Money value={p.price} />
                    </td>
                    <td className="hidden px-4 py-2.5 md:table-cell">
                      {TAX_LABEL[p.taxType]}
                      {p.taxType !== 'NONE' && ` ${p.taxRate}%`}
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium">
                      <Money value={p.cycleTotal} />
                    </td>
                    <td className="num hidden px-4 py-2.5 text-right sm:table-cell">
                      {p.contractCount}
                    </td>
                    {canWrite && (
                      <td className="px-2">
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Edit ${p.name}`}
                          onClick={() => setDialog(p)}
                        >
                          <Pencil />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {dialog && (
        <PlanDialog plan={dialog === 'new' ? null : dialog} onClose={() => setDialog(null)} />
      )}
    </>
  );
}
