import { Link } from 'react-router';
import { EmptyState } from '@/components/states';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  return (
    <EmptyState
      title="Page not found"
      description="This page does not exist, or the module has not been built yet."
      action={
        <Button asChild variant="secondary">
          <Link to="/">Back to overview</Link>
        </Button>
      }
    />
  );
}
