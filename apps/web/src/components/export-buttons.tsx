import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { downloadCsv, toCsv } from '@/lib/csv';

export interface ExportColumn {
  header: string;
  /** money: two-decimal amounts (numeric cells in Excel, exact strings in CSV). */
  kind?: 'text' | 'money' | 'number';
}

/**
 * CSV, Excel and PDF (browser print to PDF) from the same rows the page displays, so every export
 * matches the on-screen, filtered data. The filter description is written into the file header.
 */
export function ExportButtons({
  fileBase,
  title,
  filters,
  columns,
  rows,
}: {
  fileBase: string;
  title: string;
  filters: string;
  columns: ExportColumn[];
  rows: (string | number | null)[][];
}) {
  const [busy, setBusy] = useState(false);
  const csv = () =>
    downloadCsv(
      `${fileBase}.csv`,
      toCsv(
        columns.map((c) => c.header),
        rows,
      ),
    );
  const xlsx = async () => {
    setBusy(true);
    try {
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      const head = [
        [{ value: title, fontWeight: 'bold' as const }],
        [{ value: filters }],
        [],
        columns.map((c) => ({ value: c.header, fontWeight: 'bold' as const })),
      ];
      const body = rows.map((r) =>
        r.map((v, i) => {
          const kind = columns[i]?.kind ?? 'text';
          if (v === null || v === '') return null;
          if ((kind === 'money' || kind === 'number') && /^-?\d+(\.\d+)?$/.test(String(v)))
            return {
              type: Number,
              value: Number(v),
              ...(kind === 'money' ? { format: '#,##0.00' } : {}),
            };
          return { type: String, value: String(v) };
        }),
      );
      await writeXlsxFile([...head, ...body], { sheet: title.slice(0, 31) }).toFile(
        `${fileBase}.xlsx`,
      );
    } catch {
      toast.error('Could not create the Excel file');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex gap-1 print:hidden" role="group" aria-label="Export">
      <Button variant="secondary" size="sm" onClick={csv} disabled={rows.length === 0}>
        <Download aria-hidden /> CSV
      </Button>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => void xlsx()}
        disabled={busy || rows.length === 0}
      >
        <FileSpreadsheet aria-hidden /> Excel
      </Button>
      <Button variant="secondary" size="sm" onClick={() => window.print()}>
        <Printer aria-hidden /> PDF / Print
      </Button>
    </div>
  );
}
