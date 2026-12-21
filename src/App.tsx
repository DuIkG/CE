import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_COURSES } from './content/defaultCourses';
import { DEFAULT_PROBLEMS } from './content/defaultProblems';
import type { CourseLesson } from './engine/courses';
import {
  countCircuitGates,
  gradeProblem,
  type ProblemDef,
  type ProblemGradeResult,
} from './engine/problems';
import { Simulator } from './engine/simulator';
import type { CompType } from './engine/types';
import { WaveformRecorder } from './engine/waveform';
import { EXAMPLES } from './examples';
import { useCircuit } from './store/circuitStore';
import { Canvas, type View } from './ui/Canvas';
import { CodeExportPanel } from './ui/CodeExportPanel';
import { CoursesPanel } from './ui/CoursesPanel';
import {
  loadExternalContent,
  openCircuit,
  openContentDirectory,
  saveCircuit,
} from './ui/fileIO';
import { Palette } from './ui/Palette';
import { ProblemsPanel } from './ui/ProblemsPanel';
import { PropertiesPanel } from './ui/PropertiesPanel';
import { SubcircuitDialog } from './ui/SubcircuitDialog';
import { Toolbar, type DrawerTab } from './ui/Toolbar';
import { TruthTablePanel } from './ui/TruthTablePanel';
import { WaveformPanel } from './ui/WaveformPanel';
import { computeFitView, snap } from './ui/geometry';

type SidebarTab = 'props' | 'problems' | 'courses';

/** Khoá topology: chỉ dựng lại netlist khi linh kiện/dây/thuộc tính/IC đổi, không phải khi kéo. */
function topoKey(c: ReturnType<typeof useCircuit.getState>['circuit']) {
  return JSON.stringify([
    c.components.map((k) => [
      k.id,
      k.type,
      k.props?.half,
      k.props?.subcircuitId,
      k.props?.inputs,
      k.props?.value,
      k.props?.mode,
      k.props?.width,
      k.props?.selBits,
      k.props?.bits,
      k.props?.useEnable,
    ]),
    c.wires,
    c.subcircuits ?? null,
  ]);
}

