import { useEffect, useMemo, useState } from 'react';
import { subcircuitPinY } from '../engine/components';
import type { CompInstance, SubcircuitDef, SubcircuitPin } from '../engine/types';
import { useCircuit } from '../store/circuitStore';
import { snap } from './geometry';

export interface SubcircuitDialogProps {
  open?: boolean;
  onClose: () => void;
  onCreated?: (sub: SubcircuitDef, placedId?: string) => void;
}

interface PinDraft {
  compId: string;
  compType: 'SWITCH' | 'BUTTON' | 'LED';
  label: string;
  enabled: boolean;
}

function sortByPosition(comps: CompInstance[]): CompInstance[] {
  return [...comps].sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
}

function buildPinDrafts(comps: CompInstance[]) {
  const ins = sortByPosition(
    comps.filter((c) => c.type === 'SWITCH' || c.type === 'BUTTON'),
  ).map((c, idx): PinDraft => ({
    compId: c.id,
    compType: c.type as 'SWITCH' | 'BUTTON',
    label: c.props?.label?.trim() || `IN${idx + 1}`,
    enabled: true,
  }));

  const outs = sortByPosition(comps.filter((c) => c.type === 'LED')).map(
    (c, idx): PinDraft => ({
      compId: c.id,
      compType: 'LED',
      label: c.props?.label?.trim() || `OUT${idx + 1}`,
      enabled: true,
    }),
  );

  return { ins, outs };
}

function truncateText(text: string, maxLen: number): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

