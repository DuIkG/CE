import { useState } from 'react';
import { COMPONENTS } from '../engine/components';
import type { ProblemDef, ProblemDifficulty, ProblemGradeResult } from '../engine/problems';

interface ProblemsPanelProps {
  problems: ProblemDef[];
  activeProblem: ProblemDef | null;
  gradeResult: ProblemGradeResult | null;
  gateCount: number;
  onStartProblem: (problem: ProblemDef) => void;
  onGrade: () => void;
  onResetProblem: () => void;
  onExitProblem: () => void;
  onReloadContent?: () => void;
  onOpenContentDir?: () => void;
}

const DIFF_LABEL: Record<ProblemDifficulty, string> = {
  easy: 'Dễ',
  medium: 'Trung bình',
  hard: 'Khó',
};

export function ProblemsPanel({
  problems,
  activeProblem,
  gradeResult,
  gateCount,
  onStartProblem,
  onGrade,
  onResetProblem,
  onExitProblem,
  onReloadContent,
  onOpenContentDir,
}: ProblemsPanelProps) {
  const [showHints, setShowHints] = useState(false);

  if (!activeProblem) {
    return (
      <div className="sidebar-pane">
        <div className="problem-list-header">
          <h3 style={{ margin: 0 }}>Danh sách bài tập</h3>
          <div className="problem-list-tools">
            {onReloadContent && (
              <button
                type="button"
                className="watch-btn compact"
                onClick={onReloadContent}
                title="Tải lại bài tập từ thư mục content/"
              >
                ↻ Tải lại
              </button>
            )}
            {onOpenContentDir && typeof window !== 'undefined' && window.logiclab?.openContentDir && (
              <button
                type="button"
                className="watch-btn compact"
                onClick={onOpenContentDir}
                title="Mở thư mục content/"
              >
                📂
              </button>
            )}
          </div>
        </div>
        {problems.length === 0 ? (
          <p className="muted">Chưa có bài tập nào.</p>
        ) : (
          <div className="problem-list">
            {problems.map((prob) => (
              <div key={prob.id} className="problem-card">
                <div className="problem-card-head">
                  <span className="problem-order mono">#{prob.order}</span>
                  <span className={`diff-badge diff-${prob.difficulty}`}>
                    {DIFF_LABEL[prob.difficulty]}
                  </span>
                </div>
                <div className="problem-card-title">{prob.title}</div>
                <p className="muted problem-card-desc">{prob.description}</p>
                <div className="problem-card-meta muted">
                  <span>{prob.tests.length} kiểm thử</span>
                  {prob.parGates !== undefined && (
                    <span>Mục tiêu: ≤ {prob.parGates} cổng</span>
                  )}
                </div>
                <button
                  type="button"
                  className="primary-sm"
                  style={{ width: '100%', marginTop: 8 }}
                  onClick={() => {
                    setShowHints(false);
                    onStartProblem(prob);
                  }}
                >
                  ▶ Bắt đầu làm bài
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="sidebar-pane">
      <div className="problem-active-head">
        <span className="problem-order mono">Bài #{activeProblem.order}</span>
        <span className={`diff-badge diff-${activeProblem.difficulty}`}>
          {DIFF_LABEL[activeProblem.difficulty]}
        </span>
      </div>
      <h4 className="problem-active-title">{activeProblem.title}</h4>
      <p className="problem-active-desc">{activeProblem.description}</p>

      <div className="problem-meta-box">
        <div>
          <span className="muted">Số cổng hiện tại: </span>
          <b className="mono">{gateCount}</b>
          {activeProblem.parGates !== undefined && (
            <span className="muted"> / mục tiêu ≤ {activeProblem.parGates}</span>
          )}
        </div>
        {activeProblem.allowedComponents && activeProblem.allowedComponents.length > 0 && (
          <div style={{ marginTop: 6 }}>
            <span className="muted">Linh kiện cho phép:</span>
            <div className="allowed-chips">
              {activeProblem.allowedComponents.map((t) => (
                <span key={t} className="allowed-chip mono" title={COMPONENTS[t]?.name ?? t}>
                  {t}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {activeProblem.hints && activeProblem.hints.length > 0 && (
        <div className="problem-hints">
          <button
            type="button"
            className="hint-toggle"
            onClick={() => setShowHints((s) => !s)}
          >
            {showHints ? '▾ Ẩn gợi ý' : '▸ Xem gợi ý'} ({activeProblem.hints.length})
          </button>
          {showHints && (
            <ul className="hint-list">
              {activeProblem.hints.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="row" style={{ marginTop: 10 }}>
        <button type="button" className="primary-sm" onClick={onGrade}>
          ✓ Kiểm tra bài làm
        </button>
        <button type="button" onClick={onResetProblem}>
          ↺ Đặt lại đề
        </button>
        <button type="button" onClick={onExitProblem}>
          Thoát bài
        </button>
      </div>

      {gradeResult && (
        <div className="grade-result">
          <div
            className={`grade-summary ${gradeResult.passed ? 'grade-pass' : 'grade-fail'}`}
            role="status"
          >
            <div className="grade-summary-row">
              <b>
                {gradeResult.passed
                  ? `✓ Đạt ${gradeResult.passedTests}/${gradeResult.totalTests} kiểm thử`
                  : `✕ Chưa đạt (${gradeResult.passedTests}/${gradeResult.totalTests})`}
              </b>
              {gradeResult.isOptimal && (
                <span className="optimal-badge">🏆 Tối ưu!</span>
              )}
            </div>
            {gradeResult.error && (
              <div className="grade-error-msg">{gradeResult.error}</div>
            )}
          </div>

          {gradeResult.results.length > 0 && (
            <div className="grade-tests">
              {gradeResult.results.map((r, i) => (
                <div
                  key={i}
                  className={`grade-test-item ${r.passed ? 'pass' : 'fail'}`}
                >
                  <div className="grade-test-head">
                    <span>{r.passed ? '✓' : '✕'}</span>
                    <span>{r.name}</span>
                  </div>
                  {r.error && <div className="grade-test-detail">{r.error}</div>}
                  {r.failures.map((f, fi) => (
                    <div key={fi} className="grade-test-detail mono">
                      Bước {f.stepIndex + 1} · {f.compId}: mong đợi{' '}
                      <b>{f.expected}</b>, thực tế <b>{String(f.actual)}</b>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
