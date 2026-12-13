import type { MatchSuggestionDto, StatementImportResultDto } from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileUp, Loader2, Sparkles, Wand2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Money } from '@/components/finance/money';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { ApiError, api } from '@/lib/api';
import { formatDate } from '@/lib/format';

const selectClass = 'h-9 w-full rounded-md border border-input bg-surface-raised px-2 text-sm';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** RFC 4180-style CSV parsing (quoted fields, doubled quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

/** Bank date formats: 2026-12-13, 13/12/2026, 13-12-2026, 13 Dec 2026, 13-Dec-26. Day comes first. */
export function parseBankDate(raw: string): string | null {
  const s = raw.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return `${m[1] ?? ''}-${m[2] ?? ''}-${m[3] ?? ''}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s);
  const year = (y: string) => (y.length === 2 ? `20${y}` : y);
  if (m)
    return `${year(m[3] ?? '')}-${(m[2] ?? '').padStart(2, '0')}-${(m[1] ?? '').padStart(2, '0')}`;
  m = /^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{2,4})$/.exec(s);
  if (m) {
    const mi = MONTHS.indexOf((m[2] ?? '').toLowerCase());
    if (mi >= 0)
      return `${year(m[3] ?? '')}-${String(mi + 1).padStart(2, '0')}-${(m[1] ?? '').padStart(2, '0')}`;
  }
  return null;
}

/** "1,23,456.70", "(500.00)", "500.00 Dr" → signed two-decimal string, or null. */
export function parseAmount(raw: string): string | null {
  let s = raw.trim().replace(/[₹,\s]/g, '');
  if (s === '') return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (/dr$/i.test(s)) {
    negative = true;
    s = s.slice(0, -2);
  } else if (/cr$/i.test(s)) s = s.slice(0, -2);
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  }
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [int = '0', frac = ''] = s.split('.');
  const value = `${int.replace(/^0+(?=\d)/, '')}.${frac.padEnd(2, '0')}`;
  return negative && Number(value) !== 0 ? `-${value}` : value;
}

const neg = (v: string) => (v.startsWith('-') ? v.slice(1) : `-${v}`);

export function StatementTools({
  bankAccountId,
  canWrite,
}: {
  bankAccountId: string;
  canWrite: boolean;
}) {
  const qc = useQueryClient();
  const [table, setTable] = useState<string[][] | null>(null);
  const [map, setMap] = useState({
    date: '',
    description: '',
    reference: '',
    amount: '',
    debit: '',
    credit: '',
  });
  const [error, setError] = useState<string | null>(null);
  const header = table?.[0] ?? [];
  const body = table?.slice(1) ?? [];
  const col = (name: keyof typeof map) => (map[name] === '' ? -1 : Number(map[name]));
  const parsed = body.map((r) => {
    const date = parseBankDate(r[col('date')] ?? '');
    let amount: string | null;
    if (col('amount') >= 0) amount = parseAmount(r[col('amount')] ?? '');
    else {
      const credit = parseAmount(r[col('credit')] ?? '') ?? '0.00';
      const debit = parseAmount(r[col('debit')] ?? '') ?? '0.00';
      const value = (Math.round(Number(credit) * 100) - Math.round(Number(debit) * 100)) / 100;
      amount = value === 0 ? null : value < 0 ? neg(Math.abs(value).toFixed(2)) : value.toFixed(2);
    }
    return {
      txnDate: date,
      description: (r[col('description')] ?? '').trim().slice(0, 255),
      amount,
      reference: col('reference') >= 0 ? (r[col('reference')] ?? '').trim().slice(0, 100) : '',
    };
  });
  const valid = parsed.filter(
    (p): p is { txnDate: string; description: string; amount: string; reference: string } =>
      Boolean(p.txnDate && p.amount && p.description),
  );
  const importRows = useMutation({
    mutationFn: () =>
      api.post<StatementImportResultDto>(`/bank-accounts/${bankAccountId}/statement/import`, {
        rows: valid,
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['banking'] });
      toast.success(
        `${String(r.imported)} line(s) imported${r.duplicates ? `, ${String(r.duplicates)} already there` : ''}`,
      );
      setTable(null);
    },
    onError: (e) =>
      setError(e instanceof ApiError ? (e.fieldIssues[0]?.message ?? e.message) : 'Import failed'),
  });
  const suggestions = useQuery({
    queryKey: ['banking', 'suggestions', bankAccountId],
    queryFn: () =>
      api.get<MatchSuggestionDto[]>(`/bank-accounts/${bankAccountId}/match-suggestions`),
  });
  const auto = useMutation({
    mutationFn: () => api.post<{ matched: number }>(`/bank-accounts/${bankAccountId}/auto-match`),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['banking'] });
      toast.success(`${String(r.matched)} line(s) matched`);
    },
  });
  const match = useMutation({
    mutationFn: (v: { line: string; journalLineId: string }) =>
      api.post(`/statement-lines/${v.line}/match`, { journalLineId: v.journalLineId }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['banking'] }),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not match'),
  });
  const onFile = async (file: File) => {
    setError(null);
    const rows = parseCsv(await file.text());
    if (rows.length < 2) {
      setError('The file has no data rows.');
      return;
    }
    const h = (rows[0] ?? []).map((x) => x.trim().toLowerCase());
    const find = (...names: string[]) => {
      const i = h.findIndex((x) => names.some((n) => x.includes(n)));
      return i >= 0 ? String(i) : '';
    };
    setMap({
      date: find('date'),
      description: find('narration', 'description', 'particular', 'details'),
      reference: find('ref', 'cheque', 'utr'),
      amount: find('amount') && !find('debit', 'withdrawal') ? find('amount') : '',
      debit: find('debit', 'withdrawal'),
      credit: find('credit', 'deposit'),
    });
    setTable(rows);
  };
  const field = (name: keyof typeof map, label: string) => (
    <div className="space-y-1">
      <Label htmlFor={`imp-${name}`} className="text-xs">
        {label}
      </Label>
      <select
        id={`imp-${name}`}
        className={selectClass}
        value={map[name]}
        onChange={(e) => setMap({ ...map, [name]: e.target.value })}
      >
        <option value="">—</option>
        {header.map((hd, i) => (
          <option key={i} value={String(i)}>
            {hd || `Column ${String(i + 1)}`}
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <div className="space-y-4">
      {canWrite && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <FileUp className="size-4 text-muted-foreground" aria-hidden /> Import bank statement
              (CSV)
            </CardTitle>
            <label className="cursor-pointer rounded-md border px-3 py-1.5 text-sm hover:bg-muted">
              Choose CSV file
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onFile(f);
                  e.target.value = '';
                }}
              />
            </label>
          </CardHeader>
          {table && (
            <CardContent className="space-y-3">
              {error && (
                <Alert tone="danger">
                  <span>{error}</span>
                </Alert>
              )}
              <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {field('date', 'Date')}
                {field('description', 'Description')}
                {field('reference', 'Reference')}
                {field('amount', 'Signed amount')}
                {field('debit', 'Withdrawal (debit)')}
                {field('credit', 'Deposit (credit)')}
              </div>
              <p className="text-xs text-muted-foreground">
                {valid.length} of {parsed.length} rows ready. Rows already imported are skipped
                automatically.
              </p>
              <ul className="max-h-60 divide-y overflow-y-auto rounded-md border text-xs">
                {parsed.slice(0, 50).map((p, i) => (
                  <li
                    key={i}
                    className={`flex gap-3 px-2 py-1 ${p.txnDate && p.amount && p.description ? '' : 'text-danger'}`}
                  >
                    <span className="num w-24">{p.txnDate ?? 'bad date'}</span>
                    <span className="flex-1 truncate">{p.description || 'no description'}</span>
                    <span className="num">{p.amount ?? 'bad amount'}</span>
                  </li>
                ))}
              </ul>
              <div className="flex gap-2">
                <Button
                  onClick={() => importRows.mutate()}
                  disabled={valid.length === 0 || importRows.isPending}
                >
                  {importRows.isPending && <Loader2 className="animate-spin" aria-hidden />} Import{' '}
                  {valid.length} rows
                </Button>
                <Button variant="ghost" onClick={() => setTable(null)}>
                  Cancel
                </Button>
              </div>
            </CardContent>
          )}
        </Card>
      )}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-muted-foreground" aria-hidden /> Match suggestions
          </CardTitle>
          {canWrite && (suggestions.data?.length ?? 0) > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => auto.mutate()}
              disabled={auto.isPending}
            >
              <Wand2 aria-hidden /> Auto-match exact pairs
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {(suggestions.data?.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground">
              No suggestions: statement lines with a ledger line of the same amount within 3 days
              appear here.
            </p>
          ) : (
            <ul className="space-y-2 text-sm">
              {suggestions.data?.map((sg) => (
                <li key={sg.statementLineId} className="rounded-md border p-2">
                  <p>
                    <span className="num">{formatDate(sg.txnDate)}</span> · {sg.description} ·{' '}
                    <Money value={sg.amount} />
                  </p>
                  <ul className="mt-1 space-y-1">
                    {sg.candidates.map((c) => (
                      <li
                        key={c.journalLineId}
                        className="flex items-center justify-between gap-2 text-xs text-muted-foreground"
                      >
                        <span>
                          <span className="num">{c.entryNumber}</span> · {formatDate(c.entryDate)} ·{' '}
                          {c.description}
                        </span>
                        {canWrite && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              match.mutate({
                                line: sg.statementLineId,
                                journalLineId: c.journalLineId,
                              })
                            }
                          >
                            Match
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
