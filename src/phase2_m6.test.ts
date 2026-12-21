import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_COURSES } from './content/defaultCourses';
import {
  parseCourseMarkdown,
  parseInlineTokens,
  parseMarkdownBlocks,
  sortCourses,
} from './engine/courses';
import { loadExternalContent } from './ui/fileIO';

function readIntroCourse(): string {
  return readFileSync(resolve(process.cwd(), 'content/courses/01-gioi-thieu.md'), 'utf8');
}

describe('M6. parseCourseMarkdown & Starter Course Lesson 1 (01-gioi-thieu.md)', () => {
  it('parses content/courses/01-gioi-thieu.md cleanly, matches DEFAULT_COURSES[0], and contains no university/MIT references', () => {
    const raw = readIntroCourse();
    const lesson = parseCourseMarkdown(raw, '01-gioi-thieu');

    expect(lesson.id).toBe('01-gioi-thieu');
    expect(lesson.order).toBe(1);
    expect(lesson.title).toBe('Giới thiệu mạch logic số & Cổng vạn năng');
    expect(lesson.summary).toBeDefined();
    expect(lesson.example).toBe('half-adder');
    expect(lesson.problem).toBe('01-xor-from-nand');
    expect(lesson.blocks.length).toBeGreaterThan(0);

    expect(DEFAULT_COURSES[0]).toEqual(lesson);

    // Must NOT mention MIT or any university name
    const defaultCoursesSrc = readFileSync(
      resolve(process.cwd(), 'src/content/defaultCourses.ts'),
      'utf8',
    );
    const forbiddenRe = /\b(mit|university|stanford|berkeley|harvard|oxford|cambridge|college)\b|đại học|học viện/i;
    expect(forbiddenRe.test(raw)).toBe(false);
    expect(forbiddenRe.test(defaultCoursesSrc)).toBe(false);
  });

  it('normalizes CRLF, preserves colons in frontmatter values, handles missing frontmatter, and sorts courses', () => {
    const crlf =
      '---\r\nid: lesson-crlf\r\norder: 2\r\ntitle: Bài 2: Bộ cộng & Trừ\r\nexample: full-adder\r\n---\r\n\r\n# Tiêu đề\r\n\r\nNội dung.';
    const parsed = parseCourseMarkdown(crlf, 'fallback-id');
    expect(parsed.id).toBe('lesson-crlf');
    expect(parsed.order).toBe(2);
    expect(parsed.title).toBe('Bài 2: Bộ cộng & Trừ');
    expect(parsed.example).toBe('full-adder');
    expect(parsed.blocks.map((b) => b.kind)).toEqual(['heading', 'paragraph']);

    // Missing frontmatter uses fallbackId and default order=999
    const noFm = parseCourseMarkdown('# Chỉ có nội dung\n\nĐoạn văn.', 'custom-fallback');
    expect(noFm.id).toBe('custom-fallback');
    expect(noFm.order).toBe(999);
    expect(noFm.title).toBe('custom-fallback');

    // sortCourses sorts by order ascending, then id lexicographically
    const c10 = parseCourseMarkdown('---\nid: b\norder: 10\n---\nB');
    const c2b = parseCourseMarkdown('---\nid: b\norder: 2\n---\nB2');
    const c2a = parseCourseMarkdown('---\nid: a\norder: 2\n---\nA2');
    expect(sortCourses([c10, c2b, c2a]).map((c) => `${c.order}:${c.id}`)).toEqual([
      '2:a',
      '2:b',
      '10:b',
    ]);
  });
});

