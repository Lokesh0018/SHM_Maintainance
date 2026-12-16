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
    <section className={cn('glass flex min-w-0 flex-col rounded-[1.75rem] p-5', className)}>
      {(title ?? action ?? link) && (
        <header className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {title && (
              <h2 className="text-lg font-normal tracking-tight text-foreground">{title}</h2>
            )}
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