export function SubcircuitDialog({ open = true, onClose, onCreated }: SubcircuitDialogProps) {
  const circuit = useCircuit((s) => s.circuit);
  const createSubcircuit = useCircuit((s) => s.createSubcircuit);
  const addSubcircuitInstance = useCircuit((s) => s.addSubcircuitInstance);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [inPins, setInPins] = useState<PinDraft[]>([]);
  const [outPins, setOutPins] = useState<PinDraft[]>([]);
  const [placeOnCanvas, setPlaceOnCanvas] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const { ins, outs } = buildPinDrafts(circuit.components);
    setName('');
    setDescription('');
    setInPins(ins);
    setOutPins(outs);
    setPlaceOnCanvas(false);
    setError(null);
  }, [open, circuit.components]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const activeInputs = useMemo(() => inPins.filter((p) => p.enabled), [inPins]);
  const activeOutputs = useMemo(() => outPins.filter((p) => p.enabled), [outPins]);

  if (!open) return null;

  const hasAnyEligible = inPins.length > 0 || outPins.length > 0;
  const previewName = name.trim() || 'IC mới';
  const previewH = Math.max(60, Math.max(activeInputs.length, activeOutputs.length, 1) * 20 + 20);
  const svgH = Math.max(110, previewH + 30);

  const moveItem = (
    setter: React.Dispatch<React.SetStateAction<PinDraft[]>>,
    index: number,
    dir: -1 | 1,
  ) => {
    setter((prev) => {
      const target = index + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Tên IC không được để trống');
      return;
    }

    const inputs: SubcircuitPin[] = activeInputs.map((p, idx) => ({
      name: `in${idx}`,
      label: p.label.trim() || `IN${idx + 1}`,
      targetCompId: p.compId,
      targetPin: 'out0',
    }));

    const outputs: SubcircuitPin[] = activeOutputs.map((p, idx) => ({
      name: `out${idx}`,
      label: p.label.trim() || `OUT${idx + 1}`,
      targetCompId: p.compId,
      targetPin: 'in0',
    }));

    if (inputs.length + outputs.length === 0) {
      setError('Vui lòng chọn ít nhất 1 chân đầu vào hoặc đầu ra cho IC.');
      return;
    }

    const sub = createSubcircuit({
      name: trimmedName,
      description: description.trim() || undefined,
      inputs,
      outputs,
    });

    let placedId: string | undefined;
    if (placeOnCanvas) {
      const maxY = circuit.components.reduce((m, c) => Math.max(m, c.y), 120);
      const avgX = circuit.components.length
        ? circuit.components.reduce((s, c) => s + c.x, 0) / circuit.components.length
        : 240;
      placedId = addSubcircuitInstance(sub.id, snap(avgX), snap(maxY + 100));
    }

    onCreated?.(sub, placedId);
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ic-dialog-title"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0, 0, 0, 0.65)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: 16,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal ic-dialog"
        style={{
          background: 'var(--panel)',
          border: '1px solid var(--border)',
          borderRadius: 10,
          width: 'min(680px, 100%)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 16px 40px rgba(0, 0, 0, 0.55)',
          overflow: 'hidden',
        }}
      >
        <div
          className="modal-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <h2 id="ic-dialog-title" style={{ margin: 0, fontSize: 15 }}>
            Đóng gói mạch thành IC tuỳ chỉnh
          </h2>
          <button type="button" className="modal-close" onClick={onClose} title="Đóng">
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
          <div className="modal-body" style={{ padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
            {!hasAnyEligible && (
              <div
                className="notice-warn"
                style={{
                  background: 'rgba(255, 176, 32, 0.14)',
                  border: '1px solid var(--accent)',
                  color: 'var(--text)',
                  borderRadius: 6,
                  padding: '8px 12px',
                  fontSize: 12,
                }}
              >
                Mạch hiện tại chưa có Công tắc, Nút nhấn (đầu vào) hoặc Đèn LED (đầu ra) để đóng gói thành IC.
              </div>
            )}

            <div className="ic-dialog-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 190px', gap: 14, alignItems: 'start' }}>
              <div className="ic-form" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <label className="field" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span>Tên IC <span style={{ color: 'var(--sig-err)' }}>*</span></span>
                  <input
                    type="text"
                    value={name}
                    placeholder="Ví dụ: Cộng bán phần"
                    autoFocus
                    onChange={(e) => {
                      setName(e.target.value);
                      if (error) setError(null);
                    }}
                    style={{
                      background: '#151821',
                      border: '1px solid var(--border)',
                      borderRadius: 6,
                      padding: '6px 9px',
                    }}
                  />
                </label>

                <label className="field" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span>Mô tả (tuỳ chọn)</span>
                  <input
                    type="text"
                    value={description}
                    placeholder="Ví dụ: Mạch cộng 1-bit không nhớ"
                    onChange={(e) => setDescription(e.target.value)}
                    style={{
                      background: '#151821',
                      border: '1px solid var(--border)',
                      borderRadius: 6,
                      padding: '6px 9px',
                    }}
                  />
                </label>

                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12 }}>
                  <input
                    type="checkbox"
                    checked={placeOnCanvas}
                    onChange={(e) => setPlaceOnCanvas(e.target.checked)}
                  />
                  <span>Đặt ngay một bản sao lên mạch hiện tại sau khi lưu</span>
                </label>
              </div>

              <div
                className="ic-preview"
                style={{
                  background: 'var(--bg)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: 8,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <span className="muted" style={{ fontSize: 11 }}>Xem trước vỏ IC</span>
                <svg width={170} height={svgH} viewBox={`-85 ${-svgH / 2} 170 ${svgH}`}>
                  <rect
                    x={-50}
                    y={-previewH / 2}
                    width={100}
                    height={previewH}
                    rx={5}
                    fill="var(--body)"
                    stroke="var(--stroke)"
                    strokeWidth={2}
                  />
                  <path
                    d={`M -7 ${-previewH / 2} A 7 7 0 0 0 7 ${-previewH / 2}`}
                    fill="var(--bg)"
                    stroke="var(--stroke)"
                    strokeWidth={1.5}
                  />
                  <circle cx={-42} cy={-previewH / 2 + 8} r={2} fill="var(--stroke)" opacity={0.75} />
                  <text y={4} className="comp-title" textAnchor="middle">
                    {truncateText(previewName, 10)}
                  </text>
                  {activeInputs.map((p, i) => {
                    const y = subcircuitPinY(i, activeInputs.length);
                    return (
                      <g key={p.compId}>
                        <line x1={-60} y1={y} x2={-50} y2={y} stroke="var(--sig-x)" strokeWidth={2.5} />
                        <circle cx={-60} cy={y} r={4} fill="var(--sig-x)" stroke="var(--bg)" strokeWidth={1.5} />
                        <text x={-44} y={y + 3.5} className="pin-text small" textAnchor="start">
                          {truncateText(p.label.trim() || `IN${i + 1}`, 5)}
                        </text>
                      </g>
                    );
                  })}
                  {activeOutputs.map((p, i) => {
                    const y = subcircuitPinY(i, activeOutputs.length);
                    return (
                      <g key={p.compId}>
                        <line x1={50} y1={y} x2={60} y2={y} stroke="var(--sig-x)" strokeWidth={2.5} />
                        <circle cx={60} cy={y} r={4} fill="var(--sig-x)" stroke="var(--bg)" strokeWidth={1.5} />
                        <text x={44} y={y + 3.5} className="pin-text small" textAnchor="end">
                          {truncateText(p.label.trim() || `OUT${i + 1}`, 5)}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="pin-config-group">
                <h4 style={{ margin: '0 0 6px', fontSize: 12, color: 'var(--muted)' }}>
                  Chân đầu vào ({activeInputs.length}/{inPins.length})
                </h4>
                {inPins.length === 0 ? (
                  <p className="muted" style={{ fontSize: 12, margin: 0 }}>
                    Không có Công tắc / Nút nhấn nào trong mạch.
                  </p>
                ) : (
                  <div className="pin-config-list" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {inPins.map((p, i) => (
                      <div
                        key={p.compId}
                        className="pin-config-row"
                        style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                      >
                        <input
                          type="checkbox"
                          checked={p.enabled}
                          title="Bao gồm chân này trên vỏ IC"
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setInPins((prev) =>
                              prev.map((item, idx) => (idx === i ? { ...item, enabled: checked } : item)),
                            );
                            if (error) setError(null);
                          }}
                        />
                        <input
                          type="text"
                          value={p.label}
                          disabled={!p.enabled}
                          placeholder={`IN${i + 1}`}
                          onChange={(e) => {
                            const val = e.target.value;
                            setInPins((prev) =>
                              prev.map((item, idx) => (idx === i ? { ...item, label: val } : item)),
                            );
                          }}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            background: '#151821',
                            border: '1px solid var(--border)',
                            borderRadius: 5,
                            padding: '4px 6px',
                          }}
                        />
                        <span className="muted" style={{ fontSize: 10 }}>
                          {p.compType === 'SWITCH' ? 'CT' : 'NN'}
                        </span>
                        <div className="pin-order-btns" style={{ display: 'flex', gap: 2 }}>
                          <button
                            type="button"
                            disabled={i === 0}
                            title="Đưa lên"
                            style={{ padding: '2px 5px', fontSize: 11 }}
                            onClick={() => moveItem(setInPins, i, -1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            disabled={i === inPins.length - 1}
                            title="Đưa xuống"
                            style={{ padding: '2px 5px', fontSize: 11 }}
                            onClick={() => moveItem(setInPins, i, 1)}
                          >
                            ↓
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pin-config-group">
                <h4 style={{ margin: '0 0 6px', fontSize: 12, color: 'var(--muted)' }}>
                  Chân đầu ra ({activeOutputs.length}/{outPins.length})
                </h4>
                {outPins.length === 0 ? (
                  <p className="muted" style={{ fontSize: 12, margin: 0 }}>
                    Không có Đèn LED nào trong mạch.
                  </p>
                ) : (
                  <div className="pin-config-list" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {outPins.map((p, i) => (
                      <div
                        key={p.compId}
                        className="pin-config-row"
                        style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                      >
                        <input
                          type="checkbox"
                          checked={p.enabled}
                          title="Bao gồm chân này trên vỏ IC"
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setOutPins((prev) =>
                              prev.map((item, idx) => (idx === i ? { ...item, enabled: checked } : item)),
                            );
                            if (error) setError(null);
                          }}
                        />
                        <input
                          type="text"
                          value={p.label}
                          disabled={!p.enabled}
                          placeholder={`OUT${i + 1}`}
                          onChange={(e) => {
                            const val = e.target.value;
                            setOutPins((prev) =>
                              prev.map((item, idx) => (idx === i ? { ...item, label: val } : item)),
                            );
                          }}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            background: '#151821',
                            border: '1px solid var(--border)',
                            borderRadius: 5,
                            padding: '4px 6px',
                          }}
                        />
                        <span className="muted" style={{ fontSize: 10 }}>LED</span>
                        <div className="pin-order-btns" style={{ display: 'flex', gap: 2 }}>
                          <button
                            type="button"
                            disabled={i === 0}
                            title="Đưa lên"
                            style={{ padding: '2px 5px', fontSize: 11 }}
                            onClick={() => moveItem(setOutPins, i, -1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            disabled={i === outPins.length - 1}
                            title="Đưa xuống"
                            style={{ padding: '2px 5px', fontSize: 11 }}
                            onClick={() => moveItem(setOutPins, i, 1)}
                          >
                            ↓
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {error && (
              <div className="form-error" style={{ color: 'var(--sig-err)', fontSize: 12, fontWeight: 600 }}>
                {error}
              </div>
            )}
          </div>

          <div
            className="modal-footer"
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 8,
              padding: '10px 16px',
              borderTop: '1px solid var(--border)',
            }}
          >
            <button type="button" onClick={onClose}>Huỷ</button>
            <button type="submit" className="primary">Lưu IC</button>
          </div>
        </form>
      </div>
    </div>
  );
}
