import type { CompInstance, CompProps, CompType, Signal, SubcircuitDef } from './types';

export type Category = 'input' | 'gate' | 'seq' | 'output' | 'util';

export const CATEGORY_NAMES: Record<Category, string> = {
  input: 'Đầu vào',
  gate: 'Cổng logic',
  seq: 'Tuần tự',
  output: 'Đầu ra',
  util: 'Tiện ích',
};

export interface PinDef {
  name: string;
  label?: string;
  x: number;
  y: number;
}

export interface EvalResult {
  out: Signal[];
  state?: any;
}

export interface CompDef {
  type: CompType;
  name: string;
  description: string;
  category: Category;
  w: number;
  h: number;
  inputs: PinDef[];
  outputs: PinDef[];
  initState: (props: CompProps) => any;
  evaluate: (inp: Signal[], state: any, props: CompProps) => EvalResult;
}

export const MIN_GATE_INPUTS = 2;
export const MAX_GATE_INPUTS = 8;
export const DEFAULT_GATE_INPUTS = 2;

export const DEFAULT_NOTE_TEXT = 'Ghi chú';
export const MIN_NOTE_FONT_SIZE = 10;
export const MAX_NOTE_FONT_SIZE = 28;
export const DEFAULT_NOTE_FONT_SIZE = 13;

export function clampNoteFontSize(n?: number): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return DEFAULT_NOTE_FONT_SIZE;
  return Math.max(MIN_NOTE_FONT_SIZE, Math.min(MAX_NOTE_FONT_SIZE, Math.round(n)));
}

const MULTI_INPUT_GATE_TYPES = new Set<CompType>([
  'AND', 'OR', 'NAND', 'NOR', 'XOR', 'XNOR',
]);

export function isMultiInputGate(type: CompType): boolean {
  return MULTI_INPUT_GATE_TYPES.has(type);
}

export function clampGateInputs(n?: number): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return DEFAULT_GATE_INPUTS;
  return Math.max(MIN_GATE_INPUTS, Math.min(MAX_GATE_INPUTS, Math.round(n)));
}

export function makeGateInputs(count: number): PinDef[] {
  const n = clampGateInputs(count);
  return Array.from({ length: n }, (_, i) => ({
    name: `in${i}`,
    x: -30,
    y: (i - (n - 1) / 2) * 20,
  }));
}

// ---------- Phép toán logic 3 trạng thái ----------
export const sNot = (a: Signal): Signal => (a === 'X' ? 'X' : a === 1 ? 0 : 1);
export const sAnd = (a: Signal, b: Signal): Signal =>
  a === 0 || b === 0 ? 0 : a === 1 && b === 1 ? 1 : 'X';
export const sOr = (a: Signal, b: Signal): Signal =>
  a === 1 || b === 1 ? 1 : a === 0 && b === 0 ? 0 : 'X';
export const sXor = (a: Signal, b: Signal): Signal =>
  a === 'X' || b === 'X' ? 'X' : a === b ? 0 : 1;

export function sAndMany(inp: Signal[]): Signal {
  if (inp.length === 0) return 'X';
  let hasX = false;
  for (const s of inp) {
    if (s === 0) return 0;
    if (s === 'X') hasX = true;
  }
  return hasX ? 'X' : 1;
}

export function sOrMany(inp: Signal[]): Signal {
  if (inp.length === 0) return 'X';
  let hasX = false;
  for (const s of inp) {
    if (s === 1) return 1;
    if (s === 'X') hasX = true;
  }
  return hasX ? 'X' : 0;
}

export function sXorMany(inp: Signal[]): Signal {
  if (inp.length === 0) return 'X';
  let parity = 0;
  for (const s of inp) {
    if (s === 'X') return 'X';
    parity ^= s;
  }
  return parity as 0 | 1;
}

const gateIn: PinDef[] = makeGateInputs(DEFAULT_GATE_INPUTS);
const gateOut: PinDef[] = [{ name: 'out0', x: 30, y: 0 }];

function gate(
  type: CompType,
  name: string,
  description: string,
  fn: (inp: Signal[]) => Signal,
): CompDef {
  return {
    type,
    name,
    description,
    category: 'gate',
    w: 60,
    h: 40,
    inputs: gateIn,
    outputs: gateOut,
    initState: () => null,
    evaluate: (inp) => ({ out: [fn(inp)] }),
  };
}

const noState = () => null;

