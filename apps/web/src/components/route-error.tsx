import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { Button } from './ui/button';

/** Error boundary for route rendering and lazy-load failures. */
export function RouteError() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  const chunkFailed =
    error instanceof Error && /dynamically imported module|Failed to fetch/i.test(error.message);
  return (
    <div
      className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center"
      role="alert"
    >
      <p className="text-sm font-semibold text-primary">{notFound ? '404' : 'Error'}</p>
      <h1 className="text-xl font-semibold">
        {notFound
          ? 'Page not found'
          : chunkFailed
            ? 'A new version is available'
            : 'This page failed to load'}
      </h1>
      <p className="max-w-md text-sm text-muted-foreground">
        {notFound
          ? 'The page you are looking for does not exist or has moved.'
          : chunkFailed
            ? 'Reload to get the latest version of BusinessOS.'
            : 'An unexpected error occurred. Reload the page; if it keeps happening, check the server logs.'}
      </p>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => window.location.reload()}>
          Reload
        </Button>
        <Button asChild>
          <Link to="/">Go to overview</Link>
        </Button>
      </div>
    </div>
  );
}
