import { beforeEach, describe, expect, it } from 'vitest';
import { circuitBuilder } from './engine/builder';
import { COMPONENTS, resolveCompDef, subcircuitPinY } from './engine/components';
import { MAX_SUBCIRCUIT_DEPTH, Simulator } from './engine/simulator';
import { generateTruthTable, MAX_TRUTH_TABLE_INPUTS } from './engine/truthTable';
import {
  emptyCircuit,
  type Circuit,
  type CompInstance,
  type Signal,
  type SubcircuitDef,
  type SubcircuitPin,
} from './engine/types';
import { DEFAULT_MAX_WAVEFORM_SAMPLES, WaveformRecorder } from './engine/waveform';
import { counter4, fullAdder, halfAdder, hexDecoder, srLatch } from './examples';
import { parseCircuit, useCircuit } from './store/circuitStore';

function makeHalfAdderSubcircuit(id = 'ic-ha', name = 'Cộng bán phần'): SubcircuitDef {
  return {
    id,
    name,
    description: 'Bộ cộng bán phần 2 bit',
    circuit: halfAdder(),
    inputs: [
      { name: 'in0', label: 'A', targetCompId: 'A', targetPin: 'out0' },
      { name: 'in1', label: 'B', targetCompId: 'B', targetPin: 'out0' },
    ],
    outputs: [
      { name: 'out0', label: 'S', targetCompId: 'S', targetPin: 'in0' },
      { name: 'out1', label: 'C', targetCompId: 'C', targetPin: 'in0' },
    ],
  };
}

function makeFullAdderFromHalfAdders(
  id = 'ic-fa',
  haId = 'ic-ha',
  embedHaInsideDef = false,
): SubcircuitDef {
  const b = circuitBuilder();
  const a = b.add('SWITCH', 60, 100, { label: 'A' }, 'A');
  const bv = b.add('SWITCH', 60, 180, { label: 'B' }, 'B');
  const cin = b.add('SWITCH', 60, 260, { label: 'Cin' }, 'Cin');
  const ha1 = b.add('SUBCIRCUIT', 220, 140, { subcircuitId: haId }, 'ha1');
  const ha2 = b.add('SUBCIRCUIT', 400, 200, { subcircuitId: haId }, 'ha2');
  const orGate = b.add('OR', 560, 280, undefined, 'or1');
  const sLed = b.add('LED', 700, 180, { label: 'S' }, 'S');
  const cLed = b.add('LED', 700, 280, { label: 'Cout' }, 'Cout');

  b.wire(a, 'out0', ha1, 'in0');
  b.wire(bv, 'out0', ha1, 'in1');
  b.wire(ha1, 'out0', ha2, 'in0');
  b.wire(cin, 'out0', ha2, 'in1');
  b.wire(ha2, 'out0', sLed, 'in0');
  b.wire(ha1, 'out1', orGate, 'in0');
  b.wire(ha2, 'out1', orGate, 'in1');
  b.wire(orGate, 'out0', cLed, 'in0');

  const innerCircuit = b.build();
  if (embedHaInsideDef) {
    innerCircuit.subcircuits = { [haId]: makeHalfAdderSubcircuit(haId) };
  }

  return {
    id,
    name: 'Cộng toàn phần',
    circuit: innerCircuit,
    inputs: [
      { name: 'in0', label: 'A', targetCompId: 'A', targetPin: 'out0' },
      { name: 'in1', label: 'B', targetCompId: 'B', targetPin: 'out0' },
      { name: 'in2', label: 'Cin', targetCompId: 'Cin', targetPin: 'out0' },
    ],
    outputs: [
      { name: 'out0', label: 'S', targetCompId: 'S', targetPin: 'in0' },
      { name: 'out1', label: 'Cout', targetCompId: 'Cout', targetPin: 'in0' },
    ],
  };
}

function makeDffIcSubcircuit(id = 'ic-dff', name = 'Thanh ghi 1-bit'): SubcircuitDef {
  const b = circuitBuilder();
  const d = b.add('SWITCH', 80, 120, { label: 'D' }, 'D');
  const clk = b.add('SWITCH', 80, 220, { label: 'CLK' }, 'CLK');
  const ff = b.add('DFF', 240, 160, undefined, 'ff0');
  const q = b.add('LED', 400, 130, { label: 'Q' }, 'Q');
  const qn = b.add('LED', 400, 210, { label: 'Q̄' }, 'Qn');
  b.wire(d, 'out0', ff, 'in0');
  b.wire(clk, 'out0', ff, 'in1');
  b.wire(ff, 'out0', q, 'in0');
  b.wire(ff, 'out1', qn, 'in0');

  return {
    id,
    name,
    circuit: b.build(),
    inputs: [
      { name: 'in0', label: 'D', targetCompId: 'D', targetPin: 'out0' },
      { name: 'in1', label: 'CLK', targetCompId: 'CLK', targetPin: 'out0' },
    ],
    outputs: [
      { name: 'out0', label: 'Q', targetCompId: 'Q', targetPin: 'in0' },
      { name: 'out1', label: 'Q̄', targetCompId: 'Qn', targetPin: 'in0' },
    ],
  };
}

function makeSrLatchIcSubcircuit(id = 'ic-sr', name = 'Chốt SR'): SubcircuitDef {
  return {
    id,
    name,
    circuit: srLatch(),
    inputs: [
      { name: 'in0', label: 'R', targetCompId: 'R', targetPin: 'out0' },
      { name: 'in1', label: 'S', targetCompId: 'S', targetPin: 'out0' },
    ],
    outputs: [
      { name: 'out0', label: 'Q', targetCompId: 'Q', targetPin: 'in0' },
      { name: 'out1', label: 'Q̄', targetCompId: 'Qn', targetPin: 'in0' },
    ],
  };
}

