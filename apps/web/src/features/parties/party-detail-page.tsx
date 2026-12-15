import {
  PERMISSIONS,
  type ClientDto,
  type PartyDto,
  type PaymentSummaryDto,
  type WebsiteSummaryDto,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArrowLeft, Pencil, Plus, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { KpiTile } from '@/components/finance/kpi-tile';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { toDocView } from '@/features/documents/config';
import { ExpiryBadge } from '@/features/infrastructure/common';
import { DocumentStatusBadge, PaymentStatusBadge } from '@/features/documents/status';
import type { PartyConfig } from './config';
import { PartyDialog } from './party-dialog';

type DocRow = ReturnType<typeof toDocView>;

export function PartyDetailPage({ config }: { config: PartyConfig }) {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const canWrite = hasPermission(user, config.writePermission);

  const party = useQuery({
    queryKey: [config.kind, id],
    queryFn: () => api.get<PartyDto>(`${config.apiPath}/${id}`),
  });
  const documents = config.documents;
  const docs = useQuery({
    queryKey: [config.kind, id, 'documents'],
    queryFn: () =>
      api.list<Record<string, unknown>>(`${documents?.apiPath ?? ''}?partyId=${id}&pageSize=50`),
    enabled: documents !== null,
  });
  const payments = useQuery({
    queryKey: [config.kind, id, 'payments'],
    queryFn: () => api.list<PaymentSummaryDto>(`/payments?partyId=${id}&pageSize=50`),
  });

  const showWebsites = config.kind === 'client' && hasPermission(user, PERMISSIONS.INFRA_READ);
  const websites = useQuery({
    queryKey: ['infra', 'websites', 'client', id],
    queryFn: () =>
      api.get<WebsiteSummaryDto[]>(`/infrastructure/websites?clientId=${id}&pageSize=100`),
    enabled: showWebsites,
  });
  const archive = useMutation({
    mutationFn: () =>
      api.post<PartyDto>(
        `${config.apiPath}/${id}/${party.data?.status === 'ARCHIVED' ? 'restore' : 'archive'}`,
      ),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: [config.kind] });
      toast.success(
        p.status === 'ARCHIVED' ? `${config.singular} archived` : `${config.singular} restored`,
      );
      setConfirmArchive(false);
    },
  });

  if (party.isPending) return <Skeleton className="h-96" />;
  if (party.isError) return <ErrorState error={party.error} onRetry={() => void party.refetch()} />;
  const p = party.data;
  const rows: DocRow[] = (docs.data?.data ?? []).map(toDocView);
  const address = [
    p.addressLine1,
    p.addressLine2,
    [p.city, p.state].filter(Boolean).join(', '),
    p.postalCode,
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <>
      <PageHeader
        title={p.name}
        description={
          config.kind === 'client'
            ? `${(p as ClientDto).clientType.charAt(0) + (p as ClientDto).clientType.slice(1).toLowerCase()} client`
            : 'Vendor'
        }
        actions={
          <>
            <Button asChild variant="ghost">
              <Link to={config.route}>
                <ArrowLeft aria-hidden /> {config.plural}
              </Link>
            </Button>
            {canWrite && (
              <>
                <Button variant="secondary" onClick={() => setConfirmArchive(true)}>
                  {p.status === 'ARCHIVED' ? <RotateCcw aria-hidden /> : <Archive aria-hidden />}{' '}
                  {p.status === 'ARCHIVED' ? 'Restore' : 'Archive'}
                </Button>
                <Button variant="secondary" onClick={() => setEditing(true)}>
                  <Pencil aria-hidden /> Edit
                </Button>
              </>
            )}
            {documents && (
              <Button asChild>
                <Link to={`${documents.route}/new?partyId=${p.id}`}>
                  <Plus aria-hidden /> {documents.newLabel}
                </Link>
              </Button>
            )}
          </>
        }
      />
      {p.status === 'ARCHIVED' && (
        <Badge className="mb-4">Archived: hidden from new documents</Badge>
      )}
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <KpiTile label={`${config.outstandingLabel} outstanding`} value={p.outstanding} />
        <KpiTile
          label="Unapplied advance"
          value={p.advance}
          hint="Paid but not yet allocated to documents"
        />
        <Card className="px-4 py-3.5 text-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Contact
          </p>
          <p className="mt-1.5">{p.contactName ?? '—'}</p>
          <p className="text-muted-foreground">
            {[p.email, p.phone].filter(Boolean).join(' · ') || 'No email or phone'}
          </p>
          {p.gstin && <p className="mt-1 font-mono text-xs">GSTIN {p.gstin}</p>}
        </Card>
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="flex flex-col gap-4">
          {documents && (
            <Card>
              <CardHeader>
                <CardTitle>{documents.label}</CardTitle>
              </CardHeader>
              {rows.length === 0 ? (
                <CardContent>
                  <p className="text-sm text-muted-foreground">None yet.</p>
                </CardContent>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th scope="col" className="px-4 py-2 font-medium">
                          Number
                        </th>
                        <th scope="col" className="px-4 py-2 font-medium">
                          Date
                        </th>
                        <th scope="col" className="hidden px-4 py-2 font-medium sm:table-cell">
                          Due
                        </th>
                        <th scope="col" className="px-4 py-2 text-right font-medium">
                          Total
                        </th>
                        <th scope="col" className="px-4 py-2 text-right font-medium">
                          Outstanding
                        </th>
                        <th scope="col" className="px-4 py-2 font-medium">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((d) => (
                        <tr key={d.id} className="border-t">
                          <td className="px-4 py-2">
                            <Link
                              className="font-mono text-xs text-primary hover:underline"
                              to={`${documents.route}/${d.id}`}
                            >
                              {d.number ?? 'Draft'}
                            </Link>
                          </td>
                          <td className="num px-4 py-2">{formatDate(d.date)}</td>
                          <td className="num hidden px-4 py-2 sm:table-cell">
                            {formatDate(d.dueDate)}
                          </td>
                          <td className="px-4 py-2 text-right">
                            <Money value={d.total} />
                          </td>
                          <td className="px-4 py-2 text-right">
                            <Money value={d.outstanding} />
                          </td>
                          <td className="px-4 py-2">
                            <DocumentStatusBadge
                              status={d.status}
                              dueDate={d.dueDate}
                              outstanding={d.outstanding}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
          {showWebsites && (
            <Card>
              <CardHeader className="items-center">
                <CardTitle>Websites</CardTitle>
                <Button asChild size="sm" variant="ghost">
                  <Link to="/infrastructure/websites">All websites</Link>
                </Button>
              </CardHeader>
              {(websites.data?.length ?? 0) === 0 ? (
                <CardContent>
                  <p className="text-sm text-muted-foreground">
                    No websites linked to this client.
                  </p>
                </CardContent>
              ) : (
                <ul className="divide-y text-sm">
                  {websites.data?.map((w) => (
                    <li key={w.id} className="flex items-center gap-3 px-5 py-2.5">
                      <Link
                        to={`/infrastructure/websites/${w.id}`}
                        className="min-w-0 flex-1 truncate font-medium text-primary hover:underline"
                      >
                        {w.name}
                      </Link>
                      {w.nextExpiry ? (
                        <ExpiryBadge daysLeft={w.nextExpiry.daysLeft} />
                      ) : (
                        <span className="text-xs text-muted-foreground">Nothing tracked</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Payments</CardTitle>
            </CardHeader>
            {(payments.data?.data.length ?? 0) === 0 ? (
              <CardContent>
                <p className="text-sm text-muted-foreground">None yet.</p>
              </CardContent>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-4 py-2 font-medium">
                        Number
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium">
                        Date
                      </th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">
                        Amount
                      </th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">
                        Unallocated
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.data?.data.map((pm) => (
                      <tr key={pm.id} className="border-t">
                        <td className="px-4 py-2">
                          <Link
                            className="font-mono text-xs text-primary hover:underline"
                            to={`/finance/payments/${pm.id}`}
                          >
                            {pm.paymentNumber}
                          </Link>
                        </td>
                        <td className="num px-4 py-2">{formatDate(pm.paymentDate)}</td>
                        <td className="px-4 py-2 text-right">
                          <Money value={pm.amount} />
                        </td>
                        <td className="px-4 py-2 text-right">
                          <Money value={pm.unallocated} />
                        </td>
                        <td className="px-4 py-2">
                          <PaymentStatusBadge status={pm.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground">Billing address</dt>
                <dd className="whitespace-pre-line">{address || '—'}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">GST state code</dt>
                <dd>{p.stateCode ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">PAN</dt>
                <dd className="font-mono">{p.pan ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Notes</dt>
                <dd className="whitespace-pre-line">{p.notes ?? '—'}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>
      {editing && <PartyDialog config={config} party={p} onClose={() => setEditing(false)} />}
      <ConfirmDialog
        open={confirmArchive}
        onOpenChange={setConfirmArchive}
        title={p.status === 'ARCHIVED' ? `Restore ${p.name}?` : `Archive ${p.name}?`}
        description={
          p.status === 'ARCHIVED'
            ? 'They can be used on new documents again.'
            : 'They will be hidden from new documents. All history is kept.'
        }
        confirmLabel={p.status === 'ARCHIVED' ? 'Restore' : 'Archive'}
        pending={archive.isPending}
        onConfirm={() => archive.mutate()}
      />
    </>
  );
}
