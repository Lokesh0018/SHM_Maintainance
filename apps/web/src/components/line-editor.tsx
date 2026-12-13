import {
  calculateLine,
  sumLines,
  TAX_TYPES,
  type CalcLine,
  type TaxType,
} from '@businessos/shared';
import { Plus, Trash2 } from 'lucide-react';
import { Money } from '@/components/finance/money';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface EditorLine {
  description: string;
  /** Business line (sales documents) or expense/asset account (purchase orders). */
  target: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  taxType: TaxType;
  taxRate: string;
}

export const blankLine = (target = ''): EditorLine => ({
  description: '',
  target,
  quantity: '1',
  unitPrice: '',
  discount: '0',
  taxType: 'CGST_SGST',
  taxRate: '18',
});

const TAX_LABEL: Record<TaxType, string> = { NONE: 'No GST', IGST: 'IGST', CGST_SGST: 'CGST+SGST' };
const cell = 'h-8 w-full rounded-md border border-input bg-surface-raised px-2 text-sm';

function preview(l: EditorLine): CalcLine | null {
  try {
    if (!/^\d+(\.\d{1,3})?$/.test(l.quantity) || !/^\d+(\.\d{1,2})?$/.test(l.unitPrice))
      return null;
    return calculateLine({
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discount: /^\d+(\.\d{1,2})?$/.test(l.discount) ? l.discount : '0',
      taxType: l.taxType,
      taxRate: l.taxType === 'NONE' ? '0' : l.taxRate || '0',
    });
  } catch {
    return null;
  }
}

/**
 * Line editor with live totals from the shared calculation (identical to the server's). The parent
 * maps `target` to verticalId or accountId when it submits.
 */
export function LineEditor({
  lines,
  onChange,
  targetLabel,
  targets,
}: {
  lines: EditorLine[];
  onChange: (lines: EditorLine[]) => void;
  targetLabel: string;
  targets: { value: string; label: string }[];
}) {
  const set = (i: number, patch: Partial<EditorLine>) =>
    onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const calc = lines.map(preview);
  const totals = sumLines(calc.filter((c): c is CalcLine => c !== null));
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="pb-1 font-medium">Description</th>
              <th className="pb-1 font-medium">{targetLabel}</th>
              <th className="w-16 pb-1 text-right font-medium">Qty</th>
              <th className="w-28 pb-1 text-right font-medium">Price</th>
              <th className="w-24 pb-1 text-right font-medium">Discount</th>
              <th className="w-28 pb-1 font-medium">GST</th>
              <th className="w-16 pb-1 text-right font-medium">Rate</th>
              <th className="w-28 pb-1 text-right font-medium">Total</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className="align-top">
                <td className="py-1 pr-1">
                  <Input
                    aria-label={`Line ${String(i + 1)} description`}
                    className="h-8"
                    value={l.description}
                    onChange={(e) => set(i, { description: e.target.value })}
                  />
                </td>
                <td className="py-1 pr-1">
                  <select
                    aria-label={`Line ${String(i + 1)} ${targetLabel.toLowerCase()}`}
                    className={cell}
                    value={l.target}
                    onChange={(e) => set(i, { target: e.target.value })}
                  >
                    <option value="">Choose…</option>
                    {targets.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </td>
                {(['quantity', 'unitPrice', 'discount'] as const).map((k) => (
                  <td key={k} className="py-1 pr-1">
                    <Input
                      aria-label={`Line ${String(i + 1)} ${k === 'unitPrice' ? 'price' : k}`}
                      inputMode="decimal"
                      className="num h-8 text-right"
                      value={l[k]}
                      onChange={(e) => set(i, { [k]: e.target.value })}
                    />
                  </td>
                ))}
                <td className="py-1 pr-1">
                  <select
                    aria-label={`Line ${String(i + 1)} tax type`}
                    className={cell}
                    value={l.taxType}
                    onChange={(e) => set(i, { taxType: e.target.value as TaxType })}
                  >
                    {TAX_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {TAX_LABEL[t]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="py-1 pr-1">
                  <Input
                    aria-label={`Line ${String(i + 1)} tax rate percent`}
                    inputMode="decimal"
                    className="num h-8 text-right"
                    disabled={l.taxType === 'NONE'}
                    value={l.taxType === 'NONE' ? '0' : l.taxRate}
                    onChange={(e) => set(i, { taxRate: e.target.value })}
                  />
                </td>
                <td className="py-1 pr-1 text-right align-middle">
                  {calc[i] ? <Money value={calc[i].total} dashZero={false} /> : '–'}
                </td>
                <td className="py-1 align-middle">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Remove line ${String(i + 1)}`}
                    disabled={lines.length === 1}
                    onClick={() => onChange(lines.filter((_, j) => j !== i))}
                  >
                    <Trash2 />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onChange([...lines, blankLine(lines.at(-1)?.target ?? '')])}
        >
          <Plus aria-hidden /> Add line
        </Button>
        <dl className="num grid grid-cols-2 gap-x-6 gap-y-0.5 text-sm">
          <dt className="text-muted-foreground">Taxable</dt>
          <dd className="text-right">
            <Money value={totals.taxableTotal} dashZero={false} />
          </dd>
          <dt className="text-muted-foreground">GST</dt>
          <dd className="text-right">
            <Money value={totals.taxTotal} dashZero={false} />
          </dd>
          <dt className="font-semibold">Total</dt>
          <dd className="text-right font-semibold">
            <Money value={totals.total} dashZero={false} />
          </dd>
        </dl>
      </div>
    </div>
  );
}

/** Lines in API shape for sales documents (verticalId) or purchase orders (accountId). */
export function toApiLines(lines: EditorLine[], key: 'verticalId' | 'accountId') {
  return lines.map((l) => ({
    description: l.description,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    discount: l.discount || '0',
    taxType: l.taxType,
    taxRate: l.taxType === 'NONE' ? '0' : l.taxRate,
    [key]: l.target,
  }));
}
