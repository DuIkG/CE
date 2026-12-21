import { describe, expect, it } from 'vitest';
import { circuitBuilder } from './builder';
import { clampGateInputs, MAX_GATE_INPUTS, MIN_GATE_INPUTS } from './components';
import { Simulator, OSCILLATION_LIMIT } from './simulator';
import { generateTruthTable } from './truthTable';
import type { CompType, Signal } from './types';
import { counter4, fullAdder, halfAdder, srLatch } from '../examples';
import { useCircuit } from '../store/circuitStore';

function gateCircuit(type: CompType) {
  const b = circuitBuilder();
  b.add('SWITCH', 0, 0, {}, 'A');
  b.add('SWITCH', 0, 50, {}, 'B');
  b.add(type, 100, 0, {}, 'g');
  b.add('LED', 200, 0, {}, 'L');
  b.wire('A', 'out0', 'g', 'in0');
  if (type !== 'NOT') b.wire('B', 'out0', 'g', 'in1');
  b.wire('g', 'out0', 'L', 'in0');
  const sim = new Simulator();
  sim.load(b.build());
  return sim;
}

function evalWith(sim: Simulator, inputs: Record<string, boolean>, out: string): Signal {
  for (const [id, on] of Object.entries(inputs)) sim.setSwitch(id, on);
  sim.runUntilStable();
  return sim.getPin(out, 'in0');
}

describe('cổng logic', () => {
  const tables: Record<string, Signal[]> = {
    // thứ tự: 00, 01, 10, 11 (A,B)
    AND: [0, 0, 0, 1],
    OR: [0, 1, 1, 1],
    NAND: [1, 1, 1, 0],
    NOR: [1, 0, 0, 0],
    XOR: [0, 1, 1, 0],
    XNOR: [1, 0, 0, 1],
  };
  for (const [type, expected] of Object.entries(tables)) {
    it(`${type} đúng bảng chân trị`, () => {
      const sim = gateCircuit(type as CompType);
      const got = [0, 1, 2, 3].map((i) => evalWith(sim, { A: !!(i & 2), B: !!(i & 1) }, 'L'));
      expect(got).toEqual(expected);
    });
  }
  it('NOT đảo tín hiệu', () => {
    const sim = gateCircuit('NOT');
    expect(evalWith(sim, { A: false }, 'L')).toBe(1);
    expect(evalWith(sim, { A: true }, 'L')).toBe(0);
  });
  it('đầu vào thả nổi cho X, nhưng AND với 0 vẫn ra 0', () => {
    const b = circuitBuilder();
    b.add('SWITCH', 0, 0, {}, 'A');
    b.add('AND', 100, 0, {}, 'g');
    b.add('LED', 200, 0, {}, 'L');
    b.wire('A', 'out0', 'g', 'in0');
    b.wire('g', 'out0', 'L', 'in0');
    const sim = new Simulator();
    sim.load(b.build());
    expect(evalWith(sim, { A: false }, 'L')).toBe(0);
    expect(evalWith(sim, { A: true }, 'L')).toBe('X');
  });
});

describe('độ trễ lan truyền', () => {
  it('tín hiệu qua mỗi tầng mất 1 tick', () => {
    const b = circuitBuilder();
    b.add('SWITCH', 0, 0, {}, 'A');
    b.add('NOT', 0, 0, {}, 'n1');
    b.add('NOT', 0, 0, {}, 'n2');
    b.add('LED', 0, 0, {}, 'L');
    b.wire('A', 'out0', 'n1', 'in0');
    b.wire('n1', 'out0', 'n2', 'in0');
    b.wire('n2', 'out0', 'L', 'in0');
    const sim = new Simulator();
    sim.load(b.build());
    sim.runUntilStable();
    expect(sim.getPin('L', 'in0')).toBe(0);
    sim.setSwitch('A', true);
    sim.tick(); // switch -> 1
    expect(sim.getPin('n1', 'in0')).toBe(1);
    expect(sim.getPin('L', 'in0')).toBe(0);
    sim.tick(); // n1 -> 0
    expect(sim.getPin('L', 'in0')).toBe(0);
    sim.tick(); // n2 -> 1
    expect(sim.getPin('L', 'in0')).toBe(1);
  });
});

