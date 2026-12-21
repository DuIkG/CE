import {
  clampBusWidth,
  clampDecoderBits,
  clampMuxSelBits,
  clampSplitterWidth,
  isMultiInputGate,
  resolveCompDef,
  type CompDef,
} from './components';
import { Simulator } from './simulator';
import { SEQUENTIAL_TYPES, generateTruthTable } from './truthTable';
import type { Circuit, CompInstance, Signal, SubcircuitDef } from './types';

export interface BooleanOutputExpr {
  compId: string;
  label: string;
  expr: string;
  simplified: string;
  sop?: string;
  warnings: string[];
}

export interface BooleanAnalysisResult {
  ok: boolean;
  inputs: string[];
  outputs: BooleanOutputExpr[];
  error?: string;
}

type ExprNode =
  | { kind: 'var'; name: string }
  | { kind: 'const'; val: 0 | 1 }
  | { kind: 'unknown'; label: string }
  | { kind: 'not'; arg: ExprNode }
  | { kind: 'op'; op: 'AND' | 'OR' | 'XOR'; args: ExprNode[] };

interface FlatComp {
  id: string;
  inst: CompInstance;
  def: CompDef;
}

interface FlatGraph {
  comps: Map<string, FlatComp>;
  /** Map từ `compId:pinName` -> các nguồn lái `[compId, pinName]` */
  pinDrivers: Map<string, Array<{ compId: string; pin: string }>>;
  hasCycle: boolean;
}

const pinKey = (compId: string, pin: string) => `${compId}:${pin}`;

function hasSequentialElement(
  circuit: Circuit,
  activeSubcircuits: Record<string, SubcircuitDef>,
  visitedStack: Set<string>,
): boolean {
  for (const inst of circuit.components) {
    if (SEQUENTIAL_TYPES.has(inst.type)) return true;
    if (inst.type === 'SUBCIRCUIT') {
      const subId = inst.props?.subcircuitId;
      if (!subId || visitedStack.has(subId)) continue;
      const subDef = activeSubcircuits[subId];
      if (!subDef) continue;
      const childSubs = subDef.circuit.subcircuits
        ? { ...activeSubcircuits, ...subDef.circuit.subcircuits }
        : activeSubcircuits;
      visitedStack.add(subId);
      const found = hasSequentialElement(subDef.circuit, childSubs, visitedStack);
      visitedStack.delete(subId);
      if (found) return true;
    }
  }
  return false;
}

