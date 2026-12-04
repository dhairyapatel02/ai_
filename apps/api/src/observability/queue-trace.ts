import { reportError } from './error-reporter';
import { isTraceId, newTraceId, runWithTrace, currentTraceId } from './trace-context';

import type { Job, Queue } from 'bullmq';

/** Job-data key that carries the producer's trace id to the worker (OPS-13). */
export const TRACE_DATA_KEY = '_traceId';

const installed = new WeakSet<Queue>();

function withTrace(data: unknown): unknown {
  const traceId = currentTraceId();
  if (!traceId || data === null || typeof data !== 'object' || Array.isArray(data)) return data;
  if (TRACE_DATA_KEY in data) return data;
  return { ...data, [TRACE_DATA_KEY]: traceId };
}

/**
 * Wraps one queue instance's `add` / `addBulk` so every job enqueued inside a trace context
 * carries the trace id in its data. Instance-level (not a prototype patch), idempotent.
 */
export function installQueueTracing(queue: Queue): void {
  if (installed.has(queue)) return;
  installed.add(queue);
  const add = queue.add.bind(queue);
  const addBulk = queue.addBulk.bind(queue);
  queue.add = ((name, data, opts) => add(name, withTrace(data), opts)) as Queue['add'];
  queue.addBulk = ((jobs) =>
    addBulk(jobs.map((job) => ({ ...job, data: withTrace(job.data) })))) as Queue['addBulk'];
}

/**
 * Runs a job handler inside the producer's trace (or a new one for scheduled jobs). A failure of
 * the last attempt goes to the error tracker (earlier attempts are retried, OPS-13).
 */
export function runJobInTrace<T>(
  job: Pick<Job, 'data' | 'name' | 'queueName' | 'attemptsMade' | 'opts'>,
  fn: () => Promise<T>,
): Promise<T> {
  const carried = (job.data as Record<string, unknown> | null | undefined)?.[TRACE_DATA_KEY];
  return runWithTrace(isTraceId(carried) ? carried : newTraceId(), async () => {
    try {
      return await fn();
    } catch (error) {
      if (job.attemptsMade + 1 >= (job.opts?.attempts ?? 1)) {
        const userId = (job.data as { userId?: unknown } | null | undefined)?.userId;
        reportError(error, {
          ...(typeof userId === 'string' ? { userId } : {}),
          tags: { queue: job.queueName, job: job.name },
        });
      }
      throw error;
    }
  });
}
