import { beforeEach, describe, expect, it } from 'vitest';
import { circuitBuilder } from './engine/builder';
import { COMPONENTS, DEFAULT_NOTE_FONT_SIZE, DEFAULT_NOTE_TEXT } from './engine/components';
import { Simulator } from './engine/simulator';
import { generateTruthTable } from './engine/truthTable';
import {
  emptyCircuit,
  type Circuit,
  type CompInstance,
  type SubcircuitDef,
} from './engine/types';
import { halfAdder } from './examples';
import { parseCircuit, useCircuit } from './store/circuitStore';
import {
  compBounds,
  computeFitView,
  wireMidpoint,
  wirePath,
  type PinEndpoint,
} from './ui/geometry';

function resetStore() {
  const state = useCircuit.getState();
  for (const id of Object.keys(state.icLibrary)) {
    state.deleteSubcircuit(id);
  }
  state.setWireStyle('orthogonal');
  state.loadCircuit(emptyCircuit());
  useCircuit.setState({ clipboard: null });
}

function makeHalfAdderIc(id = 'ic-ha-m2', name = 'Half Adder M2'): SubcircuitDef {
  return {
    id,
    name,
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

function makeNestedFullAdderIc(faId = 'ic-fa-m2', haId = 'ic-ha-m2'): SubcircuitDef {
  const b = circuitBuilder();
  const a = b.add('SWITCH', 60, 100, { label: 'A' }, 'A');
  const bv = b.add('SWITCH', 60, 180, { label: 'B' }, 'B');
  const cin = b.add('SWITCH', 60, 260, { label: 'Cin' }, 'Cin');
  const ha1 = b.add('SUBCIRCUIT', 220, 140, { subcircuitId: haId }, 'ha1');
  const ha2 = b.add('SUBCIRCUIT', 380, 200, { subcircuitId: haId }, 'ha2');
  const orGate = b.add('OR', 520, 260, undefined, 'or1');
  const ledS = b.add('LED', 660, 180, { label: 'S' }, 'S');
  const ledC = b.add('LED', 660, 260, { label: 'Cout' }, 'Cout');

  b.wire(a, 'out0', ha1, 'in0');
  b.wire(bv, 'out0', ha1, 'in1');
  b.wire(ha1, 'out0', ha2, 'in0');
  b.wire(cin, 'out0', ha2, 'in1');
  b.wire(ha2, 'out0', ledS, 'in0');
  b.wire(ha1, 'out1', orGate, 'in0');
  b.wire(ha2, 'out1', orGate, 'in1');
  b.wire(orGate, 'out0', ledC, 'in0');

  const inner = b.build();
  inner.subcircuits = { [haId]: makeHalfAdderIc(haId) };

  return {
    id: faId,
    name: 'Full Adder M2',
    circuit: inner,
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

function parseOrthoSegments(path: string): Array<{ x1: number; y1: number; x2: number; y2: number }> {
  expect(path).not.toContain('C');
  const tokens = path.trim().split(/\s+/);
  const pts: Array<{ x: number; y: number }> = [];
  let i = 0;
  while (i < tokens.length) {
    const cmd = tokens[i];
    expect(cmd === 'M' || cmd === 'L').toBe(true);
    const x = Number(tokens[i + 1]);
    const y = Number(tokens[i + 2]);
    expect(Number.isFinite(x)).toBe(true);
    expect(Number.isFinite(y)).toBe(true);
    pts.push({ x, y });
    i += 3;
  }
  expect(pts.length).toBeGreaterThanOrEqual(2);
  const segs: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  for (let k = 0; k < pts.length - 1; k++) {
    segs.push({ x1: pts[k].x, y1: pts[k].y, x2: pts[k + 1].x, y2: pts[k + 1].y });
  }
  return segs;
}

describe('M2. Store Multi-Select, Wire Style, Copy/Paste, Group Rotate & Delete', () => {
  beforeEach(() => {
    resetStore();
  });

  it('defaults wireStyle to orthogonal, toggles to bezier, and keeps select/selectMany/toggleSelectComp/toggleSelectWire in sync', () => {
    expect(useCircuit.getState().wireStyle).toBe('orthogonal');
    useCircuit.getState().setWireStyle('bezier');
    expect(useCircuit.getState().wireStyle).toBe('bezier');
    useCircuit.getState().setWireStyle('orthogonal');
    expect(useCircuit.getState().wireStyle).toBe('orthogonal');

    const s = useCircuit.getState();
    const c1 = s.addComponent('SWITCH', 100, 100);
    const c2 = s.addComponent('NOT', 220, 100);
    const c3 = s.addComponent('LED', 340, 100);
    s.addWire({ comp: c1, pin: 'out0' }, { comp: c2, pin: 'in0' });
    s.addWire({ comp: c2, pin: 'out0' }, { comp: c3, pin: 'in0' });
    const [w1, w2] = useCircuit.getState().circuit.wires.map((w) => w.id);

    // Single component selection via selectMany (with duplicates)
    useCircuit.getState().selectMany([c1, c1], []);
    expect(useCircuit.getState().selectedCompIds).toEqual([c1]);
    expect(useCircuit.getState().selectedWireIds).toEqual([]);
    expect(useCircuit.getState().selected).toEqual({ kind: 'comp', id: c1 });

    // Multi component selection clears `selected` to null
    useCircuit.getState().selectMany([c1, c2], [w1, w1]);
    expect(useCircuit.getState().selectedCompIds).toEqual([c1, c2]);
    expect(useCircuit.getState().selectedWireIds).toEqual([w1]);
    expect(useCircuit.getState().selected).toBeNull();

    // Single wire selection via selectMany
    useCircuit.getState().selectMany([], [w2]);
    expect(useCircuit.getState().selectedCompIds).toEqual([]);
    expect(useCircuit.getState().selectedWireIds).toEqual([w2]);
    expect(useCircuit.getState().selected).toEqual({ kind: 'wire', id: w2 });

    // Empty selection
    useCircuit.getState().selectMany([], []);
    expect(useCircuit.getState().selected).toBeNull();

    // toggleSelectComp adds, preserves wires, and syncs `selected`
    useCircuit.getState().toggleSelectComp(c1);
    expect(useCircuit.getState().selectedCompIds).toEqual([c1]);
    expect(useCircuit.getState().selected).toEqual({ kind: 'comp', id: c1 });

    useCircuit.getState().toggleSelectComp(c2);
    expect(useCircuit.getState().selectedCompIds).toEqual([c1, c2]);
    expect(useCircuit.getState().selected).toBeNull();

    useCircuit.getState().toggleSelectWire(w1);
    expect(useCircuit.getState().selectedWireIds).toEqual([w1]);
    expect(useCircuit.getState().selected).toBeNull();

    // Removing both comps leaves single wire selected
    useCircuit.getState().toggleSelectComp(c1);
    useCircuit.getState().toggleSelectComp(c2);
    expect(useCircuit.getState().selectedCompIds).toEqual([]);
    expect(useCircuit.getState().selectedWireIds).toEqual([w1]);
    expect(useCircuit.getState().selected).toEqual({ kind: 'wire', id: w1 });

    // Removing last wire clears selection
    useCircuit.getState().toggleSelectWire(w1);
    expect(useCircuit.getState().selectedWireIds).toEqual([]);
    expect(useCircuit.getState().selected).toBeNull();

    // select({ kind: 'comp' }) and undo/redo reset sync
    useCircuit.getState().select({ kind: 'comp', id: c3 });
    expect(useCircuit.getState().selectedCompIds).toEqual([c3]);
    expect(useCircuit.getState().selectedWireIds).toEqual([]);

    useCircuit.getState().undo();
    expect(useCircuit.getState().selected).toBeNull();
    expect(useCircuit.getState().selectedCompIds).toEqual([]);
    expect(useCircuit.getState().selectedWireIds).toEqual([]);

    useCircuit.getState().redo();
    expect(useCircuit.getState().selected).toBeNull();
    expect(useCircuit.getState().selectedCompIds).toEqual([]);
    expect(useCircuit.getState().selectedWireIds).toEqual([]);
  });

  it('copySelected and pasteClipboard preserve internal wires, drop external wires, generate fresh IDs, and cascade +20/+20 offsets', () => {
    const store = useCircuit.getState();
    const sw = store.addComponent('SWITCH', 100, 100);
    const notGate = store.addComponent('NOT', 220, 100);
    const led = store.addComponent('LED', 340, 100);
    store.updateProps(notGate, { label: 'INV1' });
    store.addWire({ comp: sw, pin: 'out0' }, { comp: notGate, pin: 'in0' }); // internal to [sw, notGate]
    store.addWire({ comp: notGate, pin: 'out0' }, { comp: led, pin: 'in0' }); // external to unselected led

    // Nothing happens on empty selection
    useCircuit.getState().select(null);
    useCircuit.getState().copySelected();
    expect(useCircuit.getState().clipboard).toBeNull();
    expect(useCircuit.getState().pasteClipboard()).toEqual([]);

    // Select sw and notGate (NOT led), then copy
    useCircuit.getState().selectMany([sw, notGate]);
    useCircuit.getState().copySelected();

    const clip = useCircuit.getState().clipboard;
    expect(clip).not.toBeNull();
    expect(clip!.components).toHaveLength(2);
    expect(clip!.wires).toHaveLength(1);
    expect(clip!.wires[0].a.comp).toBe(sw);
    expect(clip!.wires[0].b.comp).toBe(notGate);

    // First paste: +20,+20 offset, fresh IDs, internal wire remapped & selected
    const pasted1 = useCircuit.getState().pasteClipboard();
    expect(pasted1).toHaveLength(2);
    expect(pasted1[0]).not.toBe(sw);
    expect(pasted1[1]).not.toBe(notGate);

    let state = useCircuit.getState();
    expect(state.circuit.components).toHaveLength(5);
    expect(state.circuit.wires).toHaveLength(3); // 2 original + 1 pasted internal wire

    const p1Sw = state.circuit.components.find((c) => c.id === pasted1[0])!;
    const p1Not = state.circuit.components.find((c) => c.id === pasted1[1])!;
    expect({ x: p1Sw.x, y: p1Sw.y }).toEqual({ x: 120, y: 120 });
    expect({ x: p1Not.x, y: p1Not.y }).toEqual({ x: 240, y: 120 });
    expect(p1Not.props?.label).toBe('INV1');

    // Mutating pasted props must not mutate original
    useCircuit.getState().updateProps(p1Not.id, { label: 'INV_COPY' });
    expect(useCircuit.getState().circuit.components.find((c) => c.id === notGate)?.props?.label).toBe('INV1');

    const p1Wire = useCircuit.getState().circuit.wires[2];
    expect(p1Wire.a).toEqual({ comp: p1Sw.id, pin: 'out0' });
    expect(p1Wire.b).toEqual({ comp: p1Not.id, pin: 'in0' });

    // Second paste cascades by another (+20, +20) => (+40, +40) from original
    const pasted2 = useCircuit.getState().pasteClipboard();
    expect(pasted2).toHaveLength(2);
    expect(new Set([...pasted1, ...pasted2, sw, notGate]).size).toBe(6);

    state = useCircuit.getState();
    const p2Sw = state.circuit.components.find((c) => c.id === pasted2[0])!;
    const p2Not = state.circuit.components.find((c) => c.id === pasted2[1])!;
    expect({ x: p2Sw.x, y: p2Sw.y }).toEqual({ x: 140, y: 140 });
    expect({ x: p2Not.x, y: p2Not.y }).toEqual({ x: 260, y: 140 });
    expect(state.selectedCompIds).toEqual(pasted2);
    expect(state.selectedWireIds).toHaveLength(1);
    expect(state.selectedWireIds[0]).not.toBe(p1Wire.id);
  });

  it('copySelected and pasteClipboard preserve transitive SUBCIRCUIT definitions after newCircuit or icLibrary removal', () => {
    const haDef = makeHalfAdderIc('ha-trans', 'HA Trans');
    const faDef = makeNestedFullAdderIc('fa-trans', haDef.id);

    const b = circuitBuilder();
    const swA = b.add('SWITCH', 60, 80, { label: 'A' }, 'swA');
    const swB = b.add('SWITCH', 60, 140, { label: 'B' }, 'swB');
    const swCin = b.add('SWITCH', 60, 200, { label: 'Cin' }, 'swCin');
    const faInst = b.add('SUBCIRCUIT', 240, 140, { subcircuitId: faDef.id }, 'faInst');
    const ledS = b.add('LED', 420, 110, { label: 'S' }, 'ledS');
    const ledC = b.add('LED', 420, 170, { label: 'Cout' }, 'ledC');
    b.wire(swA, 'out0', faInst, 'in0');
    b.wire(swB, 'out0', faInst, 'in1');
    b.wire(swCin, 'out0', faInst, 'in2');
    b.wire(faInst, 'out0', ledS, 'in0');
    b.wire(faInst, 'out1', ledC, 'in0');

    const sourceCircuit: Circuit = {
      ...b.build(),
      subcircuits: { [faDef.id]: faDef },
    };

    useCircuit.getState().loadCircuit(sourceCircuit);
    useCircuit.getState().selectMany([swA, swB, swCin, faInst, ledS, ledC]);
    useCircuit.getState().copySelected();

    // Clear circuit AND delete from icLibrary before pasting
    useCircuit.getState().loadCircuit(emptyCircuit());
    useCircuit.getState().deleteSubcircuit(faDef.id);
    useCircuit.getState().deleteSubcircuit(haDef.id);
    expect(useCircuit.getState().icLibrary[faDef.id]).toBeUndefined();
    expect(useCircuit.getState().icLibrary[haDef.id]).toBeUndefined();

    const pastedIds = useCircuit.getState().pasteClipboard();
    expect(pastedIds).toHaveLength(6);

    const pastedCircuit = useCircuit.getState().circuit;
    expect(pastedCircuit.subcircuits?.[faDef.id]).toBeDefined();
    expect(pastedCircuit.subcircuits?.[haDef.id]).toBeDefined();

    // Verify pasted Full Adder IC circuit simulates accurately
    const sim = new Simulator();
    sim.load(pastedCircuit);
    expect(sim.errors).toEqual([]);

    const [pSwA, pSwB, pSwCin, , pLedS, pLedC] = pastedIds;
    sim.setSwitch(pSwA, true);
    sim.setSwitch(pSwB, true);
    sim.setSwitch(pSwCin, false);
    sim.runUntilStable(100);
    expect(sim.getPin(pLedS, 'in0')).toBe(0);
    expect(sim.getPin(pLedC, 'in0')).toBe(1);

    sim.setSwitch(pSwCin, true);
    sim.runUntilStable(100);
    expect(sim.getPin(pLedS, 'in0')).toBe(1);
    expect(sim.getPin(pLedC, 'in0')).toBe(1);
  });

  it('rotates all selected components in one undoable step via rotateSelected', () => {
    const store = useCircuit.getState();
    const c1 = store.addComponent('AND', 100, 100);
    const c2 = store.addComponent('OR', 200, 100);
    const c3 = store.addComponent('NOT', 300, 100);
    // Rotate c1 once first so we test wraparound/non-zero start too
    useCircuit.getState().select({ kind: 'comp', id: c1 });
    useCircuit.getState().rotateSelected(); // c1 -> 90

    const pastBefore = useCircuit.getState().past.length;
    useCircuit.getState().selectMany([c1, c2]);
    useCircuit.getState().rotateSelected();

    expect(useCircuit.getState().past.length).toBe(pastBefore + 1);
    const getRot = (id: string) =>
      useCircuit.getState().circuit.components.find((c) => c.id === id)?.rot;
    expect(getRot(c1)).toBe(180);
    expect(getRot(c2)).toBe(90);
    expect(getRot(c3)).toBe(0);

    // Single undo reverts both c1 and c2
    useCircuit.getState().undo();
    expect(getRot(c1)).toBe(90);
    expect(getRot(c2)).toBe(0);
    expect(getRot(c3)).toBe(0);

    // Single redo reapplies both
    useCircuit.getState().redo();
    expect(getRot(c1)).toBe(180);
    expect(getRot(c2)).toBe(90);
    expect(getRot(c3)).toBe(0);
  });

  it('deletes selected components, connected wires, and selected wires in one undoable step via deleteSelected', () => {
    const store = useCircuit.getState();
    const sw = store.addComponent('SWITCH', 80, 100);
    const not1 = store.addComponent('NOT', 200, 100);
    const led1 = store.addComponent('LED', 320, 100);
    const sw2 = store.addComponent('SWITCH', 80, 220);
    const led2 = store.addComponent('LED', 320, 220);

    store.addWire({ comp: sw, pin: 'out0' }, { comp: not1, pin: 'in0' }); // wConn1 (connected to not1)
    store.addWire({ comp: not1, pin: 'out0' }, { comp: led1, pin: 'in0' }); // wConn2 (connected to not1)
    store.addWire({ comp: sw2, pin: 'out0' }, { comp: led2, pin: 'in0' }); // wStandalone (explicitly selected)

    const [wConn1, wConn2, wStandalone] = useCircuit.getState().circuit.wires.map((w) => w.id);
    expect([wConn1, wConn2]).toHaveLength(2);

    store.addWaveformChannel({ id: `${not1}:out0`, compId: not1, pin: 'out0', label: 'N1' });
    store.addWaveformChannel({ id: `${sw2}:out0`, compId: sw2, pin: 'out0', label: 'SW2' });

    const pastBefore = useCircuit.getState().past.length;
    useCircuit.getState().selectMany([sw, not1], [wStandalone]);
    useCircuit.getState().deleteSelected();

    let state = useCircuit.getState();
    expect(state.past.length).toBe(pastBefore + 1);
    expect(state.circuit.components.map((c) => c.id)).toEqual([led1, sw2, led2]);
    expect(state.circuit.wires).toEqual([]);
    expect(state.selected).toBeNull();
    expect(state.selectedCompIds).toEqual([]);
    expect(state.selectedWireIds).toEqual([]);
    expect(state.waveformChannels.map((ch) => ch.compId)).toEqual([sw2]);

    // Single undo restores all components and all 3 wires
    useCircuit.getState().undo();
    state = useCircuit.getState();
    expect(state.circuit.components).toHaveLength(5);
    expect(state.circuit.wires).toHaveLength(3);

    // Single redo deletes them again
    useCircuit.getState().redo();
    state = useCircuit.getState();
    expect(state.circuit.components.map((c) => c.id)).toEqual([led1, sw2, led2]);
    expect(state.circuit.wires).toEqual([]);
  });
});

describe('M2. NOTE Component Behavior (Store, Bounds, Simulator, Truth Table)', () => {
  beforeEach(() => {
    resetStore();
  });

  it('defines NOTE with util category, upright bounds, clamped fontSize, and JSON round-trip', () => {
    expect(COMPONENTS.NOTE.w).toBe(140);
    expect(COMPONENTS.NOTE.h).toBe(56);
    expect(COMPONENTS.NOTE.inputs).toEqual([]);
    expect(COMPONENTS.NOTE.outputs).toEqual([]);
    expect(COMPONENTS.NOTE.category).toBe('util');

    const noteId = useCircuit.getState().addComponent('NOTE', 200, 150);
    const created = useCircuit.getState().circuit.components.find((c) => c.id === noteId)!;
    expect(created.props?.text).toBe(DEFAULT_NOTE_TEXT);
    expect(created.props?.fontSize).toBe(DEFAULT_NOTE_FONT_SIZE);

    useCircuit.getState().updateProps(noteId, { text: 'Dòng 1\nDòng 2', fontSize: 99 });
    const updated = useCircuit.getState().circuit.components.find((c) => c.id === noteId)!;
    expect(updated.props?.text).toBe('Dòng 1\nDòng 2');
    expect(updated.props?.fontSize).toBe(28);

    useCircuit.getState().updateProps(noteId, { fontSize: 4 });
    expect(
      useCircuit.getState().circuit.components.find((c) => c.id === noteId)?.props?.fontSize,
    ).toBe(10);

    // NOTE stays upright regardless of rotation
    const rotatedNote: CompInstance = {
      id: 'n-rot',
      type: 'NOTE',
      x: 200,
      y: 150,
      rot: 90,
      props: { text: 'Test', fontSize: 14 },
    };
    expect(compBounds(rotatedNote)).toEqual({ x: 130, y: 122, w: 140, h: 56 });

    // parseCircuit preserves and clamps NOTE props
    const parsed = parseCircuit(
      JSON.stringify({
        version: 1,
        components: [{ id: 'n1', type: 'NOTE', x: 100, y: 100, rot: 0, props: { fontSize: 40 } }],
        wires: [],
      }),
    );
    expect(parsed.components[0].props?.text).toBe(DEFAULT_NOTE_TEXT);
    expect(parsed.components[0].props?.fontSize).toBe(28);
  });

  it('is ignored by Simulator (no nets, no errors) and ignored by generateTruthTable', () => {
    const ha = halfAdder();
    const haWithNote: Circuit = {
      ...ha,
      components: [
        ...ha.components,
        {
          id: 'note1',
          type: 'NOTE',
          x: 260,
          y: 40,
          rot: 90,
          props: { text: 'Bộ cộng bán phần\nS = A ⊕ B', fontSize: 16 },
        },
        {
          id: 'note2',
          type: 'NOTE',
          x: 420,
          y: 40,
          rot: 0,
          props: { text: 'C = A · B', fontSize: 12 },
        },
      ],
    };

    const sim = new Simulator();
    sim.load(haWithNote);
    expect(sim.errors).toEqual([]);
    expect(sim.comps.some((c) => c.inst.type === 'NOTE')).toBe(false);
    expect(sim.comps).toHaveLength(ha.components.length);

    sim.setSwitch('A', true);
    sim.setSwitch('B', true);
    sim.runUntilStable(50);
    expect(sim.getPin('S', 'in0')).toBe(0);
    expect(sim.getPin('C', 'in0')).toBe(1);

    // Truth table ignores NOTE completely
    const ttRes = generateTruthTable(haWithNote);
    expect(ttRes.ok).toBe(true);
    if (ttRes.ok) {
      expect(ttRes.inputs).toHaveLength(2);
      expect(ttRes.outputs).toHaveLength(2);
      expect(ttRes.rows).toEqual([
        { inputs: [0, 0], outputs: [0, 0], hasConflict: false },
        { inputs: [0, 1], outputs: [1, 0], hasConflict: false },
        { inputs: [1, 0], outputs: [1, 0], hasConflict: false },
        { inputs: [1, 1], outputs: [0, 1], hasConflict: false },
      ]);
    }

    // Circuit with ONLY NOTE returns NO_INPUTS
    const noteOnly: Circuit = {
      version: 1,
      components: [{ id: 'nOnly', type: 'NOTE', x: 100, y: 100, rot: 0, props: { text: 'Hi' } }],
      wires: [],
    };
    const simNoteOnly = new Simulator();
    simNoteOnly.load(noteOnly);
    expect(simNoteOnly.errors).toEqual([]);
    expect(simNoteOnly.comps).toHaveLength(0);
    expect(simNoteOnly.nets).toHaveLength(0);

    const ttNoteOnly = generateTruthTable(noteOnly);
    expect(ttNoteOnly.ok).toBe(false);
    if (!ttNoteOnly.ok) {
      expect(ttNoteOnly.errorCode).toBe('NO_INPUTS');
    }
  });
});

describe('M2. Wire Routing Geometry & Fit-to-View', () => {
  it('wirePath defaults to orthogonal with strictly H/V M/L segments across all pin orientations, and toggles bezier C', () => {
    const cases: Array<{ name: string; a: PinEndpoint; b: PinEndpoint }> = [
      {
        name: 'forward horizontal',
        a: { x: 100, y: 100, dx: 1, dy: 0 },
        b: { x: 260, y: 160, dx: -1, dy: 0 },
      },
      {
        name: 'reversed horizontal close Y (midY clearance)',
        a: { x: 260, y: 100, dx: 1, dy: 0 },
        b: { x: 100, y: 110, dx: -1, dy: 0 },
      },
      {
        name: 'reversed horizontal far Y',
        a: { x: 260, y: 100, dx: 1, dy: 0 },
        b: { x: 100, y: 200, dx: -1, dy: 0 },
      },
      {
        name: 'same-direction horizontal',
        a: { x: 100, y: 100, dx: 1, dy: 0 },
        b: { x: 220, y: 105, dx: 1, dy: 0 },
      },
      {
        name: 'forward vertical',
        a: { x: 100, y: 100, dx: 0, dy: 1 },
        b: { x: 180, y: 260, dx: 0, dy: -1 },
      },
      {
        name: 'reversed vertical close X (midX clearance)',
        a: { x: 100, y: 260, dx: 0, dy: 1 },
        b: { x: 110, y: 100, dx: 0, dy: -1 },
      },
      {
        name: 'perpendicular horiz -> vert',
        a: { x: 100, y: 100, dx: 1, dy: 0 },
        b: { x: 200, y: 200, dx: 0, dy: -1 },
      },
      {
        name: 'perpendicular vert -> horiz',
        a: { x: 100, y: 100, dx: 0, dy: 1 },
        b: { x: 220, y: 180, dx: -1, dy: 0 },
      },
    ];

    for (const tc of cases) {
      const defaultPath = wirePath(tc.a, tc.b);
      const orthoPath = wirePath(tc.a, tc.b, 'orthogonal');
      expect(defaultPath).toBe(orthoPath);

      const segs = parseOrthoSegments(orthoPath);
      expect(segs[0].x1).toBe(tc.a.x);
      expect(segs[0].y1).toBe(tc.a.y);
      expect(segs[segs.length - 1].x2).toBe(tc.b.x);
      expect(segs[segs.length - 1].y2).toBe(tc.b.y);

      for (const s of segs) {
        const isHoriz = s.y1 === s.y2;
        const isVert = s.x1 === s.x2;
        expect(isHoriz || isVert, `${tc.name} had diagonal segment`).toBe(true);
      }

      const midOrtho = wireMidpoint(tc.a, tc.b, 'orthogonal');
      expect(Number.isFinite(midOrtho.x)).toBe(true);
      expect(Number.isFinite(midOrtho.y)).toBe(true);

      const bezierPath = wirePath(tc.a, tc.b, 'bezier');
      expect(bezierPath.startsWith(`M ${tc.a.x} ${tc.a.y} C `)).toBe(true);
      expect(bezierPath.endsWith(`${tc.b.x} ${tc.b.y}`)).toBe(true);

      const midBezier = wireMidpoint(tc.a, tc.b, 'bezier');
      expect(Number.isFinite(midBezier.x)).toBe(true);
      expect(Number.isFinite(midBezier.y)).toBe(true);
    }

    // Reversed horizontal close Y must detour outside +/-40 clearance channel
    const revSegs = parseOrthoSegments(
      wirePath({ x: 260, y: 100, dx: 1, dy: 0 }, { x: 100, y: 110, dx: -1, dy: 0 }, 'orthogonal'),
    );
    const ys = revSegs.flatMap((s) => [s.y1, s.y2]);
    expect(Math.min(...ys)).toBeLessThan(100 - 20);
  });

  it('computeFitView handles empty/zero viewports, centers bounds within padding=48, and clamps k to [0.3, 2.0]', () => {
    expect(computeFitView([], undefined, 800, 600)).toEqual({ x: 40, y: 20, k: 1 });

    const single: CompInstance[] = [{ id: 'a', type: 'AND', x: 200, y: 150, rot: 0 }];
    expect(computeFitView(single, undefined, 0, 600)).toEqual({ x: 40, y: 20, k: 1 });
    expect(computeFitView(single, undefined, 800, 0)).toEqual({ x: 40, y: 20, k: 1 });

    // Medium circuit -> fitted and centered with padding=48
    const pair: CompInstance[] = [
      { id: 'c1', type: 'SWITCH', x: 100, y: 100, rot: 0 }, // bounds [80..120, 80..120]
      { id: 'c2', type: 'LED', x: 500, y: 300, rot: 0 }, // bounds [480..520, 280..320]
    ];
    // Union bounds: minX=80, maxX=520 (w=440), minY=80, maxY=320 (h=240), center=(300, 200)
    const view = computeFitView(pair, undefined, 800, 600);
    // availW=704, availH=504 => k = min(704/440=1.6, 504/240=2.1) = 1.6
    expect(view.k).toBeCloseTo(1.6, 6);
    expect(300 * view.k + view.x).toBeCloseTo(400, 6);
    expect(200 * view.k + view.y).toBeCloseTo(300, 6);
    // Left/right projected bounds sit right at padding=48
    expect(80 * view.k + view.x).toBeCloseTo(48, 6);
    expect(520 * view.k + view.x).toBeCloseTo(800 - 48, 6);

    // Clamp max k = 2.0 on tiny circuit in large viewport
    const maxZoom = computeFitView(single, undefined, 1600, 1200);
    expect(maxZoom.k).toBe(2.0);
    expect(200 * maxZoom.k + maxZoom.x).toBeCloseTo(800, 6);
    expect(150 * maxZoom.k + maxZoom.y).toBeCloseTo(600, 6);

    // Clamp min k = 0.3 on huge spread-out circuit in compact viewport
    const huge: CompInstance[] = [
      { id: 'h1', type: 'SWITCH', x: -2000, y: -1500, rot: 0 },
      { id: 'h2', type: 'LED', x: 2000, y: 1500, rot: 0 },
    ];
    const minZoom = computeFitView(huge, undefined, 600, 400);
    expect(minZoom.k).toBe(0.3);
  });
});
