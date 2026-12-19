import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The paper payment voucher in the SHM style: logo header, deep-blue title band and ruled rows.
 * Used by the form (inputs in the rows) and the read-only preview.
 */
export function VoucherSheet({
  number,
  children,
  footer,
}: {
  number?: string | null;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section className="glass overflow-hidden rounded-[1.75rem]">
      <header className="flex items-center gap-4 border-b border-border/60 px-5 py-4 sm:px-8">
        <img
          src="/brand/shm.webp"
          alt="SHM Technologies"
          width={64}
          height={64}
          className="size-14 shrink-0 rounded-full bg-white sm:size-16"
        />
        <div className="min-w-0">
          <p className="text-lg font-semibold tracking-tight text-navy sm:text-xl">
            SHM Technologies
          </p>
          <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
            Innovating the future
          </p>
        </div>
        {number !== undefined && (
          <span className="ml-auto hidden rounded-full bg-primary-soft px-3 py-1 font-mono text-xs text-deep sm:inline">
            {number ?? 'New voucher'}
          </span>
        )}
      </header>
      <div className="px-5 pt-5 sm:px-8">
        <h2 className="rounded-full bg-deep py-2 text-center text-sm font-semibold tracking-[0.3em] text-white sm:text-base">
          PAYMENT VOUCHER
        </h2>
      </div>
      <div className="flex flex-col gap-1 px-5 py-5 sm:px-8">{children}</div>
      {footer}
    </section>
  );
}

/** One ruled row: label on the left, value or input on the right (stacked on phones). */
export function VoucherRow({
  label,
  htmlFor,
  children,
  className,
  hint,
  error,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
  hint?: string | undefined;
  error?: string | undefined;
}) {
  return (
    <div
      className={cn(
        'grid gap-1 border-b border-dashed border-input/80 py-2.5 sm:grid-cols-[150px_1fr] sm:items-center sm:gap-4',
        className,
      )}
    >
      <label htmlFor={htmlFor} className="text-sm font-semibold text-navy">
        {label}
      </label>
      <div className="min-w-0">
        {children}
        {hint && !error && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
        {error && <p className="mt-1 text-xs font-medium text-danger">{error}</p>}
      </div>
    </div>
  );
}

/** Signature block: name above a line, caption below. */
export function SignatureBlock({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="w-full max-w-60 border-b-2 border-navy pb-1 text-center">{children}</div>
      <span className="text-sm font-semibold text-navy">{label}</span>
    </div>
  );
}
