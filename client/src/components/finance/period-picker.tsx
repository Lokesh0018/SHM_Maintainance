import { businessToday, financialYearOf } from '@businessos/shared';
import { CalendarRange } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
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

const shortDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const short = (isoDate: string) => shortDate.format(new Date(`${isoDate}T00:00:00Z`));

const pill =
  'shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
const pillOn = 'bg-deep text-white shadow-sm';
const pillOff = 'text-muted-foreground hover:bg-muted hover:text-foreground';

/**
 * Period pills. "Custom" opens a pop-over with From/To dates, so choosing dates never changes
 * the size of the page around it; while a custom range is active the pill shows it.
 */
export function PeriodPicker({
  preset,
  range,
  onChange,
}: {
  preset: PeriodPreset;
  range: DateRange;
  onChange: (preset: PeriodPreset, range: DateRange) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateRange>(range);
  const valid = draft.from !== '' && draft.to !== '' && draft.from <= draft.to;

  return (
    <div
      role="group"
      aria-label="Period"
      className="no-scrollbar flex max-w-full gap-0.5 overflow-x-auto rounded-full bg-white/80 p-1 shadow-[0_1px_2px_rgb(15_23_42/0.05)] ring-1 ring-white"
    >
      {PERIOD_PRESETS.filter((p) => p !== 'custom').map((p) => (
        <button
          key={p}
          type="button"
          aria-pressed={preset === p}
          onClick={() => onChange(p, presetRange(p))}
          className={cn(pill, preset === p ? pillOn : pillOff)}
        >
          {LABELS[p]}
        </button>
      ))}
      <Popover
        open={open}
        onOpenChange={(o) => {
          if (o) setDraft(range);
          setOpen(o);
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-pressed={preset === 'custom'}
            className={cn(
              pill,
              'inline-flex items-center gap-1.5',
              preset === 'custom' ? pillOn : pillOff,
            )}
          >
            <CalendarRange className="size-3.5" aria-hidden />
            {preset === 'custom' ? (
              <span className="num">
                {short(range.from)} – {short(range.to)}
                <span className="sr-only"> (custom range, change)</span>
              </span>
            ) : (
              LABELS.custom
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!valid) return;
              onChange('custom', draft);
              setOpen(false);
            }}
          >
            <p className="mb-3 text-sm font-medium">Custom period</p>
            <div className="grid gap-3">
              <label className="grid gap-1 text-xs text-muted-foreground">
                From
                <Input
                  type="date"
                  value={draft.from}
                  max={draft.to || undefined}
                  onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
                />
              </label>
              <label className="grid gap-1 text-xs text-muted-foreground">
                To
                <Input
                  type="date"
                  value={draft.to}
                  min={draft.from || undefined}
                  onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
                />
              </label>
            </div>
            {!valid && (
              <p className="mt-2 text-xs text-danger" role="alert">
                Choose a start date on or before the end date.
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={!valid}>
                Apply
              </Button>
            </div>
          </form>
        </PopoverContent>
      </Popover>
    </div>
  );
}
