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

export interface PinEndpoint {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

export type WireStyle = 'orthogonal' | 'bezier';

export interface BoundsRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Khung bao của linh kiện trong toạ độ thế giới (tính cả góc xoay). */
export function compBounds(
  inst: CompInstance,
  subcircuits?: Record<string, SubcircuitDef>,
): BoundsRect {
  const def = resolveCompDef(inst, subcircuits);
  const rotated = inst.type !== 'NOTE' && (inst.rot === 90 || inst.rot === 270);
  const w = rotated ? def.h : def.w;
  const h = rotated ? def.w : def.h;
  return { x: inst.x - w / 2, y: inst.y - h / 2, w, h };
}

export function rectsIntersect(a: BoundsRect, b: BoundsRect): boolean {
  return (
    a.x <= b.x + b.w &&
    a.x + a.w >= b.x &&
    a.y <= b.y + b.h &&
    a.y + a.h >= b.y
  );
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

const ORTHO_STUB = 18;

function orthogonalPoints(a: PinEndpoint, b: PinEndpoint): Array<{ x: number; y: number }> {
  const p1 = { x: a.x + a.dx * ORTHO_STUB, y: a.y + a.dy * ORTHO_STUB };
  const p2 = { x: b.x + b.dx * ORTHO_STUB, y: b.y + b.dy * ORTHO_STUB };

  const aHoriz = Math.abs(a.dx) === 1 && a.dy === 0;
  const bHoriz = Math.abs(b.dx) === 1 && b.dy === 0;
  const aVert = Math.abs(a.dy) === 1 && a.dx === 0;
  const bVert = Math.abs(b.dy) === 1 && b.dx === 0;

  if (aHoriz && bHoriz) {
    if (a.dx === -b.dx && (p2.x - p1.x) * a.dx >= 0) {
      const mx = (p1.x + p2.x) / 2;
      return [a, p1, { x: mx, y: p1.y }, { x: mx, y: p2.y }, p2, b];
    }
    const baseMidY = (p1.y + p2.y) / 2;
    const midY =
      Math.abs(p1.y - p2.y) < 24
        ? baseMidY + (p1.y <= p2.y ? -40 : 40)
        : baseMidY;
    return [a, p1, { x: p1.x, y: midY }, { x: p2.x, y: midY }, p2, b];
  }

  if (aVert && bVert) {
    if (a.dy === -b.dy && (p2.y - p1.y) * a.dy >= 0) {
      const my = (p1.y + p2.y) / 2;
      return [a, p1, { x: p1.x, y: my }, { x: p2.x, y: my }, p2, b];
    }
    const baseMidX = (p1.x + p2.x) / 2;
    const midX =
      Math.abs(p1.x - p2.x) < 24
        ? baseMidX + (p1.x <= p2.x ? -40 : 40)
        : baseMidX;
    return [a, p1, { x: midX, y: p1.y }, { x: midX, y: p2.y }, p2, b];
  }

  if (aHoriz && bVert) {
    return [a, p1, { x: p2.x, y: p1.y }, p2, b];
  }

  if (aVert && bHoriz) {
    return [a, p1, { x: p1.x, y: p2.y }, p2, b];
  }

  return [a, { x: b.x, y: a.y }, b];
}

/** Đường dẫn SVG nối hai chân (vuông góc mặc định hoặc đường cong Bezier). */
export function wirePath(
  a: PinEndpoint,
  b: PinEndpoint,
  style: WireStyle = 'orthogonal',
): string {
  if (style === 'bezier') {
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const k = Math.max(25, Math.min(120, dist / 2));
    return `M ${a.x} ${a.y} C ${a.x + a.dx * k} ${a.y + a.dy * k}, ${b.x + b.dx * k} ${b.y + b.dy * k}, ${b.x} ${b.y}`;
  }
  const pts = orthogonalPoints(a, b);
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
}

/** Điểm giữa dây dẫn để gắn nhãn (ví dụ giá trị bus hex). */
export function wireMidpoint(
  a: PinEndpoint,
  b: PinEndpoint,
  style: WireStyle = 'orthogonal',
): { x: number; y: number } {
  if (style === 'bezier') {
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const k = Math.max(25, Math.min(120, dist / 2));
    const c1x = a.x + a.dx * k;
    const c1y = a.y + a.dy * k;
    const c2x = b.x + b.dx * k;
    const c2y = b.y + b.dy * k;
    return {
      x: 0.125 * a.x + 0.375 * c1x + 0.375 * c2x + 0.125 * b.x,
      y: 0.125 * a.y + 0.375 * c1y + 0.375 * c2y + 0.125 * b.y,
    };
  }
  const pts = orthogonalPoints(a, b);
  let total = 0;
  const segLens: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    segLens.push(len);
    total += len;
  }
  if (total === 0) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const target = total / 2;
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i];
    if (acc + len >= target && len > 0) {
      const t = (target - acc) / len;
      return {
        x: pts[i].x + (pts[i + 1].x - pts[i].x) * t,
        y: pts[i].y + (pts[i + 1].y - pts[i].y) * t,
      };
    }
    acc += len;
  }
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Tính khung nhìn căn vừa toàn bộ linh kiện trong khung canvas. */
export function computeFitView(
  comps: CompInstance[],
  subcircuits: Record<string, SubcircuitDef> | undefined,
  viewportW: number,
  viewportH: number,
  padding = 48,
): { x: number; y: number; k: number } {
  if (comps.length === 0 || viewportW <= 0 || viewportH <= 0) {
    return { x: 40, y: 20, k: 1 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of comps) {
    const b = compBounds(c, subcircuits);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.w > maxX) maxX = b.x + b.w;
    if (b.y + b.h > maxY) maxY = b.y + b.h;
  }
  const contentW = Math.max(1, maxX - minX);
  const contentH = Math.max(1, maxY - minY);
  const availW = Math.max(1, viewportW - padding * 2);
  const availH = Math.max(1, viewportH - padding * 2);
  const rawK = Math.min(availW / contentW, availH / contentH);
  const k = Math.max(0.3, Math.min(2.0, rawK));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return {
    x: viewportW / 2 - cx * k,
    y: viewportH / 2 - cy * k,
    k,
  };
}

export function signalColor(s: Signal, conflict = false): string {
  if (conflict) return 'var(--sig-err)';
  return s === 1 ? 'var(--sig-1)' : s === 0 ? 'var(--sig-0)' : 'var(--sig-x)';
}