describe('M6. parseMarkdownBlocks & parseInlineTokens', () => {
  it('parses headings (h1-h3), paragraphs, fenced code, blockquotes, ul/ol lists, and GFM tables', () => {
    const md = [
      '# H1 Tiêu đề',
      '## H2 Mục nhỏ',
      '### H3 Chi tiết',
      '',
      'Đoạn văn đầu tiên',
      'nối tiếp dòng hai.',
      '',
      '> Trích dẫn dòng 1',
      '> Trích dẫn dòng 2',
      '',
      '- Mục A',
      '- Mục B',
      '',
      '1. Bước một',
      '2. Bước hai',
      '',
      '```verilog',
      'assign y = a & b;',
      '```',
      '',
      '| Cổng | Đầu ra |',
      '|---|---|',
      '| AND | A·B |',
      '| OR | A+B |',
    ].join('\n');

    const blocks = parseMarkdownBlocks(md);
    expect(blocks.map((b) => b.kind)).toEqual([
      'heading',
      'heading',
      'heading',
      'paragraph',
      'blockquote',
      'list',
      'list',
      'code',
      'table',
    ]);

    expect(blocks[0]).toMatchObject({ kind: 'heading', level: 1, text: 'H1 Tiêu đề' });
    expect(blocks[1]).toMatchObject({ kind: 'heading', level: 2, text: 'H2 Mục nhỏ' });
    expect(blocks[2]).toMatchObject({ kind: 'heading', level: 3, text: 'H3 Chi tiết' });
    expect(blocks[3]).toMatchObject({
      kind: 'paragraph',
      text: 'Đoạn văn đầu tiên nối tiếp dòng hai.',
    });
    expect(blocks[4]).toMatchObject({
      kind: 'blockquote',
      lines: ['Trích dẫn dòng 1', 'Trích dẫn dòng 2'],
    });
    expect(blocks[5]).toMatchObject({
      kind: 'list',
      ordered: false,
      items: ['Mục A', 'Mục B'],
    });
    expect(blocks[6]).toMatchObject({
      kind: 'list',
      ordered: true,
      items: ['Bước một', 'Bước hai'],
    });
    expect(blocks[7]).toMatchObject({
      kind: 'code',
      lang: 'verilog',
      code: 'assign y = a & b;',
    });
    expect(blocks[8]).toEqual({
      kind: 'table',
      headers: ['Cổng', 'Đầu ra'],
      rows: [
        ['AND', 'A·B'],
        ['OR', 'A+B'],
      ],
    });
  });

  it('parses inline formatting, keeps snake_case identifiers un-italicized, and neutralizes unsafe link protocols', () => {
    const tokens = parseInlineTokens(
      'Dùng **đậm**, *nghiêng*, _nhấn mạnh_, `NAND(a, b)`, và [tài liệu](https://example.com).',
    );
    expect(tokens.some((t) => t.kind === 'bold')).toBe(true);
    expect(tokens.filter((t) => t.kind === 'italic')).toHaveLength(2);
    expect(tokens.some((t) => t.kind === 'code' && t.text === 'NAND(a, b)')).toBe(true);
    expect(tokens.some((t) => t.kind === 'link' && t.url === 'https://example.com')).toBe(true);

    // Word-boundary safety for snake_case identifiers
    for (const ident of ['half_adder', 'xor_from_nand', 'my_var_name']) {
      const toks = parseInlineTokens(`Mở mạch ${ident} để xem.`);
      expect(toks.some((t) => t.kind === 'italic')).toBe(false);
      expect(toks.map((t) => (t.kind === 'text' ? t.text : '')).join('')).toContain(ident);
    }

    // Unsafe URLs must NOT produce link tokens
    const xssTokens = parseInlineTokens(
      'Thử [click](javascript:alert(1)) và [data](data:text/html,<script>alert(1)</script>).',
    );
    expect(xssTokens.some((t) => t.kind === 'link')).toBe(false);
    expect(xssTokens.some((t) => t.kind === 'text' && t.text === 'click')).toBe(true);
    expect(xssTokens.some((t) => t.kind === 'text' && t.text === 'data')).toBe(true);
  });
});

describe('M6. loadExternalContent Fallback & Fault Isolation (src/ui/fileIO.ts)', () => {
  const originalWindow = (globalThis as any).window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = originalWindow;
    }
    vi.restoreAllMocks();
  });

  it('returns bundled default courses and problems when window is undefined or window.logiclab is absent', async () => {
    delete (globalThis as any).window;
    const resNoWin = await loadExternalContent();
    expect(resNoWin.contentDir).toBeNull();
    expect(resNoWin.warnings).toEqual([]);
    expect(resNoWin.courses.map((c) => c.id)).toContain('01-gioi-thieu');
    expect(resNoWin.problems.map((p) => p.id)).toContain('01-xor-from-nand');

    (globalThis as any).window = {};
    const resNoBridge = await loadExternalContent();
    expect(resNoBridge.contentDir).toBeNull();
    expect(resNoBridge.warnings).toEqual([]);
    expect(resNoBridge.courses).toHaveLength(resNoWin.courses.length);
    expect(resNoBridge.problems).toHaveLength(resNoWin.problems.length);
  });

  it('isolates malformed external course/problem files without breaking valid files, and falls back on empty IPC arrays', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const validProblemJson = JSON.stringify({
      id: '02-custom',
      order: 2,
      title: 'Bài 2',
      difficulty: 'easy',
      description: 'Test',
      starterCircuit: { version: 1, components: [], wires: [] },
      tests: [{ name: 't1', steps: [{ inputs: {}, expected: {} }] }],
    });

    (globalThis as any).window = {
      logiclab: {
        loadContent: async () => ({
          contentDir: '/mock/content',
          courses: [
            { fileName: 'bad.md', content: null as unknown as string },
            { fileName: '02-ok.md', content: '---\nid: 02-ok\norder: 2\ntitle: OK\n---\nBody' },
          ],
          problems: [
            { fileName: 'broken.json', content: '{not-valid-json' },
            { fileName: '02-custom.json', content: validProblemJson },
          ],
        }),
      },
    };

    const res = await loadExternalContent();
    expect(res.contentDir).toBe('/mock/content');
    expect(res.courses.map((c) => c.id)).toEqual(['02-ok']);
    expect(res.problems.map((p) => p.id)).toEqual(['02-custom']);
    expect(res.warnings).toHaveLength(2);
    expect(warnSpy).toHaveBeenCalledTimes(2);

    // Empty arrays from IPC fall back to bundled defaults
    (globalThis as any).window = {
      logiclab: {
        loadContent: async () => ({
          contentDir: '/empty/content',
          courses: [],
          problems: [],
        }),
      },
    };
    const fallbackRes = await loadExternalContent();
    expect(fallbackRes.contentDir).toBe('/empty/content');
    expect(fallbackRes.courses.map((c) => c.id)).toContain('01-gioi-thieu');
    expect(fallbackRes.problems.map((p) => p.id)).toContain('01-xor-from-nand');
  });
});
