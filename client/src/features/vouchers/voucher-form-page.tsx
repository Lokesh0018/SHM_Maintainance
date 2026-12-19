import {
  PERMISSIONS,
  amountInWordsINR,
  businessToday,
  normaliseWhatsAppNumber,
  type ClientDto,
  type VoucherDto,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, Loader2, Save, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { ClientPicker } from '@/components/client-picker';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api } from '@/lib/api';
import { SignatureBlock, VoucherRow, VoucherSheet } from './voucher-sheet';
import { formatWhatsApp } from './share';

const AMOUNT = /^\d{1,13}(\.\d{1,2})?$/;
const textarea =
  'min-h-16 w-full rounded-2xl border border-input bg-white/90 px-4 py-2.5 text-sm focus-visible:border-ring aria-invalid:border-danger';
const signInput = 'border-0 bg-transparent text-center shadow-none focus-visible:outline-ring/30';

interface FormState {
  voucherDate: string;
  amount: string;
  paidTo: string;
  clientId: string;
  whatsappNumber: string;
  onAccountOf: string;
  preparedBy: string;
  receivedBy: string;
}

type Errors = Partial<Record<keyof FormState, string>>;

/** New voucher (/vouchers/new) or edit (/vouchers/:id/edit). */
export function VoucherFormPage() {
  const { id } = useParams();
  const existing = useQuery({
    queryKey: ['/vouchers', id],
    queryFn: () => api.get<VoucherDto>(`/vouchers/${id ?? ''}`),
    enabled: Boolean(id),
  });
  if (id && existing.isPending) return <Skeleton className="h-[560px]" />;
  if (id && existing.isError)
    return <ErrorState error={existing.error} onRetry={() => void existing.refetch()} />;
  return <VoucherForm key={id ?? 'new'} voucher={existing.data ?? null} />;
}

