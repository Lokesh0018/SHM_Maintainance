import type { PartyDto } from '@businessos/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus, Search, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import type { PartyConfig } from './config';
import { PartyDialog } from './party-dialog';

const PAGE_SIZE = 25;

export function PartiesPage({ config }: { config: PartyConfig }) {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const status = params.get('status') ?? 'ACTIVE';
  const search = params.get('q') ?? '';
  const [searchInput, setSearchInput] = useState(search);
  const [creating, setCreating] = useState(false);

  const query = { page, pageSize: PAGE_SIZE, q: search, status: status === 'ALL' ? '' : status };
  const q = useQuery({
    queryKey: [config.kind, 'list', query],
    queryFn: () => api.list<PartyDto>(`${config.apiPath}${toQueryString(query)}`),
    placeholderData: keepPreviousData,
  });
  const set = (next: Record<string, string | number>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v === '' || (k === 'page' && v === 1) || (k === 'status' && v === 'ACTIVE')) p.delete(k);
      else p.set(k, String(v));
    }
    setParams(p);
  };
  const total = q.data?.meta?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <PageHeader
        title={config.plural}
        description={
          config.kind === 'client'
            ? 'Customers you invoice, with what they owe.'
            : 'Suppliers you buy from, with what you owe them.'
        }
        actions={
          hasPermission(user, config.writePermission) && (
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden /> New {config.singular.toLowerCase()}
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
              aria-label={`Search ${config.plural.toLowerCase()}`}
              placeholder="Name, email, contact or GSTIN"
              className="h-9 pl-8"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </form>
          <div className="flex gap-1" role="group" aria-label="Status filter">
            {(['ACTIVE', 'ARCHIVED', 'ALL'] as const).map((st) => (
              <Button
                key={st}
                size="sm"
                variant={status === st ? 'secondary' : 'ghost'}
                aria-pressed={status === st}
                onClick={() => set({ status: st, page: 1 })}
              >
                {st.charAt(0) + st.slice(1).toLowerCase()}
              </Button>
            ))}
          </div>
          {q.data && (
            <span className="num ml-auto text-xs text-muted-foreground">
              {total.toLocaleString('en-IN')} {config.plural.toLowerCase()}
            </span>
          )}
        </div>
        {q.isPending ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.data.length === 0 ? (
          <EmptyState
            icon={<Users className="size-5" aria-hidden />}
            title={
              search
                ? `No ${config.plural.toLowerCase()} match`
                : `No ${config.plural.toLowerCase()} yet`
            }
            description={
              search
                ? 'Try another search.'
                : `Add your first ${config.singular.toLowerCase()} to start ${config.kind === 'client' ? 'invoicing' : 'recording bills'}.`
            }
            action={
              !search && hasPermission(user, config.writePermission) ? (
                <Button onClick={() => setCreating(true)}>
                  <Plus aria-hidden /> New {config.singular.toLowerCase()}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Name
                    </th>
                    <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">
                      Contact
                    </th>
                    <th scope="col" className="hidden px-4 py-2.5 font-medium lg:table-cell">
                      GSTIN
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">
                      {config.outstandingLabel}
                    </th>
                    <th
                      scope="col"
                      className="hidden px-4 py-2.5 text-right font-medium sm:table-cell"
                    >
                      Advance
                    </th>
                  </tr>
                </thead>
                <tbody className={q.isPlaceholderData ? 'opacity-60' : undefined}>
                  {q.data.data.map((p) => (
                    <tr
                      key={p.id}
                      className="cursor-pointer border-t hover:bg-surface/70"
                      onClick={() => void navigate(`${config.route}/${p.id}`)}
                    >
                      <td className="px-4 py-2.5">
                        <Link
                          to={`${config.route}/${p.id}`}
                          className="font-medium hover:underline"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {p.name}
                        </Link>
                        {p.status === 'ARCHIVED' && <Badge className="ml-2">Archived</Badge>}
                      </td>
                      <td className="hidden px-4 py-2.5 text-muted-foreground md:table-cell">
                        {[p.contactName, p.email ?? p.phone].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="hidden px-4 py-2.5 font-mono text-xs text-muted-foreground lg:table-cell">
                        {p.gstin ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Money value={p.outstanding} />
                      </td>
                      <td className="hidden px-4 py-2.5 text-right sm:table-cell">
                        <Money value={p.advance} />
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
        <PartyDialog
          config={config}
          party={null}
          onClose={() => setCreating(false)}
          onSaved={(p) => void navigate(`${config.route}/${p.id}`)}
        />
      )}
    </>
  );
}
