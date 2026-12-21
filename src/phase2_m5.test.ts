import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PROBLEMS } from './content/defaultProblems';
import { circuitBuilder } from './engine/builder';
import { gradeProblem, parseProblemJson, type ProblemDef } from './engine/problems';
import type { Circuit, SubcircuitDef } from './engine/types';

function loadProblem1(): ProblemDef {
  const raw = readFileSync(resolve(process.cwd(), 'content/problems/01-xor-from-nand.json'), 'utf8');
  return parseProblemJson(raw);
}

describe('M5. parseProblemJson & Starter Problem 1 (01-xor-from-nand)', () => {
  it('parses content/problems/01-xor-from-nand.json accurately and matches bundled fallback', () => {
    const p = loadProblem1();
    expect(p.id).toBe('01-xor-from-nand');
    expect(p.order).toBe(1);
    expect(p.difficulty).toBe('easy');
    expect(p.parGates).toBe(4);
    expect(p.allowedComponents).toEqual(['NAND', 'SWITCH', 'LED', 'NOTE']);
    expect(p.starterCircuit.components.map((c) => c.id)).toEqual(['A', 'B', 'Out']);
    expect(p.tests).toHaveLength(5);
    expect(p.tests[4].steps).toHaveLength(4);

    // Bundled fallback matches external file
    expect(DEFAULT_PROBLEMS[0]).toEqual(p);
  });

  it('rejects malformed JSON and invalid problem schemas cleanly', () => {
    expect(() => parseProblemJson('{invalid')).toThrow();
    expect(() => parseProblemJson('{}')).toThrow();
    expect(() => parseProblemJson(JSON.stringify({ id: 'x', title: 'T', tests: [] }))).toThrow();
    expect(() =>
      parseProblemJson(
        JSON.stringify({
          id: 'x',
          title: 'T',
          starterCircuit: { version: 1, components: [], wires: [] },
          tests: [{ name: 't', steps: [{ inputs: { A: 2 }, expected: { Out: 0 } }] }],
        }),
      ),
    ).toThrow();
    expect(() =>
      parseProblemJson(
        JSON.stringify({
          id: 'x',
          title: 'T',
          starterCircuit: null,
          tests: [{ name: 't', steps: [{ inputs: { A: 0 }, expected: { Out: 0 } }] }],
        }),
      ),
    ).toThrow();
  });
});

