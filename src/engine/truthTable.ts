import { Simulator } from './simulator';
import type { Circuit, CompType, Signal, SubcircuitDef } from './types';

export const MAX_TRUTH_TABLE_INPUTS = 8; // tối đa 2^8 = 256 hàng
export const SEQUENTIAL_TYPES = new Set<CompType>(['CLOCK', 'DFF', 'REG4', 'RAM']);

export interface TruthTableInput {
  compId: string;
  label: string;
  type: 'SWITCH' | 'BUTTON';
}

export interface TruthTableOutput {
  compId: string;
  label: string;
  kind: 'LED' | 'HEX';
}

export interface TruthTableRow {
  inputs: (0 | 1)[];
  /** Giá trị đầu ra từng cột: 0/1/'X' cho LED, hoặc '0'..'F'/'X' cho HEX. */
  outputs: (Signal | string)[];
  hasConflict: boolean;
}

export type TruthTableErrorCode =
  | 'NO_INPUTS'
  | 'NO_OUTPUTS'
  | 'TOO_MANY_INPUTS'
  | 'SEQUENTIAL_COMPONENT'
  | 'SEQUENTIAL_FEEDBACK'
  | 'OSCILLATION'
  | 'SUBCIRCUIT_ERROR';

export interface TruthTableOptions {
  maxInputs?: number; // mặc định MAX_TRUTH_TABLE_INPUTS (8)
  maxSettleTicks?: number; // mặc định 1000
}

export type TruthTableResult =
  | {
      ok: true;
      inputs: TruthTableInput[];
      outputs: TruthTableOutput[];
      rows: TruthTableRow[];
      warnings: string[];
    }
  | {
      ok: false;
      errorCode: TruthTableErrorCode;
      message: string;
      inputs: TruthTableInput[];
      outputs: TruthTableOutput[];
    };

function hasSequentialElement(
  circuit: Circuit,
  activeSubcircuits: Record<string, SubcircuitDef>,
  visitedStack: Set<string>,
): boolean {
  for (const inst of circuit.components) {
    if (SEQUENTIAL_TYPES.has(inst.type)) {
      return true;
    }
    if (inst.type === 'SUBCIRCUIT') {
      const subId = inst.props?.subcircuitId;
      if (!subId || visitedStack.has(subId)) continue;
      const subDef = activeSubcircuits[subId];
      if (!subDef) continue;
      const childSubcircuits = subDef.circuit.subcircuits
        ? { ...activeSubcircuits, ...subDef.circuit.subcircuits }
        : activeSubcircuits;
      visitedStack.add(subId);
      const found = hasSequentialElement(subDef.circuit, childSubcircuits, visitedStack);
      visitedStack.delete(subId);
      if (found) return true;
    }
  }
  return false;
}

function hasFeedbackCycle(sim: Simulator): boolean {
  const n = sim.comps.length;
  const adj: number[][] = Array.from({ length: n }, () => []);

  for (let u = 0; u < n; u++) {
    const seen = new Set<number>();
    for (const netIdx of sim.comps[u].outNets) {
      for (const v of sim.nets[netIdx].readers) {
        if (!seen.has(v)) {
          seen.add(v);
          adj[u].push(v);
        }
      }
    }
  }

  // 0 = unvisited, 1 = visiting, 2 = visited
  const color = new Uint8Array(n);
  for (let start = 0; start < n; start++) {
    if (color[start] !== 0) continue;
    color[start] = 1;
    const stack: Array<{ node: number; edgeIdx: number }> = [{ node: start, edgeIdx: 0 }];

    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      const neighbors = adj[top.node];
      if (top.edgeIdx < neighbors.length) {
        const next = neighbors[top.edgeIdx++];
        if (color[next] === 1) return true;
        if (color[next] === 0) {
          color[next] = 1;
          stack.push({ node: next, edgeIdx: 0 });
        }
      } else {
        color[top.node] = 2;
        stack.pop();
      }
    }
  }
  return false;
}

