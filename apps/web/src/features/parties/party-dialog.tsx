import { zodResolver } from '@hookform/resolvers/zod';
import { CLIENT_TYPES, type ClientDto, type PartyDto } from '@businessos/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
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
import type { PartyConfig } from './config';

const FIELDS = [
  'name',
  'clientType',
  'contactName',
  'email',
  'phone',
  'gstin',
  'pan',
  'addressLine1',
  'addressLine2',
  'city',
  'state',
  'stateCode',
  'postalCode',
  'notes',
] as const;
type Values = Record<(typeof FIELDS)[number], string>;
const selectClass =
  'h-9 w-full rounded-md border border-input bg-surface-raised px-2 text-sm shadow-xs';

export function PartyDialog({
  config,
  party,
  onClose,
  onSaved,
}: {
  config: PartyConfig;
  party: PartyDto | null;
  onClose: () => void;
  onSaved?: (p: PartyDto) => void;
}) {
  const qc = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const isClient = config.kind === 'client';
  const form = useForm<Values>({
    // The shared schema validates and normalises (empty strings become null on the server side too).
    resolver: zodResolver(config.schema) as never,
    defaultValues: Object.fromEntries(
      FIELDS.map((f) => [
        f,
        f === 'clientType'
          ? ((party as ClientDto | null)?.clientType ?? 'BUSINESS')
          : ((party as unknown as Record<string, string | null> | null)?.[f] ?? ''),
      ]),
    ) as Values,
  });
  const { errors } = form.formState;
  const err = (f: (typeof FIELDS)[number]) => errors[f]?.message;

  const save = useMutation({
    mutationFn: (v: Values) => {
      const body = isClient
        ? v
        : Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'clientType'));
      return party
        ? api.put<PartyDto>(`${config.apiPath}/${party.id}`, body)
        : api.post<PartyDto>(config.apiPath, body);
    },
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: [config.kind] });
      toast.success(`${config.singular} ${party ? 'updated' : 'created'}`);
      onSaved?.(p);
      onClose();
    },
    onError: (e) => setFormError(applyServerErrors(e, form.setError, FIELDS)),
  });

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
            <DialogTitle>
              {party ? `Edit ${party.name}` : `New ${config.singular.toLowerCase()}`}
            </DialogTitle>
            <DialogDescription>
              Details appear on {isClient ? 'invoices and statements' : 'bills and payment records'}
              .
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid max-h-[65vh] gap-4 overflow-y-auto sm:grid-cols-2">
            {formError && (
              <Alert tone="danger" className="sm:col-span-2">
                <AlertCircle aria-hidden />
                <span>{formError}</span>
              </Alert>
            )}
            <FormField
              id="p-name"
              label={isClient ? 'Client / business name' : 'Vendor name'}
              required
              error={err('name')}
            >
              <Input autoFocus {...form.register('name')} />
            </FormField>
            {isClient ? (
              <FormField id="p-type" label="Client type" required error={err('clientType')}>
                <select className={selectClass} {...form.register('clientType')}>
                  {CLIENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t.charAt(0) + t.slice(1).toLowerCase()}
                    </option>
                  ))}
                </select>
              </FormField>
            ) : (
              <div className="hidden sm:block" />
            )}
            <FormField id="p-contact" label="Primary contact" error={err('contactName')}>
              <Input autoComplete="name" {...form.register('contactName')} />
            </FormField>
            <FormField id="p-email" label="Email" error={err('email')}>
              <Input type="email" autoComplete="email" {...form.register('email')} />
            </FormField>
            <FormField id="p-phone" label="Phone" error={err('phone')}>
              <Input type="tel" autoComplete="tel" {...form.register('phone')} />
            </FormField>
            <FormField id="p-gstin" label="GSTIN" error={err('gstin')}>
              <Input className="font-mono uppercase" maxLength={15} {...form.register('gstin')} />
            </FormField>
            <FormField id="p-pan" label="PAN" error={err('pan')}>
              <Input className="font-mono uppercase" maxLength={10} {...form.register('pan')} />
            </FormField>
            <FormField id="p-a1" label="Billing address line 1" error={err('addressLine1')}>
              <Input autoComplete="address-line1" {...form.register('addressLine1')} />
            </FormField>
            <FormField id="p-a2" label="Address line 2" error={err('addressLine2')}>
              <Input autoComplete="address-line2" {...form.register('addressLine2')} />
            </FormField>
            <FormField id="p-city" label="City" error={err('city')}>
              <Input {...form.register('city')} />
            </FormField>
            <FormField id="p-state" label="State" error={err('state')}>
              <Input {...form.register('state')} />
            </FormField>
            <FormField id="p-sc" label="GST state code" hint="2 digits" error={err('stateCode')}>
              <Input inputMode="numeric" maxLength={2} {...form.register('stateCode')} />
            </FormField>
            <FormField id="p-pin" label="PIN code" error={err('postalCode')}>
              <Input inputMode="numeric" maxLength={6} {...form.register('postalCode')} />
            </FormField>
            <div className="sm:col-span-2">
              <FormField id="p-notes" label="Notes" error={err('notes')}>
                <textarea
                  rows={3}
                  className="w-full rounded-md border border-input bg-surface-raised px-3 py-2 text-sm"
                  {...form.register('notes')}
                />
              </FormField>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" aria-hidden />}{' '}
              {party ? 'Save changes' : `Create ${config.singular.toLowerCase()}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
