import { cn } from '@/lib/utils';
import { formatINR } from '@/lib/format';

/** Right-aligned tabular money. Zero shows as an en dash to keep ledgers scannable. */
export function Money({
  value,
  className,
  dashZero = true,
}: {
  value: string;
  className?: string;
  dashZero?: boolean;
}) {
  const zero = /^-?0+(\.0+)?$/.test(value);
  return (
    <span
      className={cn(
        'num whitespace-nowrap',
        zero && dashZero && 'text-muted-foreground/60',
        className,
      )}
    >
      {zero && dashZero ? '–' : formatINR(value)}
    </span>
  );
}
