import {
  ASSET_TYPE_LABELS,
  PERMISSIONS,
  credentialInputSchema,
  type AssetType,
  type CredentialInput,
  type MaintenanceLogDto,
  type ServerDto,
  type WebsiteDto,
} from '@businessos/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Eye,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Wrench,
} from 'lucide-react';
import { useState, type ReactElement, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import type { z } from 'zod';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { AttachmentsPanel } from '@/components/attachments-panel';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Money } from '@/components/finance/money';
import { FormField } from '@/components/form-field';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { ExpiryBadge } from './common';
import { AssetDialog, MaintenanceDialog, RenewDialog, WebsiteDialog } from './forms';

interface AssetRow {
  id: string;
  type: AssetType;
  name: string;
  detail: string;
  expiresOn: string | null;
  daysLeft: number | null;
  status: string;
  autoRenew: boolean;
  cost: string | null;
  raw: Record<string, unknown>;
}

export function WebsitePage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.INFRA_WRITE);
  const q = useQuery({
    queryKey: ['infra', 'website', id],
    queryFn: () => api.get<WebsiteDto>(`/infrastructure/websites/${id}`),
  });
  const logs = useQuery({
    queryKey: ['infra', 'logs', id],
    queryFn: () =>
      api.list<MaintenanceLogDto>(`/infrastructure/maintenance-logs?websiteId=${id}&pageSize=50`),
  });
  const [editing, setEditing] = useState(false);
  const [assetDialog, setAssetDialog] = useState<{
    type: AssetType;
    asset: Record<string, unknown> | null;
  } | null>(null);
  const [renewing, setRenewing] = useState<AssetRow | null>(null);
  const [logDialog, setLogDialog] = useState<Record<string, unknown> | 'new' | null>(null);

  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const w = q.data;

  const sections: { type: AssetType; rows: AssetRow[] }[] = [
    {
      type: 'DOMAIN',
      rows: w.domains.map((d) => ({
        id: d.id,
        type: 'DOMAIN',
        name: d.name,
        detail: [d.registrar, d.dnsProvider && `DNS ${d.dnsProvider}`].filter(Boolean).join(' · '),
        expiresOn: d.expiresOn,
        daysLeft: d.daysLeft,
        status: d.status,
        autoRenew: d.autoRenew,
        cost: d.renewalCost,
        raw: d as unknown as Record<string, unknown>,
      })),
    },
    {
      type: 'HOSTING',
      rows: w.hosting.map((h) => ({
        id: h.id,
        type: 'HOSTING',
        name: h.plan ? `${h.provider} · ${h.plan}` : h.provider,
        detail: h.billingCycle.toLowerCase().replace('_', ' '),
        expiresOn: h.expiresOn,
        daysLeft: h.daysLeft,
        status: h.status,
        autoRenew: h.autoRenew,
        cost: h.cost,
        raw: h as unknown as Record<string, unknown>,
      })),
    },
    {
      type: 'SSL',
      rows: w.ssl.map((s) => ({
        id: s.id,
        type: 'SSL',
        name: s.commonName,
        detail: s.issuer ?? '',
        expiresOn: s.expiresOn,
        daysLeft: s.daysLeft,
        status: s.status,
        autoRenew: s.autoRenew,
        cost: null,
        raw: s as unknown as Record<string, unknown>,
      })),
    },
    {
      type: 'SERVER',
      rows: w.servers.map((s) => ({
        id: s.id,
        type: 'SERVER',
        name: s.name,
        detail: [s.provider, s.environment.toLowerCase(), s.hostIdentifier, s.region]
          .filter(Boolean)
          .join(' · '),
        expiresOn: s.expiresOn,
        daysLeft: s.daysLeft,
        status: s.status,
        autoRenew: s.autoRenew,
        cost: s.cost,
        raw: s as unknown as Record<string, unknown>,
      })),
    },
  ];

  return (
    <>
      <PageHeader
        title={w.name}
        description={[
          w.client ? `Client: ${w.client.name}` : 'Internal website',
          w.primaryUrl,
          w.techStack,
        ]
          .filter(Boolean)
          .join(' · ')}
        actions={
          <>
            <Button asChild variant="ghost">
              <Link to="/infrastructure/websites">
                <ArrowLeft aria-hidden /> Websites
              </Link>
            </Button>
            {canWrite && (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                <Pencil aria-hidden /> Edit
              </Button>
            )}
          </>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Badge tone={w.status === 'ACTIVE' ? 'success' : 'neutral'}>
          {w.status.charAt(0) + w.status.slice(1).toLowerCase()}
        </Badge>
        <Badge>{w.environment.charAt(0) + w.environment.slice(1).toLowerCase()}</Badge>
        {w.client && (
          <Link to={`/clients/${w.client.id}`} className="text-sm text-primary hover:underline">
            View client
          </Link>
        )}
      </div>

      <div className="grid gap-4">
        {sections.map((sec) => (
          <Card key={sec.type}>
            <CardHeader className="items-center">
              <CardTitle>
                {ASSET_TYPE_LABELS[sec.type]}
                {sec.type === 'HOSTING' ? '' : 's'}
              </CardTitle>
              {canWrite && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setAssetDialog({ type: sec.type, asset: null })}
                >
                  <Plus aria-hidden /> Add
                </Button>
              )}
            </CardHeader>
            {sec.rows.length === 0 ? (
              <CardContent>
                <p className="text-sm text-muted-foreground">None recorded.</p>
              </CardContent>
            ) : (
              <ul className="divide-y">
                {sec.rows.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{r.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {r.detail || '—'}
                        {r.autoRenew && ' · auto-renews'}
                      </p>
                    </div>
                    {r.cost && <Money value={r.cost} className="hidden text-sm sm:inline" />}
                    <span className="num hidden w-28 text-right text-sm sm:inline">
                      {r.expiresOn ? formatDate(r.expiresOn) : ''}
                    </span>
                    <ExpiryBadge daysLeft={r.daysLeft} status={r.status} />
                    {canWrite && (
                      <div className="flex gap-1">
                        {r.expiresOn !== null && (
                          <Button size="sm" variant="ghost" onClick={() => setRenewing(r)}>
                            <RefreshCw aria-hidden /> Renew
                          </Button>
                        )}
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Edit ${r.name}`}
                          onClick={() => setAssetDialog({ type: r.type, asset: r.raw })}
                        >
                          <Pencil />
                        </Button>
                      </div>
                    )}
                    {r.type === 'SERVER' && (
                      <Credentials server={r.raw as unknown as ServerDto} canWrite={canWrite} />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ))}

        <Card>
          <CardHeader className="items-center">
            <div>
              <CardTitle>Maintenance history</CardTitle>
              <CardDescription>Work done on this website.</CardDescription>
            </div>
            {canWrite && (
              <Button size="sm" variant="secondary" onClick={() => setLogDialog('new')}>
                <Wrench aria-hidden /> Log work
              </Button>
            )}
          </CardHeader>
          {(logs.data?.data.length ?? 0) === 0 ? (
            <CardContent>
              <p className="text-sm text-muted-foreground">No maintenance logged yet.</p>
            </CardContent>
          ) : (
            <ul className="divide-y">
              {logs.data?.data.map((l) => (
                <li key={l.id} className="flex gap-3 px-5 py-3 text-sm">
                  <span className="num w-24 shrink-0 text-muted-foreground">
                    {formatDate(l.performedOn)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{l.summary}</span>{' '}
                    <Badge className="ml-1">{l.category.toLowerCase()}</Badge>
                    {l.details && (
                      <span className="block whitespace-pre-line text-muted-foreground">
                        {l.details}
                      </span>
                    )}
                    <span className="block text-xs text-muted-foreground">
                      {[l.performedBy, l.durationMinutes !== null && `${l.durationMinutes} min`]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  {canWrite && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Edit entry"
                      onClick={() => setLogDialog(l as unknown as Record<string, unknown>)}
                    >
                      <Pencil />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Renewal history</CardTitle>
                <CardDescription>Permanent record of every renewal.</CardDescription>
              </div>
            </CardHeader>
            {w.renewals.length === 0 ? (
              <CardContent>
                <p className="text-sm text-muted-foreground">No renewals recorded yet.</p>
              </CardContent>
            ) : (
              <ul className="divide-y text-sm">
                {w.renewals.map((r) => (
                  <li key={r.id} className="px-5 py-2.5">
                    <p>
                      <span className="font-medium">{r.assetName}</span>{' '}
                      <span className="text-muted-foreground">
                        ({ASSET_TYPE_LABELS[r.assetType]})
                      </span>
                    </p>
                    <p className="num text-xs text-muted-foreground">
                      {r.previousExpiry ? formatDate(r.previousExpiry) : '—'} →{' '}
                      {formatDate(r.newExpiry)} · renewed {formatDate(r.renewedOn)}
                      {r.cost && (
                        <>
                          {' '}
                          · <Money value={r.cost} />
                        </>
                      )}
                      {r.createdBy && ` · ${r.createdBy}`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Documents</CardTitle>
                <CardDescription>
                  Contracts, invoices from providers, handover notes.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <AttachmentsPanel entityType="website" entityId={w.id} canWrite={canWrite} />
            </CardContent>
          </Card>
        </div>
      </div>

      {editing && (
        <WebsiteDialog
          website={w as unknown as Record<string, unknown>}
          onClose={() => setEditing(false)}
        />
      )}
      {assetDialog && (
        <AssetDialog
          type={assetDialog.type}
          websiteId={w.id}
          asset={assetDialog.asset}
          domains={w.domains}
          onClose={() => setAssetDialog(null)}
        />
      )}
      {renewing && (
        <RenewDialog
          type={renewing.type}
          id={renewing.id}
          name={renewing.name}
          currentExpiry={renewing.expiresOn}
          onClose={() => setRenewing(null)}
        />
      )}
      {logDialog && (
        <MaintenanceDialog
          websiteId={w.id}
          log={logDialog === 'new' ? null : logDialog}
          onClose={() => setLogDialog(null)}
        />
      )}
    </>
  );
}

function Credentials({ server, canWrite }: { server: ServerDto; canWrite: boolean }) {
  const user = useCurrentUser();
  const qc = useQueryClient();
  const canReveal = hasPermission(user, PERMISSIONS.INFRA_SECRETS_REVEAL);
  const [adding, setAdding] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [deleting, setDeleting] = useState<string | null>(null);
  const reveal = useMutation({
    mutationFn: (id: string) =>
      api.post<{ secret: string }>(`/infrastructure/credentials/${id}/reveal`),
    onSuccess: (r, id) => {
      setRevealed((s) => ({ ...s, [id]: r.secret }));
      // Hide again after 30 seconds.
      setTimeout(
        () => setRevealed((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== id))),
        30_000,
      );
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not reveal'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete<undefined>(`/infrastructure/credentials/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['infra'] });
      setDeleting(null);
    },
  });
  return (
    <div className="w-full rounded-md border bg-surface/60 px-3 py-2">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <KeyRound className="size-3.5" aria-hidden /> Credentials
        </p>
        {canWrite && (
          <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
            <Plus aria-hidden /> Add
          </Button>
        )}
      </div>
      {server.credentials.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          None recorded. Prefer a reference to your password manager.
        </p>
      ) : (
        <ul className="divide-y text-sm">
          {server.credentials.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 py-1.5">
              <span className="font-medium">{c.label}</span>
              {c.username && (
                <span className="font-mono text-xs text-muted-foreground">{c.username}</span>
              )}
              {c.vaultReference && (
                <span className="text-xs text-muted-foreground">Vault: {c.vaultReference}</span>
              )}
              <span className="ml-auto flex items-center gap-1">
                {c.hasStoredSecret &&
                  (revealed[c.id] ? (
                    <code className="rounded bg-muted px-2 py-0.5 text-xs">{revealed[c.id]}</code>
                  ) : (
                    canReveal && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={reveal.isPending}
                        onClick={() => reveal.mutate(c.id)}
                      >
                        <Eye aria-hidden /> Reveal
                      </Button>
                    )
                  ))}
                {canWrite && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Delete ${c.label}`}
                    onClick={() => setDeleting(c.id)}
                  >
                    <Trash2 />
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {adding && <CredentialDialog serverId={server.id} onClose={() => setAdding(false)} />}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete credential?"
        description="The reference and any stored secret are removed. This is audited."
        confirmLabel="Delete"
        tone="danger"
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting)}
      />
    </div>
  );
}

function CredentialDialog({ serverId, onClose }: { serverId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const form = useForm<CredentialInput, unknown, z.output<typeof credentialInputSchema>>({
    resolver: zodResolver(credentialInputSchema),
    defaultValues: { label: '', username: '', vaultReference: '', secret: '' },
  });
  const { errors } = form.formState;
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (v: z.output<typeof credentialInputSchema>) =>
      api.post(`/infrastructure/servers/${serverId}/credentials`, v),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['infra'] });
      toast.success('Credential saved');
      onClose();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Could not save'),
  });
  const field = (
    label: string,
    name: 'label' | 'username' | 'vaultReference' | 'secret',
    node: ReactNode,
    required = false,
    hint?: string,
  ) => (
    <FormField
      id={`cred-${name}`}
      label={label}
      required={required}
      {...(hint ? { hint } : {})}
      error={errors[name]?.message}
    >
      {node as ReactElement<Record<string, unknown>>}
    </FormField>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form
          noValidate
          onSubmit={(e) =>
            void form.handleSubmit((v) => {
              setError(null);
              save.mutate(v);
            })(e)
          }
        >
          <DialogHeader>
            <DialogTitle>Add credential</DialogTitle>
            <DialogDescription>
              Best practice: store the secret in your password manager and record only where it is.
              A secret entered here is encrypted and every reveal is logged.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4">
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            {field(
              'Label',
              'label',
              <Input placeholder="e.g. SSH root" {...form.register('label')} />,
              true,
            )}
            {field(
              'Username',
              'username',
              <Input autoComplete="off" {...form.register('username')} />,
            )}
            {field(
              'Password-manager reference',
              'vaultReference',
              <Input
                placeholder="e.g. 1Password › SHM › prod-web-1"
                {...form.register('vaultReference')}
              />,
              false,
              'Recommended',
            )}
            {field(
              'Secret (stored encrypted)',
              'secret',
              <Input type="password" autoComplete="new-password" {...form.register('secret')} />,
              false,
              'Leave empty if you only record the reference',
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
