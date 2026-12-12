import type { ReactNode } from 'react';

/** Split layout: brand panel (desktop) + focused form column. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden overflow-hidden bg-navy lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-40 -top-40 size-[520px] rounded-full border border-white/5"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-56 -left-32 size-[560px] rounded-full border border-[#5aa9ff]/10"
        />
        <div className="relative flex items-center gap-3">
          <img src="/brand/logo.webp" alt="" className="size-11 rounded-full bg-white" />
          <div className="leading-tight">
            <p className="text-base font-semibold text-white">BusinessOS</p>
            <p className="text-xs text-white/60">SHM Technologies</p>
          </div>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-[28px] font-semibold leading-tight tracking-tight text-white">
            Operations and financial control, in one ledger.
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-white/65">
            Clients, maintenance contracts, projects, invoices and payments, all posting to one
            double-entry ledger.
          </p>
        </div>
        <p className="relative text-xs text-white/40">
          Internal system · Authorized personnel only
        </p>
      </aside>

      <main className="flex items-center justify-center bg-surface px-4 py-10 sm:px-8">
        <div className="w-full max-w-[400px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <img src="/brand/logo.webp" alt="" className="size-10 rounded-full" />
            <div className="leading-tight">
              <p className="font-semibold">BusinessOS</p>
              <p className="text-xs text-muted-foreground">SHM Technologies</p>
            </div>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
