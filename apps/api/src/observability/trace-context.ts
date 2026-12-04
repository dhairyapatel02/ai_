import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';

import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * Trace ids end to end (OPS-13, P14, D-031): W3C `traceparent` from the web app → API request →
 * queued jobs → worker → provider calls. One trace id per user action, carried in an
 * AsyncLocalStorage context; every log line in that context gets `traceId` (pino mixin), queued
 * jobs carry it in their data (`queue-trace.ts`), error reports are tagged with it.
 * No OpenTelemetry SDK: ids only, no spans exported (ARCHITECTURE_V2 §11 allows adding OTLP later).
 */
export interface TraceContext {
  traceId: string;
}

const storage = new AsyncLocalStorage<TraceContext>();

const TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const TRACE_ID = /^[0-9a-f]{32}$/;
const INVALID_TRACE_ID = '0'.repeat(32);

/** A new random 128-bit trace id (lower-case hex). */
export function newTraceId(): string {
  return randomBytes(16).toString('hex');
}

/** Trace id from a `traceparent` header, or null when absent / malformed / all zeros. */
export function parseTraceparent(header: string | string[] | undefined): string | null {
  const value = Array.isArray(header) ? header[0] : header;
  const match = value ? TRACEPARENT.exec(value.trim().toLowerCase()) : null;
  if (!match || match[1] === INVALID_TRACE_ID || match[2] === '0'.repeat(16)) return null;
  return match[1];
}

/** `traceparent` for an outgoing call in this trace (fresh parent span id, sampled flag off). */
export function traceparentFor(traceId: string): string {
  return `00-${traceId}-${randomBytes(8).toString('hex')}-00`;
}

export function isTraceId(value: unknown): value is string {
  return typeof value === 'string' && TRACE_ID.test(value) && value !== INVALID_TRACE_ID;
}

export function currentTraceId(): string | undefined {
  return storage.getStore()?.traceId;
}

export function runWithTrace<T>(traceId: string, fn: () => T): T {
  return storage.run({ traceId }, fn);
}

export const TRACE_ID_HEADER = 'x-trace-id';

type TracedRequest = IncomingMessage & { traceId?: string };

/** The trace id of a request (set by `traceMiddleware`). */
export function traceIdOfRequest(req: IncomingMessage): string | undefined {
  return (req as TracedRequest).traceId;
}

/**
 * Express middleware, registered before everything else: continues the caller's trace
 * (`traceparent`) or starts one, echoes it as `X-Trace-Id`, and runs the rest of the request
 * inside the trace context.
 */
export function traceMiddleware(req: IncomingMessage, res: ServerResponse, next: () => void): void {
  const traceId = parseTraceparent(req.headers.traceparent) ?? newTraceId();
  (req as TracedRequest).traceId = traceId;
  res.setHeader(TRACE_ID_HEADER, traceId);
  runWithTrace(traceId, next);
}
