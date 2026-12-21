import { circuitBuilder } from '../engine/builder';
import type { Circuit } from '../engine/types';

export function halfAdder(): Circuit {
  const b = circuitBuilder();
  const A = b.add('SWITCH', 100, 120, { label: 'A' }, 'A');
  const B = b.add('SWITCH', 100, 240, { label: 'B' }, 'B');
  const x = b.add('XOR', 260, 140, undefined, 'xor');
  const a = b.add('AND', 260, 240, undefined, 'and');
  const S = b.add('LED', 420, 140, { label: 'Tổng (S)' }, 'S');
  const C = b.add('LED', 420, 240, { label: 'Nhớ (C)' }, 'C');
  b.wire(A, 'out0', x, 'in0');
  b.wire(B, 'out0', x, 'in1');
  b.wire(A, 'out0', a, 'in0');
  b.wire(B, 'out0', a, 'in1');
  b.wire(x, 'out0', S, 'in0');
  b.wire(a, 'out0', C, 'in0');
  return b.build();
}

export function fullAdder(): Circuit {
  const b = circuitBuilder();
  const A = b.add('SWITCH', 80, 100, { label: 'A' }, 'A');
  const B = b.add('SWITCH', 80, 200, { label: 'B' }, 'B');
  const Cin = b.add('SWITCH', 80, 320, { label: 'Cin' }, 'Cin');
  const x1 = b.add('XOR', 230, 150, undefined, 'xor1');
  const x2 = b.add('XOR', 400, 200, undefined, 'xor2');
  const a1 = b.add('AND', 230, 380, undefined, 'and1');
  const a2 = b.add('AND', 400, 300, undefined, 'and2');
  const o = b.add('OR', 560, 340, undefined, 'or');
  const S = b.add('LED', 700, 200, { label: 'Tổng (S)' }, 'S');
  const Co = b.add('LED', 700, 340, { label: 'Nhớ (Cout)' }, 'Cout');
  b.wire(A, 'out0', x1, 'in0');
  b.wire(B, 'out0', x1, 'in1');
  b.wire(x1, 'out0', x2, 'in0');
  b.wire(Cin, 'out0', x2, 'in1');
  b.wire(x2, 'out0', S, 'in0');
  b.wire(A, 'out0', a1, 'in0');
  b.wire(B, 'out0', a1, 'in1');
  b.wire(x1, 'out0', a2, 'in0');
  b.wire(Cin, 'out0', a2, 'in1');
  b.wire(a2, 'out0', o, 'in0');
  b.wire(a1, 'out0', o, 'in1');
  b.wire(o, 'out0', Co, 'in0');
  return b.build();
}

export function srLatch(): Circuit {
  const b = circuitBuilder();
  const R = b.add('BUTTON', 100, 110, { label: 'R (Reset)' }, 'R');
  const S = b.add('BUTTON', 100, 290, { label: 'S (Set)' }, 'S');
  const n1 = b.add('NOR', 280, 130, undefined, 'nor1');
  const n2 = b.add('NOR', 280, 270, undefined, 'nor2');
  const Q = b.add('LED', 460, 130, { label: 'Q' }, 'Q');
  const Qn = b.add('LED', 460, 270, { label: 'Q̄' }, 'Qn');
  b.wire(R, 'out0', n1, 'in0');
  b.wire(n2, 'out0', n1, 'in1');
  b.wire(n1, 'out0', n2, 'in0');
  b.wire(S, 'out0', n2, 'in1');
  b.wire(n1, 'out0', Q, 'in0');
  b.wire(n2, 'out0', Qn, 'in0');
  return b.build();
}

export function counter4(): Circuit {
  const b = circuitBuilder();
  const clk = b.add('CLOCK', 60, 240, { label: 'Clock', half: 20 }, 'clk');
  const hex = b.add('HEX', 820, 240, { label: 'Giá trị' }, 'hex');
  let prevClk: [string, string] = [clk, 'out0'];
  for (let i = 0; i < 4; i++) {
    const x = 200 + i * 150;
    const ff = b.add('DFF', x, 240, { label: `Bit ${i}` }, `ff${i}`);
    const led = b.add('LED', x + 40, 110, { label: `Q${i}` }, `led${i}`);
    b.wire(prevClk[0], prevClk[1], ff, 'in1');
    b.wire(ff, 'out1', ff, 'in0');
    b.wire(ff, 'out0', led, 'in0');
    b.wire(ff, 'out0', hex, `in${i}`);
    prevClk = [ff, 'out1'];
  }
  return b.build();
}

export function hexDecoder(): Circuit {
  const b = circuitBuilder();
  const hex = b.add('HEX', 360, 200, { label: 'Hiển thị' }, 'hex');
  for (let i = 0; i < 4; i++) {
    const sw = b.add('SWITCH', 120, 110 + i * 60, { label: `Bit ${i} (=${1 << i})` }, `b${i}`);
    b.wire(sw, 'out0', hex, `in${i}`);
  }
  return b.build();
}

export const EXAMPLES: { key: string; name: string; make: () => Circuit }[] = [
  { key: 'half-adder', name: 'Bộ cộng bán phần (Half Adder)', make: halfAdder },
  { key: 'full-adder', name: 'Bộ cộng toàn phần (Full Adder)', make: fullAdder },
  { key: 'sr-latch', name: 'Chốt SR từ cổng NOR', make: srLatch },
  { key: 'counter4', name: 'Bộ đếm 4-bit (D Flip-Flop)', make: counter4 },
  { key: 'hex', name: 'Giải mã LED 7 đoạn', make: hexDecoder },
];
