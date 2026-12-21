import { useEffect, useMemo, useRef, useState } from 'react';
import { resolveCompDef } from '../engine/components';
import type { Simulator } from '../engine/simulator';
import type { CompInstance, Signal } from '../engine/types';
import type { WaveformRecorder } from '../engine/waveform';
import { useCircuit } from '../store/circuitStore';

const CHANNEL_COLORS = [
  '#3ddc84',
  '#ffb020',
  '#7ec8ff',
  '#c792ea',
  '#ff7b72',
  '#56d4dd',
  '#ffd166',
  '#a5d6ff',
];

const ZOOM_LEVELS = [4, 6, 10, 14, 20, 28, 40];
const ROW_HEIGHT = 38;
const AXIS_HEIGHT = 22;

interface PinOption {
  id: string;
  compId: string;
  pin: string;
  label: string;
  groupLabel: string;
}

function getCompDisplayName(inst: CompInstance, subcircuits: ReturnType<typeof useCircuit.getState>['circuit']['subcircuits']): string {
  const lbl = inst.props?.label?.trim();
  if (lbl) return lbl;
  const def = resolveCompDef(inst, subcircuits);
  return `${def.name} (${inst.id.slice(0, 6)})`;
}

function formatSig(v: Signal): string {
  return v === 'X' ? 'X' : String(v);
}

interface WaveformPanelProps {
  recorder: WaveformRecorder;
  sim: Simulator;
  frame: number;
  onClear: () => void;
  onRefresh: () => void;
}

