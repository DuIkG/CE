import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractBooleanExpressions } from './engine/booleanExpr';
import { circuitBuilder } from './engine/builder';
import { formatBusHex } from './engine/components';
import { parseCourseMarkdown, parseInlineTokens, parseMarkdownBlocks } from './engine/courses';
import { gradeProblem, parseProblemJson } from './engine/problems';
import { Simulator } from './engine/simulator';
import { generateTruthTable } from './engine/truthTable';
import type { Circuit, CompType, SubcircuitDef } from './engine/types';
import { exportVerilog } from './engine/verilogExport';
import { useCircuit } from './store/circuitStore';
import { wireMidpoint, wirePath } from './ui/geometry';

function evalUnicodeExpr(exprStr: string, env: Record<string, 0 | 1>): 0 | 1 | 'X' {
  const tokens: string[] = [];
  let i = 0;
  while (i < exprStr.length) {
    const ch = exprStr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if ('¬·+⊕()'.includes(ch)) {
      tokens.push(ch);
      i++;
      continue;
    }
    let j = i;
    while (j < exprStr.length && !/\s/.test(exprStr[j]) && !'¬·+⊕()'.includes(exprStr[j])) j++;
    tokens.push(exprStr.slice(i, j));
    i = j;
  }
  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseOr(): 0 | 1 | 'X' {
    let left = parseXor();
    while (peek() === '+') {
      consume();
      const right = parseXor();
      if (left === 1 || right === 1) left = 1;
      else if (left === 0 && right === 0) left = 0;
      else left = 'X';
    }
    return left;
  }
  function parseXor(): 0 | 1 | 'X' {
    let left = parseAnd();
    while (peek() === '⊕') {
      consume();
      const right = parseAnd();
      if (left === 'X' || right === 'X') left = 'X';
      else left = left === right ? 0 : 1;
    }
    return left;
  }
  function parseAnd(): 0 | 1 | 'X' {
    let left = parseNot();
    while (peek() === '·') {
      consume();
      const right = parseNot();
      if (left === 0 || right === 0) left = 0;
      else if (left === 1 && right === 1) left = 1;
      else left = 'X';
    }
    return left;
  }
  function parseNot(): 0 | 1 | 'X' {
    if (peek() === '¬') {
      consume();
      const v = parseNot();
      return v === 'X' ? 'X' : v === 1 ? 0 : 1;
    }
    return parseAtom();
  }
  function parseAtom(): 0 | 1 | 'X' {
    const t = consume();
    if (t === '(') {
      const v = parseOr();
      if (peek() === ')') consume();
      return v;
    }
    if (t === '0') return 0;
    if (t === '1') return 1;
    if (t === 'X' || t?.startsWith('X[')) return 'X';
    if (t in env) return env[t];
    throw new Error(`Unknown token "${t}" in "${exprStr}"`);
  }
  return parseOr();
}

describe('Challenger M2. Orthogonal routing & Store cascade paste', () => {
  it('emits strictly horizontal/vertical segments across all 16 pin direction pairs', () => {
    const dirs = [
      { dx: 1, dy: 0 },
      { dx: -1, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: 0, dy: -1 },
    ];
    for (const da of dirs) {
      for (const db of dirs) {
        for (const [bx, by] of [
          [200, 100],
          [0, 100],
          [100, 100],
          [110, 110],
        ]) {
          const a = { x: 100, y: 100, ...da };
          const b = { x: bx, y: by, ...db };
          const path = wirePath(a, b, 'orthogonal');
          const pts = Array.from(path.matchAll(/[ML]\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)).map(
            (m) => ({ x: Number(m[1]), y: Number(m[2]) }),
          );
          expect(pts.length).toBeGreaterThanOrEqual(2);
          for (let i = 0; i < pts.length - 1; i++) {
            const dx = Math.abs(pts[i + 1].x - pts[i].x);
            const dy = Math.abs(pts[i + 1].y - pts[i].y);
            expect(dx > 1e-6 && dy > 1e-6).toBe(false);
          }
          const mid = wireMidpoint(a, b, 'orthogonal');
          expect(Number.isFinite(mid.x) && Number.isFinite(mid.y)).toBe(true);
        }
      }
    }
  });

  it('cascades +20,+20 offset cleanly across consecutive pasteClipboard calls', () => {
    const st = useCircuit.getState();
    st.loadCircuit({ version: 1, components: [], wires: [] });
    const idA = st.addComponent('SWITCH', 100, 100);
    const idB = st.addComponent('LED', 300, 100);
    st.addWire({ comp: idA, pin: 'out0' }, { comp: idB, pin: 'in0' });
    st.selectMany([idA, idB]);
    st.copySelected();
    const p1 = st.pasteClipboard();
    const p2 = st.pasteClipboard();
    const cur = useCircuit.getState().circuit;
    expect(cur.components).toHaveLength(6);
    expect(cur.wires).toHaveLength(3);
    expect(cur.components.find((c) => c.id === p1[0])?.x).toBe(120);
    expect(cur.components.find((c) => c.id === p2[0])?.x).toBe(140);
  });
});

