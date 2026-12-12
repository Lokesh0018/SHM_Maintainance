import { ASSET_TYPE_LABELS, PERMISSIONS, type WebsiteSummaryDto } from '@businessos/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Globe, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { ExpiryBadge } from './common';
import { WebsiteDialog } from './forms';

const PAGE_SIZE = 25;

const plural = (n: number, word: string) => `${String(n)} ${word}${n === 1 ? '' : 's'}`;

export function WebsitesPage() {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const search = params.get('q') ?? '';
  const status = params.get('status') ?? '';
  const [searchInput, setSearchInput] = useState(search);
  const [creating, setCreating] = useState(false);
  const query = { page, pageSize: PAGE_SIZE, q: search, status };
  const q = useQuery({
    queryKey: ['infra', 'websites', query],
    queryFn: () => api.list<WebsiteSummaryDto>(`/infrastructure/websites${toQueryString(query)}`),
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
        title="Websites"
        description="Client and internal websites with their domains, hosting, SSL certificates and servers."
        actions={
          hasPermission(user, PERMISSIONS.INFRA_WRITE) && (
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden /> New website
            </Button>
          )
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
              aria-label="Search websites"
              placeholder="Name, URL, domain or client"
              className="h-9 pl-8"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </form>
          <div className="flex gap-1" role="group" aria-label="Status filter">
            {[
              ['', 'Current'],
              ['MAINTENANCE', 'Maintenance'],
              ['PAUSED', 'Paused'],
              ['ARCHIVED', 'Archived'],
            ].map(([k, label]) => (
              <Button
                key={label}
                size="sm"
                variant={status === k ? 'secondary' : 'ghost'}
                aria-pressed={status === k}
                onClick={() => set({ status: k ?? '', page: 1 })}
              >
                {label}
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
            icon={<Globe className="size-5" aria-hidden />}
            title={search ? 'No websites match' : 'No websites yet'}
            description="Add a website, then its domains, hosting, SSL and servers to get expiry reminders."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Website
                    </th>
                    <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">
                      Client
                    </th>
                    <th scope="col" className="hidden px-4 py-2.5 font-medium lg:table-cell">
                      Assets
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Next expiry
                    </th>
                  </tr>
                </thead>
                <tbody className={q.isPlaceholderData ? 'opacity-60' : undefined}>
                  {q.data.data.map((w) => (
                    <tr
                      key={w.id}
                      className="cursor-pointer border-t hover:bg-surface/70"
                      onClick={() => void navigate(`/infrastructure/websites/${w.id}`)}
                    >
                      <td className="px-4 py-2.5">
                        <Link
                          to={`/infrastructure/websites/${w.id}`}
                          className="font-medium hover:underline"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {w.name}
                        </Link>
                        {w.status !== 'ACTIVE' && (
                          <Badge className="ml-2">
                            {w.status.charAt(0) + w.status.slice(1).toLowerCase()}
                          </Badge>
                        )}
                        <p className="truncate text-xs text-muted-foreground">
                          {[w.primaryUrl, w.techStack].filter(Boolean).join(' · ')}
                        </p>
                      </td>
                      <td className="hidden px-4 py-2.5 md:table-cell">
                        {w.client?.name ?? <span className="text-muted-foreground">Internal</span>}
                      </td>
                      <td className="num hidden px-4 py-2.5 text-xs text-muted-foreground lg:table-cell">
                        {plural(w.counts.domains, 'domain')} · {w.counts.hosting} hosting ·{' '}
                        {w.counts.ssl} SSL · {plural(w.counts.servers, 'server')}
                      </td>
                      <td className="px-4 py-2.5">
                        {w.nextExpiry ? (
                          <span className="flex flex-wrap items-center gap-2">
                            <ExpiryBadge daysLeft={w.nextExpiry.daysLeft} />
                            <span className="text-xs text-muted-foreground">
                              {ASSET_TYPE_LABELS[w.nextExpiry.type]} {w.nextExpiry.name} ·{' '}
                              {formatDate(w.nextExpiry.expiresOn)}
                            </span>
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">Nothing tracked</span>
                        )}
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
      {creating && (
        <WebsiteDialog
          website={null}
          onClose={() => setCreating(false)}
          onSaved={(id) => void navigate(`/infrastructure/websites/${id}`)}
        />
      )}
    </>
  );
}
