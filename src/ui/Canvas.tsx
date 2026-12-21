import { useCallback, useEffect, useRef, useState } from 'react';
import { COMPONENTS, formatBusHex } from '../engine/components';
import type { Simulator } from '../engine/simulator';
import type { CompInstance, CompType, PinRef } from '../engine/types';
import { useCircuit } from '../store/circuitStore';
import { ComponentView } from './ComponentView';
import {
  compBounds,
  findPinDef,
  nearestPin,
  pinWorld,
  rectsIntersect,
  signalColor,
  snap,
  wireMidpoint,
  wirePath,
} from './geometry';

type Drag =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number; fromSpace: boolean }
  | { kind: 'marquee'; sx: number; sy: number; wx: number; wy: number; shift: boolean }
  | {
      kind: 'move';
      leadId: string;
      leadType: CompType;
      ids: string[];
      initials: Map<string, { x: number; y: number }>;
      wx0: number;
      wy0: number;
      sx: number;
      sy: number;
      moved: boolean;
    }
  | { kind: 'wire'; from: PinRef };

export interface View {
  x: number;
  y: number;
  k: number;
}

export const PALETTE_MIME = 'application/x-logiclab-comp';
export const SUBCIRCUIT_MIME = 'application/x-logiclab-subcircuit';

export function Canvas({
  sim,
  frame,
  view,
  setView,
  spaceHeldRef: externalSpaceHeldRef,
  pannedDuringSpaceRef: externalPannedDuringSpaceRef,
  onNoteEdit,
}: {
  sim: Simulator;
  frame: number;
  view: View;
  setView: React.Dispatch<React.SetStateAction<View>>;
  spaceHeldRef?: React.MutableRefObject<boolean>;
  pannedDuringSpaceRef?: React.MutableRefObject<boolean>;
  onNoteEdit?: (inst: CompInstance) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const localSpaceHeldRef = useRef(false);
  const localPannedDuringSpaceRef = useRef(false);
  const spaceHeldRef = externalSpaceHeldRef ?? localSpaceHeldRef;
  const pannedDuringSpaceRef = externalPannedDuringSpaceRef ?? localPannedDuringSpaceRef;

  const [temp, setTemp] = useState<{ from: PinRef; x: number; y: number } | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const circuit = useCircuit((s) => s.circuit);
  const selectedCompIds = useCircuit((s) => s.selectedCompIds);
  const selectedWireIds = useCircuit((s) => s.selectedWireIds);
  const wireStyle = useCircuit((s) => s.wireStyle);
  const {
    select,
    selectMany,
    toggleSelectComp,
    toggleSelectWire,
    snapshot,
    moveComponents,
    updateProps,
    addWire,
    addComponent,
    addSubcircuitInstance,
  } = useCircuit.getState();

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

  const isPanTrigger = (e: React.PointerEvent) =>
    e.button === 1 || e.button === 2 || (e.button === 0 && spaceHeldRef.current);

  const startPan = (e: React.PointerEvent) => {
    const fromSpace = spaceHeldRef.current && e.button === 0;
    if (fromSpace) pannedDuringSpaceRef.current = true;
    capture(e);
    const v = viewRef.current;
    drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y, fromSpace };
  };

  const onSvgPointerDown = (e: React.PointerEvent) => {
    if (isPanTrigger(e)) {
      startPan(e);
    }
  };

  const onBackgroundDown = (e: React.PointerEvent) => {
    if (isPanTrigger(e)) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    if (!e.shiftKey) select(null);
    capture(e);
    const w = toWorld(e.clientX, e.clientY);
    drag.current = { kind: 'marquee', sx: e.clientX, sy: e.clientY, wx: w.x, wy: w.y, shift: e.shiftKey };
    setMarquee({ x: w.x, y: w.y, w: 0, h: 0 });
  };

  const onBodyDown = useCallback((e: React.PointerEvent, inst: CompInstance) => {
    if (e.button === 1 || e.button === 2 || spaceHeldRef.current) return;
    if (e.button !== 0) return;
    e.stopPropagation();

    if (e.shiftKey) {
      toggleSelectComp(inst.id);
      return;
    }

    const state = useCircuit.getState();
    const alreadySelected = state.selectedCompIds.includes(inst.id);
    if (!alreadySelected) {
      select({ kind: 'comp', id: inst.id });
    }

    const activeIds = alreadySelected ? state.selectedCompIds : [inst.id];
    const compMap = new Map(state.circuit.components.map((c) => [c.id, c]));
    const initials = new Map<string, { x: number; y: number }>();
    for (const cid of activeIds) {
      const comp = compMap.get(cid);
      if (comp) initials.set(cid, { x: comp.x, y: comp.y });
    }

    if (inst.type === 'BUTTON' && activeIds.length === 1) {
      sim.setButton(inst.id, true);
    }

    capture(e);
    const w = toWorld(e.clientX, e.clientY);
    drag.current = {
      kind: 'move',
      leadId: inst.id,
      leadType: inst.type,
      ids: activeIds,
      initials,
      wx0: w.x,
      wy0: w.y,
      sx: e.clientX,
      sy: e.clientY,
      moved: false,
    };
  }, [sim, select, toggleSelectComp, toWorld, spaceHeldRef]);

  const onPinDown = useCallback((e: React.PointerEvent, inst: CompInstance, pin: string) => {
    if (e.button === 1 || e.button === 2 || spaceHeldRef.current) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    capture(e);
    const w = toWorld(e.clientX, e.clientY);
    drag.current = { kind: 'wire', from: { comp: inst.id, pin } };
    setTemp({ from: { comp: inst.id, pin }, x: w.x, y: w.y });
  }, [toWorld, spaceHeldRef]);

  const onNoteDoubleClick = useCallback((inst: CompInstance) => {
    select({ kind: 'comp', id: inst.id });
    onNoteEdit?.(inst);
    requestAnimationFrame(() => {
      const ta = document.querySelector<HTMLTextAreaElement>('.note-editor-textarea');
      if (ta) {
        ta.focus();
        ta.select();
      }
    });
  }, [select, onNoteEdit]);

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'pan') {
      if (d.fromSpace) pannedDuringSpaceRef.current = true;
      setView((v) => ({ ...v, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy }));
    } else if (d.kind === 'marquee') {
      const w = toWorld(e.clientX, e.clientY);
      setMarquee({
        x: Math.min(d.wx, w.x),
        y: Math.min(d.wy, w.y),
        w: Math.abs(w.x - d.wx),
        h: Math.abs(w.y - d.wy),
      });
    } else if (d.kind === 'move') {
      if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
      if (!d.moved) {
        d.moved = true;
        snapshot();
      }
      const w = toWorld(e.clientX, e.clientY);
      const leadInit = d.initials.get(d.leadId);
      const rawDx = w.x - d.wx0;
      const rawDy = w.y - d.wy0;
      const dx = leadInit ? snap(leadInit.x + rawDx) - leadInit.x : snap(rawDx);
      const dy = leadInit ? snap(leadInit.y + rawDy) - leadInit.y : snap(rawDy);
      const moves: Array<{ id: string; x: number; y: number }> = [];
      for (const cid of d.ids) {
        const init = d.initials.get(cid);
        if (init) moves.push({ id: cid, x: snap(init.x + dx), y: snap(init.y + dy) });
      }
      moveComponents(moves);
    } else if (d.kind === 'wire') {
      const w = toWorld(e.clientX, e.clientY);
      setTemp((t) => (t ? { ...t, x: w.x, y: w.y } : t));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'marquee') {
      setMarquee(null);
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) >= 4) {
        const w = toWorld(e.clientX, e.clientY);
        const box = {
          x: Math.min(d.wx, w.x),
          y: Math.min(d.wy, w.y),
          w: Math.abs(w.x - d.wx),
          h: Math.abs(w.y - d.wy),
        };
        const state = useCircuit.getState();
        const hitCompIds = state.circuit.components
          .filter((c) => rectsIntersect(compBounds(c, state.circuit.subcircuits), box))
          .map((c) => c.id);
        const hitCompSet = new Set(hitCompIds);
        const hitWireIds = state.circuit.wires
          .filter((wire) => hitCompSet.has(wire.a.comp) && hitCompSet.has(wire.b.comp))
          .map((wire) => wire.id);
        if (d.shift) {
          selectMany(
            [...state.selectedCompIds, ...hitCompIds],
            [...state.selectedWireIds, ...hitWireIds],
          );
        } else {
          selectMany(hitCompIds, hitWireIds);
        }
      }
    } else if (d.kind === 'move') {
      if (d.leadType === 'BUTTON' && d.ids.length === 1) sim.setButton(d.leadId, false);
      else if (d.leadType === 'SWITCH' && !d.moved && d.ids.length === 1) sim.toggleSwitch(d.leadId);
      else if (d.leadType === 'CONST' && !d.moved && d.ids.length === 1) {
        const curComp = useCircuit.getState().circuit.components.find((c) => c.id === d.leadId);
        const nextVal: 0 | 1 = curComp?.props?.value === 1 ? 0 : 1;
        updateProps(d.leadId, { value: nextVal });
      }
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
  const selectedCompSet = new Set(selectedCompIds);
  const selectedWireSet = new Set(selectedWireIds);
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
      onPointerDown={onSvgPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onContextMenu={(e) => e.preventDefault()}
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
          const wireWidth = sim.getPinWidth(w.a.comp, w.a.pin);
          const conflict = sim.isPinConflict(w.a.comp, w.a.pin);
          const d = wirePath(a, b, wireStyle);
          const isSel = selectedWireSet.has(w.id);
          const onWireDown = (e: React.PointerEvent) => {
            if (isPanTrigger(e)) return;
            if (e.button !== 0) return;
            e.stopPropagation();
            if (e.shiftKey) toggleSelectWire(w.id);
            else select({ kind: 'wire', id: w.id });
          };
          if (wireWidth > 1) {
            const bus = sim.getPinBus(w.a.comp, w.a.pin);
            const hasX = bus.some((bit) => bit === 'X');
            const busColor = conflict ? 'var(--sig-err)' : hasX ? 'var(--sig-x)' : '#38bdf8';
            const mid = wireMidpoint(a, b, wireStyle);
            const hexText = formatBusHex(bus, conflict);
            const pillW = Math.max(26, hexText.length * 7 + 10);
            return (
              <g key={w.id} className="wire" onPointerDown={onWireDown}>
                <path d={d} className="wire-hit" />
                {isSel && <path d={d} className="wire-sel" />}
                <path d={d} fill="none" stroke={busColor} strokeWidth={5} strokeLinecap="round" />
                <g className="bus-pill" transform={`translate(${mid.x} ${mid.y})`}>
                  <rect
                    x={-pillW / 2}
                    y={-9}
                    width={pillW}
                    height={18}
                    rx={4}
                    fill="var(--panel)"
                    stroke={busColor}
                    strokeWidth={1.2}
                  />
                  <text y={3.5} textAnchor="middle" className="bus-pill-text mono" fill={busColor}>
                    {hexText}
                  </text>
                </g>
              </g>
            );
          }
          const v = sim.getPin(w.a.comp, w.a.pin);
          return (
            <g key={w.id} className="wire" onPointerDown={onWireDown}>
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
            selected={selectedCompSet.has(inst.id)}
            onBodyDown={onBodyDown}
            onPinDown={onPinDown}
            onNoteDoubleClick={onNoteDoubleClick}
            subcircuits={circuit.subcircuits}
          />
        ))}
        {temp && (() => {
          const a = pinPos(temp.from);
          if (!a) return null;
          const b = { x: temp.x, y: temp.y, dx: -a.dx, dy: -a.dy };
          return <path d={wirePath(a, b, wireStyle)} className="wire-temp" />;
        })()}
        {marquee && (
          <rect
            x={marquee.x}
            y={marquee.y}
            width={marquee.w}
            height={marquee.h}
            className="marquee-rect"
          />
        )}
      </g>
      {circuit.components.length === 0 && (
        <text x="50%" y="50%" textAnchor="middle" className="empty-hint">
          Kéo linh kiện từ bảng bên trái vào đây, hoặc mở một mạch mẫu ở thanh công cụ
        </text>
      )}
    </svg>
  );
}