export function generateTruthTable(
  circuit: Circuit,
  options?: TruthTableOptions,
): TruthTableResult {
  const inputs: TruthTableInput[] = circuit.components
    .filter((c) => c.type === 'SWITCH' || c.type === 'BUTTON')
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((c) => ({
      compId: c.id,
      label: c.props?.label?.trim() || c.id,
      type: c.type as 'SWITCH' | 'BUTTON',
    }));

  const outputs: TruthTableOutput[] = circuit.components
    .filter((c) => c.type === 'LED' || c.type === 'HEX')
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((c) => ({
      compId: c.id,
      label: c.props?.label?.trim() || c.id,
      kind: c.type as 'LED' | 'HEX',
    }));

  // 1. Subcircuit errors & sequential component scan FIRST
  const sim = new Simulator();
  sim.load(circuit);
  if (sim.errors.length > 0) {
    return {
      ok: false,
      errorCode: 'SUBCIRCUIT_ERROR',
      message: sim.errors.join(' '),
      inputs,
      outputs,
    };
  }

  const hasSeq =
    sim.comps.some((c) => SEQUENTIAL_TYPES.has(c.inst.type)) ||
    hasSequentialElement(circuit, circuit.subcircuits ?? {}, new Set<string>());
  if (hasSeq) {
    return {
      ok: false,
      errorCode: 'SEQUENTIAL_COMPONENT',
      message:
        'Mạch có chứa linh kiện tuần tự (Clock / Flip-Flop / Thanh ghi / RAM). Bảng chân trị tự động chỉ áp dụng cho mạch tổ hợp.',
      inputs,
      outputs,
    };
  }

  // 2. Input / Output presence & limit guards
  if (inputs.length === 0) {
    return {
      ok: false,
      errorCode: 'NO_INPUTS',
      message: 'Mạch chưa có đầu vào (Công tắc hoặc Nút nhấn) để lập bảng chân trị.',
      inputs,
      outputs,
    };
  }

  if (outputs.length === 0) {
    return {
      ok: false,
      errorCode: 'NO_OUTPUTS',
      message: 'Mạch chưa có đầu ra (Đèn LED hoặc LED 7 đoạn) để quan sát kết quả.',
      inputs,
      outputs,
    };
  }

  const maxInputs = options?.maxInputs ?? MAX_TRUTH_TABLE_INPUTS;
  if (inputs.length > maxInputs) {
    return {
      ok: false,
      errorCode: 'TOO_MANY_INPUTS',
      message: `Mạch có ${inputs.length} đầu vào, vượt quá giới hạn ${maxInputs} đầu vào (tối đa ${Math.pow(2, maxInputs)} hàng).`,
      inputs,
      outputs,
    };
  }

  // 3. Directed feedback cycle check (3-color DFS)
  if (hasFeedbackCycle(sim)) {
    return {
      ok: false,
      errorCode: 'SEQUENTIAL_FEEDBACK',
      message: 'Mạch có vòng phản hồi (chốt/dao động), không phải mạch tổ hợp thuần tuý.',
      inputs,
      outputs,
    };
  }

  // 4. Exhaustive simulation
  const maxSettleTicks = options?.maxSettleTicks ?? 1000;
  const numInputs = inputs.length;
  const totalRows = Math.pow(2, numInputs);
  const rows: TruthTableRow[] = [];
  let hasAnyXOrConflict = false;

  for (let mask = 0; mask < totalRows; mask++) {
    const rowSim = new Simulator();
    rowSim.load(circuit);

    const inputRow: (0 | 1)[] = [];
    for (let i = 0; i < numInputs; i++) {
      const bit: 0 | 1 = ((mask >> (numInputs - 1 - i)) & 1) as 0 | 1;
      inputRow.push(bit);
      const inp = inputs[i];
      if (inp.type === 'SWITCH') {
        rowSim.setSwitch(inp.compId, bit === 1);
      } else {
        rowSim.setButton(inp.compId, bit === 1);
      }
    }

    rowSim.runUntilStable(maxSettleTicks);
    if (!rowSim.isStable()) {
      return {
        ok: false,
        errorCode: 'OSCILLATION',
        message: 'Mạch không ổn định hoặc đang dao động khi thử tổ hợp đầu vào.',
        inputs,
        outputs,
      };
    }

    const outputRow: (Signal | string)[] = [];
    let hasConflict = false;

    for (const out of outputs) {
      if (out.kind === 'LED') {
        const val = rowSim.getPin(out.compId, 'in0');
        const conflict = rowSim.isPinConflict(out.compId, 'in0');
        if (conflict) hasConflict = true;
        if (val === 'X' || conflict) hasAnyXOrConflict = true;
        outputRow.push(val);
      } else {
        const hex = rowSim.getHexValue(out.compId);
        const val: Signal | string = hex === null ? 'X' : hex.toString(16).toUpperCase();
        let hexConflict = false;
        for (let b = 0; b < 4; b++) {
          if (rowSim.isPinConflict(out.compId, `in${b}`)) {
            hexConflict = true;
            break;
          }
        }
        if (hexConflict) hasConflict = true;
        if (val === 'X' || hexConflict) hasAnyXOrConflict = true;
        outputRow.push(val);
      }
    }

    rows.push({
      inputs: inputRow,
      outputs: outputRow,
      hasConflict,
    });
  }

  const warnings: string[] = [];
  if (hasAnyXOrConflict) {
    warnings.push('Một số đầu ra có trạng thái X (chưa nối dây hoặc xung đột tín hiệu).');
  }

  return {
    ok: true,
    inputs,
    outputs,
    rows,
    warnings,
  };
}
