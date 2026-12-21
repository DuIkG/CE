export type MarkdownInline =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; children: MarkdownInline[] }
  | { kind: 'italic'; children: MarkdownInline[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; label: string; url: string };

export type MarkdownBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string; inlines: MarkdownInline[] }
  | { kind: 'paragraph'; text: string; inlines: MarkdownInline[] }
  | { kind: 'code'; lang: string; code: string }
  | { kind: 'blockquote'; lines: string[]; inlines: MarkdownInline[][] }
  | { kind: 'list'; ordered: boolean; items: string[]; itemInlines: MarkdownInline[][] }
  | { kind: 'table'; headers: string[]; rows: string[][] };

export interface CourseLesson {
  id: string;
  order: number;
  title: string;
  summary?: string;
  example?: string;
  problem?: string;
  body: string;
  blocks: MarkdownBlock[];
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;

export function parseInlineTokens(text: string): MarkdownInline[] {
  const tokens: MarkdownInline[] = [];
  let buf = '';
  let i = 0;

  const flushBuf = () => {
    if (buf.length > 0) {
      tokens.push({ kind: 'text', text: buf });
      buf = '';
    }
  };

  while (i < text.length) {
    // Inline code: `...`
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1);
      if (end > i + 1) {
        flushBuf();
        tokens.push({ kind: 'code', text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Bold: **...**
    if (text[i] === '*' && text[i + 1] === '*') {
      const end = text.indexOf('**', i + 2);
      if (end > i + 2) {
        flushBuf();
        tokens.push({ kind: 'bold', children: parseInlineTokens(text.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }

    // Link: [label](url)
    if (text[i] === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket > i + 1 && text[closeBracket + 1] === '(') {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen > closeBracket + 2) {
          const label = text.slice(i + 1, closeBracket);
          const url = text.slice(closeBracket + 2, closeParen).trim();
          flushBuf();
          if (isSafeHttpUrl(url)) {
            tokens.push({ kind: 'link', label, url });
          } else {
            tokens.push({ kind: 'text', text: label });
          }
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Italic with *: *...*
    if (text[i] === '*' && text[i + 1] !== '*') {
      const end = text.indexOf('*', i + 1);
      if (end > i + 1 && text[i + 1] !== ' ' && text[end - 1] !== ' ') {
        flushBuf();
        tokens.push({ kind: 'italic', children: parseInlineTokens(text.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }

    // Italic with _: _..._ chỉ áp dụng tại ranh giới từ (không tách snake_case như half_adder)
    if (text[i] === '_') {
      const prev = i > 0 ? text[i - 1] : '';
      const atWordStart = i === 0 || !WORD_CHAR_RE.test(prev);
      if (atWordStart) {
        let search = i + 1;
        let matchedEnd = -1;
        while (search < text.length) {
          const cand = text.indexOf('_', search);
          if (cand === -1) break;
          const next = cand + 1 < text.length ? text[cand + 1] : '';
          const atWordEnd = cand + 1 === text.length || !WORD_CHAR_RE.test(next);
          if (cand > i + 1 && atWordEnd && text[i + 1] !== ' ' && text[cand - 1] !== ' ') {
            matchedEnd = cand;
            break;
          }
          search = cand + 1;
        }
        if (matchedEnd > i + 1) {
          flushBuf();
          tokens.push({
            kind: 'italic',
            children: parseInlineTokens(text.slice(i + 1, matchedEnd)),
          });
          i = matchedEnd + 1;
          continue;
        }
      }
    }

    buf += text[i];
    i++;
  }

  flushBuf();
  return tokens;
}

const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell) => cell.trim());
}

function isHeadingLine(line: string): boolean {
  return /^#{1,3}\s+/.test(line);
}

function isListLine(line: string): { ordered: boolean; text: string } | null {
  const ul = /^\s*[-*+]\s+(.*)$/.exec(line);
  if (ul) return { ordered: false, text: ul[1] };
  const ol = /^\s*\d+\.\s+(.*)$/.exec(line);
  if (ol) return { ordered: true, text: ol[1] };
  return null;
}

export function parseMarkdownBlocks(body: string): MarkdownBlock[] {
  const normalized = body.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    if (line.trimStart().startsWith('```')) {
      const lang = line.trimStart().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // bỏ qua dòng đóng ```
      blocks.push({ kind: 'code', lang, code: codeLines.join('\n') });
      continue;
    }

    // Heading h1-h3
    const hMatch = /^(#{1,3})\s+(.*)$/.exec(line);
    if (hMatch) {
      const level = hMatch[1].length as 1 | 2 | 3;
      const text = hMatch[2].trim();
      blocks.push({
        kind: 'heading',
        level,
        text,
        inlines: parseInlineTokens(text),
      });
      i++;
      continue;
    }

    // GFM pipe table
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push({ kind: 'table', headers, rows });
      continue;
    }

    // Blockquote
    if (line.trimStart().startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith('>')) {
        qLines.push(lines[i].trimStart().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({
        kind: 'blockquote',
        lines: qLines,
        inlines: qLines.map((ql) => parseInlineTokens(ql)),
      });
      continue;
    }

    // List (ul or ol)
    const firstList = isListLine(line);
    if (firstList) {
      const ordered = firstList.ordered;
      const items: string[] = [];
      while (i < lines.length) {
        const li = isListLine(lines[i]);
        if (!li || li.ordered !== ordered) break;
        items.push(li.text.trim());
        i++;
      }
      blocks.push({
        kind: 'list',
        ordered,
        items,
        itemInlines: items.map((item) => parseInlineTokens(item)),
      });
      continue;
    }

    // Paragraph
    const pLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      if (!cur.trim()) break;
      if (cur.trimStart().startsWith('```')) break;
      if (isHeadingLine(cur)) break;
      if (cur.trimStart().startsWith('>')) break;
      if (isListLine(cur)) break;
      if (cur.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) break;
      pLines.push(cur.trim());
      i++;
    }
    const text = pLines.join(' ');
    blocks.push({
      kind: 'paragraph',
      text,
      inlines: parseInlineTokens(text),
    });
  }

  return blocks;
}

function stripOuterQuotes(val: string): string {
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    return val.slice(1, -1);
  }
  return val;
}

export function parseCourseMarkdown(raw: string, fallbackId = 'lesson'): CourseLesson {
  const normalized = raw.replace(/\r\n/g, '\n');
  const meta: Record<string, string> = {};
  let body = normalized;

  if (normalized.startsWith('---\n')) {
    const closeIdx = normalized.indexOf('\n---', 4);
    if (closeIdx !== -1) {
      const fmBlock = normalized.slice(4, closeIdx);
      let afterFm = normalized.slice(closeIdx + 4);
      if (afterFm.startsWith('\n')) afterFm = afterFm.slice(1);
      body = afterFm;

      for (const line of fmBlock.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const colonIdx = line.indexOf(':');
        if (colonIdx === -1) continue;
        const key = line.slice(0, colonIdx).trim();
        const val = stripOuterQuotes(line.slice(colonIdx + 1).trim());
        if (key) meta[key] = val;
      }
    }
  }

  const trimmedBody = body.trim();
  const id = meta.id?.trim() || fallbackId;
  const parsedOrder =
    meta.order !== undefined && meta.order.trim() !== '' ? Number(meta.order) : NaN;
  const order = Number.isFinite(parsedOrder) ? parsedOrder : 999;
  const title = meta.title?.trim() || id;

  return {
    id,
    order,
    title,
    ...(meta.summary?.trim() ? { summary: meta.summary.trim() } : {}),
    ...(meta.example?.trim() ? { example: meta.example.trim() } : {}),
    ...(meta.problem?.trim() ? { problem: meta.problem.trim() } : {}),
    body: trimmedBody,
    blocks: parseMarkdownBlocks(trimmedBody),
  };
}

export function sortCourses(lessons: CourseLesson[]): CourseLesson[] {
  return [...lessons].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}
