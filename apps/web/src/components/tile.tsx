import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Page card used by the Dashboard and Websites pages: large radius, white surface, soft shadow (reference style). */
export function Tile({
  title,
  description,
  link,
  action,
  className,
  children,
}: {
  title?: string;
  description?: string;
  link?: { to: string; label: string };
  action?: ReactNode;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        'flex min-w-0 flex-col rounded-2xl border border-border/70 bg-surface-raised p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04),0_8px_24px_-12px_rgb(15_23_42/0.10)]',
        className,
      )}
    >
      {(title ?? action ?? link) && (
        <header className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {title && <h2 className="text-base font-semibold text-foreground">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {action}
            {link && (
              <Button asChild variant="ghost" size="sm" className="cursor-pointer">
                <Link to={link.to}>
                  {link.label} <ArrowRight aria-hidden />
                </Link>
              </Button>
            )}
          </div>
        </header>
      )}
      {children}
    </section>
  );
}