describe('M5. gradeProblem Auto-Grader on 01-xor-from-nand', () => {
  it('passes optimal 4-NAND XOR solution (plus NOTE) with isOptimal=true and gateCount=4', () => {
    const problem = loadProblem1();
    const b = circuitBuilder();
    const a = b.add('SWITCH', 100, 120, { label: 'A' }, 'A');
    const bv = b.add('SWITCH', 100, 240, { label: 'B' }, 'B');
    const t1 = b.add('NAND', 220, 180, undefined, 'n1');
    const t2 = b.add('NAND', 340, 120, undefined, 'n2');
    const t3 = b.add('NAND', 340, 240, undefined, 'n3');
    const t4 = b.add('NAND', 460, 180, undefined, 'n4');
    const out = b.add('LED', 560, 180, { label: 'Out' }, 'Out');
    b.add('NOTE', 240, 40, { text: '4-NAND XOR tối ưu' }, 'note1');

    b.wire(a, 'out0', t1, 'in0');
    b.wire(bv, 'out0', t1, 'in1');
    b.wire(a, 'out0', t2, 'in0');
    b.wire(t1, 'out0', t2, 'in1');
    b.wire(t1, 'out0', t3, 'in0');
    b.wire(bv, 'out0', t3, 'in1');
    b.wire(t2, 'out0', t4, 'in0');
    b.wire(t3, 'out0', t4, 'in1');
    b.wire(t4, 'out0', out, 'in0');

    const res = gradeProblem(problem, b.build());
    expect(res.passed).toBe(true);
    expect(res.isOptimal).toBe(true);
    expect(res.passedTests).toBe(5);
    expect(res.totalTests).toBe(5);
    expect(res.gateCount).toBe(4);
    expect(res.disallowedComponents).toEqual([]);
    expect(res.missingPins).toEqual([]);
    expect(res.results.every((r) => r.passed)).toBe(true);
  });

  it('passes valid 5-NAND XOR solution with isOptimal=false and gateCount=5', () => {
    const problem = loadProblem1();
    const b = circuitBuilder();
    const a = b.add('SWITCH', 80, 120, { label: 'A' }, 'A');
    const bv = b.add('SWITCH', 80, 240, { label: 'B' }, 'B');
    const notA = b.add('NAND', 200, 100, undefined, 'na');
    const notB = b.add('NAND', 200, 260, undefined, 'nb');
    const t1 = b.add('NAND', 340, 130, undefined, 't1');
    const t2 = b.add('NAND', 340, 230, undefined, 't2');
    const outGate = b.add('NAND', 460, 180, undefined, 'outG');
    const out = b.add('LED', 560, 180, { label: 'Out' }, 'Out');

    // ~A = NAND(A, A), ~B = NAND(B, B)
    b.wire(a, 'out0', notA, 'in0');
    b.wire(a, 'out0', notA, 'in1');
    b.wire(bv, 'out0', notB, 'in0');
    b.wire(bv, 'out0', notB, 'in1');
    // t1 = NAND(A, ~B), t2 = NAND(~A, B)
    b.wire(a, 'out0', t1, 'in0');
    b.wire(notB, 'out0', t1, 'in1');
    b.wire(notA, 'out0', t2, 'in0');
    b.wire(bv, 'out0', t2, 'in1');
    // Out = NAND(t1, t2) = A·~B + ~A·B
    b.wire(t1, 'out0', outGate, 'in0');
    b.wire(t2, 'out0', outGate, 'in1');
    b.wire(outGate, 'out0', out, 'in0');

    const res = gradeProblem(problem, b.build());
    expect(res.passed).toBe(true);
    expect(res.isOptimal).toBe(false);
    expect(res.passedTests).toBe(5);
    expect(res.totalTests).toBe(5);
    expect(res.gateCount).toBe(5);
  });

  it('fails wrong logic (NAND-only AND and NAND-only OR) with step failure details', () => {
    const problem = loadProblem1();

    // NAND-only AND
    const bAnd = circuitBuilder();
    const a = bAnd.add('SWITCH', 80, 120, { label: 'A' }, 'A');
    const bv = bAnd.add('SWITCH', 80, 240, { label: 'B' }, 'B');
    const n1 = bAnd.add('NAND', 220, 180, undefined, 'n1');
    const n2 = bAnd.add('NAND', 340, 180, undefined, 'n2');
    const out = bAnd.add('LED', 480, 180, { label: 'Out' }, 'Out');
    bAnd.wire(a, 'out0', n1, 'in0');
    bAnd.wire(bv, 'out0', n1, 'in1');
    bAnd.wire(n1, 'out0', n2, 'in0');
    bAnd.wire(n1, 'out0', n2, 'in1');
    bAnd.wire(n2, 'out0', out, 'in0');

    const resAnd = gradeProblem(problem, bAnd.build());
    expect(resAnd.passed).toBe(false);
    expect(resAnd.isOptimal).toBe(false);
    expect(resAnd.passedTests).toBe(1); // Only (0,0)->0 matches
    expect(resAnd.results[1].passed).toBe(false);
    expect(resAnd.results[1].failures[0]).toEqual({
      stepIndex: 0,
      compId: 'Out',
      expected: 1,
      actual: 0,
      conflict: false,
    });

    // NAND-only OR
    const bOr = circuitBuilder();
    const oa = bOr.add('SWITCH', 80, 120, { label: 'A' }, 'A');
    const ob = bOr.add('SWITCH', 80, 240, { label: 'B' }, 'B');
    const onA = bOr.add('NAND', 200, 120, undefined, 'onA');
    const onB = bOr.add('NAND', 200, 240, undefined, 'onB');
    const oOutG = bOr.add('NAND', 340, 180, undefined, 'oOutG');
    const oOut = bOr.add('LED', 480, 180, { label: 'Out' }, 'Out');
    bOr.wire(oa, 'out0', onA, 'in0');
    bOr.wire(oa, 'out0', onA, 'in1');
    bOr.wire(ob, 'out0', onB, 'in0');
    bOr.wire(ob, 'out0', onB, 'in1');
    bOr.wire(onA, 'out0', oOutG, 'in0');
    bOr.wire(onB, 'out0', oOutG, 'in1');
    bOr.wire(oOutG, 'out0', oOut, 'in0');

    const resOr = gradeProblem(problem, bOr.build());
    expect(resOr.passed).toBe(false);
    expect(resOr.passedTests).toBe(3); // (0,0), (0,1), (1,0) pass; (1,1) & transition fail
    expect(resOr.results[3].failures[0]).toEqual({
      stepIndex: 0,
      compId: 'Out',
      expected: 0,
      actual: 1,
      conflict: false,
    });
  });

  it('rejects disallowed components directly and recursively inside SUBCIRCUIT', () => {
    const problem = loadProblem1();

    // Direct XOR gate
    const bXor = circuitBuilder();
    const a = bXor.add('SWITCH', 80, 120, { label: 'A' }, 'A');
    const bv = bXor.add('SWITCH', 80, 240, { label: 'B' }, 'B');
    const xor = bXor.add('XOR', 240, 180, undefined, 'xor');
    const out = bXor.add('LED', 400, 180, { label: 'Out' }, 'Out');
    bXor.wire(a, 'out0', xor, 'in0');
    bXor.wire(bv, 'out0', xor, 'in1');
    bXor.wire(xor, 'out0', out, 'in0');

    const resXor = gradeProblem(problem, bXor.build());
    expect(resXor.passed).toBe(false);
    expect(resXor.disallowedComponents).toEqual(['XOR']);
    expect(resXor.error).toContain('XOR');

    // Recursive SUBCIRCUIT check when SUBCIRCUIT is allowed in a problem
    const subAllowedProblem: ProblemDef = {
      ...problem,
      allowedComponents: ['NAND', 'SWITCH', 'LED', 'SUBCIRCUIT'],
    };
    const sneakIc: SubcircuitDef = {
      id: 'ic-sneaky-xor',
      name: 'Sneaky XOR',
      circuit: bXor.build(),
      inputs: [
        { name: 'in0', label: 'A', targetCompId: 'A', targetPin: 'out0' },
        { name: 'in1', label: 'B', targetCompId: 'B', targetPin: 'out0' },
      ],
      outputs: [{ name: 'out0', label: 'Out', targetCompId: 'Out', targetPin: 'in0' }],
    };
    const bOuter = circuitBuilder();
    const oa = bOuter.add('SWITCH', 80, 120, { label: 'A' }, 'A');
    const ob = bOuter.add('SWITCH', 80, 240, { label: 'B' }, 'B');
    const ic = bOuter.add('SUBCIRCUIT', 240, 180, { subcircuitId: sneakIc.id }, 'ic');
    const oout = bOuter.add('LED', 400, 180, { label: 'Out' }, 'Out');
    bOuter.wire(oa, 'out0', ic, 'in0');
    bOuter.wire(ob, 'out0', ic, 'in1');
    bOuter.wire(ic, 'out0', oout, 'in0');

    const resNested = gradeProblem(subAllowedProblem, {
      ...bOuter.build(),
      subcircuits: { [sneakIc.id]: sneakIc },
    });
    expect(resNested.passed).toBe(false);
    expect(resNested.disallowedComponents).toEqual(['XOR']);
  });

  it('detects missing I/O pins, oscillation instability, and multi-driver output conflicts cleanly', () => {
    const problem = loadProblem1();

    // Missing LED Out
    const noOut: Circuit = {
      version: 1,
      components: [
        { id: 'A', type: 'SWITCH', x: 80, y: 100, rot: 0 },
        { id: 'B', type: 'SWITCH', x: 80, y: 200, rot: 0 },
      ],
      wires: [],
    };
    const resNoOut = gradeProblem(problem, noOut);
    expect(resNoOut.passed).toBe(false);
    expect(resNoOut.missingPins).toEqual(['Out']);
    expect(resNoOut.error).toContain('Out');

    // Missing SWITCH B
    const noB: Circuit = {
      version: 1,
      components: [
        { id: 'A', type: 'SWITCH', x: 80, y: 100, rot: 0 },
        { id: 'Out', type: 'LED', x: 300, y: 100, rot: 0 },
      ],
      wires: [],
    };
    const resNoB = gradeProblem(problem, noB);
    expect(resNoB.passed).toBe(false);
    expect(resNoB.missingPins).toEqual(['B']);

    // Unstable oscillation: NAND(A, osc) stays stable (=1) when A=0, then oscillates when A transitions 0->1
    const bOsc = circuitBuilder();
    const oscA = bOsc.add('SWITCH', 80, 100, { label: 'A' }, 'A');
    bOsc.add('SWITCH', 80, 200, { label: 'B' }, 'B');
    const oscNand = bOsc.add('NAND', 220, 150, undefined, 'osc');
    const oscOut = bOsc.add('LED', 380, 150, { label: 'Out' }, 'Out');
    bOsc.wire(oscA, 'out0', oscNand, 'in0');
    bOsc.wire(oscNand, 'out0', oscNand, 'in1');
    bOsc.wire(oscNand, 'out0', oscOut, 'in0');

    const resOsc = gradeProblem(problem, bOsc.build());
    expect(resOsc.passed).toBe(false);
    expect(resOsc.results[4].passed).toBe(false);
    expect(resOsc.results[4].error).toContain('dao động');

    // Multi-driver conflict on Out (when A=0, B=1 -> 0 vs 1 conflict)
    const bConf = circuitBuilder();
    const ca = bConf.add('SWITCH', 80, 100, { label: 'A' }, 'A');
    const cb = bConf.add('SWITCH', 80, 200, { label: 'B' }, 'B');
    const cOut = bConf.add('LED', 320, 150, { label: 'Out' }, 'Out');
    bConf.wire(ca, 'out0', cOut, 'in0');
    bConf.wire(cb, 'out0', cOut, 'in0');

    const resConf = gradeProblem(problem, bConf.build());
    expect(resConf.passed).toBe(false);
    expect(resConf.results[1].failures[0].conflict).toBe(true);
  });
});
