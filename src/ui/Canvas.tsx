import { useCallback, useEffect, useRef, useState } from 'react';
import { COMPONENTS } from '../engine/components';
import type { Simulator } from '../engine/simulator';
import type { CompInstance, CompType, PinRef } from '../engine/types';
import { useCircuit } from '../store/circuitStore';
import { ComponentView } from './ComponentView';
import { findPinDef, nearestPin, pinWorld, signalColor, snap, wirePath } from './geometry';

type Drag =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { kind: 'move'; id: string; type: CompType; ox: number; oy: number; sx: number; sy: number; moved: boolean }
  | { kind: 'wire'; from: PinRef };

export interface View {
  x: number;
  y: number;
  k: number;
}

export const PALETTE_MIME = 'application/x-logiclab-comp';
export const SUBCIRCUIT_MIME = 'application/x-logiclab-subcircuit';

export function Canvas({ sim, frame, view, setView }: {
  sim: Simulator;
  frame: number;
  view: View;
  setView: React.Dispatch<React.SetStateAction<View>>;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const [temp, setTemp] = useState<{ from: PinRef; x: number; y: number } | null>(null);
  const circuit = useCircuit((s) => s.circuit);
  const selected = useCircuit((s) => s.selected);
  const { select, snapshot, moveComponent, addWire, addComponent, addSubcircuitInstance } = useCircuit.getState();

  const viewRef = useRef(view);
  viewRef.current = view;

  const toWorld = useCallback((cx: number, cy: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (cx - r.left - v.x) / v.k, y: (cy - r.top - v.y) / v.k };
  }, []);

  // Zoom bằng lăn chuột (cần listener không passive để chặn cuộn trang).
  useEffect(() => {
    const svg = svgRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = svg.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      setView((v) => {
        const k = Math.min(3, Math.max(0.3, v.k * Math.exp(-e.deltaY * 0.0015)));
        return { k, x: mx - ((mx - v.x) * k) / v.k, y: my - ((my - v.y) * k) / v.k };
      });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [setView]);

  const capture = (e: React.PointerEvent) => svgRef.current?.setPointerCapture(e.pointerId);

  const onBackgroundDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    select(null);
    capture(e);
    drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
  };

  const onBodyDown = useCallback((e: React.PointerEvent, inst: CompInstance) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    capture(e);
    select({ kind: 'comp', id: inst.id });
    if (inst.type === 'BUTTON') sim.setButton(inst.id, true);
    const w = toWorld(e.clientX, e.clientY);
    drag.current = {
      kind: 'move', id: inst.id, type: inst.type,
      ox: inst.x - w.x, oy: inst.y - w.y, sx: e.clientX, sy: e.clientY, moved: false,
    };
  }, [sim, select, toWorld]);

  const onPinDown = useCallback((e: React.PointerEvent, inst: CompInstance, pin: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    capture(e);
    const w = toWorld(e.clientX, e.clientY);
    drag.current = { kind: 'wire', from: { comp: inst.id, pin } };
    setTemp({ from: { comp: inst.id, pin }, x: w.x, y: w.y });
  }, [toWorld]);

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'pan') {
      setView((v) => ({ ...v, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy }));
    } else if (d.kind === 'move') {
      if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
      if (!d.moved) {
        d.moved = true;
        snapshot();
      }
      const w = toWorld(e.clientX, e.clientY);
      moveComponent(d.id, snap(w.x + d.ox), snap(w.y + d.oy));
    } else if (d.kind === 'wire') {
      const w = toWorld(e.clientX, e.clientY);
      setTemp((t) => (t ? { ...t, x: w.x, y: w.y } : t));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'move') {
      if (d.type === 'BUTTON') sim.setButton(d.id, false);
      else if (d.type === 'SWITCH' && !d.moved) sim.toggleSwitch(d.id);
    } else if (d.kind === 'wire') {
      const w = toWorld(e.clientX, e.clientY);
      const target = nearestPin(circuit.components, w.x, w.y, 14 / view.k + 4, circuit.subcircuits);
      if (target && !(target.comp === d.from.comp && target.pin === d.from.pin)) addWire(d.from, target);
      setTemp(null);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    const type = e.dataTransfer.getData(PALETTE_MIME) as CompType;
    if (!type) return;
    if (type === 'SUBCIRCUIT') {
      const subId = e.dataTransfer.getData(SUBCIRCUIT_MIME);
      if (!subId) return;
      e.preventDefault();
      const w = toWorld(e.clientX, e.clientY);
      addSubcircuitInstance(subId, snap(w.x), snap(w.y));
      return;
    }
    if (!COMPONENTS[type]) return;
    e.preventDefault();
    const w = toWorld(e.clientX, e.clientY);
    addComponent(type, snap(w.x), snap(w.y));
  };

  const byId = new Map(circuit.components.map((c) => [c.id, c]));
  const pinPos = (ref: PinRef) => {
    const inst = byId.get(ref.comp);
    if (!inst) return null;
    const def = findPinDef(inst, ref.pin, circuit.subcircuits);
    return def ? pinWorld(inst, def, circuit.subcircuits) : null;
  };

  return (
    <svg
      ref={svgRef}
      className="canvas"
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
      onDrop={onDrop}
    >
      <defs>
        <pattern id="grid" width={20 * view.k} height={20 * view.k} x={view.x} y={view.y} patternUnits="userSpaceOnUse">
          <circle cx={1} cy={1} r={1} fill="var(--grid)" />
        </pattern>
        <filter id="glow" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
        {/* userSpaceOnUse: đường thẳng ngang/dọc có bbox bằng 0 nên không dùng được toạ độ objectBoundingBox */}
        <filter id="glow-soft" filterUnits="userSpaceOnUse" x={-60} y={-60} width={120} height={120}>
          <feGaussianBlur stdDeviation="1.5" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
      <rect width="100%" height="100%" fill="url(#grid)" onPointerDown={onBackgroundDown} />
      <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
        {circuit.wires.map((w) => {
          const a = pinPos(w.a);
          const b = pinPos(w.b);
          if (!a || !b) return null;
          const v = sim.getPin(w.a.comp, w.a.pin);
          const conflict = sim.isPinConflict(w.a.comp, w.a.pin);
          const d = wirePath(a, b);
          const isSel = selected?.kind === 'wire' && selected.id === w.id;
          return (
            <g key={w.id} className="wire"
              onPointerDown={(e) => { e.stopPropagation(); select({ kind: 'wire', id: w.id }); }}>
              <path d={d} className="wire-hit" />
              {isSel && <path d={d} className="wire-sel" />}
              <path d={d} fill="none" stroke={signalColor(v, conflict)} strokeWidth={v === 1 ? 3.5 : 2.5} strokeLinecap="round" />
              {v === 1 && !conflict && <path d={d} className="wire-flow" />}
            </g>
          );
        })}
        {circuit.components.map((inst) => (
          <ComponentView
            key={inst.id}
            inst={inst}
            sim={sim}
            frame={frame}
            selected={selected?.kind === 'comp' && selected.id === inst.id}
            onBodyDown={onBodyDown}
            onPinDown={onPinDown}
            subcircuits={circuit.subcircuits}
          />
        ))}
        {temp && (() => {
          const a = pinPos(temp.from);
          if (!a) return null;
          const b = { x: temp.x, y: temp.y, dx: -a.dx, dy: -a.dy };
          return <path d={wirePath(a, b)} className="wire-temp" />;
        })()}
      </g>
      {circuit.components.length === 0 && (
        <text x="50%" y="50%" textAnchor="middle" className="empty-hint">
          Kéo linh kiện từ bảng bên trái vào đây, hoặc mở một mạch mẫu ở thanh công cụ
        </text>
      )}
    </svg>
  );
}
