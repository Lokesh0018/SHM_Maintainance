import type { JournalStatus } from '@businessos/shared';
import { CheckCircle2, FilePen, Undo2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

export function JournalStatusBadge({ status }: { status: JournalStatus }) {
  if (status === 'POSTED')
    return (
      <Badge tone="success">
        <CheckCircle2 aria-hidden /> Posted
      </Badge>
    );
  if (status === 'REVERSED')
    return (
      <Badge tone="warning">
        <Undo2 aria-hidden /> Reversed
      </Badge>
    );
  return (
    <Badge>
      <FilePen aria-hidden /> Draft
    </Badge>
  );
}

const SOURCE_LABELS: Record<string, string> = {
  MANUAL_JOURNAL: 'Manual journal',
  JOURNAL_REVERSAL: 'Reversal',
};
export function sourceLabel(sourceType: string): string {
  return (
    SOURCE_LABELS[sourceType] ??
    sourceType
      .replace(/_/g, ' ')
      .toLowerCase()
      .replace(/^\w/, (c) => c.toUpperCase())
  );
}
