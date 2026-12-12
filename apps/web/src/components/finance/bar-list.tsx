import { Decimal } from '@businessos/shared';
import { formatINR } from '@/lib/format';

/**
 * Labelled horizontal bars for ranked magnitudes (single series, so no legend). Every bar carries
 * its value as text, so identity and amount never depend on colour. Bars use one hue.
 */
export function BarList({
  items,
  color = 'var(--chart-1)',
  emptyText = 'No data for this period.',
}: {
  items: { label: string; value: string }[];
  color?: string;
  emptyText?: string;
}) {
  const max = items.reduce((m, i) => Decimal.max(m, new Decimal(i.value).abs()), new Decimal(0));
  if (items.length === 0 || max.isZero())
    return <p className="py-6 text-center text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((i) => {
        const pct = new Decimal(i.value).abs().dividedBy(max).times(100).toNumber();
        return (
          <li
            key={i.label}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1"
          >
            <span className="truncate text-[13px]">{i.label}</span>
            <span className="num text-right text-[13px] font-medium">{formatINR(i.value)}</span>
            <div className="col-span-2 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
              {pct > 0 && (
                <div
                  className="h-full rounded-full"
                  style={{ width: `${Math.max(pct, 1.5)}%`, background: color }}
                />
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
