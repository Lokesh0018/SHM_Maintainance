import {
  JOURNAL_STATUSES,
  PERMISSIONS,
  type JournalEntrySummaryDto,
  type JournalStatus,
} from '@businessos/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { BookOpenText, ChevronLeft, ChevronRight, Plus, Search } from 'lucide-react';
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
import { financeKeys } from './api';
import { JournalStatusBadge, sourceLabel } from './journal-status';

const PAGE_SIZE = 25;

export function JournalsPage() {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const status = (params.get('status') ?? '') as JournalStatus | '';
  const search = params.get('q') ?? '';
  const [searchInput, setSearchInput] = useState(search);

  const query = { page, pageSize: PAGE_SIZE, status, q: search };
  const q = useQuery({
    queryKey: financeKeys.journals(query),
    queryFn: () => api.list<JournalEntrySummaryDto>(`/ledger/journals${toQueryString(query)}`),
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
        title="Journal Entries"
        description="Every posting to the ledger. Posted entries are permanent; corrections are made by reversal."
        actions={
          hasPermission(user, PERMISSIONS.JOURNALS_WRITE) && (
            <Button asChild>
              <Link to="/finance/journals/new">
                <Plus aria-hidden /> New journal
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
              aria-label="Search journals"
              placeholder="Number or description"
              className="h-9 pl-8"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </form>
          <div className="flex gap-1" role="group" aria-label="Status filter">
            {(['', ...JOURNAL_STATUSES] as const).map((s) => (
              <Button
                key={s || 'all'}
                size="sm"
                variant={status === s ? 'secondary' : 'ghost'}
                aria-pressed={status === s}
                onClick={() => set({ status: s, page: 1 })}
              >
                {s ? s.charAt(0) + s.slice(1).toLowerCase() : 'All'}
              </Button>
            ))}
          </div>
          {q.data && (
            <span className="num ml-auto text-xs text-muted-foreground">
              {total.toLocaleString('en-IN')} entries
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
        ) : q.data.data.length === 0 ? (
          <EmptyState
            icon={<BookOpenText className="size-5" aria-hidden />}
            title={search || status ? 'No matching entries' : 'No journal entries yet'}
            description={
              search || status
                ? 'Try another filter.'
                : 'Entries appear here as invoices, payments and manual journals are posted.'
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Date
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Number
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Description
                    </th>
                    <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">
                      Source
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">
                      Amount
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className={q.isPlaceholderData ? 'opacity-60' : undefined}>
                  {q.data.data.map((e) => (
                    <tr
                      key={e.id}
                      className="cursor-pointer border-t hover:bg-surface/70"
                      onClick={() => void navigate(`/finance/journals/${e.id}`)}
                    >
                      <td className="num whitespace-nowrap px-4 py-2.5">
                        {formatDate(e.entryDate)}
                      </td>
                      <td className="px-4 py-2.5">
                        <Link
                          to={`/finance/journals/${e.id}`}
                          className="num font-mono text-xs text-primary hover:underline"
                          onClick={(ev) => ev.stopPropagation()}
                        >
                          {e.entryNumber ?? 'Draft'}
                        </Link>
                      </td>
                      <td className="max-w-md truncate px-4 py-2.5">{e.description}</td>
                      <td className="hidden px-4 py-2.5 text-muted-foreground md:table-cell">
                        {sourceLabel(e.sourceType)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Money value={e.totalDebit} />
                      </td>
                      <td className="px-4 py-2.5">
                        <JournalStatusBadge status={e.status} />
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
