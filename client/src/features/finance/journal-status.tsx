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
