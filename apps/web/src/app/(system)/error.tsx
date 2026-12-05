'use client';

import { ErrorState } from '@/components/states';
import { useReportError } from '@/lib/error-reporting';

export default function SystemError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useReportError(error);
  return (
    <ErrorState
      error={error}
      headingLevel={1}
      title="Something went wrong on our side"
      what="this page"
      onRetry={retry}
    />
  );
}
