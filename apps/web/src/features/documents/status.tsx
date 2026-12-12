import { businessToday } from '@businessos/shared';
import { AlertTriangle, CheckCircle2, CircleDashed, FilePen, Ban, Clock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

/** Invoice/bill status; open documents past their due date show as Overdue. */
export function DocumentStatusBadge({
  status,
  dueDate,
  outstanding,
}: {
  status: string;
  dueDate: string;
  outstanding: string;
}) {
  const open = ['ISSUED', 'OPEN', 'PARTIALLY_PAID'].includes(status);
  if (open && outstanding !== '0.00' && dueDate < businessToday()) {
    return (
      <Badge tone="danger">
        <AlertTriangle aria-hidden /> Overdue
      </Badge>
    );
  }
  switch (status) {
    case 'DRAFT':
      return (
        <Badge>
          <FilePen aria-hidden /> Draft
        </Badge>
      );
    case 'ISSUED':
      return (
        <Badge tone="info">
          <Clock aria-hidden /> Issued
        </Badge>
      );
    case 'OPEN':
      return (
        <Badge tone="info">
          <Clock aria-hidden /> Unpaid
        </Badge>
      );
    case 'PARTIALLY_PAID':
      return (
        <Badge tone="warning">
          <CircleDashed aria-hidden /> Part paid
        </Badge>
      );
    case 'PAID':
      return (
        <Badge tone="success">
          <CheckCircle2 aria-hidden /> Paid
        </Badge>
      );
    case 'VOID':
      return (
        <Badge>
          <Ban aria-hidden /> Cancelled
        </Badge>
      );
    default:
      return <Badge>{status}</Badge>;
  }
}

export function PaymentStatusBadge({ status }: { status: string }) {
  return status === 'VOID' ? (
    <Badge>
      <Ban aria-hidden /> Void
    </Badge>
  ) : (
    <Badge tone="success">
      <CheckCircle2 aria-hidden /> Posted
    </Badge>
  );
}