describe('Challenger M3. Multi-bit bus chains, RAM 0..15, REG4 priority & width mismatch', () => {
  it('chains 8-bit SPLITTER + MUX(w=8) + REG4 + RAM(all 16 addrs) + HEX accurately', () => {
    const b = circuitBuilder();
    const sw: string[] = [];
    for (let i = 0; i < 8; i++) sw.push(b.add('SWITCH', 0, i * 30, { label: `B${i}` }, `sw${i}`));
    const c0 = b.add('CONST', 0, 300, { value: 0 }, 'c0');
    const c1 = b.add('CONST', 0, 330, { value: 1 }, 'c1');
    const selMux = b.add('SWITCH', 0, 360, { label: 'SEL' }, 'selMux');
    const clk = b.add('SWITCH', 0, 390, { label: 'CLK' }, 'clk');
    const en = b.add('SWITCH', 0, 420, { label: 'EN' }, 'en');
    const rst = b.add('SWITCH', 0, 450, { label: 'RST' }, 'rst');
    const we = b.add('SWITCH', 0, 480, { label: 'WE' }, 'we');
    const addrSw: string[] = [];
    for (let i = 0; i < 4; i++) {
      addrSw.push(b.add('SWITCH', 0, 520 + i * 30, { label: `A${i}` }, `addr${i}`));
    }

    const merge8A = b.add('SPLITTER', 120, 100, { mode: 'merge', width: 8 }, 'm8a');
    const merge8B = b.add('SPLITTER', 120, 260, { mode: 'merge', width: 8 }, 'm8b');
    for (let i = 0; i < 8; i++) {
      b.wire(sw[i], 'out0', merge8A, `in${i}`);
      b.wire(i % 2 === 0 ? c1 : c0, 'out0', merge8B, `in${i}`); // 0x55
    }
    const mux8 = b.add('MUX', 240, 180, { width: 8, selBits: 1 }, 'mux8');
    b.wire(merge8A, 'out0', mux8, 'd0');
    b.wire(merge8B, 'out0', mux8, 'd1');
    b.wire(selMux, 'out0', mux8, 'sel');

    const split8 = b.add('SPLITTER', 340, 180, { mode: 'split', width: 8 }, 's8');
    b.wire(mux8, 'y', split8, 'in0');

    const merge4 = b.add('SPLITTER', 440, 180, { mode: 'merge', width: 4 }, 'm4');
    for (let i = 0; i < 4; i++) b.wire(split8, `out${i}`, merge4, `in${i}`);

    const reg4 = b.add('REG4', 560, 180, undefined, 'reg4');
    b.wire(merge4, 'out0', reg4, 'D');
    b.wire(clk, 'out0', reg4, 'CLK');
    b.wire(en, 'out0', reg4, 'EN');
    b.wire(rst, 'out0', reg4, 'RST');

    const addrMerge = b.add('SPLITTER', 440, 520, { mode: 'merge', width: 4 }, 'addrM');
    for (let i = 0; i < 4; i++) b.wire(addrSw[i], 'out0', addrMerge, `in${i}`);

    const ram = b.add('RAM', 680, 260, undefined, 'ram');
    b.wire(addrMerge, 'out0', ram, 'ADDR');
    b.wire(reg4, 'Q', ram, 'DIN');
    b.wire(we, 'out0', ram, 'WE');
    b.wire(clk, 'out0', ram, 'CLK');

    const split4 = b.add('SPLITTER', 780, 260, { mode: 'split', width: 4 }, 's4');
    b.wire(ram, 'DOUT', split4, 'in0');
    const hex = b.add('HEX', 880, 260, undefined, 'hex');
    for (let i = 0; i < 4; i++) b.wire(split4, `out${i}`, hex, `in${i}`);

    const sim = new Simulator();
    sim.load(b.build());
    expect(sim.errors).toEqual([]);

    sim.setSwitch(selMux, true);
    sim.setSwitch(en, true);
    sim.setSwitch(rst, false);
    sim.setSwitch(clk, false);
    sim.runUntilStable();
    expect(formatBusHex(sim.getPinBus(mux8, 'y'))).toBe('0x55');

    sim.setSwitch(selMux, false);
    for (let addr = 0; addr < 16; addr++) {
      const val = addr ^ 0xa;
      for (let bit = 0; bit < 4; bit++) {
        sim.setSwitch(sw[bit], ((val >> bit) & 1) === 1);
        sim.setSwitch(addrSw[bit], ((addr >> bit) & 1) === 1);
      }
      sim.setSwitch(we, false);
      sim.setSwitch(clk, false);
      sim.runUntilStable();
      sim.setSwitch(clk, true);
      sim.runUntilStable();

      sim.setSwitch(we, true);
      sim.setSwitch(clk, false);
      sim.runUntilStable();
      sim.setSwitch(clk, true);
      sim.runUntilStable();
    }

    sim.setSwitch(we, false);
    for (let addr = 0; addr < 16; addr++) {
      for (let bit = 0; bit < 4; bit++) {
        sim.setSwitch(addrSw[bit], ((addr >> bit) & 1) === 1);
      }
      sim.runUntilStable();
      expect(sim.getHexValue(hex)).toBe(addr ^ 0xa);
    }
  });

  it('enforces REG4 RST priority over EN & CLK and avoids false edge on RST release', () => {
    const b = circuitBuilder();
    const d0 = b.add('CONST', 0, 0, { value: 1 }, 'd0');
    const d1 = b.add('CONST', 0, 30, { value: 0 }, 'd1');
    const d2 = b.add('CONST', 0, 60, { value: 1 }, 'd2');
    const d3 = b.add('CONST', 0, 90, { value: 1 }, 'd3');
    const m4 = b.add('SPLITTER', 100, 40, { mode: 'merge', width: 4 }, 'm4');
    b.wire(d0, 'out0', m4, 'in0');
    b.wire(d1, 'out0', m4, 'in1');
    b.wire(d2, 'out0', m4, 'in2');
    b.wire(d3, 'out0', m4, 'in3');
    const clk = b.add('SWITCH', 100, 120, { label: 'CLK' }, 'clk');
    const en = b.add('SWITCH', 100, 150, { label: 'EN' }, 'en');
    const rst = b.add('SWITCH', 100, 180, { label: 'RST' }, 'rst');
    const reg4 = b.add('REG4', 220, 100, undefined, 'reg4');
    b.wire(m4, 'out0', reg4, 'D');
    b.wire(clk, 'out0', reg4, 'CLK');
    b.wire(en, 'out0', reg4, 'EN');
    b.wire(rst, 'out0', reg4, 'RST');

    const sim = new Simulator();
    sim.load(b.build());
    sim.setSwitch(en, true);
    sim.setSwitch(rst, false);
    sim.setSwitch(clk, false);
    sim.runUntilStable();
    sim.setSwitch(clk, true);
    sim.runUntilStable();
    expect(formatBusHex(sim.getPinBus(reg4, 'Q'))).toBe('0xD');

    sim.setSwitch(clk, false);
    sim.runUntilStable();
    sim.setSwitch(rst, true);
    sim.setSwitch(clk, true);
    sim.runUntilStable();
    expect(formatBusHex(sim.getPinBus(reg4, 'Q'))).toBe('0x0');

    sim.setSwitch(rst, false);
    sim.runUntilStable();
    expect(formatBusHex(sim.getPinBus(reg4, 'Q'))).toBe('0x0');
  });

  it('detects width mismatch across 3+ pins (1/4/8-bit) and across SUBCIRCUIT boundary', () => {
    const b3 = circuitBuilder();
    const sw1 = b3.add('SWITCH', 0, 0, { label: 'S' }, 's1');
    const reg = b3.add('REG4', 120, 0, undefined, 'r4');
    const mux8 = b3.add('MUX', 240, 0, { width: 8, selBits: 1 }, 'm8');
    b3.wire(sw1, 'out0', reg, 'D');
    b3.wire(reg, 'D', mux8, 'd0');
    const sim3 = new Simulator();
    sim3.load(b3.build());
    expect(sim3.errors.some((e) => e.includes('1-bit') && e.includes('8-bit'))).toBe(true);
    expect(sim3.isPinConflict(reg, 'D')).toBe(true);

    const innerB = circuitBuilder();
    const ia = innerB.add('SWITCH', 0, 0, { label: 'A' }, 'ia');
    const ireg = innerB.add('REG4', 100, 0, undefined, 'ireg');
    innerB.wire(ia, 'out0', ireg, 'CLK');
    const subDef: SubcircuitDef = {
      id: 'sub4',
      name: 'Sub4',
      circuit: innerB.build(),
      inputs: [{ name: 'in0', label: 'A', targetCompId: 'ia', targetPin: 'out0' }],
      outputs: [{ name: 'out0', label: 'Q', targetCompId: 'ireg', targetPin: 'Q' }],
    };
    const outerB = circuitBuilder();
    const oa = outerB.add('SWITCH', 0, 0, { label: 'A' }, 'oa');
    const ic = outerB.add('SUBCIRCUIT', 120, 0, { subcircuitId: 'sub4' }, 'ic');
    const oled = outerB.add('LED', 240, 0, { label: 'Out' }, 'oled');
    outerB.wire(oa, 'out0', ic, 'in0');
    outerB.wire(ic, 'out0', oled, 'in0');
    const simSub = new Simulator();
    simSub.load({ ...outerB.build(), subcircuits: { sub4: subDef } });
    expect(simSub.errors.some((e) => e.includes('Lệch độ rộng bus') && e.includes('1-bit') && e.includes('4-bit'))).toBe(true);
  });
});

