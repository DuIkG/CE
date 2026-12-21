import { Fragment } from 'react';
import type { MarkdownBlock, MarkdownInline } from '../engine/courses';

function isSafeUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function renderInlines(tokens: MarkdownInline[]): React.ReactNode {
  return tokens.map((tok, i) => {
    switch (tok.kind) {
      case 'text':
        return <Fragment key={i}>{tok.text}</Fragment>;
      case 'bold':
        return <strong key={i}>{renderInlines(tok.children)}</strong>;
      case 'italic':
        return <em key={i}>{renderInlines(tok.children)}</em>;
      case 'code':
        return (
          <code key={i} className="md-inline-code mono">
            {tok.text}
          </code>
        );
      case 'link':
        if (!isSafeUrl(tok.url)) return <Fragment key={i}>{tok.label}</Fragment>;
        return (
          <a key={i} href={tok.url} target="_blank" rel="noopener noreferrer" className="md-link">
            {tok.label}
          </a>
        );
    }
  });
}

export function MarkdownView({ blocks }: { blocks: MarkdownBlock[] }) {
  return (
    <div className="md-view">
      {blocks.map((block, idx) => {
        switch (block.kind) {
          case 'heading': {
            const content = renderInlines(block.inlines);
            if (block.level === 1) return <h1 key={idx} className="md-h1">{content}</h1>;
            if (block.level === 2) return <h2 key={idx} className="md-h2">{content}</h2>;
            return <h3 key={idx} className="md-h3">{content}</h3>;
          }
          case 'paragraph':
            return (
              <p key={idx} className="md-p">
                {renderInlines(block.inlines)}
              </p>
            );
          case 'code':
            return (
              <pre key={idx} className="md-pre mono">
                <code>{block.code}</code>
              </pre>
            );
          case 'blockquote':
            return (
              <blockquote key={idx} className="md-quote">
                {block.inlines.map((lineTokens, li) => (
                  <p key={li} className="md-quote-line">
                    {renderInlines(lineTokens)}
                  </p>
                ))}
              </blockquote>
            );
          case 'list': {
            const items = block.itemInlines.map((it, li) => (
              <li key={li}>{renderInlines(it)}</li>
            ));
            return block.ordered ? (
              <ol key={idx} className="md-list">
                {items}
              </ol>
            ) : (
              <ul key={idx} className="md-list">
                {items}
              </ul>
            );
          }
          case 'table':
            return (
              <div key={idx} className="md-table-wrap">
                <table className="md-table">
                  <thead>
                    <tr>
                      {block.headers.map((h, hi) => (
                        <th key={hi}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, ri) => (
                      <tr key={ri}>
                        {block.headers.map((_, ci) => (
                          <td key={ci} className="mono">
                            {row[ci] ?? ''}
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
    </div>
  );
}