function VoucherForm({ voucher }: { voucher: VoucherDto | null }) {
  const user = useCurrentUser();
  const canPickClient = hasPermission(user, PERMISSIONS.CLIENTS_READ);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [f, setF] = useState<FormState>(() => ({
    voucherDate: voucher?.voucherDate ?? businessToday(),
    amount: voucher?.amount ?? '',
    paidTo: voucher?.paidTo ?? '',
    clientId: voucher?.client?.id ?? '',
    whatsappNumber: voucher?.whatsappNumber ? formatWhatsApp(voucher.whatsappNumber) : '',
    onAccountOf: voucher?.onAccountOf ?? '',
    preparedBy: voucher?.preparedBy ?? user.name,
    receivedBy: voucher?.receivedBy ?? '',
  }));
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(Boolean(voucher?.client));
  const set = (k: keyof FormState) => (value: string) => {
    setF((s) => ({ ...s, [k]: value }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const amountOk = AMOUNT.test(f.amount.trim()) && Number(f.amount) > 0;
  const words = amountOk ? amountInWordsINR(f.amount.trim()) : '';

  const pickClient = async (clientId: string) => {
    set('clientId')(clientId);
    if (!clientId) return;
    try {
      const c = await api.get<ClientDto>(`/clients/${clientId}`);
      setF((s) => ({
        ...s,
        paidTo: c.name,
        whatsappNumber: c.phone ?? s.whatsappNumber,
      }));
    } catch {
      // The name can still be typed by hand.
    }
  };

  const validate = (): Errors => {
    const e: Errors = {};
    if (!f.voucherDate) e.voucherDate = 'Choose the date';
    if (!amountOk) e.amount = 'Enter an amount like 1250.50';
    if (!f.paidTo.trim()) e.paidTo = 'Enter who was paid';
    if (f.whatsappNumber.trim() && !normaliseWhatsAppNumber(f.whatsappNumber))
      e.whatsappNumber = 'Enter a mobile number, e.g. 98765 43210';
    if (!f.onAccountOf.trim()) e.onAccountOf = 'Enter what the payment is for';
    if (!f.preparedBy.trim()) e.preparedBy = 'Enter who prepared the voucher';
    return e;
  };

  const save = useMutation({
    mutationFn: () => {
      const body = {
        voucherDate: f.voucherDate,
        amount: f.amount.trim(),
        paidTo: f.paidTo,
        clientId: f.clientId || null,
        whatsappNumber: f.whatsappNumber.trim() || null,
        onAccountOf: f.onAccountOf,
        preparedBy: f.preparedBy,
        receivedBy: f.receivedBy,
      };
      return voucher
        ? api.put<VoucherDto>(`/vouchers/${voucher.id}`, body)
        : api.post<VoucherDto>('/vouchers', body);
    },
    onSuccess: (v) => {
      void qc.invalidateQueries({ queryKey: ['/vouchers'] });
      qc.setQueryData(['/vouchers', v.id], v);
      toast.success(
        voucher ? `Voucher ${v.voucherNumber} updated` : `Voucher ${v.voucherNumber} saved`,
      );
      void navigate(`/vouchers/${v.id}`, { replace: true });
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        const fieldErrors: Errors = {};
        for (const i of e.fieldIssues) fieldErrors[i.path as keyof FormState] = i.message;
        setErrors(fieldErrors);
        setFormError(e.fieldIssues.length ? 'Check the highlighted fields.' : e.message);
      } else setFormError('Could not save the voucher.');
    },
  });

  const submit = () => {
    setFormError(null);
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length === 0) save.mutate();
  };

  return (
    <>
      <PageHeader
        title={voucher ? `Edit ${voucher.voucherNumber}` : 'New payment voucher'}
        description="Fill in the voucher. The PV number is given when it is saved; then download the PDF or send it on WhatsApp."
        actions={
          <Button asChild variant="ghost">
            <Link to={voucher ? `/vouchers/${voucher.id}` : '/vouchers'}>
              <ArrowLeft aria-hidden /> {voucher ? 'Voucher' : 'Vouchers'}
            </Link>
          </Button>
        }
      />
      <form
        noValidate
        className="mx-auto max-w-4xl"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <VoucherSheet
          number={voucher?.voucherNumber ?? null}
          footer={
            <div className="flex flex-col gap-3 border-t border-border/60 bg-surface/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-8">
              {formError && (
                <Alert tone="danger" className="sm:mr-auto">
                  <AlertCircle aria-hidden />
                  <span>{formError}</span>
                </Alert>
              )}
              <Button asChild variant="secondary">
                <Link to={voucher ? `/vouchers/${voucher.id}` : '/vouchers'}>Cancel</Link>
              </Button>
              <Button type="submit" disabled={save.isPending}>
                {save.isPending ? (
                  <Loader2 className="animate-spin" aria-hidden />
                ) : (
                  <Save aria-hidden />
                )}
                {voucher ? 'Save changes' : 'Save voucher'}
              </Button>
            </div>
          }
        >
          <div className="grid gap-x-8 sm:grid-cols-2">
            <VoucherRow label="PV No." className="sm:grid-cols-[90px_1fr]">
              <p className="font-mono text-sm text-deep">
                {voucher?.voucherNumber ?? (
                  <span className="font-sans text-muted-foreground">Given when saved</span>
                )}
              </p>
            </VoucherRow>
            <VoucherRow
              label="Dated"
              htmlFor="v-date"
              className="sm:grid-cols-[90px_1fr]"
              error={errors.voucherDate}
            >
              <Input
                id="v-date"
                type="date"
                value={f.voucherDate}
                aria-invalid={errors.voucherDate ? true : undefined}
                onChange={(e) => set('voucherDate')(e.target.value)}
              />
            </VoucherRow>
          </div>
          <VoucherRow label="Sum of Rupees" htmlFor="v-amount" error={errors.amount}>
            <div className="relative sm:max-w-xs">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                ₹
              </span>
              <Input
                id="v-amount"
                inputMode="decimal"
                placeholder="0.00"
                className="num pl-8 text-right text-base font-semibold"
                value={f.amount}
                aria-invalid={errors.amount ? true : undefined}
                onChange={(e) => set('amount')(e.target.value)}
              />
            </div>
          </VoucherRow>
          <VoucherRow label="In Words">
            <p
              className="min-h-10 rounded-2xl bg-primary-soft/60 px-4 py-2.5 text-sm italic text-deep"
              aria-live="polite"
            >
              {words || (
                <span className="not-italic text-muted-foreground">Filled in from the amount</span>
              )}
            </p>
          </VoucherRow>
          <VoucherRow label="Paid To" htmlFor="v-paid-to" error={errors.paidTo}>
            <div className="flex flex-col gap-2">
              <div className="flex gap-2">
                <Input
                  id="v-paid-to"
                  placeholder="Name of the person or business paid"
                  value={f.paidTo}
                  aria-invalid={errors.paidTo ? true : undefined}
                  onChange={(e) => set('paidTo')(e.target.value)}
                />
                {canPickClient && (
                  <Button
                    type="button"
                    variant="secondary"
                    aria-pressed={showPicker}
                    onClick={() => setShowPicker((s) => !s)}
                  >
                    <Users aria-hidden /> <span className="hidden sm:inline">Clients</span>
                  </Button>
                )}
              </div>
              {canPickClient && showPicker && (
                <ClientPicker
                  id="v-client"
                  value={f.clientId}
                  current={voucher?.client ?? null}
                  onChange={(cid) => void pickClient(cid)}
                />
              )}
            </div>
          </VoucherRow>
          <VoucherRow
            label="WhatsApp No."
            htmlFor="v-whatsapp"
            hint="The payee's mobile number, used to send the PDF. Optional."
            error={errors.whatsappNumber}
          >
            <Input
              id="v-whatsapp"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              placeholder="98765 43210"
              className="sm:max-w-xs"
              value={f.whatsappNumber}
              aria-invalid={errors.whatsappNumber ? true : undefined}
              onChange={(e) => set('whatsappNumber')(e.target.value)}
            />
          </VoucherRow>
          <VoucherRow label="On Account of" htmlFor="v-account" error={errors.onAccountOf}>
            <textarea
              id="v-account"
              rows={2}
              maxLength={500}
              placeholder="What the payment is for"
              className={textarea}
              value={f.onAccountOf}
              aria-invalid={errors.onAccountOf ? true : undefined}
              onChange={(e) => set('onAccountOf')(e.target.value)}
            />
          </VoucherRow>
          <div className="mt-8 grid gap-8 sm:grid-cols-2">
            <SignatureBlock label="Prepared By">
              <Input
                aria-label="Prepared by"
                className={signInput}
                value={f.preparedBy}
                aria-invalid={errors.preparedBy ? true : undefined}
                onChange={(e) => set('preparedBy')(e.target.value)}
              />
            </SignatureBlock>
            <SignatureBlock label="Received By">
              <Input
                aria-label="Received by (optional)"
                placeholder="Optional"
                className={signInput}
                value={f.receivedBy}
                onChange={(e) => set('receivedBy')(e.target.value)}
              />
            </SignatureBlock>
          </div>
          {errors.preparedBy && (
            <p className="text-xs font-medium text-danger">{errors.preparedBy}</p>
          )}
        </VoucherSheet>
      </form>
    </>
  );
}
