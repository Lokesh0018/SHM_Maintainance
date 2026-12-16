import type { ClientDto } from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';

const selectClass =
  'h-10 w-full cursor-pointer rounded-full border border-input bg-white/90 px-4 text-sm';

/**
 * Active-client chooser that searches on the server, so it works with any number of clients.
 * `current` keeps an already chosen client selectable when a search no longer lists it.
 */
export function ClientPicker({
  id,
  value,
  onChange,
  disabled = false,
  current,
  invalid,
}: {
  id: string;
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  current?: { id: string; name: string } | null | undefined;
  invalid?: boolean;
}) {
  const [search, setSearch] = useState('');
  const q = useQuery({
    queryKey: ['/clients', 'picker', search],
    queryFn: () =>
      api.get<ClientDto[]>(
        `/clients?status=ACTIVE&pageSize=50&q=${encodeURIComponent(search.trim())}`,
      ),
  });
  const options = [
    ...(current && !q.data?.some((c) => c.id === current.id) ? [current] : []),
    ...(q.data ?? []),
  ];
  return (
    <div className="flex flex-col gap-1.5">
      {!disabled && (
        <Input
          type="search"
          aria-label="Find client"
          placeholder="Type to find a client"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      )}
      <select
        id={id}
        className={selectClass}
        value={value}
        disabled={disabled}
        aria-invalid={invalid === true ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">
          {q.isFetching ? 'Loading…' : `Choose a client (${String(q.data?.length ?? 0)} shown)`}
        </option>
        {options.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </div>
  );
}
