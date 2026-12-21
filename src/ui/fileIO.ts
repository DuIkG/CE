import { DEFAULT_COURSE_FILES } from '../content/defaultCourses';
import { DEFAULT_PROBLEM_FILES } from '../content/defaultProblems';
import { parseCourseMarkdown, sortCourses, type CourseLesson } from '../engine/courses';
import { parseProblemJson, type ProblemDef } from '../engine/problems';
import type { Circuit } from '../engine/types';
import { parseCircuit } from '../store/circuitStore';

/** Lưu/mở file: dùng API của Electron nếu có, nếu không thì dùng tải xuống/tải lên của trình duyệt. */
export async function saveCircuit(c: Circuit, path: string | null, saveAs = false): Promise<string | null> {
  const content = JSON.stringify(c, null, 2);
  const bridge = typeof window !== 'undefined' ? window.logiclab : undefined;
  if (bridge) return bridge.save(content, path, saveAs);
  const blob = new Blob([content], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'mach.logic.json';
  a.click();
  URL.revokeObjectURL(a.href);
  return 'mach.logic.json';
}

export async function saveTextFile(
  text: string,
  defaultName: string,
  filters?: Array<{ name: string; extensions: string[] }>,
): Promise<string | null> {
  const bridge = typeof window !== 'undefined' ? window.logiclab : undefined;
  if (bridge?.saveText) {
    return bridge.saveText(text, defaultName, filters);
  }
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = defaultName;
  a.click();
  URL.revokeObjectURL(a.href);
  return defaultName;
}

export interface ExternalContentResult {
  contentDir: string | null;
  courses: CourseLesson[];
  problems: ProblemDef[];
  warnings: string[];
}

export async function loadExternalContent(): Promise<ExternalContentResult> {
  const warnings: string[] = [];
  let contentDir: string | null = null;
  let rawCourses = DEFAULT_COURSE_FILES;
  let rawProblems = DEFAULT_PROBLEM_FILES;

  const bridge = typeof window !== 'undefined' ? window.logiclab : undefined;
  if (bridge?.loadContent) {
    try {
      const payload = await bridge.loadContent();
      contentDir = payload.contentDir ?? null;
      if (Array.isArray(payload.courses) && payload.courses.length > 0) {
        rawCourses = payload.courses;
      }
      if (Array.isArray(payload.problems) && payload.problems.length > 0) {
        rawProblems = payload.problems;
      }
    } catch (e) {
      warnings.push(`Không đọc được thư mục content/: ${(e as Error).message}`);
    }
  }

  const courses: CourseLesson[] = [];
  for (const file of rawCourses) {
    try {
      courses.push(parseCourseMarkdown(file.content, file.fileName.replace(/\.md$/i, '')));
    } catch (e) {
      const msg = `Lỗi đọc bài học "${file.fileName}": ${(e as Error).message}`;
      console.warn(msg);
      warnings.push(msg);
    }
  }

  const problems: ProblemDef[] = [];
  for (const file of rawProblems) {
    try {
      problems.push(parseProblemJson(file.content));
    } catch (e) {
      const msg = `Lỗi đọc bài tập "${file.fileName}": ${(e as Error).message}`;
      console.warn(msg);
      warnings.push(msg);
    }
  }

  return {
    contentDir,
    courses: sortCourses(courses),
    problems: [...problems].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)),
    warnings,
  };
}

export async function openContentDirectory(): Promise<string | null> {
  const bridge = typeof window !== 'undefined' ? window.logiclab : undefined;
  if (!bridge?.openContentDir) return null;
  return bridge.openContentDir();
}

export async function openCircuit(): Promise<{ circuit: Circuit; path: string | null } | null> {
  const bridge = typeof window !== 'undefined' ? window.logiclab : undefined;
  if (bridge) {
    const r = await bridge.open();
    if (!r) return null;
    return { circuit: parseCircuit(r.content), path: r.path };
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      try {
        resolve({ circuit: parseCircuit(await f.text()), path: null });
      } catch (e) {
        reject(e);
      }
    };
    input.click();
  });
}
