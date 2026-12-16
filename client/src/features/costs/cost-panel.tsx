import {
  COST_CATEGORIES_FOR,
  COST_CATEGORY_LABELS,
  type AllocatableLineDto,
  type BillSummaryDto,
  type CostAllocationDto,
  type CostCategory,
  type CostTarget,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link2, Loader2, Plus, Receipt, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Money } from '@/components/finance/money';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError, api } from '@/lib/api';
import { formatDate } from '@/lib/format';

const selectClass =
  'h-10 w-full cursor-pointer rounded-full border border-input bg-white/90 px-4 text-sm';

function AllocateDialog({
  targetType,
  targetId,
  onClose,
}: {
  targetType: CostTarget;
  targetId: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [billId, setBillId] = useState('');
  const [lineId, setLineId] = useState('');
  const [category, setCategory] = useState<CostCategory>(
    COST_CATEGORIES_FOR[targetType][0] ?? 'OTHER',
  );
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const bills = useQuery({
    queryKey: ['bills', 'allocatable', search],
    queryFn: () =>
      api.get<BillSummaryDto[]>(`/bills?pageSize=25&q=${encodeURIComponent(search.trim())}`),
  });
  const lines = useQuery({
    queryKey: ['bills', billId, 'allocatable-lines'],
    queryFn: () => api.get<AllocatableLineDto[]>(`/bills/${billId}/allocatable-lines`),
    enabled: Boolean(billId),
  });
  const line = lines.data?.find((l) => l.id === lineId);
  const save = useMutation({
    mutationFn: () =>
      api.post('/cost-allocations', {
        targetType,
        targetId,
        vendorBillLineId: lineId,
        category,
        amount,
        notes,
      }),
    onSuccess: () => {
      void qc.invalidateQueries();
      toast.success('Cost allocated');
      onClose();
    },
    onError: (e) =>
      setError(
        e instanceof ApiError ? (e.fieldIssues[0]?.message ?? e.message) : 'Could not allocate',
      ),
  });
  const posted = bills.data?.filter((b) => b.status !== 'DRAFT' && b.status !== 'VOID') ?? [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Allocate a cost</DialogTitle>
          <DialogDescription>
            Choose a recorded vendor bill line. The bill already posted the expense; this only
            assigns it here, so nothing is counted twice. Amounts are before GST.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          {error && (
            <Alert tone="danger">
              <span>{error}</span>
            </Alert>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="ca-search">Find bill</Label>
            <Input
              id="ca-search"
              type="search"
              placeholder="Bill number, vendor or vendor reference"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ca-bill">Bill</Label>
            <select
              id="ca-bill"
              className={selectClass}
              value={billId}
              onChange={(e) => {
                setBillId(e.target.value);
                setLineId('');
              }}
            >
              <option value="">Choose a recorded bill ({posted.length} shown)</option>
              {posted.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.billNumber} · {b.vendor.name} · {formatDate(b.billDate)}
                </option>
              ))}
            </select>
          </div>
          {billId && (
            <div className="space-y-1.5">
              <Label htmlFor="ca-line">Line</Label>
              <select
                id="ca-line"
                className={selectClass}
                value={lineId}
                onChange={(e) => {
                  setLineId(e.target.value);
                  const l = lines.data?.find((x) => x.id === e.target.value);
                  if (l) setAmount(l.available);
                }}
              >
                <option value="">Choose a line</option>
                {lines.data?.map((l) => (
                  <option key={l.id} value={l.id} disabled={Number(l.available) <= 0}>
                    {l.description} · {l.available} of {l.taxable} free
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ca-cat">Category</Label>
              <select
                id="ca-cat"
                className={selectClass}
                value={category}
                onChange={(e) => setCategory(e.target.value as CostCategory)}
              >
                {COST_CATEGORIES_FOR[targetType].map((c) => (
                  <option key={c} value={c}>
                    {COST_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ca-amount">Amount (₹, before GST)</Label>
              <Input
                id="ca-amount"
                inputMode="decimal"
                className="num text-right"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              {line && <p className="text-xs text-muted-foreground">Up to {line.available}</p>}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ca-notes">Notes</Label>
            <Input id="ca-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => save.mutate()} disabled={!lineId || !amount || save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Allocate
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Costs traced to their source bills, with allocate/remove for writers. */
export function CostPanel({
  targetType,
  targetId,
  costs,
  canWrite,
  title = 'Costs',
}: {
  targetType: CostTarget;
  targetId: string;
  costs: CostAllocationDto[];
  canWrite: boolean;
  title?: string;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/cost-allocations/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries();
      setRemoving(null);
    },
  });
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <Receipt className="size-4 text-muted-foreground" aria-hidden /> {title}
        </CardTitle>
        {canWrite && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            <Plus aria-hidden /> Allocate cost
          </Button>
        )}
      </CardHeader>
      {costs.length === 0 ? (
        <CardContent>
          <p className="text-sm text-muted-foreground">
            No costs yet. Record the vendor bill first, then allocate its lines here.
          </p>
        </CardContent>
      ) : (
        <ul className="divide-y border-t">
          {costs.map((c) => (
            <li key={c.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{COST_CATEGORY_LABELS[c.category]}</span>
                <span className="text-muted-foreground"> · {c.lineDescription}</span>
                <span className="block text-xs text-muted-foreground">
                  <Link2 className="mr-1 inline size-3" aria-hidden />
                  <Link to={`/finance/bills/${c.bill.id}`} className="hover:underline">
                    {c.bill.number}
                  </Link>{' '}
                  · {c.bill.vendorName} · {formatDate(c.bill.date)}
                  {c.notes && ` · ${c.notes}`}
                </span>
              </span>
              <Money value={c.amount} />
              {canWrite && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Remove allocation"
                  onClick={() => setRemoving(c.id)}
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <AllocateDialog
          targetType={targetType}
          targetId={targetId}
          onClose={() => setOpen(false)}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Remove this allocation?"
        description="The bill and its expense are unchanged; only the link to this record is removed."
        confirmLabel="Remove"
        tone="danger"
        pending={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </Card>
  );
}
