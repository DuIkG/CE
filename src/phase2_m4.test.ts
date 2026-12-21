import { describe, expect, it } from 'vitest';
import { extractBooleanExpressions } from './engine/booleanExpr';
import { circuitBuilder } from './engine/builder';
import type { Circuit, SubcircuitDef } from './engine/types';
import { exportVerilog, sanitizeVerilogIdent } from './engine/verilogExport';
import { counter4, fullAdder, halfAdder, hexDecoder, srLatch } from './examples';

function makeHalfAdderSubcircuit(id = 'ic-ha-m4'): SubcircuitDef {
  return {
    id,
    name: 'Bộ cộng bán phần',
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

describe('M4. extractBooleanExpressions', () => {
  it('extracts structural, simplified, and minimized SOP expressions for Half Adder and Full Adder (flat & SUBCIRCUIT)', () => {
    const haRes = extractBooleanExpressions(halfAdder());
    expect(haRes.ok).toBe(true);
    expect(haRes.inputs).toEqual(['A', 'B']);
    expect(haRes.outputs).toHaveLength(2);

    const [haS, haC] = haRes.outputs;
    expect(haS.label).toBe('Tổng (S)');
    expect(haS.expr).toBe('A ⊕ B');
    expect(haS.simplified).toBe('A ⊕ B');
    expect(haS.sop).toBe('¬A · B + A · ¬B');

    expect(haC.label).toBe('Nhớ (C)');
    expect(haC.expr).toBe('A · B');
    expect(haC.simplified).toBe('A · B');
    expect(haC.sop).toBe('A · B');

    // Flat Full Adder
    const faRes = extractBooleanExpressions(fullAdder());
    expect(faRes.ok).toBe(true);
    expect(faRes.inputs).toEqual(['A', 'B', 'Cin']);
    expect(faRes.outputs).toHaveLength(2);
    const [faS, faC] = faRes.outputs;
    expect(faS.expr).toContain('⊕');
    expect(faS.simplified).toBe('A ⊕ B ⊕ Cin');
    expect(faS.sop).toBe('¬A · ¬B · Cin + ¬A · B · ¬Cin + A · ¬B · ¬Cin + A · B · Cin');
    expect(faC.expr).toContain('+');
    expect(faC.expr).toContain('·');
    // Minimized SOP for Carry out has the 3 2-literal prime implicants
    expect(faC.sop?.split(' + ').sort()).toEqual(['A · B', 'A · Cin', 'B · Cin']);

    // Nested Full Adder using 2 Half Adder SUBCIRCUIT instances
    const haDef = makeHalfAdderSubcircuit();
    const b = circuitBuilder();
    const swA = b.add('SWITCH', 60, 100, { label: 'A' }, 'swA');
    const swB = b.add('SWITCH', 60, 180, { label: 'B' }, 'swB');
    const swCin = b.add('SWITCH', 60, 260, { label: 'Cin' }, 'swCin');
    const ha1 = b.add('SUBCIRCUIT', 220, 140, { subcircuitId: haDef.id }, 'ha1');
    const ha2 = b.add('SUBCIRCUIT', 380, 200, { subcircuitId: haDef.id }, 'ha2');
    const orGate = b.add('OR', 520, 260, undefined, 'or1');
    const ledS = b.add('LED', 660, 180, { label: 'S' }, 'ledS');
    const ledC = b.add('LED', 660, 260, { label: 'Cout' }, 'ledC');

    b.wire(swA, 'out0', ha1, 'in0');
    b.wire(swB, 'out0', ha1, 'in1');
    b.wire(ha1, 'out0', ha2, 'in0');
    b.wire(swCin, 'out0', ha2, 'in1');
    b.wire(ha2, 'out0', ledS, 'in0');
    b.wire(ha1, 'out1', orGate, 'in0');
    b.wire(ha2, 'out1', orGate, 'in1');
    b.wire(orGate, 'out0', ledC, 'in0');

    const nestedRes = extractBooleanExpressions({
      ...b.build(),
      subcircuits: { [haDef.id]: haDef },
    });
    expect(nestedRes.ok).toBe(true);
    expect(nestedRes.outputs[0].simplified).toBe('A ⊕ B ⊕ Cin');
    expect(nestedRes.outputs[1].sop?.split(' + ').sort()).toEqual(['A · B', 'A · Cin', 'B · Cin']);
  });

  it('applies algebraic simplification rules and disambiguates duplicate SWITCH labels', () => {
    const b = circuitBuilder();
    const swA = b.add('SWITCH', 60, 100, { label: 'A' }, 'swA');
    const c0 = b.add('CONST', 60, 180, { value: 0 }, 'c0');
    const c1 = b.add('CONST', 60, 240, { value: 1 }, 'c1');

    // ¬¬A -> A
    const n1 = b.add('NOT', 180, 80, undefined, 'n1');
    const n2 = b.add('NOT', 280, 80, undefined, 'n2');
    const ledDblNot = b.add('LED', 400, 80, { label: 'DblNot' }, 'ledDblNot');
    b.wire(swA, 'out0', n1, 'in0');
    b.wire(n1, 'out0', n2, 'in0');
    b.wire(n2, 'out0', ledDblNot, 'in0');

    // A · 1 -> A, A · 0 -> 0
    const and1 = b.add('AND', 200, 160, undefined, 'and1');
    const ledAnd1 = b.add('LED', 400, 160, { label: 'And1' }, 'ledAnd1');
    b.wire(swA, 'out0', and1, 'in0');
    b.wire(c1, 'out0', and1, 'in1');
    b.wire(and1, 'out0', ledAnd1, 'in0');

    const and0 = b.add('AND', 200, 220, undefined, 'and0');
    const ledAnd0 = b.add('LED', 400, 220, { label: 'And0' }, 'ledAnd0');
    b.wire(swA, 'out0', and0, 'in0');
    b.wire(c0, 'out0', and0, 'in1');
    b.wire(and0, 'out0', ledAnd0, 'in0');

    // A + 0 -> A, A + 1 -> 1
    const or0 = b.add('OR', 200, 280, undefined, 'or0');
    const ledOr0 = b.add('LED', 400, 280, { label: 'Or0' }, 'ledOr0');
    b.wire(swA, 'out0', or0, 'in0');
    b.wire(c0, 'out0', or0, 'in1');
    b.wire(or0, 'out0', ledOr0, 'in0');

    const or1 = b.add('OR', 200, 340, undefined, 'or1');
    const ledOr1 = b.add('LED', 400, 340, { label: 'Or1' }, 'ledOr1');
    b.wire(swA, 'out0', or1, 'in0');
    b.wire(c1, 'out0', or1, 'in1');
    b.wire(or1, 'out0', ledOr1, 'in0');

    // A · ¬A -> 0, A + ¬A -> 1, A ⊕ A -> 0
    const andComp = b.add('AND', 280, 400, undefined, 'andComp');
    const ledAndComp = b.add('LED', 400, 400, { label: 'AndComp' }, 'ledAndComp');
    b.wire(swA, 'out0', andComp, 'in0');
    b.wire(n1, 'out0', andComp, 'in1');
    b.wire(andComp, 'out0', ledAndComp, 'in0');

    const orComp = b.add('OR', 280, 460, undefined, 'orComp');
    const ledOrComp = b.add('LED', 400, 460, { label: 'OrComp' }, 'ledOrComp');
    b.wire(swA, 'out0', orComp, 'in0');
    b.wire(n1, 'out0', orComp, 'in1');
    b.wire(orComp, 'out0', ledOrComp, 'in0');

    const xorSelf = b.add('XOR', 280, 520, undefined, 'xorSelf');
    const ledXorSelf = b.add('LED', 400, 520, { label: 'XorSelf' }, 'ledXorSelf');
    b.wire(swA, 'out0', xorSelf, 'in0');
    b.wire(swA, 'out0', xorSelf, 'in1');
    b.wire(xorSelf, 'out0', ledXorSelf, 'in0');

    const res = extractBooleanExpressions(b.build());
    expect(res.ok).toBe(true);
    const byLabel = new Map(res.outputs.map((o) => [o.label, o]));
    expect(byLabel.get('DblNot')?.expr).toBe('¬¬A');
    expect(byLabel.get('DblNot')?.simplified).toBe('A');
    expect(byLabel.get('And1')?.simplified).toBe('A');
    expect(byLabel.get('And0')?.simplified).toBe('0');
    expect(byLabel.get('Or0')?.simplified).toBe('A');
    expect(byLabel.get('Or1')?.simplified).toBe('1');
    expect(byLabel.get('AndComp')?.simplified).toBe('0');
    expect(byLabel.get('AndComp')?.sop).toBe('0');
    expect(byLabel.get('OrComp')?.simplified).toBe('1');
    expect(byLabel.get('OrComp')?.sop).toBe('1');
    expect(byLabel.get('XorSelf')?.simplified).toBe('0');

    // Duplicate SWITCH label disambiguation: two SWITCHes both labeled 'A'
    const dup = circuitBuilder();
    const s1 = dup.add('SWITCH', 60, 100, { label: 'A' }, 's1');
    const s2 = dup.add('SWITCH', 60, 180, { label: 'A' }, 's2');
    const inv2 = dup.add('NOT', 180, 180, undefined, 'inv2');
    const gAnd = dup.add('AND', 300, 140, undefined, 'gAnd');
    const yLed = dup.add('LED', 420, 140, { label: 'Y' }, 'yLed');
    dup.wire(s1, 'out0', gAnd, 'in0');
    dup.wire(s2, 'out0', inv2, 'in0');
    dup.wire(inv2, 'out0', gAnd, 'in1');
    dup.wire(gAnd, 'out0', yLed, 'in0');

    const dupRes = extractBooleanExpressions(dup.build());
    expect(dupRes.ok).toBe(true);
    expect(dupRes.inputs).toEqual(['A', 'A_2']);
    expect(dupRes.outputs[0].simplified).toBe('A · ¬A_2');
    expect(dupRes.outputs[0].sop).toBe('A · ¬A_2');
  });

  it('handles CONST-only circuits (omitting sop), SPLITTER merge/split, MUX, and DECODER', () => {
    // CONST-only omits sop
    const cOnly = circuitBuilder();
    const k1 = cOnly.add('CONST', 80, 100, { value: 1 }, 'k1');
    const l1 = cOnly.add('LED', 220, 100, { label: 'Out' }, 'l1');
    cOnly.wire(k1, 'out0', l1, 'in0');
    const cRes = extractBooleanExpressions(cOnly.build());
    expect(cRes.ok).toBe(true);
    expect(cRes.inputs).toEqual([]);
    expect(cRes.outputs[0].simplified).toBe('1');
    expect(cRes.outputs[0].sop).toBeUndefined();

    // SPLITTER merge -> split + MUX + DECODER
    const b = circuitBuilder();
    const sw0 = b.add('SWITCH', 40, 80, { label: 'D0' }, 'sw0');
    const sw1 = b.add('SWITCH', 40, 140, { label: 'D1' }, 'sw1');
    const swSel = b.add('SWITCH', 40, 200, { label: 'S' }, 'swSel');
    const merge = b.add('SPLITTER', 160, 120, { mode: 'merge', width: 4 }, 'merge');
    const split = b.add('SPLITTER', 280, 120, { mode: 'split', width: 4 }, 'split');
    const mux = b.add('MUX', 420, 140, { width: 1, selBits: 1 }, 'mux');
    const dec = b.add('DECODER', 420, 280, { bits: 2, useEnable: false }, 'dec');
    const ledMux = b.add('LED', 560, 140, { label: 'MuxOut' }, 'ledMux');
    const ledDec = b.add('LED', 560, 280, { label: 'DecY2' }, 'ledDec');

    b.wire(sw0, 'out0', merge, 'in0');
    b.wire(sw1, 'out0', merge, 'in1');
    b.wire(merge, 'out0', split, 'in0');
    b.wire(split, 'out0', mux, 'd0');
    b.wire(split, 'out1', mux, 'd1');
    b.wire(swSel, 'out0', mux, 'sel');
    b.wire(mux, 'y', ledMux, 'in0');

    b.wire(sw0, 'out0', dec, 's0');
    b.wire(swSel, 'out0', dec, 's1');
    b.wire(dec, 'y2', ledDec, 'in0'); // y2 = S · ¬D0

    const res = extractBooleanExpressions(b.build());
    expect(res.ok).toBe(true);
    const outMap = new Map(res.outputs.map((o) => [o.label, o]));
    expect(outMap.get('MuxOut')?.simplified).toContain('D0');
    expect(outMap.get('MuxOut')?.simplified).toContain('D1');
    expect(outMap.get('MuxOut')?.sop).toBeDefined();
    expect(outMap.get('DecY2')?.simplified).toBe('¬D0 · S');
    expect(outMap.get('DecY2')?.sop).toBe('¬D0 · S');

    // Options: includeSop: false & maxSopInputs
    const noSop = extractBooleanExpressions(halfAdder(), { includeSop: false });
    expect(noSop.ok).toBe(true);
    expect(noSop.outputs[0].sop).toBeUndefined();
    expect(noSop.outputs[0].simplified).toBe('A ⊕ B');

    const tooManyForSop = extractBooleanExpressions(halfAdder(), { maxSopInputs: 1 });
    expect(tooManyForSop.ok).toBe(true);
    expect(tooManyForSop.outputs[0].sop).toBeUndefined();
  });

  it('rejects sequential circuits (CLOCK, DFF, REG4, RAM) and combinational feedback cycles in Vietnamese', () => {
    // CLOCK + DFF (counter4)
    const rCounter = extractBooleanExpressions(counter4());
    expect(rCounter.ok).toBe(false);
    expect(rCounter.error?.trim().length).toBeGreaterThan(0);

    // REG4
    const bReg = circuitBuilder();
    bReg.add('REG4', 200, 120, undefined, 'reg');
    const rReg = extractBooleanExpressions(bReg.build());
    expect(rReg.ok).toBe(false);
    expect(rReg.error?.trim().length).toBeGreaterThan(0);

    // RAM
    const bRam = circuitBuilder();
    bRam.add('RAM', 200, 120, undefined, 'ram');
    const rRam = extractBooleanExpressions(bRam.build());
    expect(rRam.ok).toBe(false);
    expect(rRam.error?.trim().length).toBeGreaterThan(0);

    // Feedback cycle (srLatch)
    const rSr = extractBooleanExpressions(srLatch());
    expect(rSr.ok).toBe(false);
    expect(rSr.error).toContain('vòng phản hồi');
  });
});

describe('M4. exportVerilog (Verilog-2001 Code Generator)', () => {
  it('exports Full Adder and nested SUBCIRCUIT modules in topological order with Vietnamese comments', () => {
    const flatV = exportVerilog(fullAdder(), { moduleName: 'Bộ Cộng Toàn Phần' });
    expect(flatV).toContain('// Mã Verilog-2001 được xuất tự động từ LogicLab');
    expect(flatV).toContain('module Bo_Cong_Toan_Phan (');
    expect(flatV).toContain('input wire A,');
    expect(flatV).toContain('input wire B,');
    expect(flatV).toContain('input wire Cin,');
    expect(flatV).toContain('output wire Tong_S,');
    expect(flatV).toContain('output wire Nho_Cout');
    expect(flatV).toContain('endmodule');

    // Nested Full Adder using Half Adder subcircuit
    const haDef = makeHalfAdderSubcircuit();
    const b = circuitBuilder();
    const swA = b.add('SWITCH', 60, 100, { label: 'A' }, 'swA');
    const swB = b.add('SWITCH', 60, 180, { label: 'B' }, 'swB');
    const swCin = b.add('SWITCH', 60, 260, { label: 'Cin' }, 'swCin');
    const ha1 = b.add('SUBCIRCUIT', 220, 140, { subcircuitId: haDef.id, label: 'HA1' }, 'ha1');
    const ha2 = b.add('SUBCIRCUIT', 380, 200, { subcircuitId: haDef.id, label: 'HA2' }, 'ha2');
    const orGate = b.add('OR', 520, 260, undefined, 'or1');
    const ledS = b.add('LED', 660, 180, { label: 'S' }, 'ledS');
    const ledC = b.add('LED', 660, 260, { label: 'Cout' }, 'ledC');

    b.wire(swA, 'out0', ha1, 'in0');
    b.wire(swB, 'out0', ha1, 'in1');
    b.wire(ha1, 'out0', ha2, 'in0');
    b.wire(swCin, 'out0', ha2, 'in1');
    b.wire(ha2, 'out0', ledS, 'in0');
    b.wire(ha1, 'out1', orGate, 'in0');
    b.wire(ha2, 'out1', orGate, 'in1');
    b.wire(orGate, 'out0', ledC, 'in0');

    const subV = exportVerilog(
      { ...b.build(), subcircuits: { [haDef.id]: haDef } },
      { moduleName: 'full_adder_top' },
    );
    const subIdx = subV.indexOf('module Bo_cong_ban_phan (');
    const topIdx = subV.indexOf('module full_adder_top (');
    expect(subIdx).toBeGreaterThan(-1);
    expect(topIdx).toBeGreaterThan(subIdx); // sub-module emitted before top module
    expect(subV).toContain('Bo_cong_ban_phan HA1 (');
    expect(subV).toContain('Bo_cong_ban_phan HA2 (');
  });

  it('exports CONST, SPLITTER, MUX, DECODER, DFF, REG4, RAM, HEX, and multiline NOTE safely', () => {
    const b = circuitBuilder();
    const clk = b.add('CLOCK', 40, 80, { label: 'CLK' }, 'clk');
    const rst = b.add('SWITCH', 40, 140, { label: 'RST' }, 'rst');
    const we = b.add('SWITCH', 40, 200, { label: 'WE' }, 'we');
    const sel = b.add('SWITCH', 40, 260, { label: 'SEL' }, 'sel');
    const c1 = b.add('CONST', 40, 320, { value: 1 }, 'c1');

    const merge = b.add('SPLITTER', 160, 120, { mode: 'merge', width: 4 }, 'merge');
    const split = b.add('SPLITTER', 160, 260, { mode: 'split', width: 4 }, 'split');
    const mux = b.add('MUX', 300, 120, { width: 4, selBits: 1 }, 'mux');
    const dec = b.add('DECODER', 300, 260, { bits: 2, useEnable: true }, 'dec');
    // REG4 with EN floating (must default to 1'b1)
    const reg = b.add('REG4', 440, 120, undefined, 'reg4');
    // Unwired/constant-CLK REG4 (must NOT emit invalid always @(posedge 1'b0))
    const regConstClk = b.add('REG4', 440, 260, undefined, 'regNoClk');
    // RAM with preloaded memory
    const ram = b.add('RAM', 600, 160, { mem: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] }, 'ram');
    const dff = b.add('DFF', 600, 300, undefined, 'dff1');
    const hex = b.add('HEX', 760, 160, { label: 'HEX_OUT' }, 'hex');
    const led = b.add('LED', 760, 300, { label: 'Q_OUT' }, 'led');
    b.add('NOTE', 200, 40, { text: 'Dòng ghi chú 1\nDòng ghi chú 2' }, 'note1');

    b.wire(c1, 'out0', merge, 'in0');
    b.wire(sel, 'out0', merge, 'in1');
    b.wire(merge, 'out0', mux, 'd0');
    b.wire(merge, 'out0', mux, 'd1');
    b.wire(sel, 'out0', mux, 'sel');
    b.wire(mux, 'y', reg, 'D');
    b.wire(clk, 'out0', reg, 'CLK');
    b.wire(rst, 'out0', reg, 'RST');
    // reg.EN intentionally left floating -> 1'b1
    b.wire(c1, 'out0', regConstClk, 'CLK'); // constant driver -> must guard against posedge 1'b1

    b.wire(reg, 'Q', ram, 'ADDR');
    b.wire(mux, 'y', ram, 'DIN');
    b.wire(we, 'out0', ram, 'WE');
    b.wire(clk, 'out0', ram, 'CLK');

    b.wire(ram, 'DOUT', split, 'in0');
    for (let i = 0; i < 4; i++) {
      b.wire(split, `out${i}`, hex, `in${i}`);
    }

    b.wire(sel, 'out0', dec, 's0');
    b.wire(we, 'out0', dec, 's1');
    b.wire(rst, 'out0', dec, 'en');
    b.wire(dec, 'y3', dff, 'in0');
    b.wire(clk, 'out0', dff, 'in1');
    b.wire(dff, 'out0', led, 'in0');

    const v = exportVerilog(b.build(), { moduleName: 'system_top' });

    // Multiline NOTE prefixes every line with //
    expect(v).toContain('// Ghi chú: Dòng ghi chú 1\n// Dòng ghi chú 2');
    // HEX port width
    expect(v).toContain('output wire [3:0] HEX_OUT');
    // CONST
    expect(v).toContain("= 1'b1;");
    // SPLITTER merge & split
    expect(v).toMatch(/assign \w+ = \{.*c1_out0\};/);
    expect(v).toMatch(/assign \w+ = \w+\[0\];/);
    // MUX
    expect(v).toContain(') ? (');
    // DECODER
    expect(v).toContain('(~(');
    // DFF
    expect(v).toContain('always @(posedge CLK) begin');
    // REG4 with floating EN defaults to 1'b1 and constant CLK is guarded
    expect(v).toContain('reg [3:0]');
    expect(v).toContain("else if (1'b1)");
    expect(v).not.toMatch(/posedge\s+1'b[01]/);
    expect(v).not.toMatch(/posedge\s+c1_out0/);
    expect(v).toContain('Cảnh báo: REG4 regNoClk chưa nối xung CLK hợp lệ');
    // RAM
    expect(v).toMatch(/reg \[3:0\] \w+ \[0:15\];/);
    expect(v).toContain("4'hF;");
    expect(v).toContain('endmodule');
  });

  it('sanitizes Vietnamese diacritics & Verilog keywords, handles 0-port modules, and guards cyclic/missing subcircuits', () => {
    expect(sanitizeVerilogIdent('Đèn Đỏ #1')).toBe('Den_Do_1');
    expect(sanitizeVerilogIdent('wire')).toBe('wire_sig');
    expect(sanitizeVerilogIdent('module')).toBe('module_sig');
    expect(sanitizeVerilogIdent('123abc')).toBe('_123abc');

    // Empty / 0-port circuit must emit `module ...;` without empty `()` or trailing comma
    const emptyNoteOnly: Circuit = {
      version: 1,
      components: [{ id: 'n', type: 'NOTE', x: 100, y: 100, rot: 0, props: { text: 'Only note' } }],
      wires: [],
    };
    const zeroPortV = exportVerilog(emptyNoteOnly, { moduleName: 'reg' });
    expect(zeroPortV).toContain('module reg_sig;');
    expect(zeroPortV).not.toContain('module reg_sig ();');

    // Duplicate keyword/Vietnamese labels + cyclic & missing subcircuit safety
    const cycA: Circuit = {
      version: 1,
      components: [{ id: 'uB', type: 'SUBCIRCUIT', x: 100, y: 100, rot: 0, props: { subcircuitId: 'B' } }],
      wires: [],
    };
    const cycB: Circuit = {
      version: 1,
      components: [{ id: 'uA', type: 'SUBCIRCUIT', x: 100, y: 100, rot: 0, props: { subcircuitId: 'A' } }],
      wires: [],
    };
    const defA: SubcircuitDef = { id: 'A', name: 'A', circuit: cycA, inputs: [], outputs: [] };
    const defB: SubcircuitDef = { id: 'B', name: 'B', circuit: cycB, inputs: [], outputs: [] };

    const top: Circuit = {
      version: 1,
      components: [
        { id: 'sw1', type: 'SWITCH', x: 40, y: 40, rot: 0, props: { label: 'wire' } },
        { id: 'sw2', type: 'SWITCH', x: 40, y: 100, rot: 0, props: { label: 'wire' } },
        { id: 'sub1', type: 'SUBCIRCUIT', x: 200, y: 40, rot: 0, props: { subcircuitId: 'A' } },
        { id: 'sub2', type: 'SUBCIRCUIT', x: 200, y: 100, rot: 0, props: { subcircuitId: 'missing' } },
      ],
      wires: [],
      subcircuits: { A: defA, B: defB },
    };

    const safeV = exportVerilog(top, { moduleName: 'Kiểm thử' });
    expect(safeV).toContain('module Kiem_thu (');
    expect(safeV).toContain('input wire wire_sig,');
    expect(safeV).toContain('input wire wire_sig_2');
    expect(safeV).toContain('vòng lặp định nghĩa IC');
    expect(safeV).toContain('Không tìm thấy định nghĩa IC');
  });
});
