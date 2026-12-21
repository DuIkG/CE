import { EXAMPLES } from '../examples';
import { useCircuit } from '../store/circuitStore';

export const SPEED_MIN = 1;
export const SPEED_MAX = 600;
/** Thanh trượt 0..100 theo thang log -> số tick mỗi giây. */
export const sliderToTps = (s: number) =>
  Math.round(SPEED_MIN * Math.pow(SPEED_MAX / SPEED_MIN, s / 100));
export const tpsToSlider = (t: number) =>
  (100 * Math.log(t / SPEED_MIN)) / Math.log(SPEED_MAX / SPEED_MIN);

export type DrawerTab = 'waveform' | 'truth' | 'code';

interface Props {
  running: boolean;
  setRunning: (r: boolean) => void;
  onStep: () => void;
  tps: number;
  setTps: (t: number) => void;
  tick: number;
  oscillating: boolean;
  simErrors?: string[];
  onNew: () => void;
  onOpen: () => void;
  onSave: () => void;
  onExample: (key: string) => void;
  onOpenIcDialog: () => void;
  onFitView: () => void;
  drawerTab: DrawerTab | null;
  onToggleDrawer: (tab: DrawerTab) => void;
}

export function Toolbar(p: Props) {
  const {
    past,
    future,
    selectedCompIds,
    selectedWireIds,
    wireStyle,
    setWireStyle,
    undo,
    redo,
    rotateSelected,
    deleteSelected,
  } = useCircuit();
  const hasSelectedComps = selectedCompIds.length > 0;
  const hasAnySelection = selectedCompIds.length > 0 || selectedWireIds.length > 0;
  const simErrors = p.simErrors ?? [];
  return (
    <header className="toolbar">
      <div className="group">
        <button type="button" onClick={p.onNew} title="Mạch mới (Ctrl+N)">Mới</button>
        <button type="button" onClick={p.onOpen} title="Mở file (Ctrl+O)">Mở…</button>
        <button type="button" onClick={p.onSave} title="Lưu file (Ctrl+S)">Lưu</button>
        <select
          value=""
          onChange={(e) => { if (e.target.value) p.onExample(e.target.value); }}
          title="Mở mạch mẫu"
        >
          <option value="">Mạch mẫu…</option>
          {EXAMPLES.map((ex) => <option key={ex.key} value={ex.key}>{ex.name}</option>)}
        </select>
      </div>
      <div className="group">
        <button type="button" onClick={undo} disabled={!past.length} title="Hoàn tác (Ctrl+Z)">↶</button>
        <button type="button" onClick={redo} disabled={!future.length} title="Làm lại (Ctrl+Y)">↷</button>
        <button type="button" onClick={rotateSelected} disabled={!hasSelectedComps} title="Xoay (R)">↻ Xoay</button>
        <button type="button" onClick={deleteSelected} disabled={!hasAnySelection} title="Xoá (Delete)">✕ Xoá</button>
        <button
          type="button"
          onClick={() => setWireStyle(wireStyle === 'orthogonal' ? 'bezier' : 'orthogonal')}
          title="Chuyển kiểu nối dây (Vuông góc / Đường cong)"
        >
          {wireStyle === 'orthogonal' ? '⬐ Dây vuông' : '∿ Dây cong'}
        </button>
        <button type="button" onClick={p.onFitView} title="Căn vừa toàn bộ mạch (F)">
          ⛶ Căn vừa
        </button>
      </div>
      <div className="group sim-controls">
        <button type="button" className={p.running ? 'primary' : 'primary paused'} onClick={() => p.setRunning(!p.running)} title="Chạy/Dừng (Space)">
          {p.running ? '❚❚ Dừng' : '▶ Chạy'}
        </button>
        <button type="button" onClick={p.onStep} disabled={p.running} title="Chạy từng tick (.)">▶| Bước</button>
        <label className="speed" title="Tốc độ mô phỏng">
          Chậm
          <input
            type="range" min={0} max={100} step={1}
            value={tpsToSlider(p.tps)}
            onChange={(e) => p.setTps(sliderToTps(+e.target.value))}
          />
          Nhanh
          <span className="mono">{p.tps} tick/s</span>
        </label>
        <span className="mono tick">tick #{p.tick}</span>
        {p.oscillating && <span className="warn" title="Mạch không bao giờ ổn định">⚠ Mạch đang dao động!</span>}
        {simErrors.length > 0 && (
          <span className="warn warn-err" title={simErrors.join('\n')}>
            ⚠ Lỗi mạch ({simErrors.length})
          </span>
        )}
      </div>
      <div className="group tool-panels">
        <button
          type="button"
          onClick={p.onOpenIcDialog}
          title="Đóng gói mạch hiện tại thành IC tuỳ chỉnh"
        >
          📦 Đóng gói IC
        </button>
        <button
          type="button"
          className={p.drawerTab === 'waveform' ? 'btn-toggle active' : 'btn-toggle'}
          aria-pressed={p.drawerTab === 'waveform'}
          onClick={() => p.onToggleDrawer('waveform')}
          title="Mở/đóng Bộ phân tích logic (Sóng tín hiệu)"
        >
          〰 Sóng tín hiệu
        </button>
        <button
          type="button"
          className={p.drawerTab === 'truth' ? 'btn-toggle active' : 'btn-toggle'}
          aria-pressed={p.drawerTab === 'truth'}
          onClick={() => p.onToggleDrawer('truth')}
          title="Mở/đóng Bảng chân trị tự động"
        >
          ⊞ Bảng chân trị
        </button>
        <button
          type="button"
          className={p.drawerTab === 'code' ? 'btn-toggle active' : 'btn-toggle'}
          aria-pressed={p.drawerTab === 'code'}
          onClick={() => p.onToggleDrawer('code')}
          title="Mở/đóng Biểu thức Boolean & Xuất mã Verilog"
        >
          &lt;/&gt; Boolean &amp; Verilog
        </button>
      </div>
    </header>
  );
}
