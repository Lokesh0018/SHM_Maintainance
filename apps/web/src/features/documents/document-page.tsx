import { zodResolver } from '@hookform/resolvers/zod';
import {
  TAX_TYPES,
  billDraftSchema,
  businessToday,
  calculateLine,
  invoiceDraftSchema,
  sumLines,
  type AccountDto,
  type AllocationDto,
  type CalcLine,
  type PartyDto,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  BookOpenText,
  HandCoins,
  Loader2,
  Plus,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Money } from '@/components/finance/money';
import { FormField } from '@/components/form-field';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useAccounts } from '@/features/finance/api';
import type { DocConfig } from './config';
import { DocumentStatusBadge } from './status';

type AnyDoc = Record<string, unknown> & {
  id: string;
  status: string;
  dueDate: string;
  notes: string | null;
  total: string;
  outstanding: string;
  amountPaid: string;
  subtotal: string;
  discountTotal: string;
  taxableTotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  journalEntryId: string | null;
  allocations: AllocationDto[];
  lines: (CalcLine & {
    id: string;
    description: string;
    quantity: string;
    unitPrice: string;
    taxType: string;
    taxRate: string;
    verticalId?: string;
    verticalName?: string;
    accountId?: string;
    accountCode?: string;
    accountName?: string;
  })[];
};

interface Vertical {
  id: string;
  name: string;
  isActive: boolean;
}

export function DocumentPage({ config }: { config: DocConfig }) {
  const { id } = useParams();
  const doc = useQuery({
    queryKey: [config.kind, id ?? 'new'],
    queryFn: () => api.get<AnyDoc>(`${config.apiPath}/${id ?? ''}`),
    enabled: Boolean(id),
  });
  if (id && doc.isPending) return <Skeleton className="h-96" />;
  if (id && doc.isError) return <ErrorState error={doc.error} onRetry={() => void doc.refetch()} />;
  if (!id || doc.data?.status === 'DRAFT')
    return <DocumentEditor key={id ?? 'new'} config={config} doc={doc.data ?? null} />;
  if (!doc.data) return null;
  return <DocumentView config={config} doc={doc.data} />;
}

// ── Editor ────────────────────────────────────────────────────────────────

const amount = z
  .string()
  .trim()
  .regex(/^\d{1,13}(\.\d{1,2})?$/, { error: 'Enter an amount like 1250.50' });
const lineSchema = z.object({
  description: z.string().trim().min(1, { error: 'Describe the item' }).max(500),
  target: z.string().min(1, { error: 'Required' }),
  quantity: z
    .string()
    .trim()
    .regex(/^\d{1,9}(\.\d{1,3})?$/, { error: 'Invalid quantity' }),
  unitPrice: amount,
  discount: amount,
  taxType: z.enum(TAX_TYPES),
  taxRate: z
    .string()
    .trim()
    .regex(/^\d{1,3}(\.\d{1,4})?$/, { error: 'Invalid rate' }),
});
const editorSchema = z
  .object({
    partyId: z.string().min(1, { error: 'Required' }),
    reference: z.string().trim().max(50),
    date: z.string().min(1, { error: 'Required' }),
    dueDate: z.string().min(1, { error: 'Required' }),
    notes: z.string().max(2000),
    terms: z.string().max(2000),
    lines: z.array(lineSchema).min(1, { error: 'Add at least one line' }),
  })
  .refine((v) => v.dueDate >= v.date, {
    error: 'Due date cannot be before the document date',
    path: ['dueDate'],
  });
type Values = z.infer<typeof editorSchema>;

const selectClass =
  'h-9 w-full min-w-0 rounded-md border border-input bg-surface-raised px-2 text-sm shadow-xs aria-invalid:border-danger';
const addDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

function previewLine(l: Values['lines'][number] | undefined): CalcLine | null {
  if (!l) return null;
  try {
    return calculateLine({
      quantity: l.quantity || '0',
      unitPrice: l.unitPrice || '0',
      discount: l.discount || '0',
      taxType: l.taxType,
      taxRate: l.taxRate || '0',
    });
  } catch {
    return null;
  }
}

