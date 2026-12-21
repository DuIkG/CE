import {
  DEFAULT_CLOCK_HALF,
  DEFAULT_GATE_INPUTS,
  DEFAULT_NOTE_TEXT,
  MAX_GATE_INPUTS,
  MAX_NOTE_FONT_SIZE,
  MIN_GATE_INPUTS,
  MIN_NOTE_FONT_SIZE,
  clampGateInputs,
  clampNoteFontSize,
  isMultiInputGate,
  resolveCompDef,
} from '../engine/components';
import type { Simulator } from '../engine/simulator';
import type { CompInstance } from '../engine/types';
import { useCircuit } from '../store/circuitStore';

const fmt = (v: unknown) => (v === 'X' ? 'X' : String(v));

function getCompLabel(inst: CompInstance, subcircuits: ReturnType<typeof useCircuit.getState>['circuit']['subcircuits']): string {
  const lbl = inst.props?.label?.trim();
  if (lbl) return lbl;
  return resolveCompDef(inst, subcircuits).name;
}

export function PropertiesPanel({ sim, tps }: { sim: Simulator; tps: number }) {
  const {
    circuit,
    selected,
    selectedCompIds,
    selectedWireIds,
    waveformChannels,
    updateProps,
    rotateSelected,
    deleteSelected,
    copySelected,
    addWaveformChannel,
    removeWaveformChannel,
  } = useCircuit();

  const watchedIds = new Set(waveformChannels.map((ch) => ch.id));

  const toggleWatch = (compId: string, pin: string, label: string) => {
    const id = `${compId}:${pin}`;
    if (watchedIds.has(id)) {
      removeWaveformChannel(id);
    } else {
      addWaveformChannel({ id, compId, pin, label });
    }
  };

  if (!selected && (selectedCompIds.length > 0 || selectedWireIds.length > 0)) {
    return (
      <aside className="props">
        <h3>Đã chọn nhiều mục</h3>
        <p className="muted">
          {selectedCompIds.length} linh kiện · {selectedWireIds.length} dây nối
        </p>
        <div className="row">
          {selectedCompIds.length > 0 && (
            <>
              <button type="button" onClick={rotateSelected}>↻ Xoay tất cả</button>
              <button type="button" onClick={copySelected}>⧉ Sao chép</button>
            </>
          )}
          <button type="button" onClick={deleteSelected}>✕ Xoá tất cả</button>
        </div>
        <p className="muted" style={{ fontSize: 11, marginTop: 12 }}>
          Kéo một linh kiện đang chọn để di chuyển cả nhóm, hoặc dùng{' '}
          <kbd>Ctrl</kbd>+<kbd>C</kbd>/<kbd>V</kbd>.
        </p>
      </aside>
    );
  }

  if (!selected) {
    return (
      <aside className="props">
        <h3>Hướng dẫn nhanh</h3>
        <ul className="help">
          <li><b>Kéo</b> linh kiện từ bảng trái vào canvas</li>
          <li><b>Kéo từ chân này sang chân kia</b> để nối dây</li>
          <li><b>Kéo trên nền</b> để quét chọn nhiều · <kbd>Shift</kbd>+nhấp để chọn thêm</li>
          <li><b>Chuột giữa / phải</b> hoặc <kbd>Space</kbd>+kéo để di chuyển vùng nhìn</li>
          <li><b>Nhấp</b> công tắc để bật/tắt, <b>giữ</b> nút nhấn</li>
          <li><kbd>R</kbd> xoay · <kbd>Del</kbd> xoá · <kbd>F</kbd> căn vừa</li>
          <li><kbd>Ctrl</kbd>+<kbd>C</kbd>/<kbd>V</kbd> sao chép/dán · <kbd>Ctrl</kbd>+<kbd>Z</kbd>/<kbd>Y</kbd> hoàn tác</li>
          <li><kbd>Space</kbd> chạy/dừng · <kbd>.</kbd> bước · Lăn chuột để zoom</li>
        </ul>
        <h3>Màu tín hiệu</h3>
        <ul className="legend">
          <li><i style={{ background: 'var(--sig-1)' }} /> Mức 1 (có dòng chảy)</li>
          <li><i style={{ background: 'var(--sig-0)' }} /> Mức 0</li>
          <li><i style={{ background: 'var(--sig-x)' }} /> X – chưa xác định / thả nổi</li>
          <li><i style={{ background: 'var(--sig-err)' }} /> Xung đột (2 nguồn khác nhau)</li>
        </ul>
        <p className="muted">{circuit.components.length} linh kiện · {circuit.wires.length} dây</p>
        {sim.errors.length > 0 && (
          <div className="props-error">
            <b>Lỗi mô phỏng IC:</b>
            <ul>
              {sim.errors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          </div>
        )}
      </aside>
    );
  }

  if (selected.kind === 'wire') {
    const w = circuit.wires.find((x) => x.id === selected.id);
    const srcComp = w ? circuit.components.find((c) => c.id === w.a.comp) : undefined;
    const srcDef = srcComp ? resolveCompDef(srcComp, circuit.subcircuits) : undefined;
    const srcPinDef = srcDef ? [...srcDef.outputs, ...srcDef.inputs].find((p) => p.name === w?.a.pin) : undefined;
    const wireChannelId = w ? `${w.a.comp}:${w.a.pin}` : '';
    const isWatched = w ? watchedIds.has(wireChannelId) : false;
    const wireLabel = w && srcComp
      ? `${getCompLabel(srcComp, circuit.subcircuits)} · ${srcPinDef?.label ?? w.a.pin}`
      : 'Dây nối';
    const val = w ? sim.getPin(w.a.comp, w.a.pin) : 'X';
    const conflict = w ? sim.isPinConflict(w.a.comp, w.a.pin) : false;

    return (
      <aside className="props">
        <h3>Dây nối</h3>
        {w && (
          <>
            <p>
              Giá trị:{' '}
              <b className={`mono ${conflict ? 'v-conflict' : `v-${fmt(val)}`}`}>
                {fmt(val)}{conflict ? ' (xung đột)' : ''}
              </b>
            </p>
            <p className="muted" style={{ fontSize: 12 }}>
              Nguồn: {wireLabel}
            </p>
          </>
        )}
        <div className="row">
          {w && (
            <button
              type="button"
              className={isWatched ? 'watch-btn active' : 'watch-btn'}
              onClick={() => toggleWatch(w.a.comp, w.a.pin, wireLabel)}
              title="Thêm hoặc bỏ dây nối này khỏi Bộ phân tích sóng"
            >
              {isWatched ? '✓ Đang theo dõi' : '〰 Theo dõi'}
            </button>
          )}
          <button type="button" onClick={deleteSelected}>✕ Xoá dây</button>
        </div>
      </aside>
    );
  }

  const inst = circuit.components.find((c) => c.id === selected.id);
  if (!inst) return <aside className="props" />;
  const def = resolveCompDef(inst, circuit.subcircuits);
  const compName = getCompLabel(inst, circuit.subcircuits);
  const half = inst.props?.half ?? DEFAULT_CLOCK_HALF;
  const subId = inst.props?.subcircuitId;
  const subDef = inst.type === 'SUBCIRCUIT' && subId ? circuit.subcircuits?.[subId] : undefined;
  const missingSub = inst.type === 'SUBCIRCUIT' && !subDef;

  return (
    <aside className="props">
      <h3>{def.name}</h3>
      <p className="muted">{def.description}</p>
      {missingSub && (
        <div className="props-error">
          Không tìm thấy định nghĩa IC ({subId ?? 'không rõ'}) trong mạch hiện tại.
        </div>
      )}
      {subDef && (
        <p className="muted" style={{ fontSize: 11 }}>
          IC tuỳ chỉnh · {subDef.inputs.length} vào · {subDef.outputs.length} ra
        </p>
      )}
      {inst.type === 'NOTE' && (() => {
        const noteFontSize = clampNoteFontSize(inst.props?.fontSize);
        return (
          <>
            <label className="field">
              Nội dung ghi chú
              <textarea
                className="note-editor-textarea"
                rows={4}
                value={inst.props?.text ?? DEFAULT_NOTE_TEXT}
                placeholder="Nhập nội dung ghi chú…"
                onChange={(e) => updateProps(inst.id, { text: e.target.value })}
              />
            </label>
            <label className="field">
              Cỡ chữ: <b className="mono">{noteFontSize}px</b>
              <input
                type="range"
                min={MIN_NOTE_FONT_SIZE}
                max={MAX_NOTE_FONT_SIZE}
                step={1}
                value={noteFontSize}
                onChange={(e) => updateProps(inst.id, { fontSize: +e.target.value })}
              />
            </label>
          </>
        );
      })()}
      {inst.type !== 'NOTE' && (
        <label className="field">
          Nhãn
          <input
            value={inst.props?.label ?? ''}
            placeholder="(không có)"
            onChange={(e) => updateProps(inst.id, { label: e.target.value })}
          />
        </label>
      )}
      {isMultiInputGate(inst.type) && (() => {
        const inputCount = clampGateInputs(inst.props?.inputs);
        return (
          <div className="field">
            <span>
              Số đầu vào: <b className="mono">{inputCount}</b>
            </span>
            <div className="row" style={{ marginTop: 4, alignItems: 'center' }}>
              <button
                type="button"
                disabled={inputCount <= MIN_GATE_INPUTS}
                onClick={() => updateProps(inst.id, { inputs: inputCount - 1 })}
                title="Giảm số đầu vào"
              >
                −
              </button>
              <input
                type="range"
                min={MIN_GATE_INPUTS}
                max={MAX_GATE_INPUTS}
                step={1}
                value={inputCount}
                style={{ flex: 1 }}
                onChange={(e) => updateProps(inst.id, { inputs: +e.target.value })}
                aria-label="Số đầu vào của cổng logic"
              />
              <button
                type="button"
                disabled={inputCount >= MAX_GATE_INPUTS}
                onClick={() => updateProps(inst.id, { inputs: inputCount + 1 })}
                title="Tăng số đầu vào"
              >
                +
              </button>
            </div>
            <span className="muted" style={{ fontSize: 11 }}>
              Tối thiểu {MIN_GATE_INPUTS}, tối đa {MAX_GATE_INPUTS} (mặc định {DEFAULT_GATE_INPUTS})
            </span>
          </div>
        );
      })()}
      {inst.type === 'CLOCK' && (
        <label className="field">
          Nửa chu kỳ: <b className="mono">{half} tick</b>
          <input type="range" min={1} max={100} value={half}
            onChange={(e) => updateProps(inst.id, { half: +e.target.value })} />
          <span className="muted">≈ {(tps / (2 * half)).toFixed(2)} Hz ở tốc độ hiện tại</span>
        </label>
      )}
      {(def.inputs.length > 0 || def.outputs.length > 0) && (
        <table className="pins">
          <thead>
            <tr>
              <th>Chân</th>
              <th>Giá trị</th>
              <th>Sóng</th>
            </tr>
          </thead>
          <tbody>
            {[...def.inputs.map((p) => ['vào', p] as const), ...def.outputs.map((p) => ['ra', p] as const)].map(([dir, p]) => {
              const v = sim.getPin(inst.id, p.name);
              const conflict = sim.isPinConflict(inst.id, p.name);
              const chId = `${inst.id}:${p.name}`;
              const isWatched = watchedIds.has(chId);
              const pinLabel = p.label ?? p.name;
              return (
                <tr key={p.name}>
                  <td>{pinLabel} <span className="muted">({dir})</span></td>
                  <td className={`mono ${conflict ? 'v-conflict' : `v-${fmt(v)}`}`} title={conflict ? 'Xung đột tín hiệu' : undefined}>
                    {fmt(v)}{conflict ? '!' : ''}
                  </td>
                  <td>
                    <button
                      type="button"
                      className={isWatched ? 'watch-btn compact active' : 'watch-btn compact'}
                      onClick={() => toggleWatch(inst.id, p.name, `${compName} · ${pinLabel}`)}
                      title={isWatched ? 'Bỏ theo dõi chân này' : 'Theo dõi chân này trên đồ thị sóng'}
                    >
                      {isWatched ? '✓' : '〰 Theo dõi'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {inst.type === 'HEX' && (
        <p>Giá trị: <b className="mono">{sim.getHexValue(inst.id)?.toString(16).toUpperCase() ?? '—'}</b></p>
      )}
      <div className="row">
        <button type="button" onClick={rotateSelected}>↻ Xoay</button>
        <button type="button" onClick={deleteSelected}>✕ Xoá</button>
      </div>
    </aside>
  );
}
