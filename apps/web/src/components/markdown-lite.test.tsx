import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PRIVACY_NOTICE_MARKDOWN } from '@/content/privacy-notice';

import { MarkdownLite, parseMarkdown } from './markdown-lite';

describe('MarkdownLite (P15 privacy notice)', () => {
  it('parses headings, paragraphs, lists, quotes and tables', () => {
    const blocks = parseMarkdown(
      [
        '# Title',
        '',
        '> A quoted',
        '> note.',
        '',
        'First line',
        'continues here.',
        '',
        '- one',
        '- two',
        '  wrapped',
        '',
        '| A | B |',
        '|---|---|',
        '| 1 | 2 |',
      ].join('\n'),
    );
    expect(blocks).toEqual([
      { kind: 'heading', level: 1, text: 'Title' },
      { kind: 'quote', text: 'A quoted note.' },
      { kind: 'paragraph', text: 'First line continues here.' },
      { kind: 'list', items: ['one', 'two wrapped'] },
      { kind: 'table', head: ['A', 'B'], rows: [['1', '2']] },
    ]);
  });

  it('renders inline code, bold and safe links; unsafe links become text', () => {
    render(
      <MarkdownLite
        source={'Use `x`, **bold**, [docs](https://example.com) and [bad](javascript:alert(1)).'}
      />,
    );
    expect(screen.getByText('x').tagName).toBe('CODE');
    expect(screen.getByText('bold').tagName).toBe('STRONG');
    expect(screen.getByRole('link', { name: 'docs' })).toHaveAttribute(
      'href',
      'https://example.com',
    );
    expect(screen.queryByRole('link', { name: 'bad' })).toBeNull();
  });

  it('renders the shipped privacy notice with its sections and tables', () => {
    render(<MarkdownLite source={PRIVACY_NOTICE_MARKDOWN} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/privacy notice/i);
    for (const name of ['What we collect', 'AI processing', 'Your controls', 'Contact']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
    const tables = screen.getAllByRole('table');
    expect(tables.length).toBeGreaterThan(3);
    expect(within(tables[0] as HTMLElement).getAllByRole('columnheader').length).toBe(3);
  });
});