function DocumentEditor({ config, doc }: { config: DocConfig; doc: AnyDoc | null }) {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const isInvoice = config.kind === 'invoice';
  const [formError, setFormError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'post' | 'delete' | null>(null);

  const [partySearch, setPartySearch] = useState('');
  const parties = useQuery({
    queryKey: [config.partyApi, 'active-options', partySearch],
    queryFn: () =>
      api.get<PartyDto[]>(
        `${config.partyApi}?status=ACTIVE&pageSize=50&q=${encodeURIComponent(partySearch.trim())}`,
      ),
  });
  const verticals = useQuery({
    queryKey: ['ledger', 'verticals'],
    queryFn: () => api.get<Vertical[]>('/ledger/verticals'),
    enabled: isInvoice,
  });
  const accounts = useAccounts();
  const billAccounts = (accounts.data ?? []).filter(
    (a: AccountDto) =>
      !a.isGroup &&
      a.isActive &&
      !a.isCashAccount &&
      (a.accountType === 'EXPENSE' || a.accountType === 'ASSET') &&
      !a.roles.some((r) =>
        [
          'ACCOUNTS_RECEIVABLE',
          'ACCOUNTS_PAYABLE',
          'CUSTOMER_ADVANCES',
          'VENDOR_ADVANCES',
        ].includes(r),
      ),
  );

  const today = businessToday();
  const emptyLine = {
    description: '',
    target: '',
    quantity: '1',
    unitPrice: '',
    discount: '0',
    taxType: 'NONE' as const,
    taxRate: '0',
  };
  const form = useForm<Values>({
    resolver: zodResolver(editorSchema),
    defaultValues: doc
      ? {
          partyId:
            (doc.client as { id: string } | undefined)?.id ??
            (doc.vendor as { id: string } | undefined)?.id ??
            '',
          reference: (doc.vendorBillNumber as string | undefined) ?? '',
          date: (doc.issueDate ?? doc.billDate) as string,
          dueDate: doc.dueDate,
          notes: doc.notes ?? '',
          terms: (doc.terms as string | null | undefined) ?? '',
          lines: doc.lines.map((l) => ({
            description: l.description,
            target: l.verticalId ?? l.accountId ?? '',
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            discount: l.discount,
            taxType: l.taxType as Values['lines'][number]['taxType'],
            taxRate: l.taxRate,
          })),
        }
      : {
          partyId: params.get('partyId') ?? '',
          reference: '',
          date: today,
          dueDate: addDays(today, 15),
          notes: '',
          terms: '',
          lines: [emptyLine],
        },
  });
  const chosenPartyId = useWatch({ control: form.control, name: 'partyId' });
  // A party chosen earlier (or passed in the link) stays listed whatever the search shows.
  const chosenParty = useQuery({
    queryKey: [config.partyApi, 'one', chosenPartyId],
    queryFn: () => api.get<PartyDto>(`${config.partyApi}/${chosenPartyId}`),
    enabled: Boolean(chosenPartyId) && !parties.data?.some((p) => p.id === chosenPartyId),
  });
  const partyOptions = [
    ...(chosenParty.data && !parties.data?.some((p) => p.id === chosenParty.data.id)
      ? [chosenParty.data]
      : []),
    ...(parties.data ?? []),
  ];
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'lines' });
  const lines = useWatch({ control: form.control, name: 'lines' });
  const previews = lines.map(previewLine);
  const totals = previews.every((p): p is CalcLine => p !== null) ? sumLines(previews) : null;
  const { errors, isDirty } = form.formState;

  const toBody = (v: Values) => {
    const common = {
      dueDate: v.dueDate,
      notes: v.notes,
      lines: v.lines.map((l) => ({
        description: l.description,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        discount: l.discount || '0',
        taxType: l.taxType,
        taxRate: l.taxType === 'NONE' ? '0' : l.taxRate,
        ...(isInvoice ? { verticalId: l.target } : { accountId: l.target }),
      })),
    };
    const body = isInvoice
      ? { ...common, clientId: v.partyId, issueDate: v.date, terms: v.terms }
      : { ...common, vendorId: v.partyId, billDate: v.date, vendorBillNumber: v.reference };
    // Validate with the same schema the API uses; it reports anything the editor schema allows.
    const parsed = (isInvoice ? invoiceDraftSchema : billDraftSchema).safeParse(body);
    if (!parsed.success)
      throw new ApiError(
        400,
        'VALIDATION_FAILED',
        parsed.error.issues[0]?.message ?? 'Invalid document',
      );
    return body;
  };

  const onError = (err: unknown) => {
    if (err instanceof ApiError) {
      for (const issue of err.fieldIssues) {
        const m = /^lines\.(\d+)(?:\.(\w+))?/.exec(issue.path);
        if (m)
          form.setError(
            `lines.${Number(m[1])}.${m[2] === 'accountId' || m[2] === 'verticalId' || !m[2] ? 'target' : (m[2] as 'quantity')}`,
            { type: 'server', message: issue.message },
          );
        if (issue.path === 'vendorBillNumber')
          form.setError('reference', { type: 'server', message: issue.message });
      }
      setFormError(err.message);
    } else setFormError('Something went wrong.');
  };

  const saveRequest = async (v: Values) => {
    const body = toBody(v);
    return doc
      ? api.put<AnyDoc>(`${config.apiPath}/${doc.id}`, body)
      : api.post<AnyDoc>(config.apiPath, body);
  };

  const save = useMutation({
    mutationFn: saveRequest,
    onSuccess: (saved) => {
      qc.setQueryData([config.kind, saved.id], saved);
      void qc.invalidateQueries({ queryKey: [config.kind, 'list'] });
      form.reset(form.getValues());
      toast.success('Draft saved');
      if (!doc) void navigate(`${config.route}/${saved.id}`, { replace: true });
    },
    onError,
  });
  const post = useMutation({
    mutationFn: async () => {
      let id = doc?.id;
      if (!id || isDirty) id = (await saveRequest(form.getValues())).id;
      return api.post<AnyDoc>(`${config.apiPath}/${id}/${config.postAction}`);
    },
    onSuccess: (posted) => {
      qc.setQueryData([config.kind, posted.id], posted);
      void qc.invalidateQueries();
      toast.success(`${config.singular} ${config.kind === 'invoice' ? 'issued' : 'recorded'}`);
      setConfirm(null);
      void navigate(`${config.route}/${posted.id}`, { replace: true });
    },
    onError: (e) => {
      setConfirm(null);
      onError(e);
    },
  });
  const del = useMutation({
    mutationFn: () => api.delete<undefined>(`${config.apiPath}/${doc?.id ?? ''}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [config.kind, 'list'] });
      toast.success('Draft deleted');
      void navigate(config.route, { replace: true });
    },
    onError,
  });

  const canPost = hasPermission(user, config.postPermission);
  const anyTax = lines.some((l) => l.taxType !== 'NONE');

  return (
    <>
      <PageHeader
        title={
          doc
            ? `Edit draft ${config.singular.toLowerCase()}`
            : `New ${config.singular.toLowerCase()}`
        }
        description={
          isInvoice
            ? 'Drafts can be edited. Issuing assigns the invoice number and records the revenue.'
            : 'Drafts can be edited. Recording assigns a reference and records the expense and what you owe.'
        }
        actions={
          <Button asChild variant="ghost">
            <Link to={config.route}>
              <ArrowLeft aria-hidden /> {config.plural}
            </Link>
          </Button>
        }
      />
      <form
        noValidate
        onSubmit={(e) =>
          void form.handleSubmit((v) => {
            setFormError(null);
            save.mutate(v);
          })(e)
        }
      >
        <Card>
          <CardContent className="grid gap-4 border-b py-5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <FormField
                id="partyId"
                label={config.partyLabel}
                required
                error={errors.partyId?.message}
              >
                <select className={selectClass} {...form.register('partyId')}>
                  <option value="">Select {config.partyLabel.toLowerCase()}…</option>
                  {partyOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </FormField>
              <Input
                type="search"
                className="mt-1.5"
                aria-label={`Find ${config.partyLabel.toLowerCase()}`}
                placeholder={`Type to find a ${config.partyLabel.toLowerCase()}`}
                value={partySearch}
                onChange={(e) => setPartySearch(e.target.value)}
              />
              {(parties.data?.length ?? 0) === 0 && !parties.isPending && !partySearch && (
                <p className="mt-1 text-xs text-muted-foreground">
                  No {config.partyLabel.toLowerCase()}s yet.{' '}
                  <Link className="text-primary hover:underline" to={config.partyRoute}>
                    Add one first
                  </Link>
                  .
                </p>
              )}
            </div>
            {!isInvoice ? (
              <FormField
                id="reference"
                label="Vendor's bill number"
                required
                error={errors.reference?.message}
              >
                <Input {...form.register('reference')} />
              </FormField>
            ) : (
              <div className="hidden lg:block" />
            )}
            <div className="hidden lg:block" />
            <FormField id="date" label={config.dateLabel} required error={errors.date?.message}>
              <Input type="date" {...form.register('date')} />
            </FormField>
            <FormField id="dueDate" label="Due date" required error={errors.dueDate?.message}>
              <Input type="date" {...form.register('dueDate')} />
            </FormField>
          </CardContent>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-sm">
              <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    Item
                  </th>
                  <th scope="col" className="w-52 px-2 py-2.5 font-medium">
                    {isInvoice ? 'Business line' : 'Expense / asset account'}
                  </th>
                  <th scope="col" className="w-20 px-2 py-2.5 text-right font-medium">
                    Qty
                  </th>
                  <th scope="col" className="w-32 px-2 py-2.5 text-right font-medium">
                    Price (₹)
                  </th>
                  <th scope="col" className="w-28 px-2 py-2.5 text-right font-medium">
                    Discount (₹)
                  </th>
                  <th scope="col" className="w-40 px-2 py-2.5 font-medium">
                    Tax
                  </th>
                  <th scope="col" className="w-32 px-2 py-2.5 text-right font-medium">
                    Amount
                  </th>
                  <th scope="col" className="w-10 px-2 py-2.5">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {fields.map((f, i) => {
                  const err = errors.lines?.[i];
                  const pv = previews[i];
                  const taxType = lines[i]?.taxType ?? 'NONE';
                  return (
                    <tr key={f.id} className="border-t align-top">
                      <td className="px-4 py-1.5">
                        <Input
                          aria-label={`Line ${i + 1} description`}
                          aria-invalid={err?.description ? true : undefined}
                          {...form.register(`lines.${i}.description`)}
                        />
                        {err?.description && (
                          <p className="mt-1 text-xs font-medium text-danger">
                            {err.description.message}
                          </p>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <select
                          aria-label={`Line ${i + 1} ${isInvoice ? 'business line' : 'account'}`}
                          aria-invalid={err?.target ? true : undefined}
                          className={selectClass}
                          {...form.register(`lines.${i}.target`)}
                        >
                          <option value="">Select…</option>
                          {isInvoice
                            ? (verticals.data ?? [])
                                .filter((v) => v.isActive)
                                .map((v) => (
                                  <option key={v.id} value={v.id}>
                                    {v.name}
                                  </option>
                                ))
                            : billAccounts.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.code} · {a.name}
                                </option>
                              ))}
                        </select>
                        {err?.target && (
                          <p className="mt-1 text-xs font-medium text-danger">
                            {err.target.message}
                          </p>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <Input
                          aria-label={`Line ${i + 1} quantity`}
                          inputMode="decimal"
                          className="num text-right"
                          {...form.register(`lines.${i}.quantity`)}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <Input
                          aria-label={`Line ${i + 1} price`}
                          inputMode="decimal"
                          placeholder="0.00"
                          className="num text-right"
                          aria-invalid={err?.unitPrice ? true : undefined}
                          {...form.register(`lines.${i}.unitPrice`)}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <Input
                          aria-label={`Line ${i + 1} discount`}
                          inputMode="decimal"
                          className="num text-right"
                          {...form.register(`lines.${i}.discount`)}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex gap-1">
                          <select
                            aria-label={`Line ${i + 1} tax type`}
                            className={cn(selectClass, 'w-28 shrink-0')}
                            {...form.register(`lines.${i}.taxType`)}
                          >
                            <option value="NONE">No tax</option>
                            <option value="CGST_SGST">CGST+SGST</option>
                            <option value="IGST">IGST</option>
                          </select>
                          {taxType !== 'NONE' && (
                            <Input
                              aria-label={`Line ${i + 1} tax rate percent`}
                              inputMode="decimal"
                              className="num w-14 text-right"
                              {...form.register(`lines.${i}.taxRate`)}
                            />
                          )}
                        </div>
                      </td>
                      <td className="num px-2 py-2.5 text-right font-medium">
                        {pv ? (
                          <Money value={pv.total} dashZero={false} />
                        ) : (
                          <span className="text-danger" title="Check this line">
                            —
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Remove line ${i + 1}`}
                          disabled={fields.length <= 1}
                          onClick={() => remove(i)}
                        >
                          <Trash2 />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col gap-4 border-t px-5 py-4 md:flex-row md:justify-between">
            <div className="flex flex-col gap-3 md:w-1/2">
              <Button
                variant="ghost"
                size="sm"
                className="self-start"
                onClick={() => append(emptyLine)}
              >
                <Plus aria-hidden /> Add line
              </Button>
              {anyTax && (
                <Alert tone="warning">
                  <AlertCircle aria-hidden />
                  <span>
                    GST treatment is pending accountant confirmation (decision D6). Tax lines post
                    to the GST {isInvoice ? 'output' : 'input credit'} accounts.
                  </span>
                </Alert>
              )}
              <FormField id="notes" label={isInvoice ? 'Notes to client' : 'Notes'}>
                <textarea
                  rows={2}
                  className="w-full rounded-md border border-input bg-surface-raised px-3 py-2 text-sm"
                  {...form.register('notes')}
                />
              </FormField>
              {isInvoice && (
                <FormField id="terms" label="Terms">
                  <textarea
                    rows={2}
                    className="w-full rounded-md border border-input bg-surface-raised px-3 py-2 text-sm"
                    {...form.register('terms')}
                  />
                </FormField>
              )}
            </div>
            <TotalsBlock totals={totals} />
          </div>
          {formError && (
            <div className="px-5 pb-3">
              <Alert tone="danger">
                <AlertCircle aria-hidden />
                <span>{formError}</span>
              </Alert>
            </div>
          )}
          <CardFooter className="justify-between">
            <div>
              {doc && (
                <Button
                  variant="ghost"
                  className="text-danger"
                  onClick={() => setConfirm('delete')}
                >
                  <Trash2 aria-hidden /> Delete draft
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button
                type="submit"
                variant="secondary"
                disabled={save.isPending || (Boolean(doc) && !isDirty)}
              >
                {save.isPending ? (
                  <Loader2 className="animate-spin" aria-hidden />
                ) : (
                  <Save aria-hidden />
                )}{' '}
                Save draft
              </Button>
              {canPost && (
                <Button
                  disabled={!totals || post.isPending}
                  onClick={() => void form.trigger().then((ok) => ok && setConfirm('post'))}
                >
                  <Send aria-hidden /> {config.postLabel}
                </Button>
              )}
            </div>
          </CardFooter>
        </Card>
      </form>
      <ConfirmDialog
        open={confirm === 'post'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`${config.postLabel}?`}
        description={
          isInvoice
            ? 'The invoice gets its number and is posted to the ledger. To change it later you must cancel it.'
            : 'The bill is posted to the ledger. To change it later you must cancel it.'
        }
        confirmLabel={config.postLabel}
        pending={post.isPending}
        onConfirm={() => post.mutate()}
      >
        {totals && (
          <p className="text-sm">
            Total <Money value={totals.total} dashZero={false} className="font-semibold" />
          </p>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'delete'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Delete this draft?"
        description="Drafts are not in the ledger, so deleting has no accounting effect."
        confirmLabel="Delete draft"
        tone="danger"
        pending={del.isPending}
        onConfirm={() => del.mutate()}
      />
    </>
  );
}

function TotalsBlock({
  totals,
  paid,
  outstanding,
}: {
  totals: ReturnType<typeof sumLines> | null;
  paid?: string;
  outstanding?: string;
}) {
  if (!totals)
    return <p className="text-sm text-danger md:w-72">Fix the highlighted lines to see totals.</p>;
  const row = (label: string, value: string, strong = false, show = true): ReactNode =>
    show ? (
      <div
        className={cn(
          'flex justify-between gap-6 py-1',
          strong && 'border-t pt-2 text-base font-semibold',
        )}
      >
        <dt className={strong ? '' : 'text-muted-foreground'}>{label}</dt>
        <dd>
          <Money value={value} dashZero={false} />
        </dd>
      </div>
    ) : null;
  return (
    <dl className="text-sm md:w-72">
      {row('Subtotal', totals.subtotal)}
      {row('Discount', `-${totals.discountTotal}`, false, totals.discountTotal !== '0.00')}
      {row(
        'Taxable amount',
        totals.taxableTotal,
        false,
        totals.discountTotal !== '0.00' || totals.taxTotal !== '0.00',
      )}
      {row('CGST', totals.cgstTotal, false, totals.cgstTotal !== '0.00')}
      {row('SGST', totals.sgstTotal, false, totals.sgstTotal !== '0.00')}
      {row('IGST', totals.igstTotal, false, totals.igstTotal !== '0.00')}
      {row('Total', totals.total, true)}
      {paid !== undefined && row('Paid', paid, false, paid !== '0.00')}
      {outstanding !== undefined && row('Outstanding', outstanding, true)}
    </dl>
  );
}

// ── Read-only view ───────────────────────────────────────────────────────

function DocumentView({ config, doc }: { config: DocConfig; doc: AnyDoc }) {
  const user = useCurrentUser();
  const qc = useQueryClient();
  const isInvoice = config.kind === 'invoice';
  const party = (doc.client ?? doc.vendor) as { id: string; name: string };
  const number = (doc.invoiceNumber ?? doc.billNumber) as string;
  const docDate = (doc.issueDate ?? doc.billDate) as string;
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidDate, setVoidDate] = useState(() =>
    businessToday() < docDate ? docDate : businessToday(),
  );
  const [error, setError] = useState<string | null>(null);
  const open = config.openStatuses.includes(doc.status);

  const cancel = useMutation({
    mutationFn: (reason: string) =>
      api.post<AnyDoc>(`${config.apiPath}/${doc.id}/void`, { date: voidDate, reason }),
    onSuccess: (d) => {
      qc.setQueryData([config.kind, d.id], d);
      void qc.invalidateQueries();
      toast.success(`${config.singular} cancelled`);
      setVoidOpen(false);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Could not cancel.'),
  });

  return (
    <>
      <PageHeader
        title={`${config.singular} ${number}`}
        description={
          isInvoice
            ? `Issued to ${party.name}`
            : `From ${party.name} · their ref ${doc.vendorBillNumber as string}`
        }
        actions={
          <>
            <Button asChild variant="ghost">
              <Link to={config.route}>
                <ArrowLeft aria-hidden /> {config.plural}
              </Link>
            </Button>
            {doc.journalEntryId && (
              <Button asChild variant="ghost">
                <Link to={`/finance/journals/${doc.journalEntryId}`}>
                  <BookOpenText aria-hidden /> Ledger entry
                </Link>
              </Button>
            )}
            {hasPermission(user, config.postPermission) &&
              doc.status !== 'VOID' &&
              doc.amountPaid === '0.00' && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setError(null);
                    setVoidOpen(true);
                  }}
                >
                  <Ban aria-hidden /> Cancel
                </Button>
              )}
            {open && (
              <Button asChild>
                <Link
                  to={`/finance/payments/new?direction=${config.paymentDirection}&partyId=${party.id}&documentId=${doc.id}`}
                >
                  <HandCoins aria-hidden /> {isInvoice ? 'Record receipt' : 'Record payment'}
                </Link>
              </Button>
            )}
          </>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    Item
                  </th>
                  <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">
                    {isInvoice ? 'Business line' : 'Account'}
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">
                    Qty
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">
                    Price
                  </th>
                  <th
                    scope="col"
                    className="hidden px-4 py-2.5 text-right font-medium sm:table-cell"
                  >
                    Tax
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {doc.lines.map((l) => (
                  <tr key={l.id} className="border-t">
                    <td className="px-4 py-2.5">
                      {l.description}
                      {l.discount !== '0.00' && (
                        <p className="text-xs text-muted-foreground">
                          Discount <Money value={l.discount} />
                        </p>
                      )}
                    </td>
                    <td className="hidden px-4 py-2.5 text-muted-foreground md:table-cell">
                      {l.verticalName ?? `${l.accountCode ?? ''} ${l.accountName ?? ''}`}
                    </td>
                    <td className="num px-4 py-2.5 text-right">{l.quantity}</td>
                    <td className="px-4 py-2.5 text-right">
                      <Money value={l.unitPrice} dashZero={false} />
                    </td>
                    <td className="hidden px-4 py-2.5 text-right sm:table-cell">
                      {l.taxType === 'NONE' ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <span className="num">
                          {l.taxType === 'IGST' ? 'IGST' : 'GST'} {l.taxRate}% ·{' '}
                          <Money value={l.tax} />
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium">
                      <Money value={l.total} dashZero={false} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end border-t px-5 py-4">
            <TotalsBlock
              totals={{
                subtotal: doc.subtotal,
                discountTotal: doc.discountTotal,
                taxableTotal: doc.taxableTotal,
                cgstTotal: doc.cgstTotal,
                sgstTotal: doc.sgstTotal,
                igstTotal: doc.igstTotal,
                taxTotal: doc.taxTotal as string,
                total: doc.total,
              }}
              paid={doc.amountPaid}
              outstanding={doc.status === 'VOID' ? '0.00' : doc.outstanding}
            />
          </div>
          {(doc.notes ?? (doc.terms as string | null)) && (
            <div className="grid gap-3 border-t px-5 py-4 text-sm sm:grid-cols-2">
              {doc.notes && (
                <div>
                  <p className="text-xs font-medium uppercase text-muted-foreground">Notes</p>
                  <p className="whitespace-pre-line">{doc.notes}</p>
                </div>
              )}
              {typeof doc.terms === 'string' && (
                <div>
                  <p className="text-xs font-medium uppercase text-muted-foreground">Terms</p>
                  <p className="whitespace-pre-line">{doc.terms}</p>
                </div>
              )}
            </div>
          )}
        </Card>
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
              <DocumentStatusBadge
                status={doc.status}
                dueDate={doc.dueDate}
                outstanding={doc.outstanding}
              />
            </CardHeader>
            <CardContent>
              <dl className="grid gap-2.5 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">{config.partyLabel}</dt>
                  <dd>
                    <Link
                      to={`${config.partyRoute}/${party.id}`}
                      className="text-primary hover:underline"
                    >
                      {party.name}
                    </Link>
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">{config.dateLabel}</dt>
                  <dd className="num">{formatDate(docDate)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Due</dt>
                  <dd className="num">{formatDate(doc.dueDate)}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Payments applied</CardTitle>
            </CardHeader>
            <CardContent>
              {doc.allocations.length === 0 ? (
                <p className="text-sm text-muted-foreground">No payments yet.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {doc.allocations.map((a) => (
                    <li
                      key={a.id}
                      className={cn(
                        'flex items-center justify-between py-2',
                        a.voided && 'text-muted-foreground line-through',
                      )}
                    >
                      <span>
                        <Link
                          to={`/finance/payments/${a.paymentId}`}
                          className="font-mono text-xs text-primary hover:underline"
                        >
                          {a.paymentNumber}
                        </Link>
                        <span className="num ml-2 text-xs text-muted-foreground">
                          {formatDate(a.allocationDate)}
                        </span>
                      </span>
                      <Money value={a.amount} />
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
      <ConfirmDialog
        open={voidOpen}
        onOpenChange={setVoidOpen}
        title={`Cancel ${config.singular.toLowerCase()} ${number}?`}
        description="An exact reversal is posted to the ledger. The document stays on record as cancelled."
        confirmLabel={`Cancel ${config.singular.toLowerCase()}`}
        tone="danger"
        requireReason
        pending={cancel.isPending}
        error={error}
        onConfirm={(reason) => cancel.mutate(reason)}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="void-date">Cancellation date</Label>
          <Input
            id="void-date"
            type="date"
            min={docDate}
            value={voidDate}
            onChange={(e) => setVoidDate(e.target.value)}
          />
        </div>
      </ConfirmDialog>
    </>
  );
}
