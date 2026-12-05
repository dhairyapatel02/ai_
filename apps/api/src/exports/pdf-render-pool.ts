import { existsSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';

import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';

import type { PageSize } from './pdf';
import type { ExportDocument } from '@devimpact/shared';

/** A render that takes longer than this is abandoned and its worker replaced. */
export const PDF_RENDER_TIMEOUT_MS = 30_000;

interface Pending {
  resolve: (buffer: Buffer) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

interface Slot {
  worker: Worker;
  pending: Map<number, Pending>;
}

type Reply =
  { id: number; ok: true; bytes: Uint8Array } | { id: number; ok: false; message: string };

/**
 * Renders PDF exports on worker threads (DEBT-14): `@react-pdf/renderer` lays out synchronously
 * (100–300 ms per document), which would otherwise block every other request on the API's event
 * loop. A small pool (≤ 2 threads) is started lazily; a crashed or timed-out worker is replaced on
 * the next render. Compiled builds load `pdf.worker.js`; under ts-jest/ts-node the TypeScript
 * entry is loaded through ts-node (dev dependency).
 */
@Injectable()
export class PdfRenderPool implements OnModuleDestroy {
  private readonly logger = new Logger(PdfRenderPool.name);
  private readonly size = Math.max(1, Math.min(2, availableParallelism() - 1));
  private readonly slots: (Slot | undefined)[] = [];
  private nextId = 1;

  async render(doc: ExportDocument, size: PageSize): Promise<Buffer> {
    const slot = this.pick();
    const id = this.nextId++;
    return new Promise<Buffer>((resolve, reject) => {
      const timer = setTimeout(() => {
        slot.pending.delete(id);
        reject(new Error('PDF rendering timed out'));
        this.retire(slot, new Error('PDF worker replaced after a timeout'));
      }, PDF_RENDER_TIMEOUT_MS);
      slot.pending.set(id, { resolve, reject, timer });
      slot.worker.postMessage({ id, doc, size });
    });
  }

  async onModuleDestroy(): Promise<void> {
    const slots = this.slots.splice(0).filter((s): s is Slot => s !== undefined);
    await Promise.all(slots.map((s) => s.worker.terminate()));
  }

  /** Least-busy live worker; starts one while the pool is below its size. */
  private pick(): Slot {
    for (let i = 0; i < this.size; i++) {
      if (!this.slots[i]) {
        const slot = this.spawn(i);
        this.slots[i] = slot;
        return slot;
      }
    }
    const live = this.slots.filter((s): s is Slot => s !== undefined);
    return live.reduce((a, b) => (b.pending.size < a.pending.size ? b : a));
  }

  private spawn(index: number): Slot {
    const compiled = join(__dirname, 'pdf.worker.js');
    const worker = existsSync(compiled)
      ? new Worker(compiled)
      : new Worker(join(__dirname, 'pdf.worker.ts'), {
          execArgv: ['--require', 'ts-node/register/transpile-only'],
          env: { ...process.env, TS_NODE_PROJECT: join(__dirname, '../../tsconfig.json') },
        });
    worker.unref();
    const slot: Slot = { worker, pending: new Map() };
    worker.on('message', (reply: Reply) => {
      const p = slot.pending.get(reply.id);
      if (!p) return;
      slot.pending.delete(reply.id);
      clearTimeout(p.timer);
      if (reply.ok) p.resolve(Buffer.from(reply.bytes));
      else p.reject(new Error(reply.message));
    });
    worker.on('error', (error) => {
      this.logger.error({ err: error }, 'PDF worker crashed');
      this.retire(slot, error);
    });
    worker.on('exit', (code) => {
      if (this.slots[index] === slot) this.retire(slot, new Error(`PDF worker exited (${code})`));
    });
    return slot;
  }

  /** Fails the slot's in-flight renders and frees its place; the next render starts a new worker. */
  private retire(slot: Slot, error: Error): void {
    const index = this.slots.indexOf(slot);
    if (index >= 0) this.slots[index] = undefined;
    for (const [id, p] of slot.pending) {
      clearTimeout(p.timer);
      p.reject(error);
      slot.pending.delete(id);
    }
    void slot.worker.terminate();
  }
}
