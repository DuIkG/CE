import { useEffect, useState } from 'react';
import type { CourseLesson } from '../engine/courses';
import { MarkdownView } from './MarkdownView';

interface CoursesPanelProps {
  courses: CourseLesson[];
  contentDir: string | null;
  onOpenExample: (exampleKey: string) => void;
  onOpenProblem: (problemId: string) => void;
  onReloadContent: () => void;
  onOpenContentDir: () => void;
}

export function CoursesPanel({
  courses,
  contentDir,
  onOpenExample,
  onOpenProblem,
  onReloadContent,
  onOpenContentDir,
}: CoursesPanelProps) {
  const [selectedId, setSelectedId] = useState<string>(() => courses[0]?.id ?? '');

  useEffect(() => {
    if (courses.length === 0) return;
    if (!courses.some((c) => c.id === selectedId)) {
      setSelectedId(courses[0].id);
    }
  }, [courses, selectedId]);

  const activeLesson = courses.find((c) => c.id === selectedId) ?? courses[0];

  return (
    <div className="sidebar-pane courses-pane">
      <div className="courses-toolbar">
        <button
          type="button"
          onClick={onReloadContent}
          title="Tải lại bài học và bài tập từ thư mục content/"
        >
          ↻ Tải lại từ thư mục `content/`
        </button>
        {typeof window !== 'undefined' && window.logiclab?.openContentDir && (
          <button
            type="button"
            onClick={onOpenContentDir}
            title={contentDir ? `Mở thư mục: ${contentDir}` : 'Mở thư mục content/'}
          >
            📂 Mở thư mục `content/`
          </button>
        )}
      </div>

      {courses.length === 0 ? (
        <p className="muted">Chưa có bài học nào trong thư mục content/courses/.</p>
      ) : (
        <>
          {courses.length > 1 && (
            <label className="field" style={{ marginTop: 8 }}>
              Chọn bài học
              <select
                value={activeLesson?.id ?? ''}
                onChange={(e) => setSelectedId(e.target.value)}
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    Bài {c.order}: {c.title}
                  </option>
                ))}
              </select>
            </label>
          )}

          {activeLesson && (
            <div className="course-reader">
              <div className="course-header">
                <div className="course-meta mono muted">Bài #{activeLesson.order}</div>
                <h4 className="course-title">{activeLesson.title}</h4>
                {activeLesson.summary && (
                  <p className="course-summary muted">{activeLesson.summary}</p>
                )}
              </div>

              {(activeLesson.example || activeLesson.problem) && (
                <div className="course-actions">
                  {activeLesson.example && (
                    <button
                      type="button"
                      className="primary-sm"
                      onClick={() => onOpenExample(activeLesson.example!)}
                    >
                      ▶ Mở mạch ví dụ
                    </button>
                  )}
                  {activeLesson.problem && (
                    <button
                      type="button"
                      onClick={() => onOpenProblem(activeLesson.problem!)}
                    >
                      ✎ Làm bài tập tương ứng
                    </button>
                  )}
                </div>
              )}

              <MarkdownView blocks={activeLesson.blocks} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
