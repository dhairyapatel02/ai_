import { PdfRenderPool } from './pdf-render-pool';

import type { ExportDocument } from '@devimpact/shared';

const DOC: ExportDocument = {
  type: 'appraisal',
  title: 'Appraisal',
  subtitle: 'Appraisal · H2 2026 · Version 1',
  blocks: [
    { kind: 'heading', text: 'Summary', engine: false },
    ...Array.from({ length: 40 }, (_, i) => ({
      kind: 'paragraph' as const,
      text: `Paragraph ${i}: shipped the billing rewrite and reviewed 12 pull requests.`,
      notes: [],
      flagged: false,
    })),
  ],
  footnotes: [],
  legacy: false,
};

describe('PdfRenderPool (DEBT-14)', () => {
  const pool = new PdfRenderPool();
  afterAll(() => pool.onModuleDestroy());

  it('renders on a worker thread and keeps the event loop responsive', async () => {
    let ticks = 0;
    const timer = setInterval(() => {
      ticks++;
    }, 5);
    try {
      const results = await Promise.all([pool.render(DOC, 'A4'), pool.render(DOC, 'LETTER')]);
      for (const pdf of results) {
        expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
        expect(pdf.length).toBeGreaterThan(1000);
      }
    } finally {
      clearInterval(timer);
    }
    // Inline rendering blocks timers for the whole layout; on a worker they keep firing.
    expect(ticks).toBeGreaterThan(3);
  }, 60_000);

  it('rejects a render the worker cannot complete, and keeps serving afterwards', async () => {
    const broken = { ...DOC, blocks: [{ kind: 'table', columns: null, rows: null }] };
    await expect(pool.render(broken as unknown as ExportDocument, 'A4')).rejects.toThrow();
    const pdf = await pool.render(DOC, 'A4');
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  }, 60_000);
});
