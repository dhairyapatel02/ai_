import { PROMPTS } from './index';

/**
 * AI-11: prompt caching only engages when the cached prefix (the system prompt; no tools are sent)
 * reaches the model's minimum cacheable length — 512 tokens for Claude Opus 5.5, Sonnet 5.5 and
 * Haiku 5.5 (prompt caching docs, checked 2026-12-05). Shorter prefixes are processed uncached
 * without an error. English prose runs ~4 characters per token on these tokenizers, so 2,200
 * characters (~550 tokens) keeps every generator prompt above the minimum with a margin. The
 * repair prompt (~110 tokens) is a rare retry path and is deliberately not held to this.
 */
const MIN_CACHED_SYSTEM_CHARS = 2_200;

describe('cacheable system prompts (AI-11)', () => {
  it.each(Object.entries(PROMPTS))('%s system prompt is long enough to be cached', (_, prompt) => {
    expect(prompt.system.length).toBeGreaterThanOrEqual(MIN_CACHED_SYSTEM_CHARS);
  });

  it('the system prompt is stable: no timestamps or per-request values', () => {
    for (const prompt of Object.values(PROMPTS)) {
      expect(prompt.system).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
      expect(prompt.system).not.toMatch(/\{\{|\$\{/);
    }
  });
});
