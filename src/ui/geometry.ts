import { resolveCompDef, type PinDef } from '../engine/components';
import type { CompInstance, PinRef, Signal, SubcircuitDef } from '../engine/types';

export const GRID = 10;
export const snap = (v: number) => Math.round(v / GRID) * GRID;

export function rotatePoint(x: number, y: number, rot: number): { x: number; y: number } {
  switch (rot) {
    case 90: return { x: -y, y: x };
    case 180: return { x: -x, y: -y };
    case 270: return { x: y, y: -x };
    default: return { x, y };
  }
}

export function findPinDef(
  inst: CompInstance,
  pin: string,
  subcircuits?: Record<string, SubcircuitDef>,
): PinDef | undefined {
  const def = resolveCompDef(inst, subcircuits);
  return def.inputs.find((p) => p.name === pin) ?? def.outputs.find((p) => p.name === pin);
}

/** Vị trí chân trong toạ độ thế giới và hướng chĩa ra của chân. */
export function pinWorld(
  inst: CompInstance,
  pin: PinDef,
  _subcircuits?: Record<string, SubcircuitDef>,
) {
  const p = rotatePoint(pin.x, pin.y, inst.rot);
  const d = rotatePoint(pin.x < 0 ? -1 : 1, 0, inst.rot);
  return { x: inst.x + p.x, y: inst.y + p.y, dx: d.x, dy: d.y };
}

/** Khung bao của linh kiện trong toạ độ thế giới (tính cả góc xoay). */
export function compBounds(
  inst: CompInstance,
  subcircuits?: Record<string, SubcircuitDef>,
) {
  const def = resolveCompDef(inst, subcircuits);
  const rotated = inst.rot === 90 || inst.rot === 270;
  const w = rotated ? def.h : def.w;
  const h = rotated ? def.w : def.h;
  return { x: inst.x - w / 2, y: inst.y - h / 2, w, h };
}

/** Tìm chân gần điểm (x, y) nhất trong bán kính r. */
export function nearestPin(
  comps: CompInstance[],
  x: number,
  y: number,
  r: number,
  subcircuits?: Record<string, SubcircuitDef>,
): PinRef | null {
  let best: PinRef | null = null;
  let bestD = r * r;
  for (const inst of comps) {
    const def = resolveCompDef(inst, subcircuits);
    for (const p of [...def.inputs, ...def.outputs]) {
      const w = pinWorld(inst, p, subcircuits);
      const d = (w.x - x) ** 2 + (w.y - y) ** 2;
      if (d <= bestD) {
        bestD = d;
        best = { comp: inst.id, pin: p.name };
      }
    }
  }
  return best;
}

/** Đường cong Bezier mềm mại nối hai chân. */
export function wirePath(
  a: { x: number; y: number; dx: number; dy: number },
  b: { x: number; y: number; dx: number; dy: number },
): string {
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const k = Math.max(25, Math.min(120, dist / 2));
  return `M ${a.x} ${a.y} C ${a.x + a.dx * k} ${a.y + a.dy * k}, ${b.x + b.dx * k} ${b.y + b.dy * k}, ${b.x} ${b.y}`;
}

export function signalColor(s: Signal, conflict = false): string {
  if (conflict) return 'var(--sig-err)';
  return s === 1 ? 'var(--sig-1)' : s === 0 ? 'var(--sig-0)' : 'var(--sig-x)';
}