function buildFlatGraph(circuit: Circuit): FlatGraph {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let c = k;
    while (parent.get(c) !== r) {
      const n = parent.get(c)!;
      parent.set(c, r);
      c = n;
    }
    return r;
  };
  const union = (a: string, b: string) => {
    if (!parent.has(a) || !parent.has(b)) return;
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  const comps = new Map<string, FlatComp>();
  const allOutputPins: Array<{ key: string; compId: string; pin: string }> = [];
  const allInputPins: Array<{ key: string; compId: string; pin: string }> = [];

  const expand = (
    subCircuit: Circuit,
    prefix: string,
    activeSubs: Record<string, SubcircuitDef>,
    mappedInputs: Set<string>,
    mappedOutputs: Set<string>,
  ) => {
    for (const inst of subCircuit.components) {
      if (inst.type === 'NOTE') continue;
      const fullId = prefix + inst.id;
      if (inst.type === 'SUBCIRCUIT') {
        const subId = inst.props?.subcircuitId;
        const subDef = subId ? activeSubs[subId] : undefined;
        if (!subId || !subDef) continue;
        for (const p of [...subDef.inputs, ...subDef.outputs]) {
          const k = pinKey(fullId, p.name);
          parent.set(k, k);
        }
        const childPrefix = `${fullId}/`;
        const childSubs = subDef.circuit.subcircuits
          ? { ...activeSubs, ...subDef.circuit.subcircuits }
          : activeSubs;
        expand(
          subDef.circuit,
          childPrefix,
          childSubs,
          new Set(subDef.inputs.map((p) => p.targetCompId)),
          new Set(subDef.outputs.map((p) => p.targetCompId)),
        );
        for (const ip of subDef.inputs) {
          union(pinKey(fullId, ip.name), pinKey(childPrefix + ip.targetCompId, ip.targetPin));
        }
        for (const op of subDef.outputs) {
          union(pinKey(fullId, op.name), pinKey(childPrefix + op.targetCompId, op.targetPin));
        }
        continue;
      }

      const def = resolveCompDef(inst, activeSubs);
      for (const p of [...def.inputs, ...def.outputs]) {
        parent.set(pinKey(fullId, p.name), pinKey(fullId, p.name));
      }
      if (!mappedInputs.has(inst.id) && !mappedOutputs.has(inst.id)) {
        const fullInst = prefix ? { ...inst, id: fullId } : inst;
        comps.set(fullId, { id: fullId, inst: fullInst, def });
        for (const p of def.outputs) {
          allOutputPins.push({ key: pinKey(fullId, p.name), compId: fullId, pin: p.name });
        }
        for (const p of def.inputs) {
          allInputPins.push({ key: pinKey(fullId, p.name), compId: fullId, pin: p.name });
        }
      }
    }

    for (const w of subCircuit.wires) {
      union(pinKey(prefix + w.a.comp, w.a.pin), pinKey(prefix + w.b.comp, w.b.pin));
    }
  };

  expand(circuit, '', circuit.subcircuits ?? {}, new Set(), new Set());

  const driversByRoot = new Map<string, Array<{ compId: string; pin: string }>>();
  for (const outPin of allOutputPins) {
    const r = find(outPin.key);
    let list = driversByRoot.get(r);
    if (!list) {
      list = [];
      driversByRoot.set(r, list);
    }
    list.push({ compId: outPin.compId, pin: outPin.pin });
  }

  const pinDrivers = new Map<string, Array<{ compId: string; pin: string }>>();
  for (const inPin of allInputPins) {
    const r = find(inPin.key);
    pinDrivers.set(inPin.key, driversByRoot.get(r) ?? []);
  }

  // Kiểm tra chu trình có hướng giữa các linh kiện
  const compIds = Array.from(comps.keys());
  const adj = new Map<string, string[]>();
  for (const id of compIds) adj.set(id, []);
  for (const inPin of allInputPins) {
    const drivers = pinDrivers.get(inPin.key) ?? [];
    for (const d of drivers) {
      adj.get(d.compId)?.push(inPin.compId);
    }
  }
  const color = new Map<string, 0 | 1 | 2>();
  let hasCycle = false;
  for (const id of compIds) color.set(id, 0);
  const dfs = (u: string) => {
    if (hasCycle) return;
    color.set(u, 1);
    for (const v of adj.get(u) ?? []) {
      const c = color.get(v);
      if (c === 1) {
        hasCycle = true;
        return;
      }
      if (c === 0) dfs(v);
    }
    color.set(u, 2);
  };
  for (const id of compIds) {
    if (color.get(id) === 0) dfs(id);
  }

  return { comps, pinDrivers, hasCycle };
}

function disambiguateInputs(circuit: Circuit): {
  inputNames: string[];
  compIdToVar: Map<string, string>;
} {
  const inputComps = circuit.components
    .filter((c) => c.type === 'SWITCH' || c.type === 'BUTTON')
    .sort((a, b) => a.y - b.y || a.x - b.x);

  const used = new Set<string>();
  const inputNames: string[] = [];
  const compIdToVar = new Map<string, string>();

  for (const c of inputComps) {
    const base = c.props?.label?.trim() || c.id;
    let candidate = base;
    if (used.has(candidate)) {
      let suffix = 2;
      while (used.has(`${base}_${suffix}`)) suffix++;
      candidate = `${base}_${suffix}`;
    }
    used.add(candidate);
    inputNames.push(candidate);
    compIdToVar.set(c.id, candidate);
  }

  return { inputNames, compIdToVar };
}

