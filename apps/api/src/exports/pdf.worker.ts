import { parentPort } from 'node:worker_threads';

import { renderPdf, type PageSize } from './pdf';

import type { ExportDocument } from '@devimpact/shared';

/** Worker-thread entry for PDF rendering (DEBT-14): one message in, one PDF (or error) out. */
interface RenderRequest {
  id: number;
  doc: ExportDocument;
  size: PageSize;
}

parentPort?.on('message', (req: RenderRequest) => {
  renderPdf(req.doc, req.size).then(
    (buffer) => {
      const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength).slice();
      parentPort?.postMessage({ id: req.id, ok: true, bytes }, [bytes.buffer]);
    },
    (error: unknown) => {
      parentPort?.postMessage({
        id: req.id,
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      });
    },
  );
});
