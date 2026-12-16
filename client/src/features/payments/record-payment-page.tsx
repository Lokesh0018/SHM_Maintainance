import {
  Decimal,
  PAYMENT_METHODS,
  businessToday,
  toMoneyString,
  type BankAccountDto,
  type PartyDto,
  type PaymentDirection,
  type PaymentDto,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, Loader2, Wand2 } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError, api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { toDocView } from '@/features/documents/config';

const selectClass =
  'h-10 w-full cursor-pointer rounded-full border border-input bg-white/90 px-4 text-sm';
const AMOUNT = /^\d{1,13}(\.\d{1,2})?$/;
const dec = (v: string) => (AMOUNT.test(v.trim()) ? new Decimal(v.trim()) : null);
const METHOD_LABEL: Record<string, string> = {
  BANK_TRANSFER: 'Bank transfer',
  UPI: 'UPI',
  CASH: 'Cash',
  CHEQUE: 'Cheque',
  CARD: 'Card',
  OTHER: 'Other',
};

export function RecordPaymentPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [direction, setDirection] = useState<PaymentDirection>(
    (params.get('direction') as PaymentDirection | null) ?? 'RECEIPT',
  );
  const [partyId, setPartyId] = useState(params.get('partyId') ?? '');
  const [paymentDate, setPaymentDate] = useState(businessToday());
  const [amountInput, setAmount] = useState<string | null>(null);
  const [bankChoice, setBankAccountId] = useState('');
  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]>('BANK_TRANSFER');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [allocInput, setAllocInput] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isReceipt = direction === 'RECEIPT';
  const partyApi = isReceipt ? '/clients' : '/vendors';
  const docApi = isReceipt ? '/invoices' : '/bills';

  const [partySearch, setPartySearch] = useState('');
  const parties = useQuery({
    queryKey: [partyApi, 'active-options', partySearch],
    queryFn: () =>
      api.get<PartyDto[]>(
        `${partyApi}?status=ACTIVE&pageSize=50&q=${encodeURIComponent(partySearch.trim())}`,
      ),
  });
  // A party preselected from a document link is always listed, whatever the search shows.
  const selectedParty = useQuery({
    queryKey: [partyApi, 'one', partyId],
    queryFn: () => api.get<PartyDto>(`${partyApi}/${partyId}`),
    enabled: Boolean(partyId) && !parties.data?.some((p) => p.id === partyId),
  });
  const partyOptions = [
    ...(selectedParty.data && !parties.data?.some((p) => p.id === selectedParty.data.id)
      ? [selectedParty.data]
      : []),
    ...(parties.data ?? []),
  ];
  const banks = useQuery({
    queryKey: ['banking', 'accounts'],
    queryFn: () => api.get<BankAccountDto[]>('/bank-accounts'),
  });
  const docs = useQuery({
    queryKey: [docApi, 'open', partyId],
    queryFn: () =>
      api.get<Record<string, unknown>[]>(`${docApi}?partyId=${partyId}&open=true&pageSize=100`),
    enabled: Boolean(partyId),
  });
  const openDocs = useMemo(
    () => (docs.data ?? []).map(toDocView).sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [docs.data],
  );

  // Defaults are derived during render (no state syncing in effects): the first active bank
  // account, and the document passed from an invoice/bill "Record payment" link.
  const bankAccountId =
    bankChoice ||
    (banks.data?.find((b) => b.kind === 'BANK' && b.isActive)?.id ?? banks.data?.[0]?.id ?? '');
  const prefillId = params.get('documentId');
  const prefillDoc = prefillId ? openDocs.find((x) => x.id === prefillId) : undefined;
  const alloc = allocInput ?? (prefillDoc ? { [prefillDoc.id]: prefillDoc.outstanding } : {});
  const setAlloc = (
    next: Record<string, string> | ((a: Record<string, string>) => Record<string, string>),
  ) => setAllocInput(typeof next === 'function' ? next(alloc) : next);
  const amount = amountInput ?? prefillDoc?.outstanding ?? '';

  const amountDec = dec(amount);
  const allocated = Object.values(alloc).reduce((acc, v) => acc.plus(dec(v) ?? 0), new Decimal(0));
  const unallocated = amountDec ? amountDec.minus(allocated) : null;
  const invalidRows = openDocs.filter((d) => {
    const v = alloc[d.id]?.trim();
    if (!v) return false;
    const x = dec(v);
    return !x || x.gt(d.outstanding);
  });
  const valid = Boolean(
    partyId &&
    bankAccountId &&
    amountDec?.gt(0) &&
    unallocated &&
    !unallocated.isNegative() &&
    invalidRows.length === 0,
  );

  const autoAllocate = () => {
    if (!amountDec) return;
    let left = amountDec;
    const next: Record<string, string> = {};
    for (const d of openDocs) {
      if (left.lte(0)) break;
      const take = Decimal.min(left, new Decimal(d.outstanding));
      next[d.id] = toMoneyString(take);
      left = left.minus(take);
    }
    setAlloc(next);
  };

  const submit = useMutation({
    mutationFn: () =>
      api.post<PaymentDto>('/payments', {
        direction,
        partyId,
        paymentDate,
        amount: amountDec ? toMoneyString(amountDec) : '0',
        bankAccountId,
        method,
        reference,
        notes,
        allocations: Object.entries(alloc)
          .filter(([, v]) => dec(v)?.gt(0))
          .map(([documentId, v]) => ({ documentId, amount: toMoneyString(new Decimal(v.trim())) })),
      }),
    onSuccess: (p) => {
      void qc.invalidateQueries();
      toast.success(`${isReceipt ? 'Receipt' : 'Payment'} ${p.paymentNumber} recorded`);
      void navigate(`/finance/payments/${p.id}`, { replace: true });
    },
    onError: (e) =>
      setError(
        e instanceof ApiError
          ? [e.message, ...e.fieldIssues.map((i) => i.message)].join(' ')
          : 'Could not record the payment.',
      ),
  });

  return (
    <>
      <PageHeader
        title={isReceipt ? 'Record a receipt' : 'Record a vendor payment'}
        description={
          isReceipt
            ? 'Money received from a client. Allocate it to invoices; anything left becomes an advance.'
            : 'Money paid to a vendor. Allocate it to bills; anything left becomes an advance.'
        }
        actions={
          <Button asChild variant="ghost">
            <Link to="/finance/payments">
              <ArrowLeft aria-hidden /> Payments
            </Link>
          </Button>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[400px_1fr]">
        <Card>
          <CardContent className="flex flex-col gap-4 py-5">
            <div
              role="group"
              aria-label="Payment type"
              className="grid grid-cols-2 gap-1 rounded-full bg-surface p-1"
            >
              {(['RECEIPT', 'DISBURSEMENT'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={direction === d}
                  onClick={() => {
                    setDirection(d);
                    setPartyId('');
                    setAlloc({});
                  }}
                  className={cn(
                    'cursor-pointer rounded-full px-3 py-2 text-sm font-medium transition-colors duration-200',
                    direction === d
                      ? 'bg-deep text-white shadow-sm'
                      : 'text-muted-foreground hover:bg-white',
                  )}
                >
                  {d === 'RECEIPT' ? 'Money in (client)' : 'Money out (vendor)'}
                </button>
              ))}
            </div>
            <Input
              type="search"
              aria-label={isReceipt ? 'Find client' : 'Find vendor'}
              placeholder={isReceipt ? 'Type to find a client' : 'Type to find a vendor'}
              value={partySearch}
              onChange={(e) => setPartySearch(e.target.value)}
            />
            <Field label={isReceipt ? 'Client' : 'Vendor'} id="pay-party">
              <select
                id="pay-party"
                className={selectClass}
                value={partyId}
                onChange={(e) => {
                  setPartyId(e.target.value);
                  setAlloc({});
                }}
              >
                <option value="">Select…</option>
                {partyOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date" id="pay-date">
                <Input
                  id="pay-date"
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                />
              </Field>
              <Field
                label="Amount (₹)"
                id="pay-amount"
                error={amount && !amountDec ? 'Enter an amount like 1250.50' : undefined}
              >
                <Input
                  id="pay-amount"
                  inputMode="decimal"
                  className="num text-right"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  aria-invalid={amount !== '' && !amountDec}
                />
              </Field>
            </div>
            <Field label={isReceipt ? 'Deposited to' : 'Paid from'} id="pay-bank">
              <select
                id="pay-bank"
                className={selectClass}
                value={bankAccountId}
                onChange={(e) => setBankAccountId(e.target.value)}
              >
                {(banks.data ?? [])
                  .filter((b) => b.isActive)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} · {b.name}
                    </option>
                  ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Method" id="pay-method">
                <select
                  id="pay-method"
                  className={selectClass}
                  value={method}
                  onChange={(e) => setMethod(e.target.value as typeof method)}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {METHOD_LABEL[m]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Reference" id="pay-ref" optional>
                <Input
                  id="pay-ref"
                  placeholder="UTR / cheque no."
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
              </Field>
            </div>
            <Field label="Notes" id="pay-notes" optional>
              <textarea
                id="pay-notes"
                rows={2}
                className="rounded-2xl border border-input bg-white/90 px-4 py-2.5 text-sm"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="items-center">
            <CardTitle>Allocate to open {isReceipt ? 'invoices' : 'bills'}</CardTitle>
            <Button
              size="sm"
              variant="secondary"
              disabled={!amountDec || openDocs.length === 0}
              onClick={autoAllocate}
            >
              <Wand2 aria-hidden /> Oldest first
            </Button>
          </CardHeader>
          {!partyId ? (
            <CardContent>
              <p className="text-sm text-muted-foreground">
                Choose a {isReceipt ? 'client' : 'vendor'} to see their open{' '}
                {isReceipt ? 'invoices' : 'bills'}.
              </p>
            </CardContent>
          ) : openDocs.length === 0 ? (
            <CardContent>
              <p className="text-sm text-muted-foreground">
                Nothing open. The whole amount will be held as an advance.
              </p>
            </CardContent>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-2 font-medium">
                      Number
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium">
                      Due
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium">
                      Outstanding
                    </th>
                    <th scope="col" className="w-40 px-4 py-2 text-right font-medium">
                      Allocate (₹)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {openDocs.map((d) => {
                    const bad = invalidRows.includes(d);
                    return (
                      <tr key={d.id} className="border-t">
                        <td className="px-4 py-2 font-mono text-xs">
                          {d.number}
                          {d.reference && (
                            <span className="ml-1 font-sans text-muted-foreground">
                              ({d.reference})
                            </span>
                          )}
                        </td>
                        <td className="num px-4 py-2">{formatDate(d.dueDate)}</td>
                        <td className="px-4 py-2 text-right">
                          <Money value={d.outstanding} />
                        </td>
                        <td className="px-4 py-1.5">
                          <Input
                            aria-label={`Allocate to ${d.number ?? ''}`}
                            inputMode="decimal"
                            className="num text-right"
                            placeholder="0.00"
                            aria-invalid={bad || undefined}
                            value={alloc[d.id] ?? ''}
                            onChange={(e) => setAlloc((a) => ({ ...a, [d.id]: e.target.value }))}
                          />
                          {bad && (
                            <p className="mt-1 text-right text-xs text-danger">
                              Max {d.outstanding}
                            </p>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="border-t px-5 py-3 text-sm">
            <div className="flex justify-between py-0.5">
              <span className="text-muted-foreground">Payment amount</span>
              <Money value={amountDec ? toMoneyString(amountDec) : '0.00'} dashZero={false} />
            </div>
            <div className="flex justify-between py-0.5">
              <span className="text-muted-foreground">Allocated</span>
              <Money value={toMoneyString(allocated)} dashZero={false} />
            </div>
            <div
              className={cn(
                'flex justify-between border-t pt-1.5 font-semibold',
                unallocated?.isNegative() && 'text-danger',
              )}
            >
              <span>
                {unallocated?.isNegative()
                  ? 'Over-allocated'
                  : `Held as ${isReceipt ? 'customer' : 'vendor'} advance`}
              </span>
              <Money
                value={unallocated ? toMoneyString(unallocated.abs()) : '0.00'}
                dashZero={false}
              />
            </div>
          </div>
          {error && (
            <div className="px-5 pb-3">
              <Alert tone="danger">
                <AlertCircle aria-hidden />
                <span>{error}</span>
              </Alert>
            </div>
          )}
          <CardFooter>
            <Button
              disabled={!valid || submit.isPending}
              onClick={() => {
                setError(null);
                submit.mutate();
              }}
            >
              {submit.isPending && <Loader2 className="animate-spin" aria-hidden />} Record{' '}
              {isReceipt ? 'receipt' : 'payment'}
            </Button>
          </CardFooter>
        </Card>
      </div>
    </>
  );
}

function Field({
  label,
  id,
  error,
  optional,
  children,
}: {
  label: string;
  id: string;
  error?: string | undefined;
  optional?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="flex items-baseline gap-1.5">
        {label}
        {optional && <span className="text-xs font-normal text-muted-foreground">Optional</span>}
      </Label>
      {children}
      {error && <p className="text-xs font-medium text-danger">{error}</p>}
    </div>
  );
}