export function WaveformPanel({ recorder, sim, frame, onClear, onRefresh }: WaveformPanelProps) {
  const circuit = useCircuit((s) => s.circuit);
  const waveformChannels = useCircuit((s) => s.waveformChannels);
  const addWaveformChannel = useCircuit((s) => s.addWaveformChannel);
  const removeWaveformChannel = useCircuit((s) => s.removeWaveformChannel);

  const [recording, setRecording] = useState(() => recorder.isRecording());
  const [zoomIdx, setZoomIdx] = useState(3); // 14px/tick mặc định
  const [autoScroll, setAutoScroll] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Đồng bộ trạng thái ghi nếu recorder thay đổi từ bên ngoài
  useEffect(() => {
    setRecording(recorder.isRecording());
  }, [recorder, frame]);

  const pxPerTick = ZOOM_LEVELS[zoomIdx];
  const ticks = recorder.getTicks();
  const sampleCount = ticks.length;

  const pinOptions = useMemo<PinOption[]>(() => {
    const opts: PinOption[] = [];
    for (const inst of circuit.components) {
      const def = resolveCompDef(inst, circuit.subcircuits);
      const compName = getCompDisplayName(inst, circuit.subcircuits);
      for (const p of def.outputs) {
        const pinLabel = p.label ?? p.name;
        opts.push({
          id: `${inst.id}:${p.name}`,
          compId: inst.id,
          pin: p.name,
          label: `${compName} · ${pinLabel}`,
          groupLabel: `${compName} — ${pinLabel} (ra)`,
        });
      }
      for (const p of def.inputs) {
        const pinLabel = p.label ?? p.name;
        opts.push({
          id: `${inst.id}:${p.name}`,
          compId: inst.id,
          pin: p.name,
          label: `${compName} · ${pinLabel}`,
          groupLabel: `${compName} — ${pinLabel} (vào)`,
        });
      }
    }
    return opts;
  }, [circuit.components, circuit.subcircuits]);

  const activeIds = useMemo(() => new Set(waveformChannels.map((c) => c.id)), [waveformChannels]);

  // Tự cuộn sang phải khi có mẫu mới và đang bật theo dõi cuối sóng
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !autoScroll) return;
    el.scrollLeft = el.scrollWidth;
  }, [sampleCount, pxPerTick, autoScroll]);

  const handleToggleRecording = () => {
    const next = !recording;
    recorder.setRecording(next);
    setRecording(next);
    if (next) {
      recorder.record(sim);
    }
    onRefresh();
  };

  const handleAddOption = (id: string) => {
    const opt = pinOptions.find((o) => o.id === id);
    if (!opt) return;
    const color = CHANNEL_COLORS[waveformChannels.length % CHANNEL_COLORS.length];
    addWaveformChannel({
      id: opt.id,
      compId: opt.compId,
      pin: opt.pin,
      label: opt.label,
      color,
    });
  };

  const handleQuickAddClockAndOutputs = () => {
    let colorIdx = waveformChannels.length;
    const pushIfNew = (compId: string, pin: string, label: string) => {
      const id = `${compId}:${pin}`;
      if (activeIds.has(id)) return;
      activeIds.add(id);
      addWaveformChannel({
        id,
        compId,
        pin,
        label,
        color: CHANNEL_COLORS[colorIdx++ % CHANNEL_COLORS.length],
      });
    };

    const clocks = circuit.components.filter((c) => c.type === 'CLOCK');
    const leds = circuit.components.filter((c) => c.type === 'LED');
    const subcircuits = circuit.components.filter((c) => c.type === 'SUBCIRCUIT');
    const dffs = circuit.components.filter((c) => c.type === 'DFF');
    const hexes = circuit.components.filter((c) => c.type === 'HEX');

    for (const c of clocks) {
      pushIfNew(c.id, 'out0', getCompDisplayName(c, circuit.subcircuits));
    }
    for (const c of leds) {
      pushIfNew(c.id, 'in0', getCompDisplayName(c, circuit.subcircuits));
    }
    for (const c of subcircuits) {
      const def = resolveCompDef(c, circuit.subcircuits);
      const cname = getCompDisplayName(c, circuit.subcircuits);
      for (const op of def.outputs) {
        pushIfNew(c.id, op.name, `${cname} · ${op.label ?? op.name}`);
      }
    }
    if (leds.length === 0 && subcircuits.length === 0) {
      for (const c of dffs) {
        pushIfNew(c.id, 'out0', `${getCompDisplayName(c, circuit.subcircuits)} · Q`);
      }
      if (dffs.length === 0) {
        for (const c of hexes) {
          const cname = getCompDisplayName(c, circuit.subcircuits);
          for (let i = 0; i < 4; i++) {
            pushIfNew(c.id, `in${i}`, `${cname} · Bit ${1 << i}`);
          }
        }
      }
    }
    // Nếu vẫn chưa có kênh nào (chỉ có công tắc/nút nhấn/cổng), thêm đầu ra các cổng/công tắc
    if (clocks.length === 0 && leds.length === 0 && subcircuits.length === 0 && dffs.length === 0 && hexes.length === 0) {
      for (const c of circuit.components) {
        const def = resolveCompDef(c, circuit.subcircuits);
        if (def.outputs.length > 0) {
          pushIfNew(c.id, def.outputs[0].name, getCompDisplayName(c, circuit.subcircuits));
        }
      }
    }
  };

  // Xác định kênh clock đầu tiên để vẽ vạch cạnh lên của xung Clock
  const clockEdges = useMemo(() => {
    const clockComps = new Set(circuit.components.filter((c) => c.type === 'CLOCK').map((c) => c.id));
    const clockChannel = waveformChannels.find((ch) => clockComps.has(ch.compId));
    if (!clockChannel) return [];
    const series = recorder.getSeries(clockChannel.id);
    const edges: number[] = [];
    for (let i = 1; i < series.length; i++) {
      if (series[i - 1] === 0 && series[i] === 1) {
        edges.push(i);
      }
    }
    return edges;
  }, [circuit.components, waveformChannels, recorder, sampleCount, frame]);

  const svgWidth = Math.max(360, sampleCount * pxPerTick + 24);
  const svgHeight = AXIS_HEIGHT + waveformChannels.length * ROW_HEIGHT;
  const gridStep = pxPerTick >= 20 ? 5 : pxPerTick >= 10 ? 10 : 20;

  return (
    <div className="waveform-panel">
      <div className="panel-toolbar">
        <div className="panel-toolbar-group">
          <button
            type="button"
            className={recording ? 'btn-rec active' : 'btn-rec'}
            onClick={handleToggleRecording}
            title={recording ? 'Tạm dừng ghi sóng tín hiệu' : 'Tiếp tục ghi sóng tín hiệu'}
          >
            {recording ? '❚❚ Tạm dừng' : '● Ghi'}
          </button>
          <button
            type="button"
            onClick={onClear}
            disabled={sampleCount === 0}
            title="Xoá toàn bộ dữ liệu sóng đã ghi"
          >
            Xoá sóng
          </button>
          <div className="zoom-controls" title="Thu phóng trục thời gian (tick)">
            <button
              type="button"
              onClick={() => setZoomIdx((z) => Math.max(0, z - 1))}
              disabled={zoomIdx === 0}
              aria-label="Thu nhỏ sóng"
            >
              −
            </button>
            <span className="mono muted">{pxPerTick}px</span>
            <button
              type="button"
              onClick={() => setZoomIdx((z) => Math.min(ZOOM_LEVELS.length - 1, z + 1))}
              disabled={zoomIdx === ZOOM_LEVELS.length - 1}
              aria-label="Phóng to sóng"
            >
              +
            </button>
          </div>
          <label className="auto-scroll-toggle" title="Tự cuộn theo mẫu mới nhất">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
            />
            <span>Theo dõi mới nhất</span>
          </label>
        </div>

        <div className="panel-toolbar-group">
          <select
            value=""
            onChange={(e) => {
              if (e.target.value) handleAddOption(e.target.value);
            }}
            title="Chọn chân linh kiện để thêm vào bộ phân tích sóng"
            disabled={pinOptions.length === 0}
          >
            <option value="">＋ Thêm tín hiệu…</option>
            {pinOptions.map((opt) => (
              <option key={opt.id} value={opt.id} disabled={activeIds.has(opt.id)}>
                {activeIds.has(opt.id) ? `✓ ${opt.groupLabel}` : opt.groupLabel}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleQuickAddClockAndOutputs}
            disabled={circuit.components.length === 0}
            title="Tự động thêm xung Clock và các đèn LED / đầu ra chính vào đồ thị sóng"
          >
            Thêm Clock &amp; Đầu ra
          </button>
          <span className="mono muted sample-badge">{sampleCount} mẫu</span>
        </div>
      </div>

      {waveformChannels.length === 0 ? (
        <div className="panel-empty">
          <p>
            Chưa có tín hiệu nào được theo dõi. Chọn chân từ mục <b>“＋ Thêm tín hiệu…”</b>, nhấn{' '}
            <b>“Thêm Clock &amp; Đầu ra”</b>, hoặc nhấn <b>“〰 Theo dõi”</b> trong bảng thuộc tính bên phải.
          </p>
        </div>
      ) : (
        <div className="waveform-body">
          <div className="waveform-labels">
            <div className="waveform-labels-header mono muted">Kênh tín hiệu</div>
            {waveformChannels.map((ch, idx) => {
              const live = sim.getPin(ch.compId, ch.pin);
              const conflict = sim.isPinConflict(ch.compId, ch.pin);
              const dotColor = ch.color ?? CHANNEL_COLORS[idx % CHANNEL_COLORS.length];
              return (
                <div key={ch.id} className="waveform-label-row" title={`${ch.label} (${ch.id})`}>
                  <span className="ch-dot" style={{ background: dotColor }} />
                  <span className="ch-name">{ch.label}</span>
                  <span
                    className={`ch-val mono ${conflict ? 'v-conflict' : `v-${formatSig(live)}`}`}
                    title={conflict ? 'Xung đột tín hiệu' : `Giá trị hiện tại: ${formatSig(live)}`}
                  >
                    {conflict ? '!' : formatSig(live)}
                  </span>
                  <button
                    type="button"
                    className="ch-remove"
                    onClick={() => removeWaveformChannel(ch.id)}
                    title="Bỏ theo dõi tín hiệu này"
                    aria-label={`Bỏ kênh ${ch.label}`}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>

          <div
            ref={scrollRef}
            className="waveform-scroll"
            onScroll={(e) => {
              const el = e.currentTarget;
              const atRight = el.scrollWidth - el.scrollLeft - el.clientWidth < 24;
              if (atRight !== autoScroll) setAutoScroll(atRight);
            }}
          >
            <svg width={svgWidth} height={svgHeight} className="waveform-svg">
              {/* Trục thời gian & vạch chia tick */}
              <rect x={0} y={0} width={svgWidth} height={AXIS_HEIGHT} fill="var(--panel-2)" />
              <line x1={0} y1={AXIS_HEIGHT} x2={svgWidth} y2={AXIS_HEIGHT} stroke="var(--border)" />

              {ticks.map((tickNum, i) => {
                const x = i * pxPerTick;
                const showMajor = i === 0 || i % gridStep === 0;
                if (!showMajor) return null;
                return (
                  <g key={`${i}-${tickNum}`}>
                    <line
                      x1={x}
                      y1={AXIS_HEIGHT - 5}
                      x2={x}
                      y2={svgHeight}
                      stroke="var(--border)"
                      strokeWidth={1}
                      strokeDasharray={i === 0 ? undefined : '2 3'}
                    />
                    <text x={x + 3} y={14} className="wf-axis-text mono">
                      #{tickNum}
                    </text>
                  </g>
                );
              })}

              {/* Vạch cạnh lên xung Clock */}
              {clockEdges.map((i) => {
                const x = i * pxPerTick;
                return (
                  <line
                    key={`clk-${i}`}
                    x1={x}
                    y1={AXIS_HEIGHT}
                    x2={x}
                    y2={svgHeight}
                    stroke="rgba(255, 176, 32, 0.35)"
                    strokeWidth={1.2}
                    strokeDasharray="3 3"
                  />
                );
              })}

              {/* Các hàng sóng cho từng kênh */}
              {waveformChannels.map((ch, rowIdx) => {
                const top = AXIS_HEIGHT + rowIdx * ROW_HEIGHT;
                const y1 = top + 8;
                const y0 = top + ROW_HEIGHT - 8;
                const yX = top + ROW_HEIGHT / 2;

                const series = recorder.getSeries(ch.id);
                const conflicts = recorder.getConflicts(ch.id);

                let d1 = '';
                let d0 = '';
                let dX = '';
                let dErr = '';
                let dEdge = '';
                const conflictRects: number[] = [];

                let prevY: number | null = null;
                for (let i = 0; i < series.length; i++) {
                  const v = series[i];
                  const isConf = !!conflicts[i];
                  const x0 = i * pxPerTick;
                  const x1 = x0 + pxPerTick;
                  const y = v === 1 ? y1 : v === 0 ? y0 : yX;

                  if (isConf) {
                    conflictRects.push(x0);
                    dErr += `M${x0} ${y}H${x1}`;
                  } else if (v === 1) {
                    d1 += `M${x0} ${y}H${x1}`;
                  } else if (v === 0) {
                    d0 += `M${x0} ${y}H${x1}`;
                  } else {
                    dX += `M${x0} ${y}H${x1}`;
                  }

                  if (prevY !== null && prevY !== y) {
                    dEdge += `M${x0} ${prevY}V${y}`;
                  }
                  prevY = y;
                }

                return (
                  <g key={ch.id}>
                    <line
                      x1={0}
                      y1={top + ROW_HEIGHT}
                      x2={svgWidth}
                      y2={top + ROW_HEIGHT}
                      stroke="var(--border)"
                      strokeOpacity={0.55}
                    />
                    {conflictRects.map((rx) => (
                      <rect
                        key={rx}
                        x={rx}
                        y={top + 2}
                        width={pxPerTick}
                        height={ROW_HEIGHT - 4}
                        fill="rgba(255, 83, 112, 0.16)"
                      />
                    ))}
                    {dEdge && (
                      <path d={dEdge} fill="none" stroke="var(--stroke)" strokeWidth={1.5} />
                    )}
                    {d0 && (
                      <path d={d0} fill="none" stroke="#8a94a8" strokeWidth={2} />
                    )}
                    {dX && (
                      <path d={dX} fill="none" stroke="var(--sig-x)" strokeWidth={2} strokeDasharray="3 2" />
                    )}
                    {d1 && (
                      <path d={d1} fill="none" stroke="var(--sig-1)" strokeWidth={2.2} />
                    )}
                    {dErr && (
                      <path d={dErr} fill="none" stroke="var(--sig-err)" strokeWidth={2.2} />
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}
    </div>
  );
}