describe('mạch mẫu', () => {
  it('Half Adder', () => {
    const sim = new Simulator();
    sim.load(halfAdder());
    for (let i = 0; i < 4; i++) {
      const a = !!(i & 2), b = !!(i & 1);
      evalWith(sim, { A: a, B: b }, 'S');
      const sum = +a + +b;
      expect(sim.getPin('S', 'in0')).toBe(sum & 1);
      expect(sim.getPin('C', 'in0')).toBe(sum >> 1);
    }
  });

  it('Full Adder', () => {
    const sim = new Simulator();
    sim.load(fullAdder());
    for (let i = 0; i < 8; i++) {
      const a = !!(i & 4), b = !!(i & 2), c = !!(i & 1);
      evalWith(sim, { A: a, B: b, Cin: c }, 'S');
      const sum = +a + +b + +c;
      expect(sim.getPin('S', 'in0')).toBe(sum & 1);
      expect(sim.getPin('Cout', 'in0')).toBe(sum >> 1);
    }
  });

  it('SR Latch giữ trạng thái', () => {
    const sim = new Simulator();
    sim.load(srLatch());
    sim.runUntilStable();
    expect(sim.getPin('Q', 'in0')).toBe('X'); // chưa set/reset
    sim.setButton('S', true);
    sim.runUntilStable();
    sim.setButton('S', false);
    sim.runUntilStable();
    expect(sim.getPin('Q', 'in0')).toBe(1);
    expect(sim.getPin('Qn', 'in0')).toBe(0);
    sim.setButton('R', true);
    sim.runUntilStable();
    sim.setButton('R', false);
    sim.runUntilStable();
    expect(sim.getPin('Q', 'in0')).toBe(0);
    expect(sim.getPin('Qn', 'in0')).toBe(1);
  });

  it('Bộ đếm 4-bit đếm 0 → 15 rồi quay về 0', () => {
    const sim = new Simulator();
    sim.load(counter4());
    const seen: (number | null)[] = [];
    let prevClk = sim.getPin('ff0', 'in1');
    for (let t = 0; t < 40 * 18; t++) {
      sim.tick();
      const clk = sim.getPin('ff0', 'in1');
      if (prevClk === 1 && clk === 0) seen.push(sim.getHexValue('hex')); // lấy mẫu ở cạnh xuống
      prevClk = clk;
    }
    expect(seen.slice(0, 17)).toEqual([...Array.from({ length: 16 }, (_, i) => (i + 1) % 16), 1]);
  });
});

describe('D Flip-Flop', () => {
  it('chỉ lưu D tại cạnh lên của CLK', () => {
    const b = circuitBuilder();
    b.add('SWITCH', 0, 0, {}, 'D');
    b.add('SWITCH', 0, 0, {}, 'C');
    b.add('DFF', 0, 0, {}, 'ff');
    b.add('LED', 0, 0, {}, 'Q');
    b.wire('D', 'out0', 'ff', 'in0');
    b.wire('C', 'out0', 'ff', 'in1');
    b.wire('ff', 'out0', 'Q', 'in0');
    const sim = new Simulator();
    sim.load(b.build());
    sim.runUntilStable();
    expect(evalWith(sim, { D: true }, 'Q')).toBe(0); // chưa có cạnh lên
    expect(evalWith(sim, { C: true }, 'Q')).toBe(1); // cạnh lên -> Q = 1
    expect(evalWith(sim, { D: false }, 'Q')).toBe(1); // giữ
    expect(evalWith(sim, { C: false }, 'Q')).toBe(1); // cạnh xuống: giữ
    expect(evalWith(sim, { C: true }, 'Q')).toBe(0); // cạnh lên -> Q = 0
  });
});

describe('dao động', () => {
  it('cổng NOT tự nối vào chính nó được phát hiện', () => {
    const b = circuitBuilder();
    b.add('SWITCH', 0, 0, {}, 'A');
    b.add('NAND', 0, 0, {}, 'g');
    b.wire('A', 'out0', 'g', 'in0');
    b.wire('g', 'out0', 'g', 'in1');
    const sim = new Simulator();
    sim.load(b.build());
    sim.runUntilStable();
    sim.setSwitch('A', true); // NAND(1, Q) = NOT Q -> dao động
    for (let i = 0; i < OSCILLATION_LIMIT + 10; i++) sim.tick();
    expect(sim.oscillating).toBe(true);
    sim.setSwitch('A', false); // NAND(0, x) = 1 -> ổn định
    sim.runUntilStable();
    expect(sim.oscillating).toBe(false);
    expect(sim.isStable()).toBe(true);
  });

  it('nhiều nguồn lái xung đột cho X', () => {
    const b = circuitBuilder();
    b.add('SWITCH', 0, 0, { on: true }, 'A');
    b.add('SWITCH', 0, 0, {}, 'B');
    b.add('LED', 0, 0, {}, 'L');
    b.wire('A', 'out0', 'L', 'in0');
    b.wire('B', 'out0', 'L', 'in0');
    const sim = new Simulator();
    sim.load(b.build());
    sim.runUntilStable();
    expect(sim.getPin('L', 'in0')).toBe('X');
    expect(sim.isPinConflict('L', 'in0')).toBe(true);
  });
});

