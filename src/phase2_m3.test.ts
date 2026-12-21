import { beforeEach, describe, expect, it } from 'vitest';
import { circuitBuilder } from './engine/builder';
import { formatBusBinary, formatBusHex } from './engine/components';
import { Simulator } from './engine/simulator';
import { generateTruthTable } from './engine/truthTable';
import {
  emptyCircuit,
  type Circuit,
  type Signal,
  type SubcircuitDef,
} from './engine/types';
import { parseCircuit, useCircuit } from './store/circuitStore';

function resetStore() {
  const state = useCircuit.getState();
  for (const id of Object.keys(state.icLibrary)) {
    state.deleteSubcircuit(id);
  }
  state.loadCircuit(emptyCircuit());
}

function wire4BitInputs(
  b: ReturnType<typeof circuitBuilder>,
  prefix: string,
  yStart: number,
  targetComp: string,
  targetPin: string,
  splitterId: string,
): string[] {
  const swIds: string[] = [];
  b.add('SPLITTER', 160, yStart + 30, { mode: 'merge', width: 4 }, splitterId);
  for (let i = 0; i < 4; i++) {
    const sw = b.add('SWITCH', 60, yStart + i * 20, { label: `${prefix}${i}`, on: false }, `${prefix}${i}`);
    swIds.push(sw);
    b.wire(sw, 'out0', splitterId, `in${i}`);
  }
  b.wire(splitterId, 'out0', targetComp, targetPin);
  return swIds;
}

function setSwitchesFromInt(sim: Simulator, swIds: string[], val: number): void {
  for (let i = 0; i < swIds.length; i++) {
    sim.setSwitch(swIds[i], ((val >> i) & 1) === 1);
  }
}