function prec(node: ExprNode): number {
  switch (node.kind) {
    case 'var':
    case 'const':
    case 'unknown':
      return 4;
    case 'not':
      return 3;
    case 'op':
      if (node.op === 'AND') return 2;
      if (node.op === 'XOR') return 1;
      return 0;
  }
}

function formatExpr(node: ExprNode): string {
  switch (node.kind) {
    case 'var':
      return node.name;
    case 'const':
      return String(node.val);
    case 'unknown':
      return node.label;
    case 'not': {
      const inner = formatExpr(node.arg);
      return prec(node.arg) < 3 ? `¬(${inner})` : `¬${inner}`;
    }
    case 'op': {
      const p = prec(node);
      const sep = node.op === 'AND' ? ' · ' : node.op === 'XOR' ? ' ⊕ ' : ' + ';
      return node.args
        .map((arg) => {
          const s = formatExpr(arg);
          return prec(arg) < p ? `(${s})` : s;
        })
        .join(sep);
    }
  }
}

function exprEqual(a: ExprNode, b: ExprNode): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'var' && b.kind === 'var') return a.name === b.name;
  if (a.kind === 'const' && b.kind === 'const') return a.val === b.val;
  if (a.kind === 'unknown' && b.kind === 'unknown') return a.label === b.label;
  if (a.kind === 'not' && b.kind === 'not') return exprEqual(a.arg, b.arg);
  if (a.kind === 'op' && b.kind === 'op') {
    if (a.op !== b.op || a.args.length !== b.args.length) return false;
    return a.args.every((arg, i) => exprEqual(arg, b.args[i]));
  }
  return false;
}

function isComplementPair(a: ExprNode, b: ExprNode): boolean {
  if (a.kind === 'not' && exprEqual(a.arg, b)) return true;
  if (b.kind === 'not' && exprEqual(b.arg, a)) return true;
  return false;
}

function simplifyExpr(node: ExprNode): ExprNode {
  if (node.kind === 'var' || node.kind === 'const' || node.kind === 'unknown') {
    return node;
  }
  if (node.kind === 'not') {
    const arg = simplifyExpr(node.arg);
    if (arg.kind === 'const') return { kind: 'const', val: arg.val === 1 ? 0 : 1 };
    if (arg.kind === 'not') return arg.arg;
    return { kind: 'not', arg };
  }

  const flatArgs: ExprNode[] = [];
  for (const raw of node.args) {
    const s = simplifyExpr(raw);
    if (s.kind === 'op' && s.op === node.op) {
      flatArgs.push(...s.args);
    } else {
      flatArgs.push(s);
    }
  }

  if (node.op === 'AND') {
    const kept: ExprNode[] = [];
    for (const a of flatArgs) {
      if (a.kind === 'const') {
        if (a.val === 0) return { kind: 'const', val: 0 };
        continue;
      }
      if (kept.some((k) => isComplementPair(k, a))) {
        return { kind: 'const', val: 0 };
      }
      if (!kept.some((k) => exprEqual(k, a))) {
        kept.push(a);
      }
    }
    if (kept.length === 0) return { kind: 'const', val: 1 };
    if (kept.length === 1) return kept[0];
    return { kind: 'op', op: 'AND', args: kept };
  }

  if (node.op === 'OR') {
    const kept: ExprNode[] = [];
    for (const a of flatArgs) {
      if (a.kind === 'const') {
        if (a.val === 1) return { kind: 'const', val: 1 };
        continue;
      }
      if (kept.some((k) => isComplementPair(k, a))) {
        return { kind: 'const', val: 1 };
      }
      if (!kept.some((k) => exprEqual(k, a))) {
        kept.push(a);
      }
    }
    if (kept.length === 0) return { kind: 'const', val: 0 };
    if (kept.length === 1) return kept[0];
    return { kind: 'op', op: 'OR', args: kept };
  }

  // XOR
  let invert = false;
  const kept: ExprNode[] = [];
  for (const a of flatArgs) {
    if (a.kind === 'const') {
      if (a.val === 1) invert = !invert;
      continue;
    }
    const dupIdx = kept.findIndex((k) => exprEqual(k, a));
    if (dupIdx >= 0) {
      kept.splice(dupIdx, 1);
    } else {
      kept.push(a);
    }
  }
  if (kept.length === 0) return { kind: 'const', val: invert ? 1 : 0 };
  let base: ExprNode = kept.length === 1 ? kept[0] : { kind: 'op', op: 'XOR', args: kept };
  if (invert) {
    base = simplifyExpr({ kind: 'not', arg: base });
  }
  return base;
}