describe('nạp lại mạch', () => {
  it('giữ trạng thái linh kiện khi sửa mạch', () => {
    const sim = new Simulator();
    sim.load(srLatch());
    sim.setButton('S', true);
    sim.runUntilStable();
    sim.setButton('S', false);
    sim.runUntilStable();
    const sim2 = new Simulator();
    sim2.load(srLatch(), sim);
    sim2.runUntilStable();
    expect(sim2.getPin('Q', 'in0')).toBe(1);
  });
});

describe('cổng nhiều đầu vào (2..8)', () => {
  function multiGate(type: CompType, n: number) {
    const b = circuitBuilder();
    for (let i = 0; i < n; i++) b.add('SWITCH', 0, i * 40, { label: `X${i}` }, `X${i}`);
    b.add(type, 150, 60, { inputs: n }, 'g');
    b.add('LED', 300, 60, { label: 'Y' }, 'Y');
    for (let i = 0; i < n; i++) b.wire(`X${i}`, 'out0', 'g', `in${i}`);
    b.wire('g', 'out0', 'Y', 'in0');
    return b.build();
  }

  it('giới hạn số đầu vào trong khoảng 2..8 (mặc định 2)', () => {
    expect(clampGateInputs(undefined)).toBe(2);
    expect(clampGateInputs(1)).toBe(MIN_GATE_INPUTS);
    expect(clampGateInputs(12)).toBe(MAX_GATE_INPUTS);
    expect(clampGateInputs(5)).toBe(5);
  });

  it('AND/OR/NAND/NOR/XOR/XNOR 3 đầu vào cho bảng chân trị chính xác', () => {
    const specs: Array<[CompType, (bits: number[]) => 0 | 1]> = [
      ['AND', (bs) => (bs.every((x) => x === 1) ? 1 : 0)],
      ['OR', (bs) => (bs.some((x) => x === 1) ? 1 : 0)],
      ['NAND', (bs) => (bs.every((x) => x === 1) ? 0 : 1)],
      ['NOR', (bs) => (bs.some((x) => x === 1) ? 0 : 1)],
      ['XOR', (bs) => (bs.reduce((a, x) => a ^ x, 0) as 0 | 1)],
      ['XNOR', (bs) => ((bs.reduce((a, x) => a ^ x, 0) ^ 1) as 0 | 1)],
    ];
    for (const [type, expected] of specs) {
      const res = generateTruthTable(multiGate(type, 3));
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      expect(res.rows).toHaveLength(8);
      for (const row of res.rows) {
        expect(row.outputs[0]).toBe(expected(row.inputs));
      }
    }
  });

  it('AND và NAND 8 đầu vào hoạt động đúng (tương đương IC 74LS30)', () => {
    const sim = new Simulator();
    sim.load(multiGate('NAND', 8));
    const allOn = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`X${i}`, true]));
    expect(evalWith(sim, allOn, 'Y')).toBe(0);
    expect(evalWith(sim, { X7: false }, 'Y')).toBe(1);
  });

  it('xử lý đúng giá trị X và giá trị trội trên cổng nhiều đầu vào', () => {
    const b = circuitBuilder();
    b.add('SWITCH', 0, 0, {}, 'A');
    b.add('SWITCH', 0, 40, {}, 'B');
    b.add('AND', 120, 20, { inputs: 4 }, 'g'); // in2, in3 thả nổi (X)
    b.add('LED', 240, 20, {}, 'L');
    b.wire('A', 'out0', 'g', 'in0');
    b.wire('B', 'out0', 'g', 'in1');
    b.wire('g', 'out0', 'L', 'in0');
    const sim = new Simulator();
    sim.load(b.build());
    expect(evalWith(sim, { A: false, B: true }, 'L')).toBe(0);
    expect(evalWith(sim, { A: true, B: true }, 'L')).toBe('X');
  });

  it('giảm số đầu vào tự động xoá dây nối vào chân không còn tồn tại', () => {
    useCircuit.getState().loadCircuit(multiGate('AND', 4));
    expect(useCircuit.getState().circuit.wires).toHaveLength(5);
    useCircuit.getState().updateProps('g', { inputs: 2 });
    const c = useCircuit.getState().circuit;
    expect(c.components.find((k) => k.id === 'g')?.props?.inputs).toBe(2);
    expect(c.wires).toHaveLength(3); // chỉ còn X0->in0, X1->in1, g->Y
  });
});