describe('M3. CONST, SPLITTER, Bus Hex & Upper-Bit Dirty Propagation', () => {
  it('simulates CONST 0/1, supports setConst & load prop updates, and excludes CONST from truthTable inputs', () => {
    const b = circuitBuilder();
    const c0 = b.add('CONST', 80, 100, { value: 0 }, 'c0');
    const c1 = b.add('CONST', 80, 180, { value: 1 }, 'c1');
    const led0 = b.add('LED', 220, 100, { label: 'L0' }, 'led0');
    const led1 = b.add('LED', 220, 180, { label: 'L1' }, 'led1');
    b.wire(c0, 'out0', led0, 'in0');
    b.wire(c1, 'out0', led1, 'in0');

    const circuit = b.build();
    const sim = new Simulator();
    sim.load(circuit);
    sim.runUntilStable(50);

    expect(sim.errors).toEqual([]);
    expect(sim.getPin(c0, 'out0')).toBe(0);
    expect(sim.getPin(led0, 'in0')).toBe(0);
    expect(sim.getPin(c1, 'out0')).toBe(1);
    expect(sim.getPin(led1, 'in0')).toBe(1);

    // Live setConst updates output
    sim.setConst(c0, 1);
    sim.runUntilStable(50);
    expect(sim.getPin(led0, 'in0')).toBe(1);

    // Reloading with changed props.value invalidates old state and reflects new value
    const updatedCircuit: Circuit = {
      ...circuit,
      components: circuit.components.map((k) =>
        k.id === c1 ? { ...k, props: { value: 0 } } : k,
      ),
    };
    sim.load(updatedCircuit, sim);
    sim.runUntilStable(50);
    expect(sim.getPin(led1, 'in0')).toBe(0);

    // CONST-only circuit has no SWITCH/BUTTON inputs for truth table
    const ttOnlyConst = generateTruthTable(circuit);
    expect(ttOnlyConst.ok).toBe(false);
    if (!ttOnlyConst.ok) {
      expect(ttOnlyConst.errorCode).toBe('NO_INPUTS');
    }

    // Circuit with SWITCH A + CONST 1 -> AND -> LED has only 1 truth table input (A)
    const ab = circuitBuilder();
    const swA = ab.add('SWITCH', 60, 100, { label: 'A' }, 'swA');
    const cHigh = ab.add('CONST', 60, 180, { value: 1 }, 'cHigh');
    const gate = ab.add('AND', 200, 140, undefined, 'and1');
    const outLed = ab.add('LED', 340, 140, { label: 'Y' }, 'outLed');
    ab.wire(swA, 'out0', gate, 'in0');
    ab.wire(cHigh, 'out0', gate, 'in1');
    ab.wire(gate, 'out0', outLed, 'in0');

    const ttMixed = generateTruthTable(ab.build());
    expect(ttMixed.ok).toBe(true);
    if (ttMixed.ok) {
      expect(ttMixed.inputs).toHaveLength(1);
      expect(ttMixed.inputs[0].compId).toBe('swA');
      expect(ttMixed.rows).toEqual([
        { inputs: [0], outputs: [0], hasConflict: false },
        { inputs: [1], outputs: [1], hasConflict: false },
      ]);
    }
  });

  it('round-trips 4-bit and 8-bit merge -> bus -> split, formats hex/binary, and propagates upper-bit changes when bit 0 stays 0', () => {
    // 4-bit round-trip + upper-bit dirty propagation
    const b4 = circuitBuilder();
    const sw4: string[] = [];
    const merge4 = b4.add('SPLITTER', 180, 140, { mode: 'merge', width: 4 }, 'm4');
    const split4 = b4.add('SPLITTER', 320, 140, { mode: 'split', width: 4 }, 's4');
    const leds4: string[] = [];
    for (let i = 0; i < 4; i++) {
      const sw = b4.add('SWITCH', 60, 80 + i * 40, { label: `b${i}`, on: false }, `sw${i}`);
      const led = b4.add('LED', 440, 80 + i * 40, { label: `L${i}` }, `led${i}`);
      sw4.push(sw);
      leds4.push(led);
      b4.wire(sw, 'out0', merge4, `in${i}`);
      b4.wire(split4, `out${i}`, led, 'in0');
    }
    b4.wire(merge4, 'out0', split4, 'in0');

    const sim4 = new Simulator();
    sim4.load(b4.build());
    sim4.runUntilStable(50);

    expect(sim4.errors).toEqual([]);
    expect(sim4.getPinWidth(merge4, 'out0')).toBe(4);
    expect(sim4.getPinBus(split4, 'in0')).toEqual([0, 0, 0, 0]);
    expect(formatBusHex(sim4.getPinBus(merge4, 'out0'))).toBe('0x0');

    // Change ONLY bit 3 (MSB) to 1 while bit 0 stays 0 -> 0b1000 (0x8)
    sim4.setSwitch(sw4[3], true);
    sim4.runUntilStable(50);
    expect(sim4.getPinBus(split4, 'in0')).toEqual([0, 0, 0, 1]);
    expect(formatBusHex(sim4.getPinBus(split4, 'in0'))).toBe('0x8');
    expect(formatBusBinary(sim4.getPinBus(split4, 'in0'))).toBe('1000');
    expect(sim4.getPin(leds4[0], 'in0')).toBe(0);
    expect(sim4.getPin(leds4[3], 'in0')).toBe(1);

    // Set 0xA = 0b1010 => b0=0, b1=1, b2=0, b3=1
    sim4.setSwitch(sw4[1], true);
    sim4.runUntilStable(50);
    expect(sim4.getPinBus(split4, 'in0')).toEqual([0, 1, 0, 1]);
    expect(formatBusHex(sim4.getPinBus(split4, 'in0'))).toBe('0xA');
    expect(leds4.map((id) => sim4.getPin(id, 'in0'))).toEqual([0, 1, 0, 1]);

    // 8-bit round-trip: 0x3F = 0b0011_1111 (b0..b5 = 1, b6..b7 = 0)
    const b8 = circuitBuilder();
    const merge8 = b8.add('SPLITTER', 180, 200, { mode: 'merge', width: 8 }, 'm8');
    const split8 = b8.add('SPLITTER', 320, 200, { mode: 'split', width: 8 }, 's8');
    const sw8: string[] = [];
    const leds8: string[] = [];
    for (let i = 0; i < 8; i++) {
      const sw = b8.add('SWITCH', 60, 60 + i * 40, { on: i < 6 }, `sw8_${i}`);
      const led = b8.add('LED', 440, 60 + i * 40, undefined, `led8_${i}`);
      sw8.push(sw);
      leds8.push(led);
      b8.wire(sw, 'out0', merge8, `in${i}`);
      b8.wire(split8, `out${i}`, led, 'in0');
    }
    b8.wire(merge8, 'out0', split8, 'in0');

    const sim8 = new Simulator();
    sim8.load(b8.build());
    sim8.runUntilStable(50);
    expect(sim8.errors).toEqual([]);
    expect(sim8.getPinWidth(merge8, 'out0')).toBe(8);
    expect(sim8.getPinBus(split8, 'in0')).toEqual([1, 1, 1, 1, 1, 1, 0, 0]);
    expect(formatBusHex(sim8.getPinBus(split8, 'in0'))).toBe('0x3F');
    expect(leds8.map((id) => sim8.getPin(id, 'in0'))).toEqual([1, 1, 1, 1, 1, 1, 0, 0]);

    // formatBusHex edge cases: X or conflict returns 'X'
    expect(formatBusHex([0, 1, 'X', 0])).toBe('X');
    expect(formatBusHex([0, 1, 0, 1], true)).toBe('X');
  });

  it('detects bus width mismatches with Vietnamese error message and conflict=true', () => {
    const b = circuitBuilder();
    const sw = b.add('SWITCH', 80, 120, { on: true }, 'sw');
    const split4 = b.add('SPLITTER', 220, 120, { mode: 'split', width: 4 }, 'split4');
    b.wire(sw, 'out0', split4, 'in0'); // 1-bit -> 4-bit

    const sim = new Simulator();
    sim.load(b.build());
    sim.runUntilStable(20);

    expect(sim.errors).toContain('Lệch độ rộng bus: 1-bit nối với 4-bit');
    expect(sim.isPinConflict(split4, 'in0')).toBe(true);
    expect(sim.getPinWidth(split4, 'in0')).toBe(4);
    expect(sim.getPinBus(split4, 'in0')).toEqual(['X', 'X', 'X', 'X']);
    const mismatchNet = sim.nets.find((n) => n.widthMismatch);
    expect(mismatchNet).toBeDefined();
    expect(mismatchNet!.widthMismatch).toBe(true);
    expect(mismatchNet!.conflict).toBe(true);
    expect(mismatchNet!.bits).toEqual(['X', 'X', 'X', 'X']);

    // 4-bit connected to 8-bit
    const b48 = circuitBuilder();
    const m4 = b48.add('SPLITTER', 100, 120, { mode: 'merge', width: 4 }, 'm4');
    const s8 = b48.add('SPLITTER', 260, 120, { mode: 'split', width: 8 }, 's8');
    b48.wire(m4, 'out0', s8, 'in0');
    const sim48 = new Simulator();
    sim48.load(b48.build());
    expect(sim48.errors).toContain('Lệch độ rộng bus: 4-bit nối với 8-bit');
    expect(sim48.isPinConflict(m4, 'out0')).toBe(true);
  });
});