describe('Challenger M4. Boolean vs TruthTable differential & Verilog boundaries', () => {
  it('matches generateTruthTable across MUX, DECODER, nested SUBCIRCUIT, and 25 random combinational circuits', () => {
    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const gateTypes: CompType[] = ['AND', 'OR', 'NOT', 'NAND', 'NOR', 'XOR', 'XNOR'];
    for (let trial = 0; trial < 25; trial++) {
      const b = circuitBuilder();
      const sources: Array<{ id: string; pin: string }> = [];
      for (let i = 0; i < 4; i++) {
        sources.push({ id: b.add('SWITCH', 0, i * 40, { label: `X${i}` }, `x${i}`), pin: 'out0' });
      }
      sources.push({ id: b.add('CONST', 0, 160, { value: 0 }, 'c0'), pin: 'out0' });
      sources.push({ id: b.add('CONST', 0, 200, { value: 1 }, 'c1'), pin: 'out0' });
      const gateCount = 4 + Math.floor(rand() * 5);
      for (let g = 0; g < gateCount; g++) {
        const t = gateTypes[Math.floor(rand() * gateTypes.length)];
        const nIn = t === 'NOT' ? 1 : 2 + Math.floor(rand() * 2);
        const gid = b.add(t, 120 + g * 80, 40, t === 'NOT' ? undefined : { inputs: nIn }, `g${g}`);
        for (let k = 0; k < nIn; k++) {
          const src = sources[Math.floor(rand() * sources.length)];
          b.wire(src.id, src.pin, gid, `in${k}`);
        }
        sources.push({ id: gid, pin: 'out0' });
      }
      const l0 = b.add('LED', 800, 40, { label: 'O0' }, 'l0');
      const l1 = b.add('LED', 800, 100, { label: 'O1' }, 'l1');
      b.wire(sources[sources.length - 1].id, 'out0', l0, 'in0');
      b.wire(sources[Math.floor(rand() * sources.length)].id, 'out0', l1, 'in0');

      const c = b.build();
      const tt = generateTruthTable(c);
      const be = extractBooleanExpressions(c);
      expect(tt.ok).toBe(true);
      expect(be.ok).toBe(true);
      if (!tt.ok || !be.ok) continue;

      for (const row of tt.rows) {
        const env: Record<string, 0 | 1> = {};
        be.inputs.forEach((vn, idx) => {
          env[vn] = row.inputs[idx];
        });
        for (let oi = 0; oi < tt.outputs.length; oi++) {
          const exp = row.outputs[oi];
          const bo = be.outputs[oi];
          expect(evalUnicodeExpr(bo.expr, env)).toBe(exp);
          expect(evalUnicodeExpr(bo.simplified, env)).toBe(exp);
          if (bo.sop !== undefined) expect(evalUnicodeExpr(bo.sop, env)).toBe(exp);
        }
      }
    }
  });

  it('REGRESSION BUG: booleanExpr leaks undeclared variable for unmapped internal SWITCH inside SUBCIRCUIT', () => {
    const subB = circuitBuilder();
    const sa = subB.add('SWITCH', 0, 0, { label: 'Mapped' }, 'sa');
    const sunmapped = subB.add('SWITCH', 0, 40, { label: 'Hidden' }, 'su');
    const sand = subB.add('AND', 100, 20, undefined, 'sand');
    const sled = subB.add('LED', 200, 20, { label: 'Out' }, 'sled');
    subB.wire(sa, 'out0', sand, 'in0');
    subB.wire(sunmapped, 'out0', sand, 'in1');
    subB.wire(sand, 'out0', sled, 'in0');
    const subDef: SubcircuitDef = {
      id: 'sub-hidden',
      name: 'SubHidden',
      circuit: subB.build(),
      inputs: [{ name: 'in0', label: 'A', targetCompId: 'sa', targetPin: 'out0' }],
      outputs: [{ name: 'out0', label: 'O', targetCompId: 'sled', targetPin: 'in0' }],
    };
    const topB = circuitBuilder();
    const ta = topB.add('SWITCH', 0, 0, { label: 'A' }, 'ta');
    const tic = topB.add('SUBCIRCUIT', 100, 0, { subcircuitId: 'sub-hidden' }, 'tic');
    const tled = topB.add('LED', 200, 0, { label: 'Y' }, 'tled');
    topB.wire(ta, 'out0', tic, 'in0');
    topB.wire(tic, 'out0', tled, 'in0');
    const cHidden: Circuit = { ...topB.build(), subcircuits: { 'sub-hidden': subDef } };

    const be = extractBooleanExpressions(cHidden);
    expect(be.ok).toBe(true);
    expect(be.inputs).toEqual(['A']);
    // Unmapped internal SWITCH (on=false) behaves as constant 0 in Simulator & truthTable;
    // simplified must not reference undeclared 'Hidden' and must agree with sop ('0').
    expect(be.outputs[0].simplified).toBe('0');
  });

  it('REGRESSION BUG: verilogExport must not emit invalid literal bit-select 4\'b0000[i] for floating SPLITTER split input', () => {
    const b = circuitBuilder();
    const s = b.add('SPLITTER', 100, 100, { mode: 'split', width: 4 }, 'sp');
    const led = b.add('LED', 220, 100, { label: 'Y' }, 'led');
    b.wire(s, 'out0', led, 'in0');
    const v = exportVerilog(b.build());
    expect(v).not.toMatch(/\d+'b[01]+\[\d+\]/);
  });
});

describe('Challenger M5 & M6. Grader & Markdown adversarial checks', () => {
  it('blocks 2-level nested SUBCIRCUIT XOR cheating and floating Out', () => {
    const raw = readFileSync(resolve(process.cwd(), 'content/problems/01-xor-from-nand.json'), 'utf8');
    const prob = parseProblemJson(raw);

    const bFloat = circuitBuilder();
    bFloat.add('SWITCH', 0, 0, { label: 'A' }, 'A');
    bFloat.add('SWITCH', 0, 80, { label: 'B' }, 'B');
    bFloat.add('LED', 200, 40, { label: 'Out' }, 'Out');
    expect(gradeProblem(prob, bFloat.build()).passed).toBe(false);

    const probSub = { ...prob, allowedComponents: ['NAND', 'SWITCH', 'LED', 'SUBCIRCUIT'] as CompType[] };
    const innerB = circuitBuilder();
    const ia = innerB.add('SWITCH', 0, 0, undefined, 'ia');
    const ib = innerB.add('SWITCH', 0, 40, undefined, 'ib');
    const ix = innerB.add('XOR', 100, 20, undefined, 'ix');
    const io = innerB.add('LED', 200, 20, undefined, 'io');
    innerB.wire(ia, 'out0', ix, 'in0');
    innerB.wire(ib, 'out0', ix, 'in1');
    innerB.wire(ix, 'out0', io, 'in0');
    const d2: SubcircuitDef = {
      id: 'd2',
      name: 'D2',
      circuit: innerB.build(),
      inputs: [
        { name: 'in0', label: 'A', targetCompId: 'ia', targetPin: 'out0' },
        { name: 'in1', label: 'B', targetCompId: 'ib', targetPin: 'out0' },
      ],
      outputs: [{ name: 'out0', label: 'O', targetCompId: 'io', targetPin: 'in0' }],
    };
    const midB = circuitBuilder();
    const ma = midB.add('SWITCH', 0, 0, undefined, 'ma');
    const mb = midB.add('SWITCH', 0, 40, undefined, 'mb');
    const mic = midB.add('SUBCIRCUIT', 100, 20, { subcircuitId: 'd2' }, 'mic');
    const mo = midB.add('LED', 200, 20, undefined, 'mo');
    midB.wire(ma, 'out0', mic, 'in0');
    midB.wire(mb, 'out0', mic, 'in1');
    midB.wire(mic, 'out0', mo, 'in0');
    const d1: SubcircuitDef = {
      id: 'd1',
      name: 'D1',
      circuit: { ...midB.build(), subcircuits: { d2 } },
      inputs: [
        { name: 'in0', label: 'A', targetCompId: 'ma', targetPin: 'out0' },
        { name: 'in1', label: 'B', targetCompId: 'mb', targetPin: 'out0' },
      ],
      outputs: [{ name: 'out0', label: 'O', targetCompId: 'mo', targetPin: 'in0' }],
    };
    const topB = circuitBuilder();
    const ta = topB.add('SWITCH', 0, 0, undefined, 'A');
    const tb = topB.add('SWITCH', 0, 40, undefined, 'B');
    const tic = topB.add('SUBCIRCUIT', 100, 20, { subcircuitId: 'd1' }, 'tic');
    const to = topB.add('LED', 200, 20, undefined, 'Out');
    topB.wire(ta, 'out0', tic, 'in0');
    topB.wire(tb, 'out0', tic, 'in1');
    topB.wire(tic, 'out0', to, 'in0');
    const res = gradeProblem(probSub, { ...topB.build(), subcircuits: { d1 } });
    expect(res.passed).toBe(false);
    expect(res.disallowedComponents).toContain('XOR');
  });

  it('neutralizes adversarial CRLF, javascript:/data: links, and underscores in courses.ts', () => {
    const md = [
      '---\r',
      'id: adv\r',
      'title: "A: B"\r',
      '---\r',
      '| A | B |\r',
      '|---|---|\r',
      '| half_adder | `a_b` |\r',
    ].join('\n');
    const parsed = parseCourseMarkdown(md, 'fb');
    expect(parsed.id).toBe('adv');
    expect(parsed.title).toBe('A: B');
    expect(parseMarkdownBlocks(parsed.body)[0]).toMatchObject({ kind: 'table' });

    const toks = parseInlineTokens(
      'Try [j](  JaVaScRiPt:alert(1)  ) and [d](data:text/html,x) and half_adder and `my_var` and _em_.',
    );
    expect(toks.some((t) => t.kind === 'link')).toBe(false);
    expect(toks.filter((t) => t.kind === 'italic')).toHaveLength(1);
  });

  it('REGRESSION BUG: parseCourseMarkdown empty order: frontmatter must default to 999 instead of 0', () => {
    const parsed = parseCourseMarkdown('---\nid: c1\norder:\n---\nBody', 'c1');
    expect(parsed.order).toBe(999);
  });
});
