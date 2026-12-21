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
  width?: number;
}

export interface EvalResult {
  out: Signal[];
  outBus?: Signal[][];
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
  evaluate: (inp: Signal[], state: any, props: CompProps, inBus?: Signal[][]) => EvalResult;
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

export function clampSplitterWidth(w?: number): 4 | 8 {
  return w === 8 ? 8 : 4;
}

export function clampBusWidth(w?: number): 1 | 4 | 8 {
  return w === 4 ? 4 : w === 8 ? 8 : 1;
}

export function clampMuxSelBits(s?: number): 1 | 2 {
  return s === 2 ? 2 : 1;
}

export function clampDecoderBits(b?: number): 2 | 3 {
  return b === 3 ? 3 : 2;
}

export function normalizeRamMem(mem?: number[]): number[] {
  return Array.from({ length: 16 }, (_, i) => {
    const v = mem?.[i];
    return typeof v === 'number' && Number.isFinite(v) ? (Math.trunc(v) & 0xf) : 0;
  });
}

/** Định dạng bus tín hiệu (LSB-first) sang chuỗi hex ('0x0'..'0xFF' hoặc 'X'). */
export function formatBusHex(bits: Signal[], conflict = false): string {
  if (conflict || bits.length === 0 || bits.some((b) => b === 'X')) return 'X';
  let val = 0;
  for (let i = 0; i < bits.length; i++) {
    if (bits[i] === 1) val |= 1 << i;
  }
  return '0x' + val.toString(16).toUpperCase();
}

export function formatBusBinary(bits: Signal[]): string {
  return [...bits].reverse().map((b) => (b === 'X' ? 'X' : String(b))).join('');
}

function bits4ToNum(bits: Signal[]): number | null {
  if (bits.length < 4) return null;
  let val = 0;
  for (let i = 0; i < 4; i++) {
    const b = bits[i];
    if (b !== 0 && b !== 1) return null;
    if (b === 1) val |= 1 << i;
  }
  return val;
}

function numToBits4(n: number): Signal[] {
  return [
    (n & 1) !== 0 ? 1 : 0,
    (n & 2) !== 0 ? 1 : 0,
    (n & 4) !== 0 ? 1 : 0,
    (n & 8) !== 0 ? 1 : 0,
  ];
}

function makeSplitterPins(mode: 'split' | 'merge', width: 4 | 8): { inputs: PinDef[]; outputs: PinDef[]; h: number } {
  const bitPins: PinDef[] = Array.from({ length: width }, (_, i) => ({
    name: mode === 'split' ? `out${i}` : `in${i}`,
    label: `b${i}`,
    x: mode === 'split' ? 40 : -40,
    y: subcircuitPinY(i, width),
    width: 1,
  }));
  const busPin: PinDef = {
    name: mode === 'split' ? 'in0' : 'out0',
    label: `${width}b`,
    x: mode === 'split' ? -40 : 40,
    y: 0,
    width,
  };
  return {
    inputs: mode === 'split' ? [busPin] : bitPins,
    outputs: mode === 'split' ? bitPins : [busPin],
    h: Math.max(80, width * 20 + 10),
  };
}

function makeMuxPins(width: 1 | 4 | 8, selBits: 1 | 2): { inputs: PinDef[]; outputs: PinDef[]; h: number } {
  const dataCount = selBits === 2 ? 4 : 2;
  const totalIn = dataCount + selBits;
  const inputs: PinDef[] = [];
  for (let i = 0; i < dataCount; i++) {
    inputs.push({
      name: `d${i}`,
      label: `D${i}`,
      x: -40,
      y: subcircuitPinY(i, totalIn),
      width,
    });
  }
  if (selBits === 1) {
    inputs.push({
      name: 'sel',
      label: 'S',
      x: -40,
      y: subcircuitPinY(dataCount, totalIn),
      width: 1,
    });
  } else {
    inputs.push({
      name: 'sel0',
      label: 'S0',
      x: -40,
      y: subcircuitPinY(dataCount, totalIn),
      width: 1,
    });
    inputs.push({
      name: 'sel1',
      label: 'S1',
      x: -40,
      y: subcircuitPinY(dataCount + 1, totalIn),
      width: 1,
    });
  }
  const outputs: PinDef[] = [{ name: 'y', label: 'Y', x: 40, y: 0, width }];
  return { inputs, outputs, h: Math.max(60, totalIn * 20 + 10) };
}

function makeDecoderPins(bits: 2 | 3, useEnable: boolean): { inputs: PinDef[]; outputs: PinDef[]; h: number } {
  const outCount = 1 << bits;
  const inCount = bits + (useEnable ? 1 : 0);
  const inputs: PinDef[] = [];
  for (let i = 0; i < bits; i++) {
    inputs.push({
      name: `s${i}`,
      label: `S${i}`,
      x: -40,
      y: subcircuitPinY(i, inCount),
      width: 1,
    });
  }
  if (useEnable) {
    inputs.push({
      name: 'en',
      label: 'EN',
      x: -40,
      y: subcircuitPinY(bits, inCount),
      width: 1,
    });
  }
  const outputs: PinDef[] = Array.from({ length: outCount }, (_, i) => ({
    name: `y${i}`,
    label: `Y${i}`,
    x: 40,
    y: subcircuitPinY(i, outCount),
    width: 1,
  }));
  return { inputs, outputs, h: Math.max(80, Math.max(inCount, outCount) * 20 + 10) };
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
  CONST: {
    type: 'CONST',
    name: 'Hằng số',
    description: 'Xuất hằng số cố định 0 hoặc 1',
    category: 'input',
    w: 40,
    h: 40,
    inputs: [],
    outputs: [{ name: 'out0', x: 30, y: 0, width: 1 }],
    initState: (p) => ({ value: (p.value === 1 ? 1 : 0) as 0 | 1 }),
    evaluate: (_i, s, p) => {
      const v: 0 | 1 = s?.value !== undefined ? (s.value === 1 ? 1 : 0) : p.value === 1 ? 1 : 0;
      return { out: [v], outBus: [[v]] };
    },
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
  MUX: {
    type: 'MUX',
    name: 'Bộ dồn kênh (MUX)',
    description: 'Chọn một trong các đầu vào dữ liệu theo chân chọn S',
    category: 'gate',
    w: 60,
    ...makeMuxPins(1, 1),
    initState: noState,
    evaluate: (inp, _s, props, inBus) => {
      const w = clampBusWidth(props.width);
      const selBits = clampMuxSelBits(props.selBits);
      const dataCount = selBits === 2 ? 4 : 2;
      const s0 = inp[dataCount] ?? 'X';
      const s1 = selBits === 2 ? (inp[dataCount + 1] ?? 'X') : 0;
      if (s0 === 'X' || (selBits === 2 && s1 === 'X')) {
        return { out: ['X'], outBus: [Array(w).fill('X') as Signal[]] };
      }
      const idx = (s0 === 1 ? 1 : 0) | (selBits === 2 && s1 === 1 ? 2 : 0);
      const raw = inBus?.[idx] ?? [inp[idx] ?? 'X'];
      const bus: Signal[] = Array.from({ length: w }, (_, b) => raw[b] ?? 'X');
      return { out: [bus[0] ?? 'X'], outBus: [bus] };
    },
  },
  DECODER: {
    type: 'DECODER',
    name: 'Bộ giải mã (Decoder)',
    description: 'Giải mã nhị phân sang đầu ra one-hot',
    category: 'gate',
    w: 60,
    ...makeDecoderPins(2, false),
    initState: noState,
    evaluate: (inp, _s, props) => {
      const bits = clampDecoderBits(props.bits);
      const useEnable = !!props.useEnable;
      const outCount = 1 << bits;
      if (useEnable) {
        const en = inp[bits] ?? 'X';
        if (en === 0) return { out: Array(outCount).fill(0) as Signal[] };
        if (en === 'X') return { out: Array(outCount).fill('X') as Signal[] };
      }
      let idx = 0;
      for (let i = 0; i < bits; i++) {
        const s = inp[i] ?? 'X';
        if (s === 'X') return { out: Array(outCount).fill('X') as Signal[] };
        if (s === 1) idx |= 1 << i;
      }
      const out: Signal[] = Array.from({ length: outCount }, (_, k) => (k === idx ? 1 : 0));
      return { out };
    },
  },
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
  REG4: {
    type: 'REG4',
    name: 'Thanh ghi 4-bit',
    description: 'Lưu 4 bit D tại cạnh lên của CLK khi EN ≠ 0; RST=1 xoá về 0',
    category: 'seq',
    w: 70,
    h: 90,
    inputs: [
      { name: 'D', label: 'D', x: -45, y: -30, width: 4 },
      { name: 'CLK', label: 'CLK', x: -45, y: -10, width: 1 },
      { name: 'EN', label: 'EN', x: -45, y: 10, width: 1 },
      { name: 'RST', label: 'RST', x: -45, y: 30, width: 1 },
    ],
    outputs: [{ name: 'Q', label: 'Q', x: 45, y: 0, width: 4 }],
    initState: () => ({ q: [0, 0, 0, 0] as Signal[], prevClk: 'X' as Signal }),
    evaluate: (inp, s, _props, inBus) => {
      const dRaw = inBus?.[0] ?? [inp[0] ?? 'X', 'X', 'X', 'X'];
      const dBus: Signal[] = Array.from({ length: 4 }, (_, i) => dRaw[i] ?? 'X');
      const clk = inp[1] ?? 'X';
      const en = inp[2] ?? 'X';
      const rst = inp[3] ?? 'X';
      let q: Signal[] = Array.isArray(s?.q) && s.q.length === 4 ? [...s.q] : [0, 0, 0, 0];
      const prevClk: Signal = s?.prevClk ?? 'X';
      if (rst === 1) {
        q = [0, 0, 0, 0];
      } else if (prevClk === 0 && clk === 1 && en !== 0) {
        q = dBus;
      }
      return {
        out: [q[0] ?? 0],
        outBus: [q],
        state: { q, prevClk: clk },
      };
    },
  },
  RAM: {
    type: 'RAM',
    name: 'RAM 16×4',
    description: 'Bộ nhớ 16 ô 4-bit (đọc tổ hợp, ghi ở cạnh lên CLK khi WE=1)',
    category: 'seq',
    w: 90,
    h: 90,
    inputs: [
      { name: 'ADDR', label: 'ADDR', x: -55, y: -30, width: 4 },
      { name: 'DIN', label: 'DIN', x: -55, y: -10, width: 4 },
      { name: 'WE', label: 'WE', x: -55, y: 10, width: 1 },
      { name: 'CLK', label: 'CLK', x: -55, y: 30, width: 1 },
    ],
    outputs: [{ name: 'DOUT', label: 'DOUT', x: 55, y: 0, width: 4 }],
    initState: (p) => ({ mem: normalizeRamMem(p.mem), prevClk: 'X' as Signal }),
    evaluate: (inp, s, props, inBus) => {
      const addrBus = inBus?.[0] ?? [];
      const dinBus = inBus?.[1] ?? [];
      const we = inp[2] ?? 'X';
      const clk = inp[3] ?? 'X';
      const prevClk: Signal = s?.prevClk ?? 'X';
      const mem: number[] =
        Array.isArray(s?.mem) && s.mem.length === 16 ? [...s.mem] : normalizeRamMem(props.mem);
      const addr = bits4ToNum(addrBus);
      if (prevClk === 0 && clk === 1 && we === 1 && addr !== null) {
        const din = bits4ToNum(dinBus);
        if (din !== null) mem[addr] = din & 0xf;
      }
      const dout: Signal[] =
        addr === null ? ['X', 'X', 'X', 'X'] : numToBits4(mem[addr] & 0xf);
      return {
        out: [dout[0]],
        outBus: [dout],
        state: { mem, prevClk: clk },
      };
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
  SPLITTER: {
    type: 'SPLITTER',
    name: 'Chia / Gộp Bus',
    description: 'Tách bus 4/8-bit thành từng bit hoặc gộp bit thành bus',
    category: 'util',
    w: 60,
    ...makeSplitterPins('split', 4),
    initState: noState,
    evaluate: (inp, _s, props, inBus) => {
      const mode = props.mode === 'merge' ? 'merge' : 'split';
      const w = clampSplitterWidth(props.width);
      if (mode === 'split') {
        const bus = inBus?.[0] ?? [inp[0] ?? 'X'];
        const out: Signal[] = Array.from({ length: w }, (_, i) => bus[i] ?? 'X');
        return { out, outBus: out.map((b) => [b]) };
      }
      const bus: Signal[] = Array.from({ length: w }, (_, i) => inp[i] ?? 'X');
      return { out: [bus[0] ?? 'X'], outBus: [bus] };
    },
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
    if (inst.type === 'SPLITTER') {
      const mode = inst.props?.mode === 'merge' ? 'merge' : 'split';
      const width = clampSplitterWidth(inst.props?.width);
      return { ...base, ...makeSplitterPins(mode, width) };
    }
    if (inst.type === 'MUX') {
      const width = clampBusWidth(inst.props?.width);
      const selBits = clampMuxSelBits(inst.props?.selBits);
      return { ...base, ...makeMuxPins(width, selBits) };
    }
    if (inst.type === 'DECODER') {
      const bits = clampDecoderBits(inst.props?.bits);
      const useEnable = !!inst.props?.useEnable;
      return { ...base, ...makeDecoderPins(bits, useEnable) };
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
  'SWITCH', 'BUTTON', 'CLOCK', 'CONST',
  'AND', 'OR', 'NOT', 'NAND', 'NOR', 'XOR', 'XNOR',
  'MUX', 'DECODER',
  'DFF', 'REG4', 'RAM',
  'LED', 'HEX',
  'SPLITTER', 'NOTE',
];

export const DEFAULT_CLOCK_HALF = 20;
