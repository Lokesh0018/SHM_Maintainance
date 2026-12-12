import { Loader2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from './ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Label } from './ui/label';

/**
 * Confirmation for irreversible or significant actions. With `requireReason`, a reason (recorded
 * in the audit log) must be entered.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  tone = 'primary',
  requireReason = false,
  pending = false,
  error,
  children,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  requireReason?: boolean;
  pending?: boolean;
  error?: string | null;
  children?: ReactNode;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const reasonOk = !requireReason || reason.trim().length >= 3;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setReason('');
        onOpenChange(o);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {(requireReason || children !== undefined || Boolean(error)) && (
          <DialogBody className="flex flex-col gap-3">
            {children}
            {requireReason && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="confirm-reason">Reason</Label>
                <textarea
                  id="confirm-reason"
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="rounded-md border border-input bg-surface-raised px-3 py-2 text-sm focus-visible:border-ring"
                  placeholder="Recorded in the audit log"
                />
              </div>
            )}
            {error && (
              <p role="alert" className="text-sm font-medium text-danger">
                {error}
              </p>
            )}
          </DialogBody>
        )}
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            disabled={!reasonOk || pending}
            onClick={() => onConfirm(reason.trim())}
          >
            {pending && <Loader2 className="animate-spin" aria-hidden />} {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