describe('M3. MUX & DECODER Behavior', () => {
  it('simulates MUX 1-bit 2->1, 4-bit 2->1, 8-bit 2->1, and 4-bit 4->1 (LSB-first sel0/sel1) plus X select', () => {
    // 1-bit 2->1
    const b1 = circuitBuilder();
    const d0_1 = b1.add('SWITCH', 60, 80, { on: false }, 'd0');
    const d1_1 = b1.add('SWITCH', 60, 140, { on: true }, 'd1');
    const sel_1 = b1.add('SWITCH', 60, 200, { on: false }, 'sel');
    const mux1 = b1.add('MUX', 220, 140, { width: 1, selBits: 1 }, 'mux1');
    const led1 = b1.add('LED', 360, 140, undefined, 'led1');
    b1.wire(d0_1, 'out0', mux1, 'd0');
    b1.wire(d1_1, 'out0', mux1, 'd1');
    b1.wire(sel_1, 'out0', mux1, 'sel');
    b1.wire(mux1, 'y', led1, 'in0');

    const sim1 = new Simulator();
    sim1.load(b1.build());
    sim1.runUntilStable(50);
    expect(sim1.getPin(led1, 'in0')).toBe(0);
    sim1.setSwitch(sel_1, true);
    sim1.runUntilStable(50);
    expect(sim1.getPin(led1, 'in0')).toBe(1);

    // 8-bit 2->1
    const b8 = circuitBuilder();
    const mA = b8.add('SPLITTER', 160, 120, { mode: 'merge', width: 8 }, 'mA');
    const mB = b8.add('SPLITTER', 160, 320, { mode: 'merge', width: 8 }, 'mB');
    const sel8 = b8.add('SWITCH', 160, 460, { on: false }, 'sel8');
    const mux8 = b8.add('MUX', 340, 240, { width: 8, selBits: 1 }, 'mux8');
    // Drive mA = 0x55 (bits 0,2,4,6 = 1), mB = 0xAA (bits 1,3,5,7 = 1)
    for (let i = 0; i < 8; i++) {
      const ca = b8.add('CONST', 60, 40 + i * 20, { value: (i % 2 === 0 ? 1 : 0) as 0 | 1 }, `ca${i}`);
      const cb = b8.add('CONST', 60, 240 + i * 20, { value: (i % 2 === 1 ? 1 : 0) as 0 | 1 }, `cb${i}`);
      b8.wire(ca, 'out0', mA, `in${i}`);
      b8.wire(cb, 'out0', mB, `in${i}`);
    }
    b8.wire(mA, 'out0', mux8, 'd0');
    b8.wire(mB, 'out0', mux8, 'd1');
    b8.wire(sel8, 'out0', mux8, 'sel');

    const sim8 = new Simulator();
    sim8.load(b8.build());
    sim8.runUntilStable(50);
    expect(formatBusHex(sim8.getPinBus(mux8, 'y'))).toBe('0x55');
    sim8.setSwitch(sel8, true);
    sim8.runUntilStable(50);
    expect(formatBusHex(sim8.getPinBus(mux8, 'y'))).toBe('0xAA');

    // 4-bit 4->1 (selBits: 2, LSB-first sel0, sel1)
    const b4 = circuitBuilder();
    const mux4 = b4.add('MUX', 360, 200, { width: 4, selBits: 2 }, 'mux4');
    const vals = [0x3, 0x7, 0xb, 0xe];
    for (let port = 0; port < 4; port++) {
      const m = b4.add('SPLITTER', 200, 80 + port * 100, { mode: 'merge', width: 4 }, `mp${port}`);
      for (let bit = 0; bit < 4; bit++) {
        const c = b4.add(
          'CONST',
          80,
          50 + port * 100 + bit * 20,
          { value: (((vals[port] >> bit) & 1) as 0 | 1) },
          `c_${port}_${bit}`,
        );
        b4.wire(c, 'out0', m, `in${bit}`);
      }
      b4.wire(m, 'out0', mux4, `d${port}`);
    }
    const sel0 = b4.add('SWITCH', 200, 480, { on: false }, 'sel0');
    const sel1 = b4.add('SWITCH', 200, 520, { on: false }, 'sel1');
    b4.wire(sel0, 'out0', mux4, 'sel0');
    b4.wire(sel1, 'out0', mux4, 'sel1');

    const sim4 = new Simulator();
    sim4.load(b4.build());
    for (let idx = 0; idx < 4; idx++) {
      sim4.setSwitch(sel0, (idx & 1) === 1);
      sim4.setSwitch(sel1, ((idx >> 1) & 1) === 1);
      sim4.runUntilStable(50);
      expect(formatBusHex(sim4.getPinBus(mux4, 'y'))).toBe(`0x${vals[idx].toString(16).toUpperCase()}`);
    }

    // Disconnected select ('X') yields all 'X'
    const bX = circuitBuilder();
    const muxX = bX.add('MUX', 200, 120, { width: 4, selBits: 1 }, 'muxX');
    const simX = new Simulator();
    simX.load(bX.build());
    simX.runUntilStable(20);
    expect(simX.getPinBus(muxX, 'y')).toEqual(['X', 'X', 'X', 'X']);
  });

  it('simulates DECODER 2->4 and 3->8 (LSB-first) with and without useEnable', () => {
    // 2->4 without enable
    const b2 = circuitBuilder();
    const s0 = b2.add('SWITCH', 80, 100, { on: false }, 's0');
    const s1 = b2.add('SWITCH', 80, 160, { on: false }, 's1');
    const dec2 = b2.add('DECODER', 220, 130, { bits: 2, useEnable: false }, 'dec2');
    b2.wire(s0, 'out0', dec2, 's0');
    b2.wire(s1, 'out0', dec2, 's1');

    const sim2 = new Simulator();
    sim2.load(b2.build());
    for (let idx = 0; idx < 4; idx++) {
      sim2.setSwitch(s0, (idx & 1) === 1);
      sim2.setSwitch(s1, ((idx >> 1) & 1) === 1);
      sim2.runUntilStable(50);
      const outs = [0, 1, 2, 3].map((k) => sim2.getPin(dec2, `y${k}`));
      expect(outs).toEqual([0, 1, 2, 3].map((k) => (k === idx ? 1 : 0)));
    }

    // 3->8 with useEnable: true
    const b3 = circuitBuilder();
    const a0 = b3.add('SWITCH', 80, 80, { on: false }, 'a0');
    const a1 = b3.add('SWITCH', 80, 140, { on: false }, 'a1');
    const a2 = b3.add('SWITCH', 80, 200, { on: false }, 'a2');
    const en = b3.add('SWITCH', 80, 260, { on: false }, 'en');
    const dec3 = b3.add('DECODER', 240, 170, { bits: 3, useEnable: true }, 'dec3');
    b3.wire(a0, 'out0', dec3, 's0');
    b3.wire(a1, 'out0', dec3, 's1');
    b3.wire(a2, 'out0', dec3, 's2');
    b3.wire(en, 'out0', dec3, 'en');

    const sim3 = new Simulator();
    sim3.load(b3.build());
    sim3.runUntilStable(50);

    // en = 0 -> all outputs 0
    expect(Array.from({ length: 8 }, (_, k) => sim3.getPin(dec3, `y${k}`))).toEqual(Array(8).fill(0));

    // en = 1 -> tests all 8 one-hot patterns
    sim3.setSwitch(en, true);
    for (let idx = 0; idx < 8; idx++) {
      sim3.setSwitch(a0, (idx & 1) === 1);
      sim3.setSwitch(a1, ((idx >> 1) & 1) === 1);
      sim3.setSwitch(a2, ((idx >> 2) & 1) === 1);
      sim3.runUntilStable(50);
      expect(Array.from({ length: 8 }, (_, k) => sim3.getPin(dec3, `y${k}`))).toEqual(
        Array.from({ length: 8 }, (_, k) => (k === idx ? 1 : 0)),
      );
    }

    // Floating en ('X') -> all 'X'
    const bFloat = circuitBuilder();
    const decFloat = bFloat.add('DECODER', 200, 120, { bits: 2, useEnable: true }, 'decFloat');
    const simFloat = new Simulator();
    simFloat.load(bFloat.build());
    simFloat.runUntilStable(20);
    expect([0, 1, 2, 3].map((k) => simFloat.getPin(decFloat, `y${k}`))).toEqual(['X', 'X', 'X', 'X']);
  });
});

