import { AlertCircle, Loader2 } from 'lucide-react';
import { useState } from 'react';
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

/** Field styles shared by simple forms (native select and textarea). */
export const selectClass =
  'h-10 w-full cursor-pointer rounded-xl border border-input bg-surface-raised px-3 text-sm transition-colors focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring/30';
export const textareaClass =
  'w-full rounded-xl border border-input bg-surface-raised px-3 py-2 text-sm transition-colors focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring/30';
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