/** Tối giản SOP bằng Quine-McCluskey cho hàm truth table 1..6 biến. */
function minimizeSop(varNames: string[], minterms: number[]): string {
  const n = varNames.length;
  const total = 1 << n;
  if (minterms.length === 0) return '0';
  if (minterms.length === total) return '1';

  interface Implicant {
    bits: number;
    mask: number; // bit = 1 nghĩa là don't-care ('-')
    covered: Set<number>;
  }

  let current: Implicant[] = minterms.map((m) => ({
    bits: m,
    mask: 0,
    covered: new Set([m]),
  }));

  const primes: Implicant[] = [];
  const keyOf = (bits: number, mask: number) => `${bits}:${mask}`;

  while (current.length > 0) {
    const used = new Set<number>();
    const nextMap = new Map<string, Implicant>();

    for (let i = 0; i < current.length; i++) {
      for (let j = i + 1; j < current.length; j++) {
        const a = current[i];
        const b = current[j];
        if (a.mask !== b.mask) continue;
        const diff = (a.bits ^ b.bits) & ~a.mask;
        if (diff !== 0 && (diff & (diff - 1)) === 0) {
          used.add(i);
          used.add(j);
          const newMask = a.mask | diff;
          const newBits = a.bits & ~newMask;
          const k = keyOf(newBits, newMask);
          if (!nextMap.has(k)) {
            const cov = new Set<number>(a.covered);
            for (const m of b.covered) cov.add(m);
            nextMap.set(k, { bits: newBits, mask: newMask, covered: cov });
          }
        }
      }
    }

    for (let i = 0; i < current.length; i++) {
      if (!used.has(i)) primes.push(current[i]);
    }
    current = Array.from(nextMap.values());
  }

  // Chọn tập prime implicant phủ hết minterms (essential trước, rồi greedy)
  const remaining = new Set<number>(minterms);
  const selected: Implicant[] = [];

  while (remaining.size > 0) {
    let addedEssential = false;
    for (const m of Array.from(remaining)) {
      const covering = primes.filter((p) => p.covered.has(m));
      if (covering.length === 1 && !selected.includes(covering[0])) {
        selected.push(covering[0]);
        for (const cm of covering[0].covered) remaining.delete(cm);
        addedEssential = true;
      }
    }
    if (!addedEssential) {
      let best: Implicant | null = null;
      let bestGain = 0;
      for (const p of primes) {
        if (selected.includes(p)) continue;
        let gain = 0;
        for (const m of remaining) if (p.covered.has(m)) gain++;
        if (gain > bestGain) {
          bestGain = gain;
          best = p;
        }
      }
      if (!best) break;
      selected.push(best);
      for (const cm of best.covered) remaining.delete(cm);
    }
  }

  const formatImplicant = (imp: Implicant): string => {
    const lits: string[] = [];
    for (let i = 0; i < n; i++) {
      const bitPos = n - 1 - i;
      if ((imp.mask >> bitPos) & 1) continue;
      const val = (imp.bits >> bitPos) & 1;
      lits.push(val === 1 ? varNames[i] : `¬${varNames[i]}`);
    }
    return lits.length === 0 ? '1' : lits.join(' · ');
  };

  return selected.map(formatImplicant).join(' + ');
}

