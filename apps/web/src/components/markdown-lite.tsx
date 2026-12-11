import { Fragment, type ReactNode } from 'react';

/**
 * Minimal Markdown renderer for repository documents shown in the app (the privacy notice, P15).
 * Supports exactly what those documents use: `#`/`##`/`###` headings, paragraphs, `-` lists,
 * `>` quotes, pipe tables, `**bold**`, `` `code` `` and `[text](https://…)` links. Output is
 * React elements only (no HTML injection); links to anything but http(s) or a site path render as
 * plain text.
 */
export type MdBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'quote'; text: string }
  | { kind: 'table'; head: string[]; rows: string[][] };

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

export function parseMarkdown(source: string): MdBlock[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: MdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (line.trim() === '') {
      i += 1;
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({
        kind: 'heading',
        level: heading[1]?.length as 1 | 2 | 3,
        text: heading[2] ?? '',
      });
      i += 1;
      continue;
    }
    if (line.startsWith('|')) {
      const head = cells(line);
      i += 2; // header + separator row
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? '').startsWith('|')) {
        rows.push(cells(lines[i] ?? ''));
        i += 1;
      }
      blocks.push({ kind: 'table', head, rows });
      continue;
    }
    if (/^\s*-\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim() !== '' && !/^#|^\|/.test(lines[i] ?? '')) {
        const current = lines[i] ?? '';
        if (/^\s*-\s+/.test(current)) items.push(current.replace(/^\s*-\s+/, ''));
        else items[items.length - 1] = `${items[items.length - 1] ?? ''} ${current.trim()}`;
        i += 1;
      }
      blocks.push({ kind: 'list', items });
      continue;
    }
    if (line.startsWith('>')) {
      const text: string[] = [];
      while (i < lines.length && (lines[i] ?? '').startsWith('>')) {
        text.push((lines[i] ?? '').replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ kind: 'quote', text: text.join(' ') });
      continue;
    }
    const text: string[] = [];
    while (
      i < lines.length &&
      (lines[i] ?? '').trim() !== '' &&
      !/^(#|\||>|\s*-\s)/.test(lines[i] ?? '')
    ) {
      text.push((lines[i] ?? '').trim());
      i += 1;
    }
    blocks.push({ kind: 'paragraph', text: text.join(' ') });
  }
  return blocks;
}

const SAFE_HREF = /^(https?:\/\/|\/)/;

/** Inline formatting: `code`, **bold** and [links](…). */
export function renderInline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const [, code, bold, label, href] = match;
    if (code !== undefined) out.push(<code key={key++}>{code}</code>);
    else if (bold !== undefined) out.push(<strong key={key++}>{bold}</strong>);
    else if (label !== undefined && href !== undefined && SAFE_HREF.test(href))
      out.push(
        <a key={key++} href={href} className="text-primary underline underline-offset-2">
          {label}
        </a>,
      );
    else out.push(label ?? match[0]);
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function MarkdownLite({ source }: { source: string }) {
  return (
    <>
      {parseMarkdown(source).map((block, index) => {
        switch (block.kind) {
          case 'heading': {
            const Tag = (['h1', 'h2', 'h3'] as const)[block.level - 1] ?? 'h3';
            const size =
              block.level === 1
                ? 'text-2xl font-semibold tracking-tight'
                : block.level === 2
                  ? 'mt-4 text-lg font-semibold'
                  : 'mt-2 text-base font-semibold';
            return (
              <Tag key={index} className={size}>
                {renderInline(block.text)}
              </Tag>
            );
          }
          case 'paragraph':
            return <p key={index}>{renderInline(block.text)}</p>;
          case 'quote':
            return (
              <blockquote
                key={index}
                className="border-l-2 border-border pl-4 text-muted-foreground"
              >
                {renderInline(block.text)}
              </blockquote>
            );
          case 'list':
            return (
              <ul key={index} className="list-disc space-y-1 pl-6">
                {block.items.map((item, i) => (
                  <li key={i}>{renderInline(item)}</li>
                ))}
              </ul>
            );
          case 'table':
            return (
              <div key={index} className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr>
                      {block.head.map((cell, i) => (
                        <th key={i} scope="col" className="border-b p-2 font-semibold">
                          {renderInline(cell)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, i) => (
                          <td key={i} className="border-b p-2 align-top">
                            {cell === '' ? <Fragment /> : renderInline(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </>
  );
}
