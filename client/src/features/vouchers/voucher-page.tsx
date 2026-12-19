import { PERMISSIONS, type VoucherDto } from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Copy,
  Download,
  Loader2,
  MessageCircle,
  Pencil,
  Share2,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api } from '@/lib/api';
import { formatDate, formatDateTime, formatINR } from '@/lib/format';
import {
  canShareFiles,
  fetchVoucherPdf,
  formatWhatsApp,
  publicPdfUrl,
  saveFile,
  whatsappUrl,
} from './share';
import { SignatureBlock, VoucherRow, VoucherSheet } from './voucher-sheet';

export function VoucherPage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.PAYMENTS_WRITE);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['/vouchers', id],
    queryFn: () => api.get<VoucherDto>(`/vouchers/${id}`),
  });
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const pdf = useMutation({
    mutationFn: async (mode: 'download' | 'share') => {
      if (!q.data) return;
      const file = await fetchVoucherPdf(q.data);
      if (mode === 'download') {
        saveFile(file);
        return;
      }
      try {
        await navigator.share({
          files: [file],
          title: `Payment voucher ${q.data.voucherNumber}`,
          text: `Payment voucher ${q.data.voucherNumber} for ${formatINR(q.data.amount)}`,
        });
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        throw e;
      }
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not share the PDF.'),
  });

  const remove = useMutation({
    mutationFn: () => api.delete(`/vouchers/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['/vouchers'] });
      toast.success('Voucher deleted');
      void navigate('/vouchers', { replace: true });
    },
    onError: (e) => setDeleteError(e instanceof ApiError ? e.message : 'Could not delete.'),
  });

  if (q.isPending) return <Skeleton className="h-[560px]" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const v = q.data;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicPdfUrl(v));
      toast.success('PDF link copied');
    } catch {
      toast.error('Could not copy the link.');
    }
  };

  return (
    <>
      <PageHeader
        title={`Voucher ${v.voucherNumber}`}
        description={`Paid to ${v.paidTo} · ${formatDate(v.voucherDate)}`}
        actions={
          <>
            <Button asChild variant="ghost">
              <Link to="/vouchers">
                <ArrowLeft aria-hidden /> Vouchers
              </Link>
            </Button>
            {canWrite && (
              <>
                <Button asChild variant="secondary">
                  <Link to={`/vouchers/${v.id}/edit`}>
                    <Pencil aria-hidden /> Edit
                  </Link>
                </Button>
                <Button
                  variant="secondary"
                  aria-label="Delete voucher"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteOpen(true);
                  }}
                >
                  <Trash2 aria-hidden /> <span className="hidden sm:inline">Delete</span>
                </Button>
              </>
            )}
          </>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <VoucherSheet number={v.voucherNumber}>
          <div className="grid gap-x-8 sm:grid-cols-2">
            <VoucherRow label="PV No." className="sm:grid-cols-[90px_1fr]">
              <p className="font-mono text-sm text-deep">{v.voucherNumber}</p>
            </VoucherRow>
            <VoucherRow label="Dated" className="sm:grid-cols-[90px_1fr]">
              <p className="num text-sm">{formatDate(v.voucherDate)}</p>
            </VoucherRow>
          </div>
          <VoucherRow label="Sum of Rupees">
            <p className="num text-lg font-semibold text-navy">{formatINR(v.amount)}</p>
          </VoucherRow>
          <VoucherRow label="In Words">
            <p className="text-sm italic text-deep">{v.amountInWords}</p>
          </VoucherRow>
          <VoucherRow label="Paid To">
            <p className="text-sm font-medium">
              {v.client ? (
                <Link to={`/clients/${v.client.id}`} className="text-primary hover:underline">
                  {v.paidTo}
                </Link>
              ) : (
                v.paidTo
              )}
            </p>
          </VoucherRow>
          <VoucherRow label="On Account of">
            <p className="whitespace-pre-line text-sm">{v.onAccountOf}</p>
          </VoucherRow>
          <div className="mt-10 grid gap-8 sm:grid-cols-2">
            <SignatureBlock label="Prepared By">
              <p className="text-sm">{v.preparedBy}</p>
            </SignatureBlock>
            <SignatureBlock label="Received By">
              <p className="min-h-5 text-sm">{v.receivedBy ?? ''}</p>
            </SignatureBlock>
          </div>
        </VoucherSheet>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Send to the payee</CardTitle>
                <CardDescription>
                  {v.whatsappNumber
                    ? `WhatsApp ${formatWhatsApp(v.whatsappNumber)}`
                    : 'No WhatsApp number saved: you choose the chat in WhatsApp.'}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-2.5">
              <Button asChild className="bg-[#1fa855] shadow-none hover:bg-[#178a45]">
                <a href={whatsappUrl(v)} target="_blank" rel="noopener noreferrer">
                  <MessageCircle aria-hidden /> Send on WhatsApp
                </a>
              </Button>
              <p className="text-xs text-muted-foreground">
                Opens the chat with a message and a link to download the voucher PDF.
              </p>
              {canShareFiles() && (
                <Button
                  variant="secondary"
                  disabled={pdf.isPending}
                  onClick={() => pdf.mutate('share')}
                >
                  {pdf.isPending && pdf.variables === 'share' ? (
                    <Loader2 className="animate-spin" aria-hidden />
                  ) : (
                    <Share2 aria-hidden />
                  )}
                  Share PDF file
                </Button>
              )}
              <Button
                variant="secondary"
                disabled={pdf.isPending}
                onClick={() => pdf.mutate('download')}
              >
                {pdf.isPending && pdf.variables === 'download' ? (
                  <Loader2 className="animate-spin" aria-hidden />
                ) : (
                  <Download aria-hidden />
                )}
                Download PDF
              </Button>
              <Button variant="ghost" onClick={() => void copyLink()}>
                <Copy aria-hidden /> Copy PDF link
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="text-xs text-muted-foreground">
              <p>Created {formatDateTime(v.createdAt)}</p>
              {v.updatedAt !== v.createdAt && <p>Last changed {formatDateTime(v.updatedAt)}</p>}
              <p className="mt-2">
                A voucher is a document only; it does not post to the accounts. Anyone with the PDF
                link can open this voucher.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete ${v.voucherNumber}?`}
        description="The voucher and its PDF link stop working. The deletion is recorded in the audit log; its number is not reused."
        confirmLabel="Delete voucher"
        tone="danger"
        pending={remove.isPending}
        error={deleteError}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
}