export const COMPONENTS: Record<CompType, CompDef> = {
  SWITCH: {
    type: 'SWITCH',
    name: 'Công tắc',
    description: 'Nhấp để bật/tắt, xuất 1 hoặc 0',
    category: 'input',
    w: 40,
    h: 40,
    inputs: [],
    outputs: [{ name: 'out0', x: 30, y: 0 }],
    initState: (p) => ({ on: !!p.on }),
    evaluate: (_i, s) => ({ out: [s.on ? 1 : 0] }),
  },
  BUTTON: {
    type: 'BUTTON',
    name: 'Nút nhấn',
    description: 'Xuất 1 khi đang giữ chuột',
    category: 'input',
    w: 40,
    h: 40,
    inputs: [],
    outputs: [{ name: 'out0', x: 30, y: 0 }],
    initState: () => ({ pressed: false }),
    evaluate: (_i, s) => ({ out: [s.pressed ? 1 : 0] }),
  },
  CLOCK: {
    type: 'CLOCK',
    name: 'Xung Clock',
    description: 'Tự đảo 0/1 sau mỗi nửa chu kỳ',
    category: 'input',
    w: 40,
    h: 40,
    inputs: [],
    outputs: [{ name: 'out0', x: 30, y: 0 }],
    initState: () => ({ v: 0, count: 0 }),
    evaluate: (_i, s) => ({ out: [s.v] }),
  },
  AND: gate('AND', 'AND', 'Ra 1 khi tất cả đầu vào là 1', sAndMany),
  OR: gate('OR', 'OR', 'Ra 1 khi có ít nhất một đầu vào là 1', sOrMany),
  NOT: {
    type: 'NOT',
    name: 'NOT',
    description: 'Đảo tín hiệu',
    category: 'gate',
    w: 60,
    h: 40,
    inputs: [{ name: 'in0', x: -30, y: 0 }],
    outputs: gateOut,
    initState: noState,
    evaluate: ([a]) => ({ out: [sNot(a)] }),
  },
  NAND: gate('NAND', 'NAND', 'NOT của AND (ra 0 khi tất cả đầu vào là 1)', (inp) => sNot(sAndMany(inp))),
  NOR: gate('NOR', 'NOR', 'NOT của OR (ra 1 khi tất cả đầu vào là 0)', (inp) => sNot(sOrMany(inp))),
  XOR: gate('XOR', 'XOR', 'Ra 1 khi số đầu vào mức 1 là lẻ', sXorMany),
  XNOR: gate('XNOR', 'XNOR', 'Ra 1 khi số đầu vào mức 1 là chẵn', (inp) => sNot(sXorMany(inp))),
  DFF: {
    type: 'DFF',
    name: 'D Flip-Flop',
    description: 'Lưu D tại cạnh lên của CLK',
    category: 'seq',
    w: 60,
    h: 80,
    inputs: [
      { name: 'in0', label: 'D', x: -40, y: -20 },
      { name: 'in1', label: 'CLK', x: -40, y: 20 },
    ],
    outputs: [
      { name: 'out0', label: 'Q', x: 40, y: -20 },
      { name: 'out1', label: 'Q̄', x: 40, y: 20 },
    ],
    initState: () => ({ q: 0 as Signal, prev: 'X' as Signal }),
    evaluate: ([d, clk], s) => {
      let q: Signal = s.q;
      if (s.prev === 0 && clk === 1) q = d;
      return { out: [q, sNot(q)], state: { q, prev: clk } };
    },
  },
  LED: {
    type: 'LED',
    name: 'Đèn LED',
    description: 'Sáng khi đầu vào là 1',
    category: 'output',
    w: 40,
    h: 40,
    inputs: [{ name: 'in0', x: -30, y: 0 }],
    outputs: [],
    initState: noState,
    evaluate: () => ({ out: [] }),
  },
  HEX: {
    type: 'HEX',
    name: 'LED 7 đoạn',
    description: 'Hiển thị số hex 0–F từ 4 bit',
    category: 'output',
    w: 60,
    h: 90,
    inputs: [
      { name: 'in0', label: '1', x: -40, y: -30 },
      { name: 'in1', label: '2', x: -40, y: -10 },
      { name: 'in2', label: '4', x: -40, y: 10 },
      { name: 'in3', label: '8', x: -40, y: 30 },
    ],
    outputs: [],
    initState: noState,
    evaluate: () => ({ out: [] }),
  },
  NOTE: {
    type: 'NOTE',
    name: 'Ghi chú',
    description: 'Thêm chú thích văn bản trên sơ đồ (không ảnh hưởng mô phỏng)',
    category: 'util',
    w: 140,
    h: 56,
    inputs: [],
    outputs: [],
    initState: noState,
    evaluate: () => ({ out: [] }),
  },
  SUBCIRCUIT: {
    type: 'SUBCIRCUIT',
    name: 'IC không xác định',
    description: 'Mạch tích hợp tuỳ chỉnh',
    category: 'gate',
    w: 100,
    h: 60,
    inputs: [],
    outputs: [],
    initState: noState,
    evaluate: () => ({ out: [] }),
  },
};

export function subcircuitPinY(index: number, total: number): number {
  return (index - (total - 1) / 2) * 20;
}

export function resolveCompDef(
  inst: CompInstance,
  subcircuits?: Record<string, SubcircuitDef>,
): CompDef {
  if (inst.type !== 'SUBCIRCUIT') {
    const base = COMPONENTS[inst.type] ?? COMPONENTS.SUBCIRCUIT;
    if (isMultiInputGate(inst.type)) {
      const n = clampGateInputs(inst.props?.inputs);
      if (n !== DEFAULT_GATE_INPUTS) {
        return {
          ...base,
          h: Math.max(40, n * 20),
          inputs: makeGateInputs(n),
        };
      }
    }
    return base;
  }
  const subId = inst.props?.subcircuitId;
  const sub = subId && subcircuits ? subcircuits[subId] : undefined;
  if (!sub) return COMPONENTS.SUBCIRCUIT;

  const h = Math.max(60, Math.max(sub.inputs.length, sub.outputs.length, 1) * 20 + 20);
  return {
    type: 'SUBCIRCUIT',
    name: sub.name,
    description: sub.description ?? 'Mạch tích hợp tuỳ chỉnh',
    category: 'gate',
    w: 100,
    h,
    inputs: sub.inputs.map((p, i) => ({
      name: p.name,
      label: p.label,
      x: -60,
      y: subcircuitPinY(i, sub.inputs.length),
    })),
    outputs: sub.outputs.map((p, i) => ({
      name: p.name,
      label: p.label,
      x: 60,
      y: subcircuitPinY(i, sub.outputs.length),
    })),
    initState: noState,
    evaluate: () => ({ out: [] }),
  };
}

export const PALETTE_ORDER: CompType[] = [
  'SWITCH', 'BUTTON', 'CLOCK',
  'AND', 'OR', 'NOT', 'NAND', 'NOR', 'XOR', 'XNOR',
  'DFF',
  'LED', 'HEX',
  'NOTE',
];

export const DEFAULT_CLOCK_HALF = 20;
