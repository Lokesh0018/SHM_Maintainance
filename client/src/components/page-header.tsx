import { createContext, useContext, type ReactNode } from 'react';

/**
 * Set by hub pages (e.g. Purchases) that host other list pages as tabs: the hosted page's header
 * then renders as a compact toolbar (description + actions) instead of a second page title.
 */
export const EmbeddedHeaderContext = createContext(false);

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  const embedded = useContext(EmbeddedHeaderContext);
  if (embedded) {
    return (
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="min-w-0 text-sm text-muted-foreground">
          <span className="sr-only">{title}. </span>
          {description}
        </p>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    );
  }
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-3xl font-light tracking-tight text-foreground sm:text-4xl">{title}</h1>
        {description && <p className="mt-2 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}
