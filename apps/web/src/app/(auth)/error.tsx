'use client';

import { ErrorState } from '@/components/states';
import { useReportError } from '@/lib/error-reporting';

export default function AuthError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useReportError(error);
  return (
    <main id="main" className="mx-auto max-w-xl px-4 py-16">
      <ErrorState
        error={error}
        headingLevel={1}
        title="Something went wrong on our side"
        what="the sign-in page"
        onRetry={retry}
      />
    </main>
  );
}
