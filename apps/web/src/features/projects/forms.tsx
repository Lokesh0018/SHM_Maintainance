import { zodResolver } from '@hookform/resolvers/zod';
import {
  PROJECT_STATUSES,
  businessToday,
  projectInputSchema,
  type ProjectDto,
  type ProjectInput,
  type ProjectTypeDto,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { ClientPicker } from '@/components/client-picker';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
import { api } from '@/lib/api';
import { applyServerErrors } from '@/lib/forms';
import { TAX_OPTIONS } from '@/features/amc/common';

export const selectClass =
  'h-9 w-full rounded-md border border-input bg-surface-raised px-2 text-sm';
export const textareaClass =
  'w-full rounded-md border border-input bg-surface-raised px-3 py-2 text-sm';
export const PROJECT_STATUS_LABEL: Record<(typeof PROJECT_STATUSES)[number], string> = {
  PLANNED: 'Planned',
  ACTIVE: 'Active',
  ON_HOLD: 'On hold',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

const FIELDS = [
  'clientId',
  'typeId',
  'name',
  'scope',
  'location',
  'contractValue',
  'estimatedCost',
  'taxType',
  'taxRate',
  'startDate',
  'endDate',
  'status',
  'notes',
] as const;

export function ProjectDialog({
  project,
  onClose,
  onSaved,
}: {
  project: ProjectDto | null;
  onClose: () => void;
  onSaved?: (p: ProjectDto) => void;
}) {
  const qc = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const types = useQuery({
    queryKey: ['projects', 'types'],
    queryFn: () => api.get<ProjectTypeDto[]>('/project-types'),
  });
  const invoiced = project?.milestones.some((m) => m.invoice) ?? false;
  const form = useForm<ProjectInput>({
    resolver: zodResolver(projectInputSchema),
    defaultValues: project
      ? {
          clientId: project.client.id,
          typeId: project.type.id,
          name: project.name,
          scope: project.scope ?? '',
          location: project.location ?? '',
          contractValue: project.figures.contractValue,
          estimatedCost: project.figures.estimatedCost ?? '',
          taxType: project.taxType,
          taxRate: project.taxRate,
          startDate: project.startDate ?? '',
          endDate: project.endDate ?? '',
          status: project.status,
          notes: project.notes ?? '',
        }
      : {
          clientId: '',
          typeId: '',
          name: '',
          scope: '',
          location: '',
          contractValue: '',
          estimatedCost: '',
          taxType: 'CGST_SGST',
          taxRate: '18',
          startDate: businessToday(),
          endDate: '',
          status: 'PLANNED',
          notes: '',
        },
  });
  const taxType = useWatch({ control: form.control, name: 'taxType' });
  const save = useMutation({
    mutationFn: (v: ProjectInput) =>
      project
        ? api.put<ProjectDto>(`/projects/${project.id}`, v)
        : api.post<ProjectDto>('/projects', v),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: ['projects'] });
      toast.success(project ? 'Project updated' : `Project ${p.projectNumber} created`);
      onSaved?.(p);
      onClose();
    },
    onError: (e) => setFormError(applyServerErrors(e, form.setError, FIELDS)),
  });
  const err = form.formState.errors;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <form
          noValidate
          onSubmit={(e) =>
            void form.handleSubmit((v) => {
              setFormError(null);
              save.mutate(v);
            })(e)
          }
        >
          <DialogHeader>
            <DialogTitle>{project ? `Edit ${project.projectNumber}` : 'New project'}</DialogTitle>
            <DialogDescription>
              The contract value is a reference figure and is never posted. Revenue is recorded only
              when milestones are invoiced.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid max-h-[65vh] gap-4 overflow-y-auto sm:grid-cols-2">
            {formError && (
              <Alert tone="danger" className="sm:col-span-2">
                <AlertCircle aria-hidden />
                <span>{formError}</span>
              </Alert>
            )}
            <FormField id="p-client" label="Client" required error={err.clientId?.message}>
              <Controller
                control={form.control}
                name="clientId"
                render={({ field }) => (
                  <ClientPicker
                    id="p-client"
                    value={field.value}
                    onChange={field.onChange}
                    disabled={invoiced}
                    current={project?.client}
                  />
                )}
              />
            </FormField>
            <FormField id="p-type" label="Project type" required error={err.typeId?.message}>
              <select className={selectClass} {...form.register('typeId')}>
                <option value="">Choose a type</option>
                {types.data
                  ?.filter((t) => t.isActive || t.id === project?.type.id)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </select>
            </FormField>
            <div className="sm:col-span-2">
              <FormField id="p-name" label="Project name" required error={err.name?.message}>
                <Input {...form.register('name')} />
              </FormField>
            </div>
            <FormField
              id="p-value"
              label="Contract value (₹, before GST)"
              required
              error={err.contractValue?.message}
            >
              <Input
                inputMode="decimal"
                className="num text-right"
                {...form.register('contractValue')}
              />
            </FormField>
            <FormField id="p-est" label="Estimated cost (₹)" error={err.estimatedCost?.message}>
              <Input
                inputMode="decimal"
                className="num text-right"
                {...form.register('estimatedCost')}
              />
            </FormField>
            <FormField id="p-tax" label="GST on milestone invoices">
              <select className={selectClass} disabled={invoiced} {...form.register('taxType')}>
                {TAX_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="p-rate" label="GST rate (%)" error={err.taxRate?.message}>
              <Input
                inputMode="decimal"
                className="num text-right"
                disabled={invoiced || taxType === 'NONE'}
                {...form.register('taxRate')}
              />
            </FormField>
            <FormField id="p-start" label="Start date" error={err.startDate?.message}>
              <Input type="date" {...form.register('startDate')} />
            </FormField>
            <FormField id="p-end" label="End date" error={err.endDate?.message}>
              <Input type="date" {...form.register('endDate')} />
            </FormField>
            <FormField id="p-status" label="Status" required>
              <select className={selectClass} {...form.register('status')}>
                {PROJECT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {PROJECT_STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="p-loc" label="Location" error={err.location?.message}>
              <Input {...form.register('location')} />
            </FormField>
            <div className="sm:col-span-2">
              <FormField id="p-scope" label="Scope" error={err.scope?.message}>
                <textarea rows={3} className={textareaClass} {...form.register('scope')} />
              </FormField>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A small generic dialog for simple field lists (milestones, team, adjustments, campaigns...). */
export interface SimpleField {
  name: string;
  label: string;
  kind?: 'text' | 'date' | 'money' | 'number' | 'select' | 'textarea';
  options?: readonly { value: string; label: string }[];
  required?: boolean;
  hint?: string;
  wide?: boolean;
}

export function SimpleDialog({
  title,
  description,
  fields,
  initial,
  submitLabel = 'Save',
  onSubmit,
  onClose,
}: {
  title: string;
  description?: string;
  fields: SimpleField[];
  initial: Record<string, string>;
  submitLabel?: string;
  onSubmit: (values: Record<string, string>) => Promise<unknown>;
  onClose: () => void;
}) {
  const [values, setValues] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const submit = async () => {
    setPending(true);
    setError(null);
    setFieldErrors({});
    try {
      await onSubmit(values);
      onClose();
    } catch (e) {
      const issues =
        e && typeof e === 'object' && 'fieldIssues' in e
          ? (e as { fieldIssues: { path: string; message: string }[] }).fieldIssues
          : [];
      const mapped: Record<string, string> = {};
      for (const i of issues) {
        const key = fields.find((f) => i.path === f.name || i.path.endsWith(`.${f.name}`))?.name;
        if (key) mapped[key] = i.message;
      }
      setFieldErrors(mapped);
      setError(
        Object.keys(mapped).length === issues.length && issues.length > 0
          ? null
          : e instanceof Error
            ? e.message
            : 'Could not save',
      );
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          <DialogBody className="grid gap-4 sm:grid-cols-2">
            {error && (
              <Alert tone="danger" className="sm:col-span-2">
                <AlertCircle aria-hidden />
                <span>{error}</span>
              </Alert>
            )}
            {fields.map((f) => {
              const id = `sd-${f.name}`;
              const common = {
                value: values[f.name] ?? '',
                onChange: (e: { target: { value: string } }) =>
                  setValues((v) => ({ ...v, [f.name]: e.target.value })),
              };
              const control =
                f.kind === 'select' ? (
                  <select className={selectClass} {...common}>
                    {f.options?.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : f.kind === 'textarea' ? (
                  <textarea rows={3} className={textareaClass} {...common} />
                ) : (
                  <Input
                    type={f.kind === 'date' ? 'date' : 'text'}
                    inputMode={
                      f.kind === 'money' ? 'decimal' : f.kind === 'number' ? 'numeric' : undefined
                    }
                    className={
                      f.kind === 'money' || f.kind === 'number' ? 'num text-right' : undefined
                    }
                    {...common}
                  />
                );
              return (
                <div key={f.name} className={f.wide ? 'sm:col-span-2' : undefined}>
                  <FormField
                    id={id}
                    label={f.label}
                    required={f.required ?? false}
                    {...(f.hint ? { hint: f.hint } : {})}
                    error={fieldErrors[f.name]}
                  >
                    {control}
                  </FormField>
                </div>
              );
            })}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" aria-hidden />} {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
