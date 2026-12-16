import {
  PERMISSIONS,
  addDays,
  businessToday,
  type AccountDto,
  type PartyDto,
  type PurchaseOrderDto,
  type PurchaseOrderSummaryDto,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, FileInput, Loader2, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { KpiTile } from '@/components/finance/kpi-tile';
import { Money } from '@/components/finance/money';
import { blankLine, LineEditor, toApiLines, type EditorLine } from '@/components/line-editor';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useAccounts } from '@/features/finance/api';
import { SimpleDialog, selectClass } from '@/components/simple-dialog';

const errorText = (e: unknown, fallback: string) =>
  e instanceof ApiError ? (e.fieldIssues[0]?.message ?? e.message) : fallback;
const TONE = { DRAFT: 'neutral', ISSUED: 'info', CLOSED: 'success', CANCELLED: 'neutral' } as const;

function accountTargets(accounts: AccountDto[] | undefined) {
  return (accounts ?? [])
    .filter(
      (a) =>
        !a.isGroup &&
        a.isActive &&
        (a.accountType === 'EXPENSE' || a.accountType === 'ASSET') &&
        !a.isCashAccount,
    )
    .map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }));
}

export function PurchaseOrdersPage() {
  const q = useQuery({
    queryKey: ['purchase-orders'],
    queryFn: () => api.list<PurchaseOrderSummaryDto>('/purchase-orders?pageSize=100'),
  });
  return (
    <>
      <PageHeader
        title="Purchase Orders"
        description="Orders to vendors are commitments, not expenses. The expense is posted when the vendor's bill is recorded."
        actions={
          <Button asChild>
            <Link to="/finance/purchase-orders/new">
              <Plus aria-hidden /> New purchase order
            </Link>
          </Button>
        }
      />
      <Card>
        {q.isPending ? (
          <div className="p-4">
            <Skeleton className="h-24" />
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.data.length === 0 ? (
          <EmptyState
            icon={<ClipboardCheck className="size-5" aria-hidden />}
            title="No purchase orders"
          />
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Order</th>
                <th className="px-4 py-2.5 text-right font-medium">Ordered</th>
                <th className="px-4 py-2.5 text-right font-medium">Billed</th>
                <th className="hidden px-4 py-2.5 text-right font-medium md:table-cell">Paid</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {q.data.data.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-2.5">
                    <Link
                      to={`/finance/purchase-orders/${p.id}`}
                      className="num font-medium text-primary hover:underline"
                    >
                      {p.orderNumber}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {p.vendor.name} · {formatDate(p.orderDate)}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Money value={p.total} />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Money value={p.billed} />
                  </td>
                  <td className="hidden px-4 py-2.5 text-right md:table-cell">
                    <Money value={p.paid} />
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge tone={TONE[p.status]}>{p.status.toLowerCase()}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

function PurchaseOrderEditor({
  po,
  onDone,
}: {
  po: PurchaseOrderDto | null;
  onDone: (id: string) => void;
}) {
  const accounts = useAccounts();
  const [vendorSearch, setVendorSearch] = useState('');
  const vendors = useQuery({
    queryKey: ['/vendors', 'options', vendorSearch],
    queryFn: () =>
      api.get<PartyDto[]>(
        `/vendors?status=ACTIVE&pageSize=50&q=${encodeURIComponent(vendorSearch)}`,
      ),
  });
  const [vendorId, setVendorId] = useState(po?.vendor.id ?? '');
  const [orderDate, setOrderDate] = useState(po?.orderDate ?? businessToday());
  const [expectedDate, setExpectedDate] = useState(po?.expectedDate ?? '');
  const [lines, setLines] = useState<EditorLine[]>(
    po?.lines.map((l) => ({
      description: l.description,
      target: l.accountId,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discount: l.discount,
      taxType: l.taxType,
      taxRate: l.taxRate,
    })) ?? [blankLine()],
  );
  const [error, setError] = useState<string | null>(null);
  const vendorOptions = [
    ...(po && !vendors.data?.some((v) => v.id === po.vendor.id) ? [po.vendor] : []),
    ...(vendors.data ?? []),
  ];
  const save = useMutation({
    mutationFn: () => {
      const body = {
        vendorId,
        orderDate,
        expectedDate,
        notes: '',
        lines: toApiLines(lines, 'accountId'),
      };
      return po
        ? api.put<PurchaseOrderDto>(`/purchase-orders/${po.id}`, body)
        : api.post<PurchaseOrderDto>('/purchase-orders', body);
    },
    onSuccess: (p) => {
      toast.success('Purchase order saved (draft)');
      onDone(p.id);
    },
    onError: (e) => setError(errorText(e, 'Could not save')),
  });
  return (
    <Card>
      <CardContent className="space-y-4 pt-5">
        {error && (
          <Alert tone="danger">
            <span>{error}</span>
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-4">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="po-vendor">Vendor</Label>
            <Input
              type="search"
              aria-label="Find vendor"
              placeholder="Type to find a vendor"
              value={vendorSearch}
              onChange={(e) => setVendorSearch(e.target.value)}
            />
            <select
              id="po-vendor"
              className={selectClass}
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
            >
              <option value="">Choose a vendor</option>
              {vendorOptions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="po-date">Order date</Label>
            <Input
              id="po-date"
              type="date"
              value={orderDate}
              onChange={(e) => setOrderDate(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="po-expected">Expected by</Label>
            <Input
              id="po-expected"
              type="date"
              value={expectedDate}
              onChange={(e) => setExpectedDate(e.target.value)}
            />
          </div>
        </div>
        <LineEditor
          lines={lines}
          onChange={setLines}
          targetLabel="Expense or asset account"
          targets={accountTargets(accounts.data)}
        />
        <div className="flex justify-end">
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Save draft
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function NewPurchaseOrderPage() {
  const navigate = useNavigate();
  return (
    <>
      <PageHeader
        title="New purchase order"
        description="A commitment to the vendor. Nothing is posted until their bill is recorded."
      />
      <PurchaseOrderEditor
        po={null}
        onDone={(id) => void navigate(`/finance/purchase-orders/${id}`)}
      />
    </>
  );
}

export function PurchaseOrderPage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.PURCHASES_WRITE);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [billing, setBilling] = useState(false);
  const q = useQuery({
    queryKey: ['purchase-orders', id],
    queryFn: () => api.get<PurchaseOrderDto>(`/purchase-orders/${id}`),
  });
  const status = useMutation({
    mutationFn: (st: 'ISSUED' | 'CLOSED' | 'CANCELLED') =>
      api.post(`/purchase-orders/${id}/status`, { status: st }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['purchase-orders'] }),
    onError: (e) => toast.error(errorText(e, 'Could not update')),
  });
  if (q.isPending) return <Skeleton className="h-64" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const po = q.data;
  return (
    <>
      <PageHeader
        title={`Purchase order ${po.orderNumber}`}
        description={`${po.vendor.name} · ${formatDate(po.orderDate)}${po.expectedDate ? ` · expected ${formatDate(po.expectedDate)}` : ''}`}
        actions={
          canWrite && (
            <>
              {po.status === 'DRAFT' && !editing && (
                <>
                  <Button variant="secondary" onClick={() => setEditing(true)}>
                    <Pencil aria-hidden /> Edit
                  </Button>
                  <Button onClick={() => status.mutate('ISSUED')}>Issue to vendor</Button>
                </>
              )}
              {po.status === 'ISSUED' && (
                <>
                  <Button onClick={() => setBilling(true)}>
                    <FileInput aria-hidden /> Record vendor bill
                  </Button>
                  <Button variant="ghost" onClick={() => status.mutate('CLOSED')}>
                    Close
                  </Button>
                </>
              )}
              {(po.status === 'DRAFT' || po.status === 'ISSUED') && (
                <Button variant="ghost" onClick={() => status.mutate('CANCELLED')}>
                  Cancel
                </Button>
              )}
            </>
          )
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <KpiTile label="Ordered" value={po.total} hint="Commitment, not an expense" />
        <KpiTile label="Billed (expense posted)" value={po.billed} />
        <KpiTile label="Paid" value={po.paid} tone="positive" />
        <KpiTile label="Left to bill (before GST)" value={po.remainingToBill} />
      </div>
      {editing ? (
        <PurchaseOrderEditor
          po={po}
          onDone={() => {
            setEditing(false);
            void qc.invalidateQueries({ queryKey: ['purchase-orders'] });
          }}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <table className="w-full text-sm">
              <tbody className="divide-y">
                {po.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2">
                      {l.description}
                      <span className="block text-xs text-muted-foreground">{l.accountName}</span>
                    </td>
                    <td className="num px-4 py-2 text-right">
                      {l.quantity} × <Money value={l.unitPrice} />
                    </td>
                    <td className="px-4 py-2 text-right">
                      <Money value={l.total} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Bills</CardTitle>
            </CardHeader>
            <CardContent>
              {po.bills.length === 0 ? (
                <p className="text-sm text-muted-foreground">No bills yet.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {po.bills.map((b) => (
                    <li key={b.id} className="flex justify-between gap-2">
                      <Link
                        to={`/finance/bills/${b.id}`}
                        className="num text-primary hover:underline"
                      >
                        {b.number ?? 'Draft'}
                      </Link>
                      <span className="num text-xs">
                        {b.status.toLowerCase()} · paid {b.paid} of {b.total}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      )}
      {billing && (
        <SimpleDialog
          title="Record the vendor's bill"
          description="Creates a draft bill with the order's lines. Check it against the vendor's bill, then record it."
          fields={[
            { name: 'vendorBillNumber', label: "Vendor's bill number", required: true, wide: true },
            { name: 'billDate', label: 'Bill date', kind: 'date', required: true },
            { name: 'dueDate', label: 'Due date', kind: 'date', required: true },
          ]}
          initial={{
            vendorBillNumber: '',
            billDate: businessToday(),
            dueDate: addDays(businessToday(), 15),
          }}
          submitLabel="Create draft bill"
          onSubmit={async (v) => {
            const r = await api.post<{ billId: string }>(`/purchase-orders/${id}/bill`, v);
            void qc.invalidateQueries();
            void navigate(`/finance/bills/${r.billId}`);
          }}
          onClose={() => setBilling(false)}
        />
      )}
    </>
  );
}