describe('R1. Custom Sub-circuit Geometry, Flattening & Simulation', () => {
  it('computes grid-aligned subcircuit pin positions and resolveCompDef contracts', () => {
    expect(COMPONENTS.SUBCIRCUIT).toBeDefined();
    expect(subcircuitPinY(0, 2)).toBe(-10);
    expect(subcircuitPinY(1, 2)).toBe(10);
    expect([0, 1, 2].map((i) => subcircuitPinY(i, 3))).toEqual([-20, 0, 20]);
    expect([0, 1, 2, 3].map((i) => subcircuitPinY(i, 4))).toEqual([-30, -10, 10, 30]);

    const haDef = makeHalfAdderSubcircuit();
    const inst: CompInstance = {
      id: 'u1',
      type: 'SUBCIRCUIT',
      x: 200,
      y: 200,
      rot: 0,
      props: { subcircuitId: haDef.id },
    };
    const def = resolveCompDef(inst, { [haDef.id]: haDef });
    expect(def.w).toBe(100);
    expect(def.h).toBe(60);
    expect(def.inputs).toEqual([
      { name: 'in0', label: 'A', x: -60, y: -10 },
      { name: 'in1', label: 'B', x: -60, y: 10 },
    ]);
    expect(def.outputs).toEqual([
      { name: 'out0', label: 'S', x: 60, y: -10 },
      { name: 'out1', label: 'C', x: 60, y: 10 },
    ]);

    const missing = resolveCompDef({ ...inst, props: { subcircuitId: 'missing' } }, {});
    expect(missing.w).toBe(100);
    expect(missing.h).toBe(60);
    expect(missing.inputs).toEqual([]);
    expect(missing.outputs).toEqual([]);
  });

  it('simulates a packaged Half Adder IC accurately across all 4 input combinations', () => {
    const haDef = makeHalfAdderSubcircuit();
    const b = circuitBuilder();
    const swA = b.add('SWITCH', 80, 120, { label: 'A' }, 'swA');
    const swB = b.add('SWITCH', 80, 200, { label: 'B' }, 'swB');
    const ic = b.add('SUBCIRCUIT', 260, 160, { subcircuitId: haDef.id }, 'ha');
    const ledS = b.add('LED', 440, 120, { label: 'S' }, 'ledS');
    const ledC = b.add('LED', 440, 200, { label: 'C' }, 'ledC');

    b.wire(swA, 'out0', ic, 'in0');
    b.wire(swB, 'out0', ic, 'in1');
    b.wire(ic, 'out0', ledS, 'in0');
    b.wire(ic, 'out1', ledC, 'in0');

    const circuit: Circuit = { ...b.build(), subcircuits: { [haDef.id]: haDef } };
    const sim = new Simulator();
    sim.load(circuit);
    expect(sim.errors).toEqual([]);

    const cases: [0 | 1, 0 | 1, Signal, Signal][] = [
      [0, 0, 0, 0],
      [0, 1, 1, 0],
      [1, 0, 1, 0],
      [1, 1, 0, 1],
    ];
    for (const [a, bv, expS, expC] of cases) {
      sim.setSwitch(swA, a === 1);
      sim.setSwitch(swB, bv === 1);
      sim.runUntilStable(50);
      expect(sim.isStable()).toBe(true);
      expect(sim.getPin(ledS, 'in0')).toBe(expS);
      expect(sim.getPin(ledC, 'in0')).toBe(expC);
    }
  });

  it('simulates 2-level nested Full Adder (2 Half Adder ICs + OR) with root-embedded and subcircuit-embedded subcircuits', () => {
    for (const embedHaInsideDef of [false, true]) {
      const haDef = makeHalfAdderSubcircuit();
      const faDef = makeFullAdderFromHalfAdders('ic-fa', haDef.id, embedHaInsideDef);

      const b = circuitBuilder();
      const swA = b.add('SWITCH', 60, 100, { label: 'A' }, 'swA');
      const swB = b.add('SWITCH', 60, 180, { label: 'B' }, 'swB');
      const swCin = b.add('SWITCH', 60, 260, { label: 'Cin' }, 'swCin');
      const faIc = b.add('SUBCIRCUIT', 280, 180, { subcircuitId: faDef.id }, 'fa');
      const ledS = b.add('LED', 480, 140, { label: 'S' }, 'ledS');
      const ledCout = b.add('LED', 480, 220, { label: 'Cout' }, 'ledCout');

      b.wire(swA, 'out0', faIc, 'in0');
      b.wire(swB, 'out0', faIc, 'in1');
      b.wire(swCin, 'out0', faIc, 'in2');
      b.wire(faIc, 'out0', ledS, 'in0');
      b.wire(faIc, 'out1', ledCout, 'in0');

      const circuit: Circuit = {
        ...b.build(),
        subcircuits: embedHaInsideDef
          ? { [faDef.id]: faDef }
          : { [faDef.id]: faDef, [haDef.id]: haDef },
      };

      const sim = new Simulator();
      sim.load(circuit);
      expect(sim.errors).toEqual([]);

      for (let mask = 0; mask < 8; mask++) {
        const a = ((mask >> 2) & 1) as 0 | 1;
        const bv = ((mask >> 1) & 1) as 0 | 1;
        const cin = (mask & 1) as 0 | 1;
        const sum = a + bv + cin;
        sim.setSwitch(swA, a === 1);
        sim.setSwitch(swB, bv === 1);
        sim.setSwitch(swCin, cin === 1);
        sim.runUntilStable(100);
        expect(sim.isStable()).toBe(true);
        expect(sim.getPin(ledS, 'in0')).toBe((sum & 1) as Signal);
        expect(sim.getPin(ledCout, 'in0')).toBe(((sum >> 1) & 1) as Signal);
      }
    }
  });

  it('maintains isolated per-instance state for multiple DFF and SR-latch IC instances and handles load(circuit, prev) state preservation vs reset', () => {
    const dffDef = makeDffIcSubcircuit();
    const srDef = makeSrLatchIcSubcircuit();

    // Two independent DFF IC instances
    const b = circuitBuilder();
    const d1 = b.add('SWITCH', 60, 80, { label: 'D1' }, 'd1');
    const c1 = b.add('SWITCH', 60, 140, { label: 'C1' }, 'c1');
    const d2 = b.add('SWITCH', 60, 260, { label: 'D2' }, 'd2');
    const c2 = b.add('SWITCH', 60, 320, { label: 'C2' }, 'c2');
    const ic1 = b.add('SUBCIRCUIT', 240, 110, { subcircuitId: dffDef.id }, 'ic1');
    const ic2 = b.add('SUBCIRCUIT', 240, 290, { subcircuitId: dffDef.id }, 'ic2');
    const q1 = b.add('LED', 420, 90, { label: 'Q1' }, 'q1');
    const q2 = b.add('LED', 420, 270, { label: 'Q2' }, 'q2');
    b.wire(d1, 'out0', ic1, 'in0');
    b.wire(c1, 'out0', ic1, 'in1');
    b.wire(ic1, 'out0', q1, 'in0');
    b.wire(d2, 'out0', ic2, 'in0');
    b.wire(c2, 'out0', ic2, 'in1');
    b.wire(ic2, 'out0', q2, 'in0');

    const circuit: Circuit = { ...b.build(), subcircuits: { [dffDef.id]: dffDef } };
    const sim = new Simulator();
    sim.load(circuit);
    sim.runUntilStable(50);

    // Clock ic1 with D1=1 while ic2 stays D2=0, C2=0
    sim.setSwitch(d1, true);
    sim.runUntilStable(50);
    sim.setSwitch(c1, true);
    sim.runUntilStable(50);
    expect(sim.getPin(q1, 'in0')).toBe(1);
    expect(sim.getPin(q2, 'in0')).toBe(0);

    // Release D1 & C1; ic1 must hold 1 while ic2 stays 0
    sim.setSwitch(c1, false);
    sim.setSwitch(d1, false);
    sim.runUntilStable(50);
    expect(sim.getPin(q1, 'in0')).toBe(1);
    expect(sim.getPin(q2, 'in0')).toBe(0);

    // Unrelated edit + sim.load(updated, sim) preserves ic1 & ic2 states
    const editedCircuit: Circuit = {
      ...circuit,
      components: [
        ...circuit.components,
        { id: 'extraLed', type: 'LED', x: 520, y: 400, rot: 0, props: { label: 'Extra' } },
      ],
    };
    sim.load(editedCircuit, sim);
    expect(sim.getPin(q1, 'in0')).toBe(1);
    expect(sim.getPin(q2, 'in0')).toBe(0);

    // Swapping ic1's subcircuitId resets ic1's previous state rather than leaking old state
    const altDffDef = makeDffIcSubcircuit('ic-dff-alt', 'Thanh ghi khác');
    const swappedCircuit: Circuit = {
      ...editedCircuit,
      components: editedCircuit.components.map((comp) =>
        comp.id === ic1 ? { ...comp, props: { subcircuitId: altDffDef.id } } : comp,
      ),
      subcircuits: { [dffDef.id]: dffDef, [altDffDef.id]: altDffDef },
    };
    sim.load(swappedCircuit, sim);
    sim.runUntilStable(50);
    expect(sim.getPin(q1, 'in0')).toBe(0);

    // Modify dffDef (e.g. swap output mapping Q <-> Qn) under the SAME subcircuitId
    // First re-latch ic2 = 1 on dffDef
    sim.setSwitch(d2, true);
    sim.runUntilStable(50);
    sim.setSwitch(c2, true);
    sim.runUntilStable(50);
    expect(sim.getPin(q2, 'in0')).toBe(1);
    sim.setSwitch(c2, false);
    sim.setSwitch(d2, false);
    sim.runUntilStable(50);
    expect(sim.getPin(q2, 'in0')).toBe(1);

    // Modify dffDef (e.g. swap output mapping Q <-> Qn) under the SAME subcircuitId
    const modifiedDffDef: SubcircuitDef = {
      ...dffDef,
      outputs: [
        { name: 'out0', label: 'Q_inv', targetCompId: 'Qn', targetPin: 'in0' },
        { name: 'out1', label: 'Q', targetCompId: 'Q', targetPin: 'in0' },
      ],
    };
    const defChangedCircuit: Circuit = {
      ...swappedCircuit,
      subcircuits: { [dffDef.id]: modifiedDffDef, [altDffDef.id]: altDffDef },
    };
    sim.load(defChangedCircuit, sim);
    sim.runUntilStable(50);
    // Reset DFF holds Q=0, Qn=1 so swapped out0 ('Qn') must reflect fresh reset state (1)
    // and NOT old Q (if stale state leaked, Q=1 -> Qn=0 would appear instead of Q=0 -> Qn=1)
    expect(sim.getPin(q2, 'in0')).toBe(1);

    // Verify two independent SR-latch ICs hold opposite states simultaneously
    const srBuilder = circuitBuilder();
    const r1 = srBuilder.add('SWITCH', 60, 80, { label: 'R1' }, 'r1');
    const s1 = srBuilder.add('SWITCH', 60, 140, { label: 'S1' }, 's1');
    const r2 = srBuilder.add('SWITCH', 60, 260, { label: 'R2' }, 'r2');
    const s2 = srBuilder.add('SWITCH', 60, 320, { label: 'S2' }, 's2');
    const sr1 = srBuilder.add('SUBCIRCUIT', 240, 110, { subcircuitId: srDef.id }, 'sr1');
    const sr2 = srBuilder.add('SUBCIRCUIT', 240, 290, { subcircuitId: srDef.id }, 'sr2');
    const out1 = srBuilder.add('LED', 420, 90, { label: 'Q1' }, 'out1');
    const out2 = srBuilder.add('LED', 420, 270, { label: 'Q2' }, 'out2');

    srBuilder.wire(r1, 'out0', sr1, 'in0');
    srBuilder.wire(s1, 'out0', sr1, 'in1');
    srBuilder.wire(sr1, 'out0', out1, 'in0');
    srBuilder.wire(r2, 'out0', sr2, 'in0');
    srBuilder.wire(s2, 'out0', sr2, 'in1');
    srBuilder.wire(sr2, 'out0', out2, 'in0');

    const srSim = new Simulator();
    srSim.load({ ...srBuilder.build(), subcircuits: { [srDef.id]: srDef } });
    srSim.setSwitch(s1, true);
    srSim.setSwitch(r2, true);
    srSim.runUntilStable(50);
    srSim.setSwitch(s1, false);
    srSim.setSwitch(r2, false);
    srSim.runUntilStable(50);
    expect(srSim.getPin(out1, 'in0')).toBe(1);
    expect(srSim.getPin(out2, 'in0')).toBe(0);
  });

  it('returns "X" deterministically on disconnected IC pins', () => {
    const haDef = makeHalfAdderSubcircuit();
    const b = circuitBuilder();
    const ic = b.add('SUBCIRCUIT', 200, 200, { subcircuitId: haDef.id }, 'ic-open');
    const circuit: Circuit = { ...b.build(), subcircuits: { [haDef.id]: haDef } };

    const sim = new Simulator();
    sim.load(circuit);
    sim.runUntilStable(20);
    expect(sim.errors).toEqual([]);
    expect(sim.getPin(ic, 'in0')).toBe('X');
    expect(sim.getPin(ic, 'in1')).toBe('X');
    expect(sim.getPin(ic, 'out0')).toBe('X');
    expect(sim.getPin(ic, 'out1')).toBe('X');
    expect(sim.isPinConflict(ic, 'in0')).toBe(false);
    expect(sim.isPinConflict(ic, 'out0')).toBe(false);
  });

  it('guards against direct/mutual recursive IC cycles, depth overflow, and missing definitions in Vietnamese without throwing', () => {
    // 1. Direct recursion: A -> A
    const selfBuild = circuitBuilder();
    selfBuild.add('SWITCH', 60, 100, { label: 'X' }, 'X');
    selfBuild.add('SUBCIRCUIT', 200, 100, { subcircuitId: 'ic-self' }, 'nested');
    selfBuild.add('LED', 340, 100, { label: 'Y' }, 'Y');
    const selfDef: SubcircuitDef = {
      id: 'ic-self',
      name: 'IC tự lặp',
      circuit: selfBuild.build(),
      inputs: [{ name: 'in0', label: 'X', targetCompId: 'X', targetPin: 'out0' }],
      outputs: [{ name: 'out0', label: 'Y', targetCompId: 'Y', targetPin: 'in0' }],
    };

    const rootDirect = circuitBuilder();
    rootDirect.add('SUBCIRCUIT', 200, 200, { subcircuitId: 'ic-self' }, 'u1');

    const sim = new Simulator();
    expect(() =>
      sim.load({ ...rootDirect.build(), subcircuits: { [selfDef.id]: selfDef } }),
    ).not.toThrow();
    expect(sim.errors.length).toBeGreaterThan(0);
    expect(sim.errors.some((e) => e.trim().length > 0)).toBe(true);

    // 2. Mutual recursion: A -> B -> A
    const bA = circuitBuilder();
    bA.add('SUBCIRCUIT', 200, 100, { subcircuitId: 'ic-B' }, 'subB');
    const bB = circuitBuilder();
    bB.add('SUBCIRCUIT', 200, 100, { subcircuitId: 'ic-A' }, 'subA');

    const defA: SubcircuitDef = {
      id: 'ic-A',
      name: 'IC A',
      circuit: bA.build(),
      inputs: [],
      outputs: [],
    };
    const defB: SubcircuitDef = {
      id: 'ic-B',
      name: 'IC B',
      circuit: bB.build(),
      inputs: [],
      outputs: [],
    };

    const rootMutual = circuitBuilder();
    rootMutual.add('SUBCIRCUIT', 200, 200, { subcircuitId: 'ic-A' }, 'uA');
    expect(() =>
      sim.load({ ...rootMutual.build(), subcircuits: { 'ic-A': defA, 'ic-B': defB } }),
    ).not.toThrow();
    expect(sim.errors.length).toBeGreaterThan(0);

    // 3. Depth exceeding MAX_SUBCIRCUIT_DEPTH
    expect(MAX_SUBCIRCUIT_DEPTH).toBe(16);
    const deepDefs: Record<string, SubcircuitDef> = {};
    const chainLen = MAX_SUBCIRCUIT_DEPTH + 3;
    for (let i = 0; i < chainLen; i++) {
      const cb = circuitBuilder();
      if (i + 1 < chainLen) {
        cb.add('SUBCIRCUIT', 200, 100, { subcircuitId: `deep-${i + 1}` }, 'next');
      }
      deepDefs[`deep-${i}`] = {
        id: `deep-${i}`,
        name: `Tầng ${i}`,
        circuit: cb.build(),
        inputs: [],
        outputs: [],
      };
    }
    const rootDeep = circuitBuilder();
    rootDeep.add('SUBCIRCUIT', 200, 200, { subcircuitId: 'deep-0' }, 'uDeep');
    expect(() =>
      sim.load({ ...rootDeep.build(), subcircuits: deepDefs }),
    ).not.toThrow();
    expect(sim.errors.length).toBeGreaterThan(0);

    // 4. Missing subcircuit definition
    const rootMissing = circuitBuilder();
    rootMissing.add('SUBCIRCUIT', 200, 200, { subcircuitId: 'non-existent-ic' }, 'uMissing');
    expect(() => sim.load(rootMissing.build())).not.toThrow();
    expect(sim.errors.length).toBeGreaterThan(0);

    // 5. Loading a valid circuit clears previous errors
    sim.load(halfAdder());
    expect(sim.errors).toEqual([]);
  });
});

