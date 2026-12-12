import { businessToday, financialYearOf } from '@businessos/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export interface DateRange {
  from: string;
  to: string;
}

export function currentFyRange(): DateRange {
  const fy = financialYearOf(businessToday());
  return { from: fy.startDate, to: fy.endDate };
}

function monthRange(): DateRange {
  const today = businessToday();
  const [y, m] = today.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    from: `${today.slice(0, 7)}-01`,
    to: `${today.slice(0, 7)}-${String(last).padStart(2, '0')}`,
  };
}

/** From/to business dates with quick presets. Dates are Asia/Kolkata calendar dates. */
export function DateRangeFields({
  value,
  onChange,
}: {
  value: DateRange;
  onChange: (r: DateRange) => void;
}) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="flex flex-col gap-1">
        <Label htmlFor="range-from" className="text-xs text-muted-foreground">
          From
        </Label>
        <Input
          id="range-from"
          type="date"
          className="h-8 w-40"
          value={value.from}
          max={value.to}
          onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="range-to" className="text-xs text-muted-foreground">
          To
        </Label>
        <Input
          id="range-to"
          type="date"
          className="h-8 w-40"
          value={value.to}
          min={value.from}
          onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })}
        />
      </div>
      <div className="flex gap-1">
        <Button size="sm" variant="ghost" onClick={() => onChange(monthRange())}>
          This month
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onChange(currentFyRange())}>
          This FY
        </Button>
      </div>
    </div>
  );
}
