import type { VoucherDto } from '@businessos/shared';
import { ApiError } from '@/lib/api';
import { formatDate, formatINR } from '@/lib/format';

export function voucherFileName(v: Pick<VoucherDto, 'voucherNumber'>): string {
  return `Payment-Voucher-${v.voucherNumber.replace(/\//g, '-')}.pdf`;
}

/** Public link to the voucher PDF (no sign-in; the token is unguessable). */
export function publicPdfUrl(v: Pick<VoucherDto, 'shareToken'>): string {
  return `${window.location.origin}/api/v1/public/vouchers/${v.shareToken}/pdf`;
}

export function whatsappMessage(v: VoucherDto): string {
  return [
    `Dear ${v.paidTo},`,
    '',
    `Please find your payment voucher ${v.voucherNumber} dated ${formatDate(v.voucherDate)} for ${formatINR(v.amount)} (${v.amountInWords}), on account of ${v.onAccountOf}.`,
    '',
    `Download the PDF: ${publicPdfUrl(v)}`,
    '',
    'Regards,',
    'SHM Technologies',
  ].join('\n');
}

/** wa.me chat with the payee's number (or the contact chooser without one), message filled in. */
export function whatsappUrl(v: VoucherDto): string {
  const text = encodeURIComponent(whatsappMessage(v));
  return v.whatsappNumber
    ? `https://wa.me/${v.whatsappNumber}?text=${text}`
    : `https://wa.me/?text=${text}`;
}

/** The signed-in copy of the PDF. */
export async function fetchVoucherPdf(v: VoucherDto): Promise<File> {
  const res = await fetch(`/api/v1/vouchers/${v.id}/pdf`, { credentials: 'same-origin' });
  if (!res.ok) throw new ApiError(res.status, 'HTTP_ERROR', 'Could not create the PDF.');
  const blob = await res.blob();
  return new File([blob], voucherFileName(v), { type: 'application/pdf' });
}

export function saveFile(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Phones (and some desktops) can hand the PDF file itself to WhatsApp through the share sheet. */
export function canShareFiles(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({
      files: [new File(['x'], 'probe.pdf', { type: 'application/pdf' })],
    });
  } catch {
    return false;
  }
}

/** "919876543210" → "+91 98765 43210" for display. */
export function formatWhatsApp(n: string): string {
  if (n.length === 12 && n.startsWith('91')) return `+91 ${n.slice(2, 7)} ${n.slice(7)}`;
  return `+${n}`;
}