describe('R1/R4. Store & JSON Round-tripping (useCircuit, parseCircuit)', () => {
  beforeEach(() => {
    const state = useCircuit.getState();
    for (const id of Object.keys(state.icLibrary)) {
      state.deleteSubcircuit(id);
    }
    state.loadCircuit(emptyCircuit());
  });

  it('parseCircuit preserves subcircuits and SUBCIRCUIT components, and handles legacy JSON without subcircuits', () => {
    const haDef = makeHalfAdderSubcircuit();
    const b = circuitBuilder();
    b.add('SWITCH', 60, 100, { label: 'A' }, 'swA');
    b.add('SUBCIRCUIT', 200, 100, { subcircuitId: haDef.id }, 'u1');
    const orig: Circuit = { ...b.build(), subcircuits: { [haDef.id]: haDef } };

    const parsed = parseCircuit(JSON.stringify(orig));
    expect(parsed.components).toHaveLength(2);
    expect(parsed.components.find((c) => c.id === 'u1')?.type).toBe('SUBCIRCUIT');
    expect(parsed.components.find((c) => c.id === 'u1')?.props?.subcircuitId).toBe(haDef.id);
    expect(parsed.subcircuits?.[haDef.id]?.name).toBe(haDef.name);
    expect(parsed.subcircuits?.[haDef.id]?.inputs).toEqual(haDef.inputs);
    expect(parsed.subcircuits?.[haDef.id]?.outputs).toEqual(haDef.outputs);

    // Legacy JSON without `subcircuits`
    const legacyJson = JSON.stringify(halfAdder());
    const legacyParsed = parseCircuit(legacyJson);
    expect(legacyParsed.version).toBe(1);
    expect(legacyParsed.components.length).toBe(halfAdder().components.length);
    expect(legacyParsed.subcircuits).toBeUndefined();

    expect(() => parseCircuit('{"not": "a circuit"}')).toThrow();
  });

  it('createSubcircuit & addSubcircuitInstance embed transitive subcircuits for self-contained JSON export', () => {
    const store = useCircuit.getState();

    // Package Half Adder
    const haInputs: SubcircuitPin[] = [
      { name: 'in0', label: 'A', targetCompId: 'A', targetPin: 'out0' },
      { name: 'in1', label: 'B', targetCompId: 'B', targetPin: 'out0' },
    ];
    const haOutputs: SubcircuitPin[] = [
      { name: 'out0', label: 'S', targetCompId: 'S', targetPin: 'in0' },
      { name: 'out1', label: 'C', targetCompId: 'C', targetPin: 'in0' },
    ];
    const haDef = store.createSubcircuit({
      name: 'HA',
      inputs: haInputs,
      outputs: haOutputs,
      sourceCircuit: halfAdder(),
    });
    expect(useCircuit.getState().icLibrary[haDef.id]).toBeDefined();

    // Build a Full Adder circuit referencing haDef.id and package it into faDef
    const faSource = makeFullAdderFromHalfAdders('tmp-fa', haDef.id, false).circuit;
    const faDef = useCircuit.getState().createSubcircuit({
      name: 'FA',
      inputs: [
        { name: 'in0', label: 'A', targetCompId: 'A', targetPin: 'out0' },
        { name: 'in1', label: 'B', targetCompId: 'B', targetPin: 'out0' },
        { name: 'in2', label: 'Cin', targetCompId: 'Cin', targetPin: 'out0' },
      ],
      outputs: [
        { name: 'out0', label: 'S', targetCompId: 'S', targetPin: 'in0' },
        { name: 'out1', label: 'Cout', targetCompId: 'Cout', targetPin: 'in0' },
      ],
      sourceCircuit: faSource,
    });
    expect(faDef.circuit.subcircuits?.[haDef.id]).toBeDefined();

    // Reset to empty circuit and place an instance of FA; both FA and transitive HA must be embedded
    useCircuit.getState().loadCircuit(emptyCircuit());
    const instId = useCircuit.getState().addSubcircuitInstance(faDef.id, 300, 200);
    expect(instId).not.toBe('');

    const cur = useCircuit.getState();
    expect(cur.selected).toEqual({ kind: 'comp', id: instId });
    expect(cur.circuit.subcircuits?.[faDef.id]).toBeDefined();
    expect(cur.circuit.subcircuits?.[haDef.id]).toBeDefined();

    // Round-trip through JSON & Simulator even after deleting from icLibrary
    const exported = JSON.stringify(cur.circuit);
    useCircuit.getState().deleteSubcircuit(faDef.id);
    useCircuit.getState().deleteSubcircuit(haDef.id);
    const reimported = parseCircuit(exported);
    expect(reimported.subcircuits?.[faDef.id]).toBeDefined();
    expect(reimported.subcircuits?.[haDef.id]).toBeDefined();
  });

  it('loadCircuit merges c.subcircuits into icLibrary and clears/prunes waveformChannels', () => {
    const store = useCircuit.getState();
    const swId = store.addComponent('SWITCH', 100, 100);
    const ledId = store.addComponent('LED', 240, 100);
    store.addWaveformChannel({
      id: `${swId}:out0`,
      compId: swId,
      pin: 'out0',
      label: 'SW',
    });
    store.addWaveformChannel({
      id: `${swId}:out0`, // duplicate should be ignored
      compId: swId,
      pin: 'out0',
      label: 'SW-dup',
    });
    store.addWaveformChannel({
      id: `${ledId}:in0`,
      compId: ledId,
      pin: 'in0',
      label: 'LED',
    });
    expect(useCircuit.getState().waveformChannels).toHaveLength(2);

    // Deleting selected component prunes its waveform channel while keeping others
    useCircuit.getState().select({ kind: 'comp', id: swId });
    useCircuit.getState().deleteSelected();
    expect(useCircuit.getState().waveformChannels.map((c) => c.compId)).toEqual([ledId]);

    // loadCircuit merges custom ICs into icLibrary and clears waveformChannels
    const haDef = makeHalfAdderSubcircuit('imported-ha', 'IC nhập từ tệp');
    const b = circuitBuilder();
    b.add('SUBCIRCUIT', 200, 200, { subcircuitId: haDef.id }, 'u1');
    const imported: Circuit = { ...b.build(), subcircuits: { [haDef.id]: haDef } };

    useCircuit.getState().loadCircuit(imported, '/tmp/imported.logic.json');
    const next = useCircuit.getState();
    expect(next.filePath).toBe('/tmp/imported.logic.json');
    expect(next.modified).toBe(false);
    expect(next.waveformChannels).toEqual([]);
    expect(next.icLibrary[haDef.id]?.name).toBe('IC nhập từ tệp');
    expect(next.past).toEqual([]);
    expect(next.future).toEqual([]);
  });
});

