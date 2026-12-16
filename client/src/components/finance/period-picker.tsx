import { businessToday, financialYearOf } from '@businessos/shared';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import type { DateRange } from './date-range';

export const PERIOD_PRESETS = ['today', 'week', 'month', 'quarter', 'fy', 'custom'] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];
const LABELS: Record<PeriodPreset, string> = {
  today: 'Today',
  week: 'This week',
  month: 'This month',
  quarter: 'This quarter',
  fy: 'Financial year',
  custom: 'Custom',
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Date range for a preset, computed from the Asia/Kolkata business date. Weeks start Monday; quarters follow the April FY. */
export function presetRange(
  preset: Exclude<PeriodPreset, 'custom'>,
  today = businessToday(),
): DateRange {
  const t = new Date(`${today}T00:00:00Z`);
  if (preset === 'today') return { from: today, to: today };
  if (preset === 'week') {
    const dow = (t.getUTCDay() + 6) % 7;
    return { from: iso(new Date(t.getTime() - dow * 86_400_000)), to: today };
  }
  if (preset === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (preset === 'quarter') {
    const m = t.getUTCMonth(); // 0-based
    const fyMonth = (m + 9) % 12; // April = 0
    const qStartMonth = m - (fyMonth % 3);
    const start = new Date(Date.UTC(t.getUTCFullYear(), qStartMonth, 1));
    return { from: iso(start), to: today };
  }
  return { from: financialYearOf(today).startDate, to: today };
}

export function PeriodPicker({
  preset,
  range,
  onChange,
}: {
  preset: PeriodPreset;
  range: DateRange;
  onChange: (preset: PeriodPreset, range: DateRange) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div
        role="group"
        aria-label="Period"
        className="flex flex-wrap gap-0.5 rounded-full bg-white/80 p-1 shadow-[0_1px_2px_rgb(15_23_42/0.05)] ring-1 ring-white"
      >
        {PERIOD_PRESETS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={preset === p}
            onClick={() => onChange(p, p === 'custom' ? range : presetRange(p))}
            className={cn(
              'cursor-pointer rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
              preset === p
                ? 'bg-[#1d4f91] text-white shadow-sm'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            {LABELS[p]}
          </button>
        ))}
      </div>
      {preset === 'custom' && (
        <div className="flex items-center gap-1.5">
          <Input
            aria-label="From"
            type="date"
            className="h-9 w-38 rounded-full"
            value={range.from}
            max={range.to}
            onChange={(e) =>
              e.target.value && onChange('custom', { ...range, from: e.target.value })
            }
          />
          <span className="text-muted-foreground">–</span>
          <Input
            aria-label="To"
            type="date"
            className="h-9 w-38 rounded-full"
            value={range.to}
            min={range.from}
            onChange={(e) => e.target.value && onChange('custom', { ...range, to: e.target.value })}
          />
        </div>
      )}
    </div>
  );
}
