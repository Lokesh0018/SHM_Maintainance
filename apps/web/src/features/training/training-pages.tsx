import {
  BATCH_STATUSES,
  Decimal,
  PERMISSIONS,
  addMonths,
  businessToday,
  toMoneyString,
  type BatchDto,
  type BatchSummaryDto,
  type CourseDto,
  type EnrollmentDto,
  type InstitutionDto,
} from '@businessos/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  BookOpen,
  Building2,
  FileText,
  GraduationCap,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { KpiTile } from '@/components/finance/kpi-tile';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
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
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api, toQueryString } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { TAX_OPTIONS } from '@/features/amc/common';
import { CostPanel } from '@/features/costs/cost-panel';
import { SimpleDialog, selectClass } from '@/features/projects/forms';

const BATCH_LABEL: Record<(typeof BATCH_STATUSES)[number], string> = {
  PLANNED: 'Planned',
  RUNNING: 'Running',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};
const statusOptions = BATCH_STATUSES.map((s) => ({ value: s, label: BATCH_LABEL[s] }));

// ── Catalog: institutions and courses ─────────────────────────────────────

export function TrainingCatalogPage() {
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.TRAINING_WRITE);
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<
    | { kind: 'institution'; item: InstitutionDto | null }
    | { kind: 'course'; institutionId: string; item: CourseDto | null }
    | null
  >(null);
  const q = useQuery({
    queryKey: ['training', 'institutions'],
    queryFn: () => api.get<InstitutionDto[]>('/training/institutions'),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['training'] });
  return (
    <>
      <PageHeader
        title="Institutions & Courses"
        description="Where training happens and what it costs the student."
        actions={
          canWrite && (
            <Button onClick={() => setDialog({ kind: 'institution', item: null })}>
              <Plus aria-hidden /> New institution
            </Button>
          )
        }
      />
      {q.isPending ? (
        <Skeleton className="h-40" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Building2 className="size-5" aria-hidden />}
            title="No institutions yet"
            description="Add an institution, then its courses, then batches to enrol students into."
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {q.data.map((i) => (
            <Card key={i.id}>
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div>
                  <CardTitle>
                    {i.name} {!i.isActive && <Badge className="ml-1">Inactive</Badge>}
                  </CardTitle>
                  <p className="text-xs text-muted-foreground">
                    {[i.city, i.contactName, i.phone, i.email].filter(Boolean).join(' · ') ||
                      'No contact details'}
                  </p>
                </div>
                {canWrite && (
                  <span className="flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setDialog({ kind: 'course', institutionId: i.id, item: null })}
                    >
                      <Plus aria-hidden /> Course
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Edit ${i.name}`}
                      onClick={() => setDialog({ kind: 'institution', item: i })}
                    >
                      <Pencil />
                    </Button>
                  </span>
                )}
              </CardHeader>
              <CardContent>
                {i.courses.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No courses yet.</p>
                ) : (
                  <ul className="divide-y text-sm">
                    {i.courses.map((c) => (
                      <li key={c.id} className="flex items-center gap-2 py-2">
                        <BookOpen className="size-4 text-muted-foreground" aria-hidden />
                        <span className="min-w-0 flex-1">
                          {c.name}{' '}
                          {c.code && (
                            <span className="text-xs text-muted-foreground">({c.code})</span>
                          )}
                          {!c.isActive && <Badge className="ml-1">Retired</Badge>}
                          <span className="block text-xs text-muted-foreground">
                            {c.durationHours ? `${String(c.durationHours)} h · ` : ''}
                            {c.taxType === 'NONE' ? 'No GST' : `GST ${c.taxRate}%`}
                          </span>
                        </span>
                        <Money value={c.fee} />
                        {canWrite && (
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Edit ${c.name}`}
                            onClick={() =>
                              setDialog({ kind: 'course', institutionId: i.id, item: c })
                            }
                          >
                            <Pencil />
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {dialog?.kind === 'institution' && (
        <SimpleDialog
          title={dialog.item ? 'Edit institution' : 'New institution'}
          fields={[
            { name: 'name', label: 'Institution', required: true, wide: true },
            { name: 'contactName', label: 'Contact person' },
            { name: 'phone', label: 'Phone' },
            { name: 'email', label: 'Email' },
            { name: 'city', label: 'City' },
            {
              name: 'isActive',
              label: 'Status',
              kind: 'select',
              options: [
                { value: 'true', label: 'Active' },
                { value: 'false', label: 'Inactive' },
              ],
            },
          ]}
          initial={{
            name: dialog.item?.name ?? '',
            contactName: dialog.item?.contactName ?? '',
            phone: dialog.item?.phone ?? '',
            email: dialog.item?.email ?? '',
            city: dialog.item?.city ?? '',
            isActive: String(dialog.item?.isActive ?? true),
          }}
          onSubmit={async (v) => {
            const body = { ...v, isActive: v.isActive === 'true' };
            await (dialog.item
              ? api.put(`/training/institutions/${dialog.item.id}`, body)
              : api.post('/training/institutions', body));
            void refresh();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'course' && (
        <SimpleDialog
          title={dialog.item ? 'Edit course' : 'New course'}
          fields={[
            { name: 'name', label: 'Course', required: true, wide: true },
            { name: 'code', label: 'Code' },
            { name: 'durationHours', label: 'Duration (hours)', kind: 'number' },
            { name: 'fee', label: 'Default fee (₹, before GST)', kind: 'money', required: true },
            {
              name: 'taxType',
              label: 'GST',
              kind: 'select',
              options: TAX_OPTIONS.map((t) => ({ value: t.value, label: t.label })),
            },
            { name: 'taxRate', label: 'GST rate (%)', kind: 'money' },
            {
              name: 'isActive',
              label: 'Status',
              kind: 'select',
              options: [
                { value: 'true', label: 'Offered' },
                { value: 'false', label: 'Retired' },
              ],
            },
          ]}
          initial={{
            name: dialog.item?.name ?? '',
            code: dialog.item?.code ?? '',
            durationHours: dialog.item?.durationHours ? String(dialog.item.durationHours) : '',
            fee: dialog.item?.fee ?? '',
            taxType: dialog.item?.taxType ?? 'CGST_SGST',
            taxRate: dialog.item?.taxRate ?? '18',
            isActive: String(dialog.item?.isActive ?? true),
          }}
          onSubmit={async (v) => {
            const body = {
              ...v,
              institutionId: dialog.institutionId,
              isActive: v.isActive === 'true',
            };
            await (dialog.item
              ? api.put(`/training/courses/${dialog.item.id}`, body)
              : api.post('/training/courses', body));
            void refresh();
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}

// ── Batches ──────────────────────────────────────────────────────────────

function useCourseOptions() {
  const q = useQuery({
    queryKey: ['training', 'institutions'],
    queryFn: () => api.get<InstitutionDto[]>('/training/institutions'),
  });
  return (q.data ?? []).flatMap((i) =>
    i.courses
      .filter((c) => c.isActive)
      .map((c) => ({ value: c.id, label: `${c.name} · ${i.name}` })),
  );
}

function BatchDialog({
  batch,
  onClose,
  onSaved,
}: {
  batch: BatchDto | null;
  onClose: () => void;
  onSaved?: (b: BatchDto) => void;
}) {
  const qc = useQueryClient();
  const courses = useCourseOptions();
  return (
    <SimpleDialog
      title={batch ? 'Edit batch' : 'New batch'}
      fields={[
        {
          name: 'courseId',
          label: 'Course',
          kind: 'select',
          required: true,
          options: [{ value: '', label: 'Choose a course' }, ...courses],
          wide: true,
        },
        { name: 'name', label: 'Batch name', required: true },
        { name: 'trainerName', label: 'Trainer' },
        { name: 'startDate', label: 'Start', kind: 'date' },
        { name: 'endDate', label: 'End', kind: 'date' },
        { name: 'capacity', label: 'Seats', kind: 'number' },
        { name: 'status', label: 'Status', kind: 'select', options: statusOptions },
      ]}
      initial={{
        courseId: batch?.course.id ?? '',
        name: batch?.name ?? '',
        trainerName: batch?.trainerName ?? '',
        startDate: batch?.startDate ?? '',
        endDate: batch?.endDate ?? '',
        capacity: batch?.capacity ? String(batch.capacity) : '',
        status: batch?.status ?? 'PLANNED',
      }}
      onSubmit={async (v) => {
        const saved = batch
          ? await api.put<BatchDto>(`/training/batches/${batch.id}`, v)
          : await api.post<BatchDto>('/training/batches', v);
        void qc.invalidateQueries({ queryKey: ['training'] });
        onSaved?.(saved);
      }}
      onClose={onClose}
    />
  );
}

export function BatchesPage() {
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.TRAINING_WRITE);
  const navigate = useNavigate();
  const [status, setStatus] = useState<(typeof BATCH_STATUSES)[number] | ''>('');
  const [creating, setCreating] = useState(false);
  const q = useQuery({
    queryKey: ['training', 'batches', status],
    queryFn: () =>
      api.list<BatchSummaryDto>(`/training/batches${toQueryString({ status, pageSize: 100 })}`),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader
        title="Training Batches"
        description="Enrolments, installment collections and batch profitability."
        actions={
          canWrite && (
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden /> New batch
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap gap-1 border-b px-4 py-3" role="group" aria-label="Status">
          {(['', ...BATCH_STATUSES] as const).map((s) => (
            <Button
              key={s || 'all'}
              size="sm"
              variant={status === s ? 'secondary' : 'ghost'}
              aria-pressed={status === s}
              onClick={() => setStatus(s)}
            >
              {s ? BATCH_LABEL[s] : 'All'}
            </Button>
          ))}
        </div>
        {q.isPending ? (
          <div className="p-4">
            <Skeleton className="h-24" />
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.data.length === 0 ? (
          <EmptyState
            icon={<GraduationCap className="size-5" aria-hidden />}
            title="No batches"
            description="Set up institutions and courses first, then create a batch."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Batch</th>
                  <th className="px-4 py-2.5 text-right font-medium">Students</th>
                  <th className="hidden px-4 py-2.5 text-right font-medium md:table-cell">
                    Collected
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium">Outstanding</th>
                  <th className="hidden px-4 py-2.5 text-right font-medium lg:table-cell">
                    Revenue
                  </th>
                  <th className="hidden px-4 py-2.5 text-right font-medium lg:table-cell">Cost</th>
                  <th className="px-4 py-2.5 text-right font-medium">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {q.data.data.map((b) => (
                  <tr key={b.id} className="hover:bg-muted/30">
                    <td className="px-4 py-2.5">
                      <Link
                        to={`/training/batches/${b.id}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {b.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {b.course.name} · {b.institution.name}
                        {b.startDate && ` · ${formatDate(b.startDate)}`}
                      </span>
                      <Badge className="mt-1">{BATCH_LABEL[b.status]}</Badge>
                    </td>
                    <td className="num px-4 py-2.5 text-right">
                      {b.figures.enrolled}
                      {b.capacity ? ` / ${String(b.capacity)}` : ''}
                    </td>
                    <td className="hidden px-4 py-2.5 text-right md:table-cell">
                      <Money value={b.figures.collected} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Money value={b.figures.outstanding} />
                    </td>
                    <td className="hidden px-4 py-2.5 text-right lg:table-cell">
                      <Money value={b.figures.revenue} />
                    </td>
                    <td className="hidden px-4 py-2.5 text-right lg:table-cell">
                      <Money value={b.figures.cost} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Money
                        value={b.figures.margin}
                        className={b.figures.margin.startsWith('-') ? 'text-danger' : ''}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {creating && (
        <BatchDialog
          batch={null}
          onClose={() => setCreating(false)}
          onSaved={(b) => void navigate(`/training/batches/${b.id}`)}
        />
      )}
    </>
  );
}

/** Splits a fee into n equal monthly installments; the last absorbs the paise remainder. */
function splitPlan(fee: string, count: number, firstDue: string) {
  if (!/^\d{1,13}(\.\d{1,2})?$/.test(fee) || count < 1) return [];
  const total = new Decimal(fee);
  const part = total.dividedBy(count).toDecimalPlaces(2, Decimal.ROUND_DOWN);
  return Array.from({ length: count }, (_, i) => ({
    dueDate: addMonths(firstDue, i),
    amount: toMoneyString(i === count - 1 ? total.minus(part.times(count - 1)) : part),
  }));
}

function EnrollDialog({ batch, onClose }: { batch: BatchDto; onClose: () => void }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [studentQuery, setStudentQuery] = useState('');
  const [studentId, setStudentId] = useState('');
  const [student, setStudent] = useState({ name: '', email: '', phone: '' });
  const institutions = useQuery({
    queryKey: ['training', 'institutions'],
    queryFn: () => api.get<InstitutionDto[]>('/training/institutions'),
  });
  const course = institutions.data?.flatMap((i) => i.courses).find((c) => c.id === batch.course.id);
  const [fee, setFee] = useState<string | null>(null);
  const feeValue = fee ?? course?.fee ?? '';
  const [plan, setPlan] = useState<{ dueDate: string; amount: string }[] | null>(null);
  const rows = plan ?? splitPlan(feeValue, 1, businessToday());
  const [error, setError] = useState<string | null>(null);
  const students = useQuery({
    queryKey: ['training', 'students', studentQuery],
    queryFn: () =>
      api.get<{ id: string; name: string; phone: string | null; email: string | null }[]>(
        `/training/students?q=${encodeURIComponent(studentQuery)}`,
      ),
    enabled: mode === 'existing',
  });
  const sum = rows.reduce(
    (a, r) => (/^\d+(\.\d{1,2})?$/.test(r.amount) ? a.plus(r.amount) : a),
    new Decimal(0),
  );
  const balanced = /^\d+(\.\d{1,2})?$/.test(feeValue) && sum.eq(feeValue);
  const save = useMutation({
    mutationFn: () =>
      api.post(`/training/batches/${batch.id}/enrollments`, {
        studentId: mode === 'existing' ? studentId : '',
        student: mode === 'new' ? student : null,
        enrolledOn: businessToday(),
        fee: feeValue,
        installments: rows,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['training'] });
      toast.success('Student enrolled');
      onClose();
    },
    onError: (e) =>
      setError(
        e instanceof ApiError ? (e.fieldIssues[0]?.message ?? e.message) : 'Could not enrol',
      ),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Enrol a student</DialogTitle>
          <DialogDescription>
            Nothing is posted until an installment is invoiced. A new student gets their own billing
            record for invoices and receipts.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid max-h-[65vh] gap-4 overflow-y-auto">
          {error && (
            <Alert tone="danger">
              <AlertCircle aria-hidden />
              <span>{error}</span>
            </Alert>
          )}
          <div className="flex gap-1" role="group" aria-label="Student">
            <Button
              size="sm"
              variant={mode === 'new' ? 'secondary' : 'ghost'}
              aria-pressed={mode === 'new'}
              onClick={() => setMode('new')}
            >
              New student
            </Button>
            <Button
              size="sm"
              variant={mode === 'existing' ? 'secondary' : 'ghost'}
              aria-pressed={mode === 'existing'}
              onClick={() => setMode('existing')}
            >
              Existing student
            </Button>
          </div>
          {mode === 'new' ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="en-name">Student name</Label>
                <Input
                  id="en-name"
                  value={student.name}
                  onChange={(e) => setStudent({ ...student, name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="en-phone">Phone</Label>
                <Input
                  id="en-phone"
                  value={student.phone}
                  onChange={(e) => setStudent({ ...student, phone: e.target.value })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="en-email">Email</Label>
                <Input
                  id="en-email"
                  value={student.email}
                  onChange={(e) => setStudent({ ...student, email: e.target.value })}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <Input
                type="search"
                aria-label="Find student"
                placeholder="Name, phone or email"
                value={studentQuery}
                onChange={(e) => setStudentQuery(e.target.value)}
              />
              <select
                aria-label="Student"
                className={selectClass}
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
              >
                <option value="">Choose a student</option>
                {students.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.phone ? `· ${s.phone}` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="en-fee">Agreed fee (₹, before GST)</Label>
              <Input
                id="en-fee"
                inputMode="decimal"
                className="num text-right"
                value={feeValue}
                onChange={(e) => {
                  setFee(e.target.value);
                  setPlan(null);
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="en-count">Installments</Label>
              <select
                id="en-count"
                className={selectClass}
                value={rows.length}
                onChange={(e) =>
                  setPlan(splitPlan(feeValue, Number(e.target.value), businessToday()))
                }
              >
                {[1, 2, 3, 4, 6, 12].map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? 'Single payment' : `${String(n)} monthly installments`}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[2rem_1fr_1fr] items-center gap-2">
                <span className="num text-sm text-muted-foreground">{i + 1}.</span>
                <Input
                  type="date"
                  aria-label={`Installment ${String(i + 1)} due date`}
                  value={r.dueDate}
                  onChange={(e) =>
                    setPlan(rows.map((x, j) => (j === i ? { ...x, dueDate: e.target.value } : x)))
                  }
                />
                <Input
                  inputMode="decimal"
                  aria-label={`Installment ${String(i + 1)} amount`}
                  className="num text-right"
                  value={r.amount}
                  onChange={(e) =>
                    setPlan(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))
                  }
                />
              </div>
            ))}
            <p
              className={`text-right text-xs ${balanced ? 'text-muted-foreground' : 'text-danger'}`}
            >
              Installments total {toMoneyString(sum)}{' '}
              {balanced ? '= fee' : `(must equal ${feeValue || '0.00'})`} · GST{' '}
              {batch.taxType === 'NONE' ? 'none' : `${batch.taxRate}%`} is added on each invoice
            </p>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => save.mutate()} disabled={!balanced || save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Enrol
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EnrollmentRow({
  e,
  canWrite,
  canInvoice,
}: {
  e: EnrollmentDto;
  canWrite: boolean;
  canInvoice: boolean;
}) {
  const qc = useQueryClient();
  const invoice = useMutation({
    mutationFn: (installmentId: string) =>
      api.post(`/training/installments/${installmentId}/invoice`, { issueDate: businessToday() }),
    onSuccess: () => {
      void qc.invalidateQueries();
      toast.success('Installment invoiced');
    },
    onError: (err) => toast.error(err.message),
  });
  const status = useMutation({
    mutationFn: (s: 'ACTIVE' | 'COMPLETED' | 'DROPPED') =>
      api.post(`/training/enrollments/${e.id}/status`, { status: s }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['training'] }),
  });
  return (
    <li className="px-4 py-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span>
          <span className="font-medium">{e.student.name}</span>
          {e.status !== 'ACTIVE' && <Badge className="ml-2">{e.status.toLowerCase()}</Badge>}
          <span className="block text-xs text-muted-foreground">
            {[e.student.phone, e.student.email].filter(Boolean).join(' · ')} · enrolled{' '}
            {formatDate(e.enrolledOn)}
          </span>
        </span>
        <span className="num text-right text-xs">
          Fee <Money value={e.totalWithTax} /> incl. GST · paid{' '}
          <Money value={e.paid} dashZero={false} /> · due{' '}
          <Money value={e.outstanding} dashZero={false} /> · not invoiced{' '}
          <Money value={e.notYetInvoiced} dashZero={false} />
        </span>
      </div>
      <ul className="mt-2 grid gap-1">
        {e.installments.map((i) => (
          <li
            key={i.id}
            className="flex flex-wrap items-center gap-2 rounded-md bg-muted/30 px-2 py-1 text-xs"
          >
            <span className="num w-6">{i.seq}.</span>
            <span className="num w-24">{formatDate(i.dueDate)}</span>
            <Money value={i.amount} className="w-24 text-right" />
            {i.invoice ? (
              <>
                <Link
                  to={`/finance/invoices/${i.invoice.id}`}
                  className="num text-primary hover:underline"
                >
                  {i.invoice.number}
                </Link>
                <span className="text-muted-foreground">
                  paid {i.invoice.paid} of {i.invoice.total}
                </span>
              </>
            ) : (
              canInvoice &&
              e.status !== 'DROPPED' && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => invoice.mutate(i.id)}
                  disabled={invoice.isPending}
                >
                  <FileText aria-hidden /> Invoice
                </Button>
              )
            )}
          </li>
        ))}
      </ul>
      {canWrite && e.status === 'ACTIVE' && (
        <div className="mt-2 flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => status.mutate('COMPLETED')}>
            Mark completed
          </Button>
          <Button size="sm" variant="ghost" onClick={() => status.mutate('DROPPED')}>
            <Trash2 aria-hidden /> Dropped out
          </Button>
        </div>
      )}
    </li>
  );
}

export function BatchPage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.TRAINING_WRITE);
  const canInvoice = canWrite && hasPermission(user, PERMISSIONS.SALES_POST);
  const [dialog, setDialog] = useState<'edit' | 'enrol' | null>(null);
  const q = useQuery({
    queryKey: ['training', 'batch', id],
    queryFn: () => api.get<BatchDto>(`/training/batches/${id}`),
  });
  if (q.isPending)
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-64" />
      </div>
    );
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const b = q.data;
  const f = b.figures;
  const full = b.capacity !== null && f.enrolled >= b.capacity;
  return (
    <>
      <PageHeader
        title={b.name}
        description={`${b.course.name} · ${b.institution.name}${b.trainerName ? ` · Trainer ${b.trainerName}` : ''}`}
        actions={
          canWrite && (
            <>
              <Button variant="secondary" onClick={() => setDialog('edit')}>
                <Pencil aria-hidden /> Edit
              </Button>
              {(b.status === 'PLANNED' || b.status === 'RUNNING') && (
                <Button onClick={() => setDialog('enrol')} disabled={full}>
                  <UserPlus aria-hidden /> {full ? 'Batch full' : 'Enrol student'}
                </Button>
              )}
            </>
          )
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <KpiTile
          label="Fees agreed"
          value={f.feesAgreed}
          hint={`${String(f.enrolled)} student(s) · before GST`}
        />
        <KpiTile
          label="Collected"
          value={f.collected}
          tone="positive"
          hint={`of ${f.invoiced} invoiced`}
        />
        <KpiTile
          label="Outstanding"
          value={f.outstanding}
          hint={`${f.notYetInvoiced} not yet invoiced`}
        />
        <KpiTile label="Batch costs" value={f.cost} />
        <KpiTile label="Margin" value={f.margin} tone="positive" hint={`Revenue ${f.revenue}`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Students and installments</CardTitle>
          </CardHeader>
          {b.enrollments.length === 0 ? (
            <CardContent>
              <p className="text-sm text-muted-foreground">No students enrolled yet.</p>
            </CardContent>
          ) : (
            <ul className="divide-y border-t">
              {b.enrollments.map((e) => (
                <EnrollmentRow key={e.id} e={e} canWrite={canWrite} canInvoice={canInvoice} />
              ))}
            </ul>
          )}
        </Card>
        <CostPanel
          targetType="BATCH"
          targetId={b.id}
          costs={b.costs}
          canWrite={canWrite}
          title="Trainer and batch costs"
        />
      </div>
      {dialog === 'edit' && <BatchDialog batch={b} onClose={() => setDialog(null)} />}
      {dialog === 'enrol' && <EnrollDialog batch={b} onClose={() => setDialog(null)} />}
    </>
  );
}