describe('R2. WaveformRecorder', () => {
  it('ignores ticks while channels are empty, and starts cleanly once a channel is added', () => {
    const b = circuitBuilder();
    const clk = b.add('CLOCK', 60, 120, { half: 2 }, 'clk');
    const led = b.add('LED', 200, 120, undefined, 'led');
    b.wire(clk, 'out0', led, 'in0');

    const sim = new Simulator();
    sim.load(b.build());

    const recorder = new WaveformRecorder();
    expect(recorder.maxSamples).toBe(DEFAULT_MAX_WAVEFORM_SAMPLES);
    expect(recorder.isRecording()).toBe(true);

    // Empty-channel guard
    expect(recorder.record(sim)).toBe(false);
    sim.tick();
    expect(recorder.record(sim)).toBe(false);
    expect(recorder.sampleCount()).toBe(0);
    expect(recorder.getTicks()).toEqual([]);

    // Adding first channel starts cleanly from current tick without backfilling missed ticks
    recorder.addChannel({ id: 'clk:out0', compId: 'clk', pin: 'out0', label: 'CLK' });
    expect(recorder.record(sim)).toBe(true);
    expect(recorder.sampleCount()).toBe(1);
    expect(recorder.getTicks()).toEqual([sim.tickCount]);
  });

  it('captures 0, 1, "X" transitions across simulation ticks and CLOCK edges, plus conflict flags', () => {
    const b = circuitBuilder();
    const clk = b.add('CLOCK', 60, 100, { half: 2 }, 'clk');
    const inv = b.add('NOT', 180, 100, undefined, 'inv');
    const ledClk = b.add('LED', 300, 80, undefined, 'ledClk');
    const ledInv = b.add('LED', 300, 140, undefined, 'ledInv');
    const openLed = b.add('LED', 300, 220, undefined, 'openLed');
    const swA = b.add('SWITCH', 60, 300, { on: false }, 'swA');
    const swB = b.add('SWITCH', 60, 360, { on: true }, 'swB');
    const confLed = b.add('LED', 240, 330, undefined, 'confLed');

    b.wire(clk, 'out0', inv, 'in0');
    b.wire(clk, 'out0', ledClk, 'in0');
    b.wire(inv, 'out0', ledInv, 'in0');
    b.wire(swA, 'out0', confLed, 'in0');
    b.wire(swB, 'out0', confLed, 'in0');

    const sim = new Simulator();
    sim.load(b.build());

    const recorder = new WaveformRecorder();
    recorder.setChannels([
      { id: 'clk:out0', compId: clk, pin: 'out0', label: 'CLK' },
      { id: 'inv:out0', compId: inv, pin: 'out0', label: 'INV' },
      { id: 'open:in0', compId: openLed, pin: 'in0', label: 'OPEN' },
      { id: 'conf:in0', compId: confLed, pin: 'in0', label: 'CONF' },
    ]);

    recorder.record(sim);
    for (let i = 0; i < 8; i++) {
      sim.tick();
      recorder.record(sim);
    }

    const clkSeries = recorder.getSeries('clk:out0');
    const invSeries = recorder.getSeries('inv:out0');
    const openSeries = recorder.getSeries('open:in0');
    const confSeries = recorder.getSeries('conf:in0');
    const confFlags = recorder.getConflicts('conf:in0');

    expect(clkSeries.length).toBe(9);
    expect(clkSeries).toContain(0);
    expect(clkSeries).toContain(1);
    expect(invSeries).toContain(0);
    expect(invSeries).toContain(1);
    expect(openSeries.every((v) => v === 'X')).toBe(true);
    expect(confSeries.every((v) => v === 'X')).toBe(true);
    expect(confFlags.slice(1).every((f) => f === true)).toBe(true);
  });

  it('supports pause/resume, duplicate-tick idempotency, mid-stream channel backfill, removal, clear, and maxSamples trimming', () => {
    const b = circuitBuilder();
    const clk = b.add('CLOCK', 60, 120, { half: 1 }, 'clk');
    const inv = b.add('NOT', 180, 120, undefined, 'inv');
    b.wire(clk, 'out0', inv, 'in0');

    const sim = new Simulator();
    sim.load(b.build());

    const recorder = new WaveformRecorder(5);
    recorder.addChannel({ id: 'clk:out0', compId: clk, pin: 'out0', label: 'CLK' });

    // Tick 0 recorded once; duplicate call on same tickCount is ignored
    expect(recorder.record(sim)).toBe(true);
    expect(recorder.record(sim)).toBe(false);
    expect(recorder.sampleCount()).toBe(1);

    // Pause prevents recording
    recorder.setRecording(false);
    expect(recorder.isRecording()).toBe(false);
    sim.tick();
    expect(recorder.record(sim)).toBe(false);
    expect(recorder.sampleCount()).toBe(1);

    // Resume and record ticks 2 & 3
    recorder.setRecording(true);
    sim.tick();
    expect(recorder.record(sim)).toBe(true);
    sim.tick();
    expect(recorder.record(sim)).toBe(true);
    expect(recorder.sampleCount()).toBe(3);

    // Mid-stream channel add backfills previous 3 samples with 'X'
    recorder.addChannel({ id: 'inv:out0', compId: inv, pin: 'out0', label: 'INV' });
    expect(recorder.getSeries('inv:out0')).toEqual(['X', 'X', 'X']);

    // Advance 5 more ticks -> total 8 recorded events, trimmed to maxSamples = 5
    for (let i = 0; i < 5; i++) {
      sim.tick();
      expect(recorder.record(sim)).toBe(true);
    }

    expect(recorder.sampleCount()).toBe(5);
    expect(recorder.getTicks()).toEqual([4, 5, 6, 7, 8]);
    expect(recorder.getSeries('clk:out0')).toHaveLength(5);
    expect(recorder.getSeries('inv:out0')).toHaveLength(5);
    expect(recorder.getSeries('inv:out0').every((v) => v === 0 || v === 1)).toBe(true);

    // Remove channel & clear
    recorder.removeChannel('clk:out0');
    expect(recorder.getChannels().map((c) => c.id)).toEqual(['inv:out0']);
    recorder.clear();
    expect(recorder.sampleCount()).toBe(0);
    expect(recorder.getTicks()).toEqual([]);
    expect(recorder.getSeries('inv:out0')).toEqual([]);
  });
});

