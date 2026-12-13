import {
  PERMISSIONS,
  businessToday,
  type BankAccountDto,
  type EmployeeDto,
  type EmployeeSummaryDto,
  type PayrollMonthDto,
  type SalaryRecordDto,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, HandCoins, Pencil, Plus, Users, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { KpiTile } from '@/components/finance/kpi-tile';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { SimpleDialog } from '@/features/projects/forms';

const errorText = (e: unknown, fallback: string) =>
  e instanceof ApiError ? (e.fieldIssues[0]?.message ?? e.message) : fallback;
const STATUS_TONE = { DRAFT: 'neutral', ACCRUED: 'info', VOID: 'neutral' } as const;

function useBanks(enabled: boolean) {
  return useQuery({
    queryKey: ['bank-accounts'],
    queryFn: () => api.get<BankAccountDto[]>('/bank-accounts'),
    enabled,
  });
}

function EmployeeDialog({
  employee,
  onClose,
  onSaved,
}: {
  employee: EmployeeDto | null;
  onClose: () => void;
  onSaved?: (e: EmployeeDto) => void;
}) {
  const qc = useQueryClient();
  return (
    <SimpleDialog
      title={employee ? `Edit ${employee.name}` : 'Add employee'}
      fields={[
        { name: 'name', label: 'Name', required: true },
        { name: 'designation', label: 'Designation', required: true },
        { name: 'department', label: 'Department' },
        { name: 'phone', label: 'Phone' },
        { name: 'email', label: 'Email', wide: true },
        { name: 'joiningDate', label: 'Joining date', kind: 'date', required: true },
        { name: 'exitDate', label: 'Exit date', kind: 'date' },
        {
          name: 'status',
          label: 'Status',
          kind: 'select',
          options: [
            { value: 'ACTIVE', label: 'Active' },
            { value: 'EXITED', label: 'Exited' },
          ],
        },
        { name: 'notes', label: 'Notes', kind: 'textarea', wide: true },
      ]}
      initial={{
        name: employee?.name ?? '',
        designation: employee?.designation ?? '',
        department: employee?.department ?? '',
        phone: employee?.phone ?? '',
        email: employee?.email ?? '',
        joiningDate: employee?.joiningDate ?? businessToday(),
        exitDate: employee?.exitDate ?? '',
        status: employee?.status ?? 'ACTIVE',
        notes: employee?.notes ?? '',
      }}
      onSubmit={async (v) => {
        const saved = employee
          ? await api.put<EmployeeDto>(`/hr/employees/${employee.id}`, v)
          : await api.post<EmployeeDto>('/hr/employees', v);
        void qc.invalidateQueries({ queryKey: ['hr'] });
        onSaved?.(saved);
      }}
      onClose={onClose}
    />
  );
}

export function EmployeesPage() {
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.HR_WRITE);
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const q = useQuery({
    queryKey: ['hr', 'employees'],
    queryFn: () => api.get<EmployeeSummaryDto[]>('/hr/employees'),
  });
  return (
    <>
      <PageHeader
        title="Employees"
        description="Employee records, salary structures, advances and salary history. Not a statutory payroll system."
        actions={
          <>
            <Button variant="secondary" asChild>
              <Link to="/people/payroll">
                <Wallet aria-hidden /> Monthly payroll
              </Link>
            </Button>
            {canWrite && (
              <Button onClick={() => setAdding(true)}>
                <Plus aria-hidden /> Add employee
              </Button>
            )}
          </>
        }
      />
      <Card>
        {q.isPending ? (
          <div className="p-4">
            <Skeleton className="h-24" />
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.length === 0 ? (
          <EmptyState icon={<Users className="size-5" aria-hidden />} title="No employees yet" />
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Employee</th>
                <th className="px-4 py-2.5 text-right font-medium">Monthly gross</th>
                <th className="hidden px-4 py-2.5 text-right font-medium md:table-cell">
                  Advance due
                </th>
                <th className="px-4 py-2.5 text-right font-medium">Salary payable</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {q.data.map((e) => (
                <tr key={e.id} className={e.status === 'EXITED' ? 'text-muted-foreground' : ''}>
                  <td className="px-4 py-2.5">
                    <Link
                      to={`/people/employees/${e.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {e.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      <span className="num">{e.code}</span> · {e.designation}
                      {e.department && ` · ${e.department}`}
                      {e.status === 'EXITED' && ' · exited'}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {e.monthlyGross ? (
                      <Money value={e.monthlyGross} />
                    ) : (
                      <span className="text-xs text-warning">No structure</span>
                    )}
                  </td>
                  <td className="hidden px-4 py-2.5 text-right md:table-cell">
                    <Money value={e.advanceBalance} />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Money value={e.salaryPayable} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {adding && (
        <EmployeeDialog
          employee={null}
          onClose={() => setAdding(false)}
          onSaved={(e) => void navigate(`/people/employees/${e.id}`)}
        />
      )}
    </>
  );
}

/** Actions on one salary record: edit draft, accrue, pay, void. */
function SalaryRow({
  r,
  canEdit,
  canPost,
}: {
  r: SalaryRecordDto;
  canEdit: boolean;
  canPost: boolean;
}) {
  const qc = useQueryClient();
  const banks = useBanks(canPost);
  const [dialog, setDialog] = useState<'edit' | 'pay' | null>(null);
  const [voiding, setVoiding] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['hr'] });
  const accrue = useMutation({
    mutationFn: () => api.post(`/hr/salaries/${r.id}/accrue`),
    onSuccess: () => {
      void refresh();
      toast.success(`Salary for ${r.employee.name} accrued`);
    },
    onError: (e) => toast.error(errorText(e, 'Could not accrue')),
  });
  const voidIt = useMutation({
    mutationFn: (reason: string) =>
      voiding === 'salary'
        ? api.post(`/hr/salaries/${r.id}/void`, { reason, date: businessToday() })
        : api.post(`/hr/salary-payments/${voiding ?? ''}/void`, { reason, date: businessToday() }),
    onSuccess: () => {
      void refresh();
      setVoiding(null);
    },
  });
  return (
    <li className="px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1">
          <Link to={`/people/employees/${r.employee.id}`} className="font-medium hover:underline">
            {r.employee.name}
          </Link>{' '}
          <Badge tone={STATUS_TONE[r.status]}>{r.status.toLowerCase()}</Badge>
          <span className="num block text-xs text-muted-foreground">
            {r.month} · gross {r.gross} + incentives {r.incentives} − leave {r.unpaidLeave} =
            expense {r.expense} · TDS {r.tds} · advance recovered {r.advanceRecovery}{' '}
            {r.entryNumber && `· ${r.entryNumber}`}
          </span>
        </span>
        <span className="text-right">
          <Money value={r.net} dashZero={false} />
          {r.status === 'ACCRUED' && (
            <span className="num block text-xs text-muted-foreground">
              paid {r.paid} · due {r.outstanding}
            </span>
          )}
        </span>
        <span className="flex gap-1">
          {r.status === 'DRAFT' && canEdit && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Edit ${r.employee.name}`}
              onClick={() => setDialog('edit')}
            >
              <Pencil />
            </Button>
          )}
          {r.status === 'DRAFT' && canPost && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => accrue.mutate()}
              disabled={accrue.isPending}
            >
              <CheckCircle2 aria-hidden /> Accrue
            </Button>
          )}
          {r.status === 'ACCRUED' && canPost && r.outstanding !== '0.00' && (
            <Button size="sm" onClick={() => setDialog('pay')}>
              <HandCoins aria-hidden /> Pay
            </Button>
          )}
          {r.status === 'ACCRUED' && canPost && r.paid === '0.00' && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Void salary"
              onClick={() => setVoiding('salary')}
            >
              <Ban />
            </Button>
          )}
        </span>
      </div>
      {r.payments.length > 0 && (
        <ul className="mt-1 space-y-0.5 pl-1 text-xs text-muted-foreground">
          {r.payments.map((p) => (
            <li key={p.id} className={p.status === 'VOID' ? 'line-through' : ''}>
              <span className="num">{p.number}</span> · {formatDate(p.date)} · {p.amount} from{' '}
              {p.bankAccountName}
              {p.status === 'POSTED' && canPost && (
                <button
                  type="button"
                  className="ml-2 text-danger hover:underline"
                  onClick={() => setVoiding(p.id)}
                >
                  void
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {dialog === 'edit' && (
        <SimpleDialog
          title={`Salary ${r.month} · ${r.employee.name}`}
          description="Expense = gross + incentives − unpaid leave. Net pay = expense − TDS − advance recovery."
          fields={[
            { name: 'gross', label: 'Gross (₹)', kind: 'money', required: true },
            { name: 'incentives', label: 'Incentives (₹)', kind: 'money' },
            { name: 'unpaidLeave', label: 'Unpaid leave deduction (₹)', kind: 'money' },
            { name: 'tds', label: 'TDS withheld (₹)', kind: 'money' },
            { name: 'advanceRecovery', label: 'Advance recovered (₹)', kind: 'money' },
            { name: 'notes', label: 'Notes', wide: true },
          ]}
          initial={{
            gross: r.gross,
            incentives: r.incentives,
            unpaidLeave: r.unpaidLeave,
            tds: r.tds,
            advanceRecovery: r.advanceRecovery,
            notes: r.notes ?? '',
          }}
          onSubmit={async (v) => {
            await api.put(`/hr/salaries/${r.id}`, v);
            void refresh();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'pay' && (
        <SimpleDialog
          title={`Pay ${r.employee.name}`}
          description={`Dr Salary Payable · Cr bank. Up to ${r.outstanding}.`}
          fields={[
            { name: 'date', label: 'Date', kind: 'date', required: true },
            { name: 'amount', label: 'Amount (₹)', kind: 'money', required: true },
            {
              name: 'bankAccountId',
              label: 'Paid from',
              kind: 'select',
              required: true,
              options: [
                { value: '', label: 'Choose an account' },
                ...(banks.data ?? [])
                  .filter((b) => b.isActive)
                  .map((b) => ({ value: b.id, label: b.name })),
              ],
            },
            { name: 'reference', label: 'Reference' },
          ]}
          initial={{
            date: businessToday(),
            amount: r.outstanding,
            bankAccountId: '',
            reference: '',
          }}
          submitLabel="Record payment"
          onSubmit={async (v) => {
            await api.post(`/hr/salaries/${r.id}/payments`, v);
            void refresh();
            toast.success('Salary payment recorded');
          }}
          onClose={() => setDialog(null)}
        />
      )}
      <ConfirmDialog
        open={voiding !== null}
        onOpenChange={(o) => !o && setVoiding(null)}
        title={voiding === 'salary' ? 'Void this salary accrual?' : 'Void this salary payment?'}
        description="Posts an exact reversal dated today."
        confirmLabel="Void"
        tone="danger"
        requireReason
        pending={voidIt.isPending}
        error={voidIt.error ? errorText(voidIt.error, 'Could not void') : null}
        onConfirm={(reason) => voidIt.mutate(reason)}
      />
    </li>
  );
}

export function PayrollPage() {
  const user = useCurrentUser();
  const canEdit = hasPermission(user, PERMISSIONS.HR_WRITE);
  const canPost = hasPermission(user, PERMISSIONS.PAYROLL_POST);
  const qc = useQueryClient();
  const [month, setMonth] = useState(businessToday().slice(0, 7));
  const q = useQuery({
    queryKey: ['hr', 'payroll', month],
    queryFn: () => api.get<PayrollMonthDto>(`/hr/payroll?month=${month}`),
  });
  const recon = useQuery({
    queryKey: ['hr', 'recon'],
    queryFn: () =>
      api.get<{
        salaryPayable: { ledger: string; records: string; difference: string };
        advances: { ledger: string; records: string; difference: string };
      }>('/hr/payroll/reconciliation'),
  });
  const prepare = useMutation({
    mutationFn: () =>
      api.post<{ created: number; missingStructure: string[] }>('/hr/payroll/prepare', { month }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['hr'] });
      toast.success(`${String(r.created)} draft salary record(s) created`);
      if (r.missingStructure.length > 0)
        toast.warning(`No salary structure: ${r.missingStructure.join(', ')}`);
    },
    onError: (e) => toast.error(errorText(e, 'Could not prepare payroll')),
  });
  return (
    <>
      <PageHeader
        title="Monthly Payroll"
        description="Prepare drafts from salary structures, accrue (expense and payable), then pay. Accrual and payment are separate postings."
        actions={
          <>
            <Input
              type="month"
              aria-label="Month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="w-40"
            />
            {canEdit && (
              <Button onClick={() => prepare.mutate()} disabled={prepare.isPending}>
                Prepare drafts
              </Button>
            )}
          </>
        }
      />
      {q.data && (
        <div className="mb-4 grid gap-3 sm:grid-cols-4">
          <KpiTile label="Salary expense (accrued)" value={q.data.totals.expense} />
          <KpiTile label="Net payable" value={q.data.totals.net} />
          <KpiTile label="Paid" value={q.data.totals.paid} tone="positive" />
          <KpiTile label="Still to pay" value={q.data.totals.outstanding} />
        </div>
      )}
      {recon.data &&
        (recon.data.salaryPayable.difference !== '0.00' ||
          recon.data.advances.difference !== '0.00') && (
          <Alert tone="warning" className="mb-4">
            <span>
              Ledger vs payroll records: Salary Payable differs by{' '}
              {recon.data.salaryPayable.difference}; Employee Advances by{' '}
              {recon.data.advances.difference}. Entries made before payroll records existed show
              here.
            </span>
          </Alert>
        )}
      <Card>
        {q.isPending ? (
          <div className="p-4">
            <Skeleton className="h-24" />
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <>
            {q.data.records.length === 0 ? (
              <EmptyState
                icon={<Wallet className="size-5" aria-hidden />}
                title={`No salary records for ${month}`}
                description="Prepare drafts from the employees' salary structures."
              />
            ) : (
              <ul className="divide-y">
                {q.data.records.map((r) => (
                  <SalaryRow key={r.id} r={r} canEdit={canEdit} canPost={canPost} />
                ))}
              </ul>
            )}
            {q.data.missing.length > 0 && (
              <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                Not prepared yet: {q.data.missing.map((m) => m.name).join(', ')}
              </p>
            )}
          </>
        )}
      </Card>
    </>
  );
}

export function EmployeePage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const canEdit = hasPermission(user, PERMISSIONS.HR_WRITE);
  const canPost = hasPermission(user, PERMISSIONS.PAYROLL_POST);
  const qc = useQueryClient();
  const banks = useBanks(canPost);
  const [dialog, setDialog] = useState<'edit' | 'structure' | 'advance' | null>(null);
  const q = useQuery({
    queryKey: ['hr', 'employee', id],
    queryFn: () => api.get<EmployeeDto>(`/hr/employees/${id}`),
  });
  if (q.isPending) return <Skeleton className="h-64" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const e = q.data;
  const refresh = () => qc.invalidateQueries({ queryKey: ['hr'] });
  return (
    <>
      <PageHeader
        title={e.name}
        description={`${e.code} · ${e.designation}${e.department ? ` · ${e.department}` : ''} · joined ${formatDate(e.joiningDate)}`}
        actions={
          <>
            {canPost && e.status === 'ACTIVE' && (
              <Button variant="secondary" onClick={() => setDialog('advance')}>
                <HandCoins aria-hidden /> Pay advance
              </Button>
            )}
            {canEdit && (
              <>
                <Button variant="secondary" onClick={() => setDialog('structure')}>
                  <Plus aria-hidden /> Salary change
                </Button>
                <Button variant="ghost" onClick={() => setDialog('edit')}>
                  <Pencil aria-hidden /> Edit
                </Button>
              </>
            )}
          </>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <KpiTile label="Monthly gross" value={e.monthlyGross ?? '0.00'} />
        <KpiTile label="Advance outstanding" value={e.advanceBalance} />
        <KpiTile label="Salary payable" value={e.salaryPayable} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Salary history</CardTitle>
          </CardHeader>
          {e.salaries.length === 0 ? (
            <CardContent>
              <p className="text-sm text-muted-foreground">
                No salary records yet. Prepare them from Monthly Payroll.
              </p>
            </CardContent>
          ) : (
            <ul className="divide-y border-t">
              {e.salaries.map((r) => (
                <SalaryRow key={r.id} r={r} canEdit={canEdit} canPost={canPost} />
              ))}
            </ul>
          )}
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Salary structure</CardTitle>
            </CardHeader>
            <CardContent>
              {e.structures.length === 0 ? (
                <p className="text-sm text-warning">No structure: payroll cannot be prepared.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {e.structures.map((s) => (
                    <li key={s.id} className="flex justify-between gap-2">
                      <span>From {formatDate(s.effectiveFrom)}</span>
                      <span className="num">
                        {s.basic} + {s.allowances} = <Money value={s.gross} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Advances</CardTitle>
            </CardHeader>
            <CardContent>
              {e.advances.length === 0 ? (
                <p className="text-sm text-muted-foreground">None.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {e.advances.map((a) => (
                    <li
                      key={a.id}
                      className={`flex justify-between gap-2 ${a.status === 'VOID' ? 'text-muted-foreground line-through' : ''}`}
                    >
                      <span className="num">
                        {a.number} · {formatDate(a.date)}
                      </span>
                      <Money value={a.amount} />
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          {e.projects.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Projects</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-1 text-sm">
                  {e.projects.map((p) => (
                    <li key={p.id}>
                      <Link to={`/projects/${p.id}`} className="text-primary hover:underline">
                        {p.name}
                      </Link>{' '}
                      <span className="text-xs text-muted-foreground">
                        {p.role} · {p.allocationPercent}%
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
      {dialog === 'edit' && <EmployeeDialog employee={e} onClose={() => setDialog(null)} />}
      {dialog === 'structure' && (
        <SimpleDialog
          title="Salary change"
          description="Applies to months whose last day is on or after the effective date. History is kept."
          fields={[
            { name: 'effectiveFrom', label: 'Effective from', kind: 'date', required: true },
            { name: 'basic', label: 'Basic (₹ per month)', kind: 'money', required: true },
            {
              name: 'allowances',
              label: 'Allowances (₹ per month)',
              kind: 'money',
              required: true,
            },
            { name: 'notes', label: 'Notes', wide: true },
          ]}
          initial={{ effectiveFrom: businessToday(), basic: '', allowances: '0', notes: '' }}
          onSubmit={async (v) => {
            await api.post(`/hr/employees/${id}/structures`, v);
            void refresh();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'advance' && (
        <SimpleDialog
          title={`Pay an advance to ${e.name}`}
          description="Dr Employee Advances · Cr bank. Recover it later from salary."
          fields={[
            { name: 'date', label: 'Date', kind: 'date', required: true },
            { name: 'amount', label: 'Amount (₹)', kind: 'money', required: true },
            {
              name: 'bankAccountId',
              label: 'Paid from',
              kind: 'select',
              required: true,
              options: [
                { value: '', label: 'Choose an account' },
                ...(banks.data ?? [])
                  .filter((b) => b.isActive)
                  .map((b) => ({ value: b.id, label: b.name })),
              ],
            },
            { name: 'notes', label: 'Notes', wide: true },
          ]}
          initial={{ date: businessToday(), amount: '', bankAccountId: '', notes: '' }}
          submitLabel="Pay advance"
          onSubmit={async (v) => {
            await api.post(`/hr/employees/${id}/advances`, v);
            void refresh();
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
