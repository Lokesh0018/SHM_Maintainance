import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, FileText, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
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
import { toDocView, type DocConfig } from './config';
import { DocumentStatusBadge } from './status';

const PAGE_SIZE = 25;
const FILTERS = [
  { key: '', label: 'All' },
  { key: 'open', label: 'Unpaid' },
  { key: 'DRAFT', label: 'Draft' },
  { key: 'PAID', label: 'Paid' },
  { key: 'VOID', label: 'Cancelled' },
];

export function DocumentsPage({ config }: { config: DocConfig }) {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const filter = params.get('filter') ?? '';
  const search = params.get('q') ?? '';
  const [searchInput, setSearchInput] = useState(search);
  const query = {
    page,
    pageSize: PAGE_SIZE,
    q: search,
    ...(filter === 'open' ? { open: 'true' } : filter ? { status: filter } : {}),
  };
  const q = useQuery({
    queryKey: [config.kind, 'list', query],
    queryFn: () => api.list<Record<string, unknown>>(`${config.apiPath}${toQueryString(query)}`),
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
  const rows = (q.data?.data ?? []).map(toDocView);

  return (
    <>
      <PageHeader
        title={config.plural}
        description={
          config.kind === 'invoice'
            ? 'Amounts billed to clients. Issuing an invoice recognises revenue and a receivable.'
            : 'Amounts owed to vendors. Recording a bill recognises the expense and a payable.'
        }
        actions={
          hasPermission(user, config.writePermission) && (
            <Button asChild>
              <Link to={`${config.route}/new`}>
                <Plus aria-hidden /> New {config.singular.toLowerCase()}
              </Link>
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
              placeholder={`Number or ${config.partyLabel.toLowerCase()}`}
              className="h-9 pl-8"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </form>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Status filter">
            {FILTERS.map((f) => (
              <Button
                key={f.key || 'all'}
                size="sm"
                variant={filter === f.key ? 'secondary' : 'ghost'}
                aria-pressed={filter === f.key}
                onClick={() => set({ filter: f.key, page: 1 })}
              >
                {f.label}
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
              <Skeleton key={i} className="h-9" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<FileText className="size-5" aria-hidden />}
            title={`No ${config.plural.toLowerCase()} found`}
            description={
              search || filter
                ? 'Try another filter.'
                : `Create your first ${config.singular.toLowerCase()}.`
            }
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
                      {config.partyLabel}
                    </th>
                    <th scope="col" className="hidden px-4 py-2.5 font-medium sm:table-cell">
                      Date
                    </th>
                    <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">
                      Due
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">
                      Total
                    </th>
                    <th
                      scope="col"
                      className="hidden px-4 py-2.5 text-right font-medium sm:table-cell"
                    >
                      Outstanding
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className={q.isPlaceholderData ? 'opacity-60' : undefined}>
                  {rows.map((d) => (
                    <tr
                      key={d.id}
                      className="cursor-pointer border-t hover:bg-surface/70"
                      onClick={() => void navigate(`${config.route}/${d.id}`)}
                    >
                      <td className="px-4 py-2.5">
                        <Link
                          to={`${config.route}/${d.id}`}
                          className="num font-mono text-xs text-primary hover:underline"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {d.number ?? 'Draft'}
                        </Link>
                        {d.reference && (
                          <p className="text-xs text-muted-foreground">Ref {d.reference}</p>
                        )}
                      </td>
                      <td className="max-w-56 truncate px-4 py-2.5">{d.party.name}</td>
                      <td className="num hidden px-4 py-2.5 sm:table-cell">{formatDate(d.date)}</td>
                      <td className="num hidden px-4 py-2.5 md:table-cell">
                        {formatDate(d.dueDate)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Money value={d.total} />
                      </td>
                      <td className="hidden px-4 py-2.5 text-right sm:table-cell">
                        <Money value={d.outstanding} />
                      </td>
                      <td className="px-4 py-2.5">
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