describe('M3. REG4, RAM 16x4 & TruthTable Sequential Rejection', () => {
  it('REG4 loads D on rising CLK when EN!==0 (including floating EN), holds when EN=0, clears on RST=1, and prevents false edge on RST release', () => {
    // 1. Floating EN ('X' !== 0) still allows rising-edge load
    const bf = circuitBuilder();
    const swDf = wire4BitInputs(bf, 'df', 60, 'regf', 'D', 'mf');
    const clkF = bf.add('SWITCH', 60, 180, { on: false }, 'clkf');
    const regF = bf.add('REG4', 320, 140, undefined, 'regf');
    bf.wire(clkF, 'out0', regF, 'CLK');

    const simF = new Simulator();
    simF.load(bf.build());
    setSwitchesFromInt(simF, swDf, 0b1011); // 0xB
    simF.runUntilStable(50);
    expect(simF.getPinBus(regF, 'Q')).toEqual([0, 0, 0, 0]);
    simF.setSwitch(clkF, true);
    simF.runUntilStable(50);
    expect(formatBusHex(simF.getPinBus(regF, 'Q'))).toBe('0xB');

    // 2. Full REG4 with D, CLK, EN, RST
    const b = circuitBuilder();
    const swD = wire4BitInputs(b, 'd', 60, 'reg', 'D', 'mD');
    const clk = b.add('SWITCH', 60, 180, { on: false }, 'clk');
    const en = b.add('SWITCH', 60, 220, { on: true }, 'en');
    const rst = b.add('SWITCH', 60, 260, { on: false }, 'rst');
    const reg = b.add('REG4', 320, 160, undefined, 'reg');
    b.wire(clk, 'out0', reg, 'CLK');
    b.wire(en, 'out0', reg, 'EN');
    b.wire(rst, 'out0', reg, 'RST');

    const sim = new Simulator();
    sim.load(b.build());
    sim.runUntilStable(50);
    expect(formatBusHex(sim.getPinBus(reg, 'Q'))).toBe('0x0');

    // Rising edge with EN=1 loads 0x5
    setSwitchesFromInt(sim, swD, 0x5);
    sim.runUntilStable(50);
    expect(formatBusHex(sim.getPinBus(reg, 'Q'))).toBe('0x0');
    sim.setSwitch(clk, true);
    sim.runUntilStable(50);
    expect(formatBusHex(sim.getPinBus(reg, 'Q'))).toBe('0x5');

    // Lower CLK, set EN=0, change D=0xC, rising edge CLK -> holds 0x5
    sim.setSwitch(clk, false);
    sim.setSwitch(en, false);
    setSwitchesFromInt(sim, swD, 0xc);
    sim.runUntilStable(50);
    sim.setSwitch(clk, true);
    sim.runUntilStable(50);
    expect(formatBusHex(sim.getPinBus(reg, 'Q'))).toBe('0x5');

    // RST=1 clears Q to 0x0 even while CLK=1
    sim.setSwitch(rst, true);
    sim.runUntilStable(50);
    expect(formatBusHex(sim.getPinBus(reg, 'Q'))).toBe('0x0');

    // Release RST 1->0 while CLK remains 1 and D=0xC, EN=1: MUST NOT trigger false rising edge
    sim.setSwitch(en, true);
    sim.runUntilStable(50);
    sim.setSwitch(rst, false);
    sim.runUntilStable(50);
    expect(formatBusHex(sim.getPinBus(reg, 'Q'))).toBe('0x0');

    // Next real rising edge (0 -> 1) loads 0xC
    sim.setSwitch(clk, false);
    sim.runUntilStable(50);
    sim.setSwitch(clk, true);
    sim.runUntilStable(50);
    expect(formatBusHex(sim.getPinBus(reg, 'Q'))).toBe('0xC');
  });

  it('RAM 16x4 supports preloaded mem, combinational read, rising-edge WE write, and live setRamCell', () => {
    const preloaded = Array.from({ length: 16 }, (_, i) => (15 - i) & 0xf);
    const b = circuitBuilder();
    const swAddr = wire4BitInputs(b, 'a', 40, 'ram', 'ADDR', 'mAddr');
    const swDin = wire4BitInputs(b, 'd', 160, 'ram', 'DIN', 'mDin');
    const we = b.add('SWITCH', 60, 280, { on: false }, 'we');
    const clk = b.add('SWITCH', 60, 320, { on: false }, 'clk');
    const ram = b.add('RAM', 360, 180, { mem: preloaded }, 'ram');
    b.wire(we, 'out0', ram, 'WE');
    b.wire(clk, 'out0', ram, 'CLK');

    const sim = new Simulator();
    sim.load(b.build());
    sim.runUntilStable(50);

    // Combinational read of preloaded address 0 -> 0xF, address 5 -> 0xA
    expect(formatBusHex(sim.getPinBus(ram, 'DOUT'))).toBe('0xF');
    setSwitchesFromInt(sim, swAddr, 5);
    sim.runUntilStable(50);
    expect(formatBusHex(sim.getPinBus(ram, 'DOUT'))).toBe('0xA');

    // Rising edge with WE=0 does NOT overwrite cell 5
    setSwitchesFromInt(sim, swDin, 0x3);
    sim.runUntilStable(50);
    sim.setSwitch(clk, true);
    sim.runUntilStable(50);
    expect(formatBusHex(sim.getPinBus(ram, 'DOUT'))).toBe('0xA');

    // Rising edge with WE=1 writes 0x3 to cell 5
    sim.setSwitch(clk, false);
    sim.setSwitch(we, true);
    sim.runUntilStable(50);
    sim.setSwitch(clk, true);
    sim.runUntilStable(50);
    expect(formatBusHex(sim.getPinBus(ram, 'DOUT'))).toBe('0x3');

    // Live setRamCell updates cell 5 and reflects on DOUT
    sim.setRamCell(ram, 5, 0x9);
    sim.runUntilStable(50);
    expect(formatBusHex(sim.getPinBus(ram, 'DOUT'))).toBe('0x9');

    // Unconnected ADDR outputs 'X'
    const bOpen = circuitBuilder();
    const ramOpen = bOpen.add('RAM', 200, 140, { mem: preloaded }, 'ramOpen');
    const simOpen = new Simulator();
    simOpen.load(bOpen.build());
    simOpen.runUntilStable(20);
    expect(simOpen.getPinBus(ramOpen, 'DOUT')).toEqual(['X', 'X', 'X', 'X']);
  });

  it('truthTable rejects circuits containing REG4 or RAM (directly or inside SUBCIRCUIT) with SEQUENTIAL_COMPONENT', () => {
    const bReg = circuitBuilder();
    const sw = bReg.add('SWITCH', 60, 100, { label: 'CLK' }, 'sw');
    const reg = bReg.add('REG4', 220, 100, undefined, 'reg');
    const led = bReg.add('LED', 380, 100, { label: 'Q0' }, 'led');
    bReg.wire(sw, 'out0', reg, 'CLK');
    // Note: even if REG4 is present in circuit, sequential check happens before anything else
    expect(led).toBeDefined();
    const resReg = generateTruthTable(bReg.build());
    expect(resReg.ok).toBe(false);
    if (!resReg.ok) {
      expect(resReg.errorCode).toBe('SEQUENTIAL_COMPONENT');
    }

    const bRam = circuitBuilder();
    bRam.add('SWITCH', 60, 100, { label: 'WE' }, 'sw');
    bRam.add('RAM', 220, 100, undefined, 'ram');
    bRam.add('LED', 380, 100, { label: 'Y' }, 'led');
    const resRam = generateTruthTable(bRam.build());
    expect(resRam.ok).toBe(false);
    if (!resRam.ok) {
      expect(resRam.errorCode).toBe('SEQUENTIAL_COMPONENT');
    }

    // RAM nested inside a SUBCIRCUIT
    const ramSubDef: SubcircuitDef = {
      id: 'ic-ram',
      name: 'IC RAM',
      circuit: bRam.build(),
      inputs: [{ name: 'in0', label: 'WE', targetCompId: 'sw', targetPin: 'out0' }],
      outputs: [{ name: 'out0', label: 'Y', targetCompId: 'led', targetPin: 'in0' }],
    };
    const bOuter = circuitBuilder();
    const oSw = bOuter.add('SWITCH', 60, 100, { label: 'A' }, 'oSw');
    const oIc = bOuter.add('SUBCIRCUIT', 200, 100, { subcircuitId: 'ic-ram' }, 'oIc');
    const oLed = bOuter.add('LED', 340, 100, { label: 'Out' }, 'oLed');
    bOuter.wire(oSw, 'out0', oIc, 'in0');
    bOuter.wire(oIc, 'out0', oLed, 'in0');

    const resNested = generateTruthTable({
      ...bOuter.build(),
      subcircuits: { 'ic-ram': ramSubDef },
    });
    expect(resNested.ok).toBe(false);
    if (!resNested.ok) {
      expect(resNested.errorCode).toBe('SEQUENTIAL_COMPONENT');
    }
  });
});