export default function App() {
  const circuit = useCircuit((s) => s.circuit);
  const waveformChannels = useCircuit((s) => s.waveformChannels);
  const filePath = useCircuit((s) => s.filePath);
  const modified = useCircuit((s) => s.modified);

  const [running, setRunning] = useState(true);
  const [tps, setTps] = useState(30);
  const [frame, setFrame] = useState(0);
  const [view, setView] = useState<View>({ x: 40, y: 20, k: 1 });
  const [toast, setToast] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState(0);
  const [drawerTab, setDrawerTab] = useState<DrawerTab | null>(null);
  const [icDialogOpen, setIcDialogOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('props');
  const [courses, setCourses] = useState<CourseLesson[]>(() => DEFAULT_COURSES);
  const [problems, setProblems] = useState<ProblemDef[]>(() =>
    [...DEFAULT_PROBLEMS].sort((a, b) => a.order - b.order),
  );
  const [contentDir, setContentDir] = useState<string | null>(null);
  const [activeProblem, setActiveProblem] = useState<ProblemDef | null>(null);
  const [gradeResult, setGradeResult] = useState<ProblemGradeResult | null>(null);

  // ---------- Bộ mô phỏng & Bộ ghi sóng ----------
  const prevSim = useRef<Simulator | undefined>(undefined);
  const recorderRef = useRef<WaveformRecorder>(new WaveformRecorder());
  const key = topoKey(circuit);

  const sim = useMemo(() => {
    const s = new Simulator();
    s.load(useCircuit.getState().circuit, prevSim.current);
    prevSim.current = s;
    return s;
  }, [key, sessionId]);

  const simRef = useRef(sim);
  simRef.current = sim;
  const runRef = useRef({ running, tps });
  runRef.current = { running, tps };
  const spaceHeldRef = useRef(false);
  const pannedDuringSpaceRef = useRef(false);

  // Đồng bộ kênh sóng từ store vào WaveformRecorder
  useEffect(() => {
    recorderRef.current.setChannels(waveformChannels);
    if (waveformChannels.length > 0) {
      recorderRef.current.record(simRef.current);
    }
    setFrame((f) => f + 1);
  }, [waveformChannels]);

  // Ghi mẫu ban đầu ngay sau khi dựng lại Simulator
  useEffect(() => {
    recorderRef.current.record(sim);
    setFrame((f) => f + 1);
  }, [sim]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let seen = -1;
    const loop = (t: number) => {
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      const s = simRef.current;
      if (runRef.current.running) {
        acc += dt * runRef.current.tps;
        const n = Math.floor(acc);
        acc -= n;
        for (let i = 0; i < n; i++) {
          s.tick();
          recorderRef.current.record(s);
        }
      }
      if (s.version !== seen) {
        seen = s.version;
        setFrame((f) => f + 1);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const step = useCallback(() => {
    simRef.current.tick();
    recorderRef.current.record(simRef.current);
    setFrame((f) => f + 1);
  }, []);

  const handleClearWaveforms = useCallback(() => {
    recorderRef.current.clear();
    recorderRef.current.record(simRef.current);
    setFrame((f) => f + 1);
  }, []);

  const handleRefreshFrame = useCallback(() => {
    setFrame((f) => f + 1);
  }, []);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  }, []);

  const resetSession = useCallback(() => {
    prevSim.current = undefined;
    recorderRef.current.clear();
    setSessionId((id) => id + 1);
  }, []);

  // ---------- File ----------
  const confirmDiscard = () =>
    !useCircuit.getState().modified || confirm('Mạch hiện tại chưa được lưu. Bỏ thay đổi?');

  const doNew = useCallback(() => {
    if (!confirmDiscard()) return;
    resetSession();
    setActiveProblem(null);
    setGradeResult(null);
    useCircuit.getState().loadCircuit({ version: 1, components: [], wires: [] });
  }, [resetSession]);

  const doOpen = useCallback(async () => {
    if (!confirmDiscard()) return;
    try {
      const r = await openCircuit();
      if (r) {
        resetSession();
        setActiveProblem(null);
        setGradeResult(null);
        useCircuit.getState().loadCircuit(r.circuit, r.path);
        flash('Đã mở mạch');
      }
    } catch (e) {
      alert('Không mở được file: ' + (e as Error).message);
    }
  }, [resetSession, flash]);

  const doSave = useCallback(async (saveAs = false) => {
    const st = useCircuit.getState();
    const p = await saveCircuit(st.circuit, st.filePath, saveAs);
    if (p) {
      st.markSaved(p);
      flash('Đã lưu: ' + p);
    }
  }, [flash]);

  const doExample = useCallback((k: string) => {
    const ex = EXAMPLES.find((e) => e.key === k);
    if (!ex || !confirmDiscard()) return;
    resetSession();
    setActiveProblem(null);
    setGradeResult(null);
    useCircuit.getState().loadCircuit(ex.make());
    setView({ x: 40, y: 20, k: 1 });
    flash('Đã mở mạch mẫu: ' + ex.name);
  }, [resetSession, flash]);

  const handleStartProblem = useCallback((prob: ProblemDef) => {
    if (!confirmDiscard()) return;
    resetSession();
    const starter = JSON.parse(JSON.stringify(prob.starterCircuit));
    useCircuit.getState().loadCircuit(starter);
    setActiveProblem(prob);
    setGradeResult(null);
    setSidebarTab('problems');
    setView({ x: 40, y: 20, k: 1 });
    flash(`Đã mở bài tập: ${prob.title}`);
  }, [resetSession, flash]);

  const handleResetProblem = useCallback(() => {
    if (!activeProblem) return;
    resetSession();
    const starter = JSON.parse(JSON.stringify(activeProblem.starterCircuit));
    useCircuit.getState().loadCircuit(starter);
    setGradeResult(null);
    flash('Đã đặt lại mạch đề bài');
  }, [activeProblem, resetSession, flash]);

  const handleGradeProblem = useCallback(() => {
    if (!activeProblem) return;
    const res = gradeProblem(activeProblem, useCircuit.getState().circuit);
    setGradeResult(res);
    setSidebarTab('problems');
  }, [activeProblem]);

  const handleExitProblem = useCallback(() => {
    setActiveProblem(null);
    setGradeResult(null);
  }, []);

  const refreshExternalContent = useCallback(async (showToast = false) => {
    const res = await loadExternalContent();
    setCourses(res.courses);
    setProblems(res.problems);
    setContentDir(res.contentDir);
    if (showToast) {
      if (res.warnings.length > 0) {
        flash(`Đã tải (${res.courses.length} bài học, ${res.problems.length} bài tập) · ${res.warnings.length} cảnh báo`);
      } else {
        flash(`Đã tải ${res.courses.length} bài học và ${res.problems.length} bài tập`);
      }
    }
  }, [flash]);

  useEffect(() => {
    void refreshExternalContent(false);
  }, [refreshExternalContent]);

  const handleOpenContentDir = useCallback(async () => {
    const dir = await openContentDirectory();
    if (dir) setContentDir(dir);
  }, []);

  const handleOpenProblemById = useCallback(
    (problemId: string) => {
      const found = problems.find((p) => p.id === problemId);
      if (!found) {
        flash(`Không tìm thấy bài tập "${problemId}"`);
        return;
      }
      handleStartProblem(found);
    },
    [problems, handleStartProblem, flash],
  );

  const gateCount = useMemo(() => countCircuitGates(circuit), [circuit]);

  const addAtCenter = useCallback((type: CompType, subcircuitId?: string) => {
    const el = document.querySelector('.canvas');
    const r = el?.getBoundingClientRect();
    const cx = r ? r.width / 2 : 400;
    const cy = r ? r.height / 2 : 300;
    const jitter = (Math.random() - 0.5) * 60;
    const x = snap((cx - view.x) / view.k + jitter);
    const y = snap((cy - view.y) / view.k + jitter);
    if (type === 'SUBCIRCUIT' && subcircuitId) {
      useCircuit.getState().addSubcircuitInstance(subcircuitId, x, y);
    } else {
      useCircuit.getState().addComponent(type, x, y);
    }
  }, [view]);

  const toggleDrawer = useCallback((tab: DrawerTab) => {
    setDrawerTab((cur) => (cur === tab ? null : tab));
  }, []);

  const fitView = useCallback(() => {
    const el = document.querySelector('.canvas');
    const r = el?.getBoundingClientRect();
    const vw = r && r.width > 0 ? r.width : 800;
    const vh = r && r.height > 0 ? r.height : 600;
    const c = useCircuit.getState().circuit;
    setView(computeFitView(c.components, c.subcircuits, vw, vh));
  }, []);

  // ---------- Menu Electron & phím tắt ----------
  useEffect(() => {
    if (!window.logiclab) return;
    return window.logiclab.onMenu((a) => {
      if (a === 'new') doNew();
      else if (a === 'open') doOpen();
      else if (a === 'save') doSave(false);
      else if (a === 'saveAs') doSave(true);
      else if (a.startsWith('example:')) doExample(a.slice(8));
    });
  }, [doNew, doOpen, doSave, doExample]);

  useEffect(() => {
    const name = filePath ? filePath.split(/[\\/]/).pop() : 'Mạch chưa đặt tên';
    const title = `${modified ? '● ' : ''}${name} — LogicLab`;
    document.title = title;
  }, [filePath, modified]);

  useEffect(() => {
    const isTextTarget = (t: EventTarget | null) => {
      const tag = (t as HTMLElement | null)?.tagName;
      return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
    };
    const onKey = (e: KeyboardEvent) => {
      if (icDialogOpen) return;
      if (isTextTarget(e.target)) return;
      const st = useCircuit.getState();
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (ctrl && k === 'z' && !e.shiftKey) { e.preventDefault(); st.undo(); }
      else if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); st.redo(); }
      else if (ctrl && k === 'c') { e.preventDefault(); st.copySelected(); }
      else if (ctrl && k === 'v') { e.preventDefault(); st.pasteClipboard(); }
      else if (ctrl && !window.logiclab && k === 's') { e.preventDefault(); doSave(false); }
      else if (ctrl && !window.logiclab && k === 'o') { e.preventDefault(); doOpen(); }
      else if (ctrl) return;
      else if (k === 'delete' || k === 'backspace') st.deleteSelected();
      else if (k === 'r') st.rotateSelected();
      else if (k === 'f') { e.preventDefault(); fitView(); }
      else if (k === ' ') {
        e.preventDefault();
        if (!e.repeat) {
          spaceHeldRef.current = true;
          pannedDuringSpaceRef.current = false;
        }
      }
      else if (k === '.') step();
      else if (k === 'escape') st.select(null);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== ' ') return;
      if (icDialogOpen || isTextTarget(e.target)) {
        spaceHeldRef.current = false;
        pannedDuringSpaceRef.current = false;
        return;
      }
      if (spaceHeldRef.current) {
        e.preventDefault();
        spaceHeldRef.current = false;
        if (!pannedDuringSpaceRef.current) {
          setRunning((r) => !r);
        }
        pannedDuringSpaceRef.current = false;
      }
    };
    const onBlur = () => {
      spaceHeldRef.current = false;
      pannedDuringSpaceRef.current = false;
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [doSave, doOpen, step, fitView, icDialogOpen]);

  return (
    <div className="app">
      <Toolbar
        running={running}
        setRunning={setRunning}
        onStep={step}
        tps={tps}
        setTps={setTps}
        tick={sim.tickCount}
        oscillating={sim.oscillating}
        simErrors={sim.errors}
        onNew={doNew}
        onOpen={doOpen}
        onSave={() => doSave(false)}
        onExample={doExample}
        onOpenIcDialog={() => setIcDialogOpen(true)}
        onFitView={fitView}
        drawerTab={drawerTab}
        onToggleDrawer={toggleDrawer}
      />
      <div className="main">
        <Palette onAdd={addAtCenter} />
        <div className="center-col">
          {activeProblem && (
            <div className="problem-banner" role="region" aria-label="Thanh trạng thái bài tập">
              <div className="problem-banner-info">
                <span className="problem-banner-title">📝 {activeProblem.title}</span>
                <span className="sample-badge mono">
                  Cổng: {gateCount}
                  {activeProblem.parGates !== undefined ? ` / ${activeProblem.parGates}` : ''}
                </span>
                {gradeResult && (
                  <span
                    className={`problem-status-pill ${gradeResult.passed ? 'pass' : 'fail'}`}
                  >
                    {gradeResult.passed
                      ? `✓ Đạt ${gradeResult.passedTests}/${gradeResult.totalTests}`
                      : `✕ ${gradeResult.passedTests}/${gradeResult.totalTests}`}
                    {gradeResult.isOptimal ? ' 🏆 Tối ưu!' : ''}
                  </span>
                )}
              </div>
              <div className="problem-banner-actions">
                <button type="button" className="primary-sm" onClick={handleGradeProblem}>
                  ✓ Kiểm tra bài làm
                </button>
                <button type="button" onClick={handleResetProblem}>
                  ↺ Đặt lại đề
                </button>
                <button type="button" onClick={handleExitProblem}>
                  Thoát bài
                </button>
              </div>
            </div>
          )}
          <div className="canvas-wrap">
            <Canvas
              sim={sim}
              frame={frame}
              view={view}
              setView={setView}
              spaceHeldRef={spaceHeldRef}
              pannedDuringSpaceRef={pannedDuringSpaceRef}
              onNoteEdit={() => setSidebarTab('props')}
            />
            <div className="zoom-badge mono">{Math.round(view.k * 100)}%</div>
            {toast && <div className="toast">{toast}</div>}
          </div>
          {drawerTab !== null && (
            <section className="bottom-drawer" aria-label="Công cụ phân tích mạch">
              <div className="drawer-tabs">
                <div className="drawer-tab-list" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={drawerTab === 'waveform'}
                    className={drawerTab === 'waveform' ? 'drawer-tab active' : 'drawer-tab'}
                    onClick={() => setDrawerTab('waveform')}
                  >
                    〰 Bộ phân tích logic (Sóng)
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={drawerTab === 'truth'}
                    className={drawerTab === 'truth' ? 'drawer-tab active' : 'drawer-tab'}
                    onClick={() => setDrawerTab('truth')}
                  >
                    ⊞ Bảng chân trị
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={drawerTab === 'code'}
                    className={drawerTab === 'code' ? 'drawer-tab active' : 'drawer-tab'}
                    onClick={() => setDrawerTab('code')}
                  >
                    &lt;/&gt; Boolean &amp; Verilog
                  </button>
                </div>
                <button
                  type="button"
                  className="drawer-close"
                  onClick={() => setDrawerTab(null)}
                  title="Đóng bảng phân tích"
                  aria-label="Đóng bảng phân tích"
                >
                  ✕
                </button>
              </div>
              <div className="drawer-body">
                {drawerTab === 'waveform' ? (
                  <WaveformPanel
                    recorder={recorderRef.current}
                    sim={sim}
                    frame={frame}
                    onClear={handleClearWaveforms}
                    onRefresh={handleRefreshFrame}
                  />
                ) : drawerTab === 'truth' ? (
                  <TruthTablePanel sim={sim} frame={frame} />
                ) : (
                  <CodeExportPanel />
                )}
              </div>
            </section>
          )}
        </div>
        <div className="right-sidebar">
          <div className="sidebar-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={sidebarTab === 'props'}
              className={sidebarTab === 'props' ? 'sidebar-tab active' : 'sidebar-tab'}
              onClick={() => setSidebarTab('props')}
            >
              Thuộc tính
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sidebarTab === 'problems'}
              className={sidebarTab === 'problems' ? 'sidebar-tab active' : 'sidebar-tab'}
              onClick={() => setSidebarTab('problems')}
            >
              Bài tập
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sidebarTab === 'courses'}
              className={sidebarTab === 'courses' ? 'sidebar-tab active' : 'sidebar-tab'}
              onClick={() => setSidebarTab('courses')}
            >
              Khóa học
            </button>
          </div>
          <div className="sidebar-content">
            {sidebarTab === 'props' ? (
              <PropertiesPanel sim={sim} tps={tps} />
            ) : sidebarTab === 'problems' ? (
              <ProblemsPanel
                problems={problems}
                activeProblem={activeProblem}
                gradeResult={gradeResult}
                gateCount={gateCount}
                onStartProblem={handleStartProblem}
                onGrade={handleGradeProblem}
                onResetProblem={handleResetProblem}
                onExitProblem={handleExitProblem}
                onReloadContent={() => void refreshExternalContent(true)}
                onOpenContentDir={() => void handleOpenContentDir()}
              />
            ) : (
              <CoursesPanel
                courses={courses}
                contentDir={contentDir}
                onOpenExample={doExample}
                onOpenProblem={handleOpenProblemById}
                onReloadContent={() => void refreshExternalContent(true)}
                onOpenContentDir={() => void handleOpenContentDir()}
              />
            )}
          </div>
        </div>
      </div>
      <SubcircuitDialog
        open={icDialogOpen}
        onClose={() => setIcDialogOpen(false)}
        onCreated={(sub, placedId) =>
          flash(placedId ? `Đã tạo và đặt IC “${sub.name}”` : `Đã lưu IC “${sub.name}” vào thư viện`)
        }
      />
    </div>
  );
}
