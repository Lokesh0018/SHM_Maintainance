import type { ContractStatus, SubscriptionStatus } from '@businessos/shared';
import { AlertTriangle, Ban, CheckCircle2, Clock, PauseCircle, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

const CONTRACT: Record<ContractStatus, { label: string; tone: 'success' | 'warning' | 'neutral' }> =
  {
    ACTIVE: { label: 'Active', tone: 'success' },
    PAUSED: { label: 'Paused', tone: 'warning' },
    CANCELLED: { label: 'Cancelled', tone: 'neutral' },
    EXPIRED: { label: 'Expired', tone: 'neutral' },
  };

export function ContractStatusBadge({ status }: { status: ContractStatus }) {
  const c = CONTRACT[status];
  return (
    <Badge tone={c.tone}>
      {status === 'ACTIVE' ? (
        <CheckCircle2 aria-hidden />
      ) : status === 'PAUSED' ? (
        <PauseCircle aria-hidden />
      ) : (
        <Ban aria-hidden />
      )}
      {c.label}
    </Badge>
  );
}

/**
 * Mandate state only. "Active" means Razorpay may charge the customer; it never means money was
 * collected (collected amounts come from receipts).
 */
const SUB: Record<
  SubscriptionStatus,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral'; hint: string }
> = {
  CREATED: {
    label: 'Awaiting authorisation',
    tone: 'info',
    hint: 'Send the link to the customer.',
  },
  AUTHENTICATED: {
    label: 'Authorised',
    tone: 'info',
    hint: 'Mandate set up; first charge pending.',
  },
  ACTIVE: { label: 'Autopay active', tone: 'success', hint: 'Razorpay charges each cycle.' },
  PENDING: { label: 'Charge failing', tone: 'warning', hint: 'Razorpay is retrying.' },
  HALTED: { label: 'Halted', tone: 'danger', hint: 'Retries exhausted; customer must act.' },
  PAUSED: { label: 'Paused', tone: 'warning', hint: 'No charges while paused.' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral', hint: 'No further charges.' },
  COMPLETED: { label: 'Completed', tone: 'neutral', hint: 'All cycles charged.' },
  EXPIRED: { label: 'Expired', tone: 'neutral', hint: 'Never authorised in time.' },
};

export const subscriptionHint = (s: SubscriptionStatus) => SUB[s].hint;

export function SubscriptionBadge({ status }: { status: SubscriptionStatus }) {
  const c = SUB[status];
  const Icon =
    c.tone === 'success'
      ? CheckCircle2
      : c.tone === 'danger'
        ? XCircle
        : c.tone === 'warning'
          ? AlertTriangle
          : Clock;
  return (
    <Badge tone={c.tone}>
      <Icon aria-hidden /> {c.label}
    </Badge>
  );
}

export const TAX_OPTIONS = [
  { value: 'CGST_SGST', label: 'CGST + SGST (intra-state)' },
  { value: 'IGST', label: 'IGST (inter-state)' },
  { value: 'NONE', label: 'No GST' },
] as const;