describe('M3. Store addWire Normalization, updateProps Wire Pruning & parseCircuit', () => {
  beforeEach(() => {
    resetStore();
  });

  it('normalizes addWire output direction for new output pin names (y, y0, Q, DOUT)', () => {
    const store = useCircuit.getState();
    const mux = store.addComponent('MUX', 100, 100);
    const led = store.addComponent('LED', 260, 100);
    // Pass input pin first, output pin second
    store.addWire({ comp: led, pin: 'in0' }, { comp: mux, pin: 'y' });
    const wire = useCircuit.getState().circuit.wires[0];
    expect(wire.a).toEqual({ comp: mux, pin: 'y' });
    expect(wire.b).toEqual({ comp: led, pin: 'in0' });

    const dec = store.addComponent('DECODER', 100, 260);
    const led2 = store.addComponent('LED', 260, 260);
    store.addWire({ comp: led2, pin: 'in0' }, { comp: dec, pin: 'y2' });
    const wire2 = useCircuit.getState().circuit.wires[1];
    expect(wire2.a).toEqual({ comp: dec, pin: 'y2' });
    expect(wire2.b).toEqual({ comp: led2, pin: 'in0' });
  });

  it('prunes dangling wires when SPLITTER mode/width or DECODER bits/useEnable changes', () => {
    const store = useCircuit.getState();
    const sp = store.addComponent('SPLITTER', 200, 200); // default split, width 4
    store.updateProps(sp, { width: 8 });
    const led0 = store.addComponent('LED', 360, 100);
    const led7 = store.addComponent('LED', 360, 260);
    store.addWire({ comp: sp, pin: 'out0' }, { comp: led0, pin: 'in0' });
    store.addWire({ comp: sp, pin: 'out7' }, { comp: led7, pin: 'in0' });
    expect(useCircuit.getState().circuit.wires).toHaveLength(2);

    // Shrink width 8 -> 4: out7 wire pruned, out0 wire kept
    store.updateProps(sp, { width: 4 });
    expect(useCircuit.getState().circuit.wires).toHaveLength(1);
    expect(useCircuit.getState().circuit.wires[0].a.pin).toBe('out0');

    // Change mode split -> merge: out0 is no longer an output (it becomes bus out0, still named 'out0'!)
    // Actually out1 does not exist in merge mode, so let's wire out1 first and verify pruning on split->merge
    const led1 = store.addComponent('LED', 360, 140);
    store.addWire({ comp: sp, pin: 'out1' }, { comp: led1, pin: 'in0' });
    expect(useCircuit.getState().circuit.wires).toHaveLength(2);
    store.updateProps(sp, { mode: 'merge' });
    expect(useCircuit.getState().circuit.wires.some((w) => w.a.pin === 'out1')).toBe(false);

    // DECODER bits 3->2 and useEnable true->false pruning
    const dec = store.addComponent('DECODER', 200, 400);
    store.updateProps(dec, { bits: 3, useEnable: true });
    const swEn = store.addComponent('SWITCH', 60, 460);
    const ledY1 = store.addComponent('LED', 360, 380);
    const ledY6 = store.addComponent('LED', 360, 460);
    store.addWire({ comp: swEn, pin: 'out0' }, { comp: dec, pin: 'en' });
    store.addWire({ comp: dec, pin: 'y1' }, { comp: ledY1, pin: 'in0' });
    store.addWire({ comp: dec, pin: 'y6' }, { comp: ledY6, pin: 'in0' });

    store.updateProps(dec, { bits: 2, useEnable: false });
    const remainingDecWires = useCircuit
      .getState()
      .circuit.wires.filter((w) => w.a.comp === dec || w.b.comp === dec);
    expect(remainingDecWires).toHaveLength(1);
    expect(remainingDecWires[0].a.pin).toBe('y1');
  });

  it('parseCircuit preserves all M3 component types and sanitizes their props', () => {
    const raw: Circuit = {
      version: 1,
      components: [
        { id: 'c1', type: 'CONST', x: 40, y: 40, rot: 0, props: { value: 1 } },
        { id: 's1', type: 'SPLITTER', x: 140, y: 40, rot: 0, props: { mode: 'merge', width: 8 } },
        { id: 'm1', type: 'MUX', x: 240, y: 40, rot: 0, props: { width: 4, selBits: 2 } },
        { id: 'd1', type: 'DECODER', x: 340, y: 40, rot: 0, props: { bits: 3, useEnable: true } },
        { id: 'r1', type: 'REG4', x: 440, y: 40, rot: 0 },
        {
          id: 'ram1',
          type: 'RAM',
          x: 540,
          y: 40,
          rot: 0,
          props: { mem: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0] },
        },
      ],
      wires: [],
    };

    const parsed = parseCircuit(JSON.stringify(raw));
    expect(parsed.components).toHaveLength(6);
    expect(parsed.components.find((c) => c.id === 'c1')?.props?.value).toBe(1);
    expect(parsed.components.find((c) => c.id === 's1')?.props).toEqual({ mode: 'merge', width: 8 });
    expect(parsed.components.find((c) => c.id === 'm1')?.props).toEqual({ width: 4, selBits: 2 });
    expect(parsed.components.find((c) => c.id === 'd1')?.props).toEqual({ bits: 3, useEnable: true });
    expect(parsed.components.find((c) => c.id === 'r1')?.type).toBe('REG4');
    expect(parsed.components.find((c) => c.id === 'ram1')?.props?.mem).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0,
    ]);
  });
});
