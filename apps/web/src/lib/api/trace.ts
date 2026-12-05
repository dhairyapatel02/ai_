/**
 * W3C `traceparent` for one user action (OPS-13, P14): the API, its queued jobs and the worker
 * log the same trace id, so a failure seen in the browser can be followed end to end. Ids only —
 * nothing is sampled or exported from the browser.
 */
function hex(bytes: number): string {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return Array.from(buffer, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function newTraceparent(): string {
  return `00-${hex(16)}-${hex(8)}-00`;
}

/** Trace id part of a `traceparent` (for error details shown to the user). */
export function traceIdOf(traceparent: string): string {
  return traceparent.split('-')[1] ?? '';
}