describe('R3. generateTruthTable', () => {
  it('generates exact rows for halfAdder (4 rows), fullAdder (8 rows), and hexDecoder (16 rows)', () => {
    // Half Adder
    const haRes = generateTruthTable(halfAdder());
    expect(haRes.ok).toBe(true);
    if (haRes.ok) {
      expect(haRes.inputs.map((i) => i.label)).toEqual(['A', 'B']);
      expect(haRes.outputs.map((o) => o.label)).toEqual(['Tổng (S)', 'Nhớ (C)']);
      expect(haRes.rows).toEqual([
        { inputs: [0, 0], outputs: [0, 0], hasConflict: false },
        { inputs: [0, 1], outputs: [1, 0], hasConflict: false },
        { inputs: [1, 0], outputs: [1, 0], hasConflict: false },
        { inputs: [1, 1], outputs: [0, 1], hasConflict: false },
      ]);
      expect(haRes.warnings).toEqual([]);
    }

    // Full Adder
    const faRes = generateTruthTable(fullAdder());
    expect(faRes.ok).toBe(true);
    if (faRes.ok) {
      expect(faRes.inputs).toHaveLength(3);
      expect(faRes.rows).toHaveLength(8);
      for (const row of faRes.rows) {
        const [a, bv, cin] = row.inputs;
        const sum = a + bv + cin;
        expect(row.outputs).toEqual([sum & 1, (sum >> 1) & 1]);
        expect(row.hasConflict).toBe(false);
      }
    }

    // Hex Decoder (b0 at y=110 -> in0, b1 -> in1, b2 -> in2, b3 at y=290 -> in3)
    const hexRes = generateTruthTable(hexDecoder());
    expect(hexRes.ok).toBe(true);
    if (hexRes.ok) {
      expect(hexRes.inputs).toHaveLength(4);
      expect(hexRes.outputs).toHaveLength(1);
      expect(hexRes.outputs[0].kind).toBe('HEX');
      expect(hexRes.rows).toHaveLength(16);
      for (const row of hexRes.rows) {
        const [b0, b1, b2, b3] = row.inputs;
        const expectedHex = ((b3 << 3) | (b2 << 2) | (b1 << 1) | b0)
          .toString(16)
          .toUpperCase();
        expect(row.outputs).toEqual([expectedHex]);
        expect(row.hasConflict).toBe(false);
      }
    }
  });

  it('detects HEX pin conflicts across all 4 pins (in0..in3)', () => {
    const b = circuitBuilder();
    const sw0 = b.add('SWITCH', 60, 100, { label: 'Bit0' }, 'sw0');
    const swZero = b.add('SWITCH', 60, 160, { label: 'Zero', on: false }, 'swZero');
    const swOne = b.add('SWITCH', 60, 220, { label: 'One', on: true }, 'swOne');
    const hex = b.add('HEX', 300, 160, { label: 'HEX' }, 'hex');

    b.wire(sw0, 'out0', hex, 'in0');
    b.wire(swZero, 'out0', hex, 'in1');
    b.wire(swZero, 'out0', hex, 'in2');
    // Conflict on in3 when swZero !== swOne (0 vs 1)
    b.wire(swZero, 'out0', hex, 'in3');
    b.wire(swOne, 'out0', hex, 'in3');

    const res = generateTruthTable(b.build());
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.rows.some((r) => r.hasConflict)).toBe(true);
      expect(res.rows.some((r) => r.outputs[0] === 'X')).toBe(true);
      expect(res.warnings.length).toBeGreaterThan(0);
    }
  });

  it('generates exact truth table for a circuit using a custom Half Adder IC', () => {
    const haDef = makeHalfAdderSubcircuit();
    const b = circuitBuilder();
    const swA = b.add('SWITCH', 80, 120, { label: 'A' }, 'swA');
    const swB = b.add('SWITCH', 80, 200, { label: 'B' }, 'swB');
    const ic = b.add('SUBCIRCUIT', 240, 160, { subcircuitId: haDef.id }, 'ha');
    const ledS = b.add('LED', 400, 120, { label: 'S' }, 'ledS');
    const ledC = b.add('LED', 400, 200, { label: 'C' }, 'ledC');

    b.wire(swA, 'out0', ic, 'in0');
    b.wire(swB, 'out0', ic, 'in1');
    b.wire(ic, 'out0', ledS, 'in0');
    b.wire(ic, 'out1', ledC, 'in0');

    const res = generateTruthTable({ ...b.build(), subcircuits: { [haDef.id]: haDef } });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.rows).toEqual([
        { inputs: [0, 0], outputs: [0, 0], hasConflict: false },
        { inputs: [0, 1], outputs: [1, 0], hasConflict: false },
        { inputs: [1, 0], outputs: [1, 0], hasConflict: false },
        { inputs: [1, 1], outputs: [0, 1], hasConflict: false },
      ]);
    }
  });

  it('returns graceful Vietnamese errors for sequential components, missing I/O, input limit, feedback, subcircuit errors, and X warnings', () => {
    // 1. SEQUENTIAL_COMPONENT on counter4 (even though it has 0 switches)
    const counterRes = generateTruthTable(counter4());
    expect(counterRes.ok).toBe(false);
    if (!counterRes.ok) {
      expect(counterRes.errorCode).toBe('SEQUENTIAL_COMPONENT');
      expect(counterRes.message.trim().length).toBeGreaterThan(0);
    }

    // 2. SEQUENTIAL_COMPONENT when a DFF is hidden inside a custom SUBCIRCUIT IC
    const dffDef = makeDffIcSubcircuit();
    const dffOuter = circuitBuilder();
    const swD = dffOuter.add('SWITCH', 60, 100, { label: 'D' }, 'swD');
    const swC = dffOuter.add('SWITCH', 60, 180, { label: 'C' }, 'swC');
    const icDff = dffOuter.add('SUBCIRCUIT', 220, 140, { subcircuitId: dffDef.id }, 'icDff');
    const ledQ = dffOuter.add('LED', 380, 120, { label: 'Q' }, 'ledQ');
    dffOuter.wire(swD, 'out0', icDff, 'in0');
    dffOuter.wire(swC, 'out0', icDff, 'in1');
    dffOuter.wire(icDff, 'out0', ledQ, 'in0');

    const dffIcRes = generateTruthTable({
      ...dffOuter.build(),
      subcircuits: { [dffDef.id]: dffDef },
    });
    expect(dffIcRes.ok).toBe(false);
    if (!dffIcRes.ok) {
      expect(dffIcRes.errorCode).toBe('SEQUENTIAL_COMPONENT');
    }

    // 3. NO_INPUTS
    const noIn = circuitBuilder();
    noIn.add('LED', 200, 120, { label: 'L' }, 'L');
    const noInRes = generateTruthTable(noIn.build());
    expect(noInRes.ok).toBe(false);
    if (!noInRes.ok) expect(noInRes.errorCode).toBe('NO_INPUTS');

    // 4. NO_OUTPUTS
    const noOut = circuitBuilder();
    noOut.add('SWITCH', 100, 120, { label: 'A' }, 'A');
    const noOutRes = generateTruthTable(noOut.build());
    expect(noOutRes.ok).toBe(false);
    if (!noOutRes.ok) expect(noOutRes.errorCode).toBe('NO_OUTPUTS');

    // 5. TOO_MANY_INPUTS (> 8)
    expect(MAX_TRUTH_TABLE_INPUTS).toBe(8);
    const tooMany = circuitBuilder();
    const outLed = tooMany.add('LED', 400, 200, { label: 'Y' }, 'Y');
    for (let i = 0; i < 9; i++) {
      const sw = tooMany.add('SWITCH', 80, 60 + i * 40, { label: `I${i}` }, `sw${i}`);
      if (i === 0) tooMany.wire(sw, 'out0', outLed, 'in0');
    }
    const tooManyRes = generateTruthTable(tooMany.build());
    expect(tooManyRes.ok).toBe(false);
    if (!tooManyRes.ok) {
      expect(tooManyRes.errorCode).toBe('TOO_MANY_INPUTS');
      expect(tooManyRes.message).toContain('9');
    }

    // 6. SEQUENTIAL_FEEDBACK: srLatch and NOT self-loop
    const srRes = generateTruthTable(srLatch());
    expect(srRes.ok).toBe(false);
    if (!srRes.ok) expect(srRes.errorCode).toBe('SEQUENTIAL_FEEDBACK');

    const selfLoop = circuitBuilder();
    const slSw = selfLoop.add('SWITCH', 60, 120, { label: 'A' }, 'slSw');
    const slNot = selfLoop.add('NOT', 200, 120, undefined, 'slNot');
    const slLed = selfLoop.add('LED', 340, 120, { label: 'Y' }, 'slLed');
    selfLoop.wire(slNot, 'out0', slNot, 'in0');
    selfLoop.wire(slNot, 'out0', slLed, 'in0');
    // Keep slSw present so NO_INPUTS isn't triggered before feedback check
    expect(slSw).toBeDefined();
    const selfLoopRes = generateTruthTable(selfLoop.build());
    expect(selfLoopRes.ok).toBe(false);
    if (!selfLoopRes.ok) expect(selfLoopRes.errorCode).toBe('SEQUENTIAL_FEEDBACK');

    // 7. Fanout check: AND(x, x) MUST NOT be misclassified as SEQUENTIAL_FEEDBACK
    const fanout = circuitBuilder();
    const fx = fanout.add('SWITCH', 80, 120, { label: 'X' }, 'X');
    const fand = fanout.add('AND', 220, 120, undefined, 'and');
    const fled = fanout.add('LED', 360, 120, { label: 'Y' }, 'Y');
    fanout.wire(fx, 'out0', fand, 'in0');
    fanout.wire(fx, 'out0', fand, 'in1');
    fanout.wire(fand, 'out0', fled, 'in0');
    const fanoutRes = generateTruthTable(fanout.build());
    expect(fanoutRes.ok).toBe(true);
    if (fanoutRes.ok) {
      expect(fanoutRes.rows).toEqual([
        { inputs: [0], outputs: [0], hasConflict: false },
        { inputs: [1], outputs: [1], hasConflict: false },
      ]);
    }

    // 8. SUBCIRCUIT_ERROR on missing IC definition
    const missingIc = circuitBuilder();
    const mSw = missingIc.add('SWITCH', 80, 120, { label: 'A' }, 'mSw');
    const mSub = missingIc.add('SUBCIRCUIT', 220, 120, { subcircuitId: 'missing' }, 'mSub');
    const mLed = missingIc.add('LED', 360, 120, { label: 'Y' }, 'mLed');
    missingIc.wire(mSw, 'out0', mSub, 'in0');
    missingIc.wire(mSub, 'out0', mLed, 'in0');
    const subErrRes = generateTruthTable(missingIc.build());
    expect(subErrRes.ok).toBe(false);
    if (!subErrRes.ok) expect(subErrRes.errorCode).toBe('SUBCIRCUIT_ERROR');

    // 9. 'X' output warning when an LED is disconnected
    const xWarn = circuitBuilder();
    const xSw = xWarn.add('SWITCH', 80, 100, { label: 'A' }, 'xSw');
    const xLed1 = xWarn.add('LED', 240, 100, { label: 'Y1' }, 'xLed1');
    const xLed2 = xWarn.add('LED', 240, 200, { label: 'Y2' }, 'xLed2');
    xWarn.wire(xSw, 'out0', xLed1, 'in0');
    expect(xLed2).toBeDefined();
    const xWarnRes = generateTruthTable(xWarn.build());
    expect(xWarnRes.ok).toBe(true);
    if (xWarnRes.ok) {
      expect(xWarnRes.rows.every((r) => r.outputs[1] === 'X')).toBe(true);
      expect(xWarnRes.warnings.length).toBeGreaterThan(0);
    }
  });
});