export function extractBooleanExpressions(
  circuit: Circuit,
  options?: { includeSop?: boolean; maxSopInputs?: number },
): BooleanAnalysisResult {
  const sim = new Simulator();
  sim.load(circuit);
  if (sim.errors.length > 0) {
    return { ok: false, inputs: [], outputs: [], error: sim.errors.join(' ') };
  }

  if (
    sim.comps.some((c) => SEQUENTIAL_TYPES.has(c.inst.type)) ||
    hasSequentialElement(circuit, circuit.subcircuits ?? {}, new Set())
  ) {
    return {
      ok: false,
      inputs: [],
      outputs: [],
      error:
        'Mạch chứa linh kiện tuần tự (Clock / Flip-Flop / Thanh ghi / RAM), không thể trích xuất biểu thức Boolean tổ hợp.',
    };
  }

  const { inputNames, compIdToVar } = disambiguateInputs(circuit);
  const graph = buildFlatGraph(circuit);
  if (graph.hasCycle) {
    return {
      ok: false,
      inputs: inputNames,
      outputs: [],
      error: 'Mạch có vòng phản hồi (chốt/dao động), không thể trích xuất biểu thức Boolean.',
    };
  }

  const includeSop = options?.includeSop !== false;
  const maxSopInputs = options?.maxSopInputs ?? 6;

  let tt: ReturnType<typeof generateTruthTable> | null = null;
  if (includeSop && inputNames.length > 0 && inputNames.length <= maxSopInputs) {
    const candidate = generateTruthTable(circuit, { maxInputs: maxSopInputs });
    if (candidate.ok) tt = candidate;
  }

  const memoBus = new Map<string, ExprNode[]>();
  const visiting = new Set<string>();

  const resolveInputPinBus = (
    compId: string,
    pin: string,
    expectedWidth: number,
    warnings: string[],
  ): ExprNode[] => {
    const drivers = graph.pinDrivers.get(pinKey(compId, pin)) ?? [];
    if (drivers.length === 0) {
      warnings.push(`Chân ${pin} của ${compId} đang thả nổi (X).`);
      return Array.from({ length: expectedWidth }, (_, i) => ({
        kind: 'unknown',
        label: expectedWidth > 1 ? `X[${i}]` : 'X',
      }));
    }
    if (drivers.length > 1) {
      warnings.push(`Chân ${pin} của ${compId} có nhiều nguồn lái (xung đột).`);
      return Array.from({ length: expectedWidth }, () => ({
        kind: 'unknown',
        label: 'X',
      }));
    }
    const d = drivers[0];
    return resolveOutputPinBus(d.compId, d.pin, warnings);
  };

  const resolveInputBit = (compId: string, pin: string, warnings: string[]): ExprNode => {
    return resolveInputPinBus(compId, pin, 1, warnings)[0];
  };

  const resolveOutputPinBus = (
    compId: string,
    pin: string,
    warnings: string[],
  ): ExprNode[] => {
    const key = pinKey(compId, pin);
    const cached = memoBus.get(key);
    if (cached) return cached;
    if (visiting.has(key)) {
      return [{ kind: 'unknown', label: 'X' }];
    }
    visiting.add(key);

    const fc = graph.comps.get(compId);
    if (!fc) {
      visiting.delete(key);
      return [{ kind: 'unknown', label: 'X' }];
    }

    const { inst, def } = fc;
    let res: ExprNode[] = [{ kind: 'unknown', label: 'X' }];

    if (inst.type === 'SWITCH' || inst.type === 'BUTTON') {
      const varName = compIdToVar.get(inst.id);
      if (varName !== undefined) {
        res = [{ kind: 'var', name: varName }];
      } else {
        const val: 0 | 1 = inst.type === 'SWITCH' && inst.props?.on ? 1 : 0;
        res = [{ kind: 'const', val }];
      }
    } else if (inst.type === 'CONST') {
      res = [{ kind: 'const', val: inst.props?.value === 1 ? 1 : 0 }];
    } else if (inst.type === 'NOT') {
      const a = resolveInputBit(compId, 'in0', warnings);
      res = [{ kind: 'not', arg: a }];
    } else if (isMultiInputGate(inst.type)) {
      const args = def.inputs.map((p) => resolveInputBit(compId, p.name, warnings));
      if (inst.type === 'AND') res = [{ kind: 'op', op: 'AND', args }];
      else if (inst.type === 'OR') res = [{ kind: 'op', op: 'OR', args }];
      else if (inst.type === 'XOR') res = [{ kind: 'op', op: 'XOR', args }];
      else if (inst.type === 'NAND') res = [{ kind: 'not', arg: { kind: 'op', op: 'AND', args } }];
      else if (inst.type === 'NOR') res = [{ kind: 'not', arg: { kind: 'op', op: 'OR', args } }];
      else if (inst.type === 'XNOR') res = [{ kind: 'not', arg: { kind: 'op', op: 'XOR', args } }];
    } else if (inst.type === 'SPLITTER') {
      const mode = inst.props?.mode === 'merge' ? 'merge' : 'split';
      const w = clampSplitterWidth(inst.props?.width);
      if (mode === 'merge') {
        res = Array.from({ length: w }, (_, i) => resolveInputBit(compId, `in${i}`, warnings));
      } else {
        const drivers = graph.pinDrivers.get(pinKey(compId, 'in0')) ?? [];
        const busName = inst.props?.label?.trim() || inst.id;
        let busExprs: ExprNode[];
        if (drivers.length === 1) {
          busExprs = resolveOutputPinBus(drivers[0].compId, drivers[0].pin, warnings);
        } else {
          if (drivers.length === 0) warnings.push(`Bus đầu vào của ${busName} đang thả nổi.`);
          else warnings.push(`Bus đầu vào của ${busName} bị xung đột.`);
          busExprs = Array.from({ length: w }, (_, i) => ({
            kind: 'unknown',
            label: `${busName}[${i}]`,
          }));
        }
        const bitIdx = Number(pin.replace('out', ''));
        const slice = busExprs[bitIdx] ?? { kind: 'unknown', label: `${busName}[${bitIdx}]` };
        res = [slice];
      }
    } else if (inst.type === 'MUX') {
      const w = clampBusWidth(inst.props?.width);
      const selBits = clampMuxSelBits(inst.props?.selBits);
      if (selBits === 1) {
        const d0Bus = resolveInputPinBus(compId, 'd0', w, warnings);
        const d1Bus = resolveInputPinBus(compId, 'd1', w, warnings);
        const s = resolveInputBit(compId, 'sel', warnings);
        res = Array.from({ length: w }, (_, b) => ({
          kind: 'op',
          op: 'OR',
          args: [
            { kind: 'op', op: 'AND', args: [{ kind: 'not', arg: s }, d0Bus[b] ?? { kind: 'unknown', label: 'X' }] },
            { kind: 'op', op: 'AND', args: [s, d1Bus[b] ?? { kind: 'unknown', label: 'X' }] },
          ],
        }));
      } else {
        const dBuses = [0, 1, 2, 3].map((i) => resolveInputPinBus(compId, `d${i}`, w, warnings));
        const s0 = resolveInputBit(compId, 'sel0', warnings);
        const s1 = resolveInputBit(compId, 'sel1', warnings);
        const ns0: ExprNode = { kind: 'not', arg: s0 };
        const ns1: ExprNode = { kind: 'not', arg: s1 };
        res = Array.from({ length: w }, (_, b) => ({
          kind: 'op',
          op: 'OR',
          args: [
            { kind: 'op', op: 'AND', args: [ns1, ns0, dBuses[0][b] ?? { kind: 'unknown', label: 'X' }] },
            { kind: 'op', op: 'AND', args: [ns1, s0, dBuses[1][b] ?? { kind: 'unknown', label: 'X' }] },
            { kind: 'op', op: 'AND', args: [s1, ns0, dBuses[2][b] ?? { kind: 'unknown', label: 'X' }] },
            { kind: 'op', op: 'AND', args: [s1, s0, dBuses[3][b] ?? { kind: 'unknown', label: 'X' }] },
          ],
        }));
      }
    } else if (inst.type === 'DECODER') {
      const bits = clampDecoderBits(inst.props?.bits);
      const useEnable = !!inst.props?.useEnable;
      const sels = Array.from({ length: bits }, (_, i) => resolveInputBit(compId, `s${i}`, warnings));
      const enNode = useEnable ? resolveInputBit(compId, 'en', warnings) : null;
      const outIdx = Number(pin.replace('y', ''));
      const terms: ExprNode[] = [];
      for (let i = 0; i < bits; i++) {
        const bit = (outIdx >> i) & 1;
        terms.push(bit === 1 ? sels[i] : { kind: 'not', arg: sels[i] });
      }
      if (enNode) terms.push(enNode);
      res = [terms.length === 1 ? terms[0] : { kind: 'op', op: 'AND', args: terms }];
    }

    visiting.delete(key);
    memoBus.set(key, res);
    return res;
  };

  const outputComps = circuit.components
    .filter((c) => c.type === 'LED' || c.type === 'HEX')
    .sort((a, b) => a.y - b.y || a.x - b.x);

  const outputs: BooleanOutputExpr[] = [];
  for (const outComp of outputComps) {
    const baseLabel = outComp.props?.label?.trim() || outComp.id;
    if (outComp.type === 'LED') {
      const warnings: string[] = [];
      const ast = resolveInputBit(outComp.id, 'in0', warnings);
      const simpAst = simplifyExpr(ast);
      let sop: string | undefined;
      if (tt && tt.ok && inputNames.length > 0) {
        const outIdx = tt.outputs.findIndex((o) => o.compId === outComp.id);
        if (outIdx >= 0) {
          const col = tt.rows.map((r) => r.outputs[outIdx]);
          if (col.every((v) => v === 0 || v === 1)) {
            const minterms: number[] = [];
            for (let m = 0; m < col.length; m++) {
              if (col[m] === 1) minterms.push(m);
            }
            sop = minimizeSop(inputNames, minterms);
          }
        }
      }
      outputs.push({
        compId: outComp.id,
        label: baseLabel,
        expr: formatExpr(ast),
        simplified: formatExpr(simpAst),
        ...(sop !== undefined ? { sop } : {}),
        warnings: Array.from(new Set(warnings)),
      });
    } else {
      // HEX: 4 đầu vào bit in0..in3
      for (let b = 0; b < 4; b++) {
        const warnings: string[] = [];
        const ast = resolveInputBit(outComp.id, `in${b}`, warnings);
        const simpAst = simplifyExpr(ast);
        let sop: string | undefined;
        if (tt && tt.ok && inputNames.length > 0) {
          const outIdx = tt.outputs.findIndex((o) => o.compId === outComp.id);
          if (outIdx >= 0) {
            const col = tt.rows.map((r) => r.outputs[outIdx]);
            if (col.every((v) => typeof v === 'string' && v !== 'X')) {
              const minterms: number[] = [];
              for (let m = 0; m < col.length; m++) {
                const num = parseInt(col[m] as string, 16);
                if (((num >> b) & 1) === 1) minterms.push(m);
              }
              sop = minimizeSop(inputNames, minterms);
            }
          }
        }
        outputs.push({
          compId: `${outComp.id}.in${b}`,
          label: `${baseLabel}[${b}]`,
          expr: formatExpr(ast),
          simplified: formatExpr(simpAst),
          ...(sop !== undefined ? { sop } : {}),
          warnings: Array.from(new Set(warnings)),
        });
      }
    }
  }

  return {
    ok: true,
    inputs: inputNames,
    outputs,
  };
}
