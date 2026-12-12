import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { formatINR } from '@/lib/format';

/** Headline figure. Values always come from the API; the tile never computes them. */
export function KpiTile({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: ReactNode;
  tone?: 'positive' | 'negative';
}) {
  const negative = value.startsWith('-');
  return (
    <div className="rounded-lg border bg-surface-raised px-4 py-3.5 shadow-xs">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p
        className={cn(
          'num mt-1.5 text-[22px] font-semibold leading-tight tracking-tight',
          tone === 'positive' && !negative && 'text-success',
          (tone === 'negative' || (tone === 'positive' && negative)) && 'text-danger',
        )}
      >
        {formatINR(value)}
      </p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
