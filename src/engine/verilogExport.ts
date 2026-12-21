import {
  clampBusWidth,
  clampDecoderBits,
  clampMuxSelBits,
  clampSplitterWidth,
  isMultiInputGate,
  normalizeRamMem,
  resolveCompDef,
  type CompDef,
} from './components';
import type { Circuit, CompInstance, SubcircuitDef } from './types';

export interface VerilogExportOptions {
  moduleName?: string;
}

const VERILOG_KEYWORDS = new Set([
  'always', 'and', 'assign', 'automatic', 'begin', 'buf', 'bufif0', 'bufif1',
  'case', 'casex', 'casez', 'cell', 'cmos', 'config', 'deassign', 'default',
  'defparam', 'design', 'disable', 'edge', 'else', 'end', 'endcase', 'endconfig',
  'endfunction', 'endgenerate', 'endmodule', 'endprimitive', 'endspecify',
  'endtable', 'endtask', 'event', 'for', 'force', 'forever', 'fork', 'function',
  'generate', 'genvar', 'highz0', 'highz1', 'if', 'ifnone', 'incdir', 'include',
  'initial', 'inout', 'input', 'instance', 'integer', 'join', 'large', 'liblist',
  'library', 'localparam', 'macromodule', 'medium', 'module', 'nand', 'negedge',
  'nmos', 'nor', 'noshowcancelled', 'not', 'notif0', 'notif1', 'or', 'output',
  'parameter', 'pmos', 'posedge', 'primitive', 'pull0', 'pull1', 'pulldown',
  'pullup', 'pulsestyle_onevent', 'pulsestyle_ondetect', 'rcmos', 'real',
  'realtime', 'reg', 'release', 'repeat', 'rnmos', 'rpmos', 'rtran', 'rtranif0',
  'rtranif1', 'scalared', 'showcancelled', 'signed', 'small', 'specify',
  'specparam', 'strong0', 'strong1', 'supply0', 'supply1', 'table', 'task',
  'time', 'tran', 'tranif0', 'tranif1', 'tri', 'tri0', 'tri1', 'triand', 'trior',
  'trireg', 'unsigned', 'use', 'uwire', 'vectored', 'wait', 'wand', 'weak0',
  'weak1', 'while', 'wire', 'wor', 'xnor', 'xor',
]);

function stripVietnamese(raw: string): string {
  return raw
    .replace(/Đ/g, 'D')
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function sanitizeVerilogIdent(raw: string, fallback = 'sig'): string {
  const ascii = stripVietnamese(raw).trim();
  let ident = ascii.replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '').replace(/_+/g, '_');
  if (!ident) ident = fallback;
  if (/^[0-9]/.test(ident)) ident = `_${ident}`;
  if (VERILOG_KEYWORDS.has(ident)) ident = `${ident}_sig`;
  return ident;
}

class NameRegistry {
  private used = new Set<string>();
  reserve(raw: string, fallback = 'sig'): string {
    const base = sanitizeVerilogIdent(raw, fallback);
    let candidate = base;
    let idx = 2;
    while (this.used.has(candidate)) {
      candidate = `${base}_${idx}`;
      idx++;
    }
    this.used.add(candidate);
    return candidate;
  }
}

interface PortDecl {
  dir: 'input' | 'output';
  width: number;
  name: string;
  compId: string;
  subPinName?: string;
}

interface SubmodulePlan {
  subDef: SubcircuitDef;
  modName: string;
  inputPortsByOuterPin: Map<string, string>;
  outputPortsByOuterPin: Map<string, string>;
  portOrder: Array<{ dir: 'input' | 'output'; outerName: string; verilogName: string; width: number }>;
}

const pinKey = (compId: string, pin: string) => `${compId}:${pin}`;

function zeroLiteral(width: number): string {
  return width <= 1 ? "1'b0" : `${width}'b${'0'.repeat(width)}`;
}

function emitCircuitModule(
  circuit: Circuit,
  modName: string,
  subPlans: Map<string, SubmodulePlan>,
  cyclicIds: Set<string>,
  subPortOverride?: {
    subDef: SubcircuitDef;
    plan: SubmodulePlan;
  },
): string {
  const reg = new NameRegistry();
  reg.reserve(modName, 'mod');

  const lines: string[] = [];
  const declLines: string[] = [];
  const bodyLines: string[] = [];

  // Ghi chú NOTE trong sơ đồ
  const notes = circuit.components.filter((c) => c.type === 'NOTE');
  for (const n of notes) {
    const text = n.props?.text ?? 'Ghi chú';
    const noteLines = text.split(/\r?\n/);
    lines.push(`// Ghi chú: ${noteLines[0]}`);
    for (let i = 1; i < noteLines.length; i++) {
      lines.push(`// ${noteLines[i]}`);
    }
  }

  // Xây dựng cổng (ports)
  const ports: PortDecl[] = [];
  const compById = new Map(circuit.components.map((c) => [c.id, c]));

  if (subPortOverride) {
    const { subDef, plan } = subPortOverride;
    for (const p of plan.portOrder) {
      reg.reserve(p.verilogName, p.outerName);
      const targetCompId =
        p.dir === 'input'
          ? subDef.inputs.find((x) => x.name === p.outerName)?.targetCompId ?? ''
          : subDef.outputs.find((x) => x.name === p.outerName)?.targetCompId ?? '';
      ports.push({
        dir: p.dir,
        width: p.width,
        name: p.verilogName,
        compId: targetCompId,
        subPinName: p.outerName,
      });
    }
  } else {
    const sortedInputs = circuit.components
      .filter((c) => c.type === 'SWITCH' || c.type === 'BUTTON' || c.type === 'CLOCK')
      .sort((a, b) => a.y - b.y || a.x - b.x);
    for (const c of sortedInputs) {
      const name = reg.reserve(c.props?.label?.trim() || c.id, c.id);
      ports.push({ dir: 'input', width: 1, name, compId: c.id });
    }
    const sortedOutputs = circuit.components
      .filter((c) => c.type === 'LED' || c.type === 'HEX')
      .sort((a, b) => a.y - b.y || a.x - b.x);
    for (const c of sortedOutputs) {
      const name = reg.reserve(c.props?.label?.trim() || c.id, c.id);
      ports.push({ dir: 'output', width: c.type === 'HEX' ? 4 : 1, name, compId: c.id });
    }
  }

  const inputPortByCompId = new Map<string, PortDecl>();
  const outputPortByCompId = new Map<string, PortDecl>();
  for (const p of ports) {
    if (p.dir === 'input') inputPortByCompId.set(p.compId, p);
    else outputPortByCompId.set(p.compId, p);
  }

  // Union-find để tìm driver cho mỗi chân đầu vào trong module hiện tại
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let c = k;
    while (parent.get(c) !== r) {
      const next = parent.get(c)!;
      parent.set(c, r);
      c = next;
    }
    return r;
  };
  const union = (a: string, b: string) => {
    if (!parent.has(a) || !parent.has(b)) return;
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  const compDefs = new Map<string, CompDef>();
  const outputPinNetName = new Map<string, string>();
  const constDriverKeys = new Set<string>();

  for (const inst of circuit.components) {
    if (inst.type === 'NOTE') continue;
    const def = resolveCompDef(inst, circuit.subcircuits);
    compDefs.set(inst.id, def);
    for (const p of [...def.inputs, ...def.outputs]) {
      const k = pinKey(inst.id, p.name);
      parent.set(k, k);
    }
  }
  for (const w of circuit.wires) {
    union(pinKey(w.a.comp, w.a.pin), pinKey(w.b.comp, w.b.pin));
  }

  // Cấp tên wire cho các đầu ra của linh kiện (trừ đầu vào chính là input port)
  const driversByRoot = new Map<
    string,
    Array<{ compId: string; pin: string; netName: string; isConst: boolean; width: number }>
  >();

  for (const inst of circuit.components) {
    if (inst.type === 'NOTE') continue;
    const def = compDefs.get(inst.id)!;
    const inputPort = inputPortByCompId.get(inst.id);
    if (inputPort) {
      const k = pinKey(inst.id, 'out0');
      outputPinNetName.set(k, inputPort.name);
      const r = find(k);
      const list = driversByRoot.get(r) ?? [];
      list.push({
        compId: inst.id,
        pin: 'out0',
        netName: inputPort.name,
        isConst: false,
        width: inputPort.width,
      });
      driversByRoot.set(r, list);
      continue;
    }

    if (inst.type === 'SWITCH' || inst.type === 'BUTTON' || inst.type === 'CLOCK') {
      // Linh kiện input nội bộ không nằm trong subcircuit ports
      const k = pinKey(inst.id, 'out0');
      const netName = reg.reserve(inst.props?.label?.trim() || `${inst.id}_out`, 'in_net');
      outputPinNetName.set(k, netName);
      declLines.push(`wire ${netName} = 1'b0; // Nguồn nội bộ chưa gắn cổng`);
      const r = find(k);
      const list = driversByRoot.get(r) ?? [];
      list.push({ compId: inst.id, pin: 'out0', netName, isConst: true, width: 1 });
      driversByRoot.set(r, list);
      continue;
    }

    for (const op of def.outputs) {
      const k = pinKey(inst.id, op.name);
      const baseRaw = `${inst.props?.label?.trim() || inst.id}_${op.name}`;
      const netName = reg.reserve(baseRaw, `n_${inst.id}`);
      const w = op.width ?? 1;
      declLines.push(w > 1 ? `wire [${w - 1}:0] ${netName};` : `wire ${netName};`);
      outputPinNetName.set(k, netName);
      const isConst = inst.type === 'CONST';
      if (isConst) constDriverKeys.add(k);
      const r = find(k);
      const list = driversByRoot.get(r) ?? [];
      list.push({ compId: inst.id, pin: op.name, netName, isConst, width: w });
      driversByRoot.set(r, list);
    }
  }

  const getDriverForInput = (
    compId: string,
    pinName: string,
    width: number,
  ): { expr: string; isClockValid: boolean; hasDriver: boolean; driverWidth: number } => {
    const k = pinKey(compId, pinName);
    const r = parent.has(k) ? find(k) : undefined;
    const drivers = r ? driversByRoot.get(r) ?? [] : [];
    if (drivers.length === 0) {
      return { expr: zeroLiteral(width), isClockValid: false, hasDriver: false, driverWidth: 0 };
    }
    if (drivers.length > 1) {
      bodyLines.push(`// Cảnh báo: Chân ${compId}.${pinName} có nhiều nguồn lái, dùng nguồn đầu tiên.`);
    }
    const d = drivers[0];
    return { expr: d.netName, isClockValid: !d.isConst, hasDriver: true, driverWidth: d.width };
  };

  // Sinh logic cho từng linh kiện
  for (const inst of circuit.components) {
    if (
      inst.type === 'NOTE' ||
      inst.type === 'SWITCH' ||
      inst.type === 'BUTTON' ||
      inst.type === 'CLOCK'
    ) {
      continue;
    }
    const def = compDefs.get(inst.id)!;

    if (inst.type === 'CONST') {
      const outNet = outputPinNetName.get(pinKey(inst.id, 'out0'))!;
      const val = inst.props?.value === 1 ? 1 : 0;
      bodyLines.push(`assign ${outNet} = 1'b${val};`);
      continue;
    }

    if (inst.type === 'NOT') {
      const outNet = outputPinNetName.get(pinKey(inst.id, 'out0'))!;
      const in0 = getDriverForInput(inst.id, 'in0', 1).expr;
      bodyLines.push(`assign ${outNet} = ~(${in0});`);
      continue;
    }

    if (isMultiInputGate(inst.type)) {
      const outNet = outputPinNetName.get(pinKey(inst.id, 'out0'))!;
      const ins = def.inputs.map((p) => getDriverForInput(inst.id, p.name, 1).expr);
      const op =
        inst.type === 'AND' || inst.type === 'NAND'
          ? ' & '
          : inst.type === 'OR' || inst.type === 'NOR'
            ? ' | '
            : ' ^ ';
      const combined = ins.join(op);
      const negated = inst.type === 'NAND' || inst.type === 'NOR' || inst.type === 'XNOR';
      bodyLines.push(`assign ${outNet} = ${negated ? `~(${combined})` : combined};`);
      continue;
    }

    if (inst.type === 'SPLITTER') {
      const mode = inst.props?.mode === 'merge' ? 'merge' : 'split';
      const w = clampSplitterWidth(inst.props?.width);
      if (mode === 'split') {
        const inInfo = getDriverForInput(inst.id, 'in0', w);
        if (inInfo.hasDriver && inInfo.driverWidth === w) {
          for (let i = 0; i < w; i++) {
            const outNet = outputPinNetName.get(pinKey(inst.id, `out${i}`))!;
            bodyLines.push(`assign ${outNet} = ${inInfo.expr}[${i}];`);
          }
        } else {
          if (inInfo.hasDriver && inInfo.driverWidth !== w) {
            bodyLines.push(
              `// Cảnh báo: SPLITTER ${inst.id} lệch độ rộng bus (${inInfo.driverWidth}-bit vs ${w}-bit).`,
            );
          }
          for (let i = 0; i < w; i++) {
            const outNet = outputPinNetName.get(pinKey(inst.id, `out${i}`))!;
            bodyLines.push(`assign ${outNet} = 1'b0;`);
          }
        }
      } else {
        const outNet = outputPinNetName.get(pinKey(inst.id, 'out0'))!;
        const bitsMsbFirst = Array.from({ length: w }, (_, i) =>
          getDriverForInput(inst.id, `in${w - 1 - i}`, 1).expr,
        );
        bodyLines.push(`assign ${outNet} = {${bitsMsbFirst.join(', ')}};`);
      }
      continue;
    }

    if (inst.type === 'MUX') {
      const w = clampBusWidth(inst.props?.width);
      const selBits = clampMuxSelBits(inst.props?.selBits);
      const outNet = outputPinNetName.get(pinKey(inst.id, 'y'))!;
      if (selBits === 1) {
        const d0 = getDriverForInput(inst.id, 'd0', w).expr;
        const d1 = getDriverForInput(inst.id, 'd1', w).expr;
        const s = getDriverForInput(inst.id, 'sel', 1).expr;
        bodyLines.push(`assign ${outNet} = (${s}) ? (${d1}) : (${d0});`);
      } else {
        const d0 = getDriverForInput(inst.id, 'd0', w).expr;
        const d1 = getDriverForInput(inst.id, 'd1', w).expr;
        const d2 = getDriverForInput(inst.id, 'd2', w).expr;
        const d3 = getDriverForInput(inst.id, 'd3', w).expr;
        const s0 = getDriverForInput(inst.id, 'sel0', 1).expr;
        const s1 = getDriverForInput(inst.id, 'sel1', 1).expr;
        bodyLines.push(
          `assign ${outNet} = (${s1}) ? ((${s0}) ? (${d3}) : (${d2})) : ((${s0}) ? (${d1}) : (${d0}));`,
        );
      }
      continue;
    }

    if (inst.type === 'DECODER') {
      const bits = clampDecoderBits(inst.props?.bits);
      const useEnable = !!inst.props?.useEnable;
      const outCount = 1 << bits;
      const sels = Array.from({ length: bits }, (_, i) =>
        getDriverForInput(inst.id, `s${i}`, 1).expr,
      );
      const en = useEnable ? getDriverForInput(inst.id, 'en', 1).expr : null;
      for (let k = 0; k < outCount; k++) {
        const outNet = outputPinNetName.get(pinKey(inst.id, `y${k}`))!;
        const terms: string[] = [];
        for (let b = 0; b < bits; b++) {
          terms.push(((k >> b) & 1) === 1 ? `(${sels[b]})` : `(~(${sels[b]}))`);
        }
        if (en !== null) terms.push(`(${en})`);
        bodyLines.push(`assign ${outNet} = ${terms.join(' & ')};`);
      }
      continue;
    }

    if (inst.type === 'DFF') {
      const qOut = outputPinNetName.get(pinKey(inst.id, 'out0'))!;
      const qnOut = outputPinNetName.get(pinKey(inst.id, 'out1'))!;
      const qReg = reg.reserve(`${inst.id}_q`, 'dff_q');
      declLines.push(`reg ${qReg} = 1'b0;`);
      const dSig = getDriverForInput(inst.id, 'in0', 1).expr;
      const clkInfo = getDriverForInput(inst.id, 'in1', 1);
      if (clkInfo.isClockValid) {
        bodyLines.push(`always @(posedge ${clkInfo.expr}) begin`);
        bodyLines.push(`  ${qReg} <= ${dSig};`);
        bodyLines.push('end');
      } else {
        bodyLines.push(`// Cảnh báo: D-FF ${inst.id} chưa nối xung CLK hợp lệ nên giữ nguyên giá trị.`);
      }
      bodyLines.push(`assign ${qOut} = ${qReg};`);
      bodyLines.push(`assign ${qnOut} = ~${qReg};`);
      continue;
    }

    if (inst.type === 'REG4') {
      const qOut = outputPinNetName.get(pinKey(inst.id, 'Q'))!;
      const qReg = reg.reserve(`${inst.id}_q`, 'reg4_q');
      declLines.push(`reg [3:0] ${qReg} = 4'b0000;`);
      const dSig = getDriverForInput(inst.id, 'D', 4).expr;
      const clkInfo = getDriverForInput(inst.id, 'CLK', 1);
      const enKey = pinKey(inst.id, 'EN');
      const enRoot = parent.has(enKey) ? find(enKey) : undefined;
      const enHasDriver = enRoot ? (driversByRoot.get(enRoot)?.length ?? 0) > 0 : false;
      const enSig = enHasDriver ? getDriverForInput(inst.id, 'EN', 1).expr : "1'b1";
      const rstSig = getDriverForInput(inst.id, 'RST', 1).expr;
      if (clkInfo.isClockValid) {
        bodyLines.push(`always @(posedge ${clkInfo.expr}) begin`);
        bodyLines.push(`  if (${rstSig}) ${qReg} <= 4'b0000;`);
        bodyLines.push(`  else if (${enSig}) ${qReg} <= ${dSig};`);
        bodyLines.push('end');
      } else {
        bodyLines.push(`// Cảnh báo: REG4 ${inst.id} chưa nối xung CLK hợp lệ nên giữ nguyên giá trị.`);
      }
      bodyLines.push(`assign ${qOut} = ${qReg};`);
      continue;
    }

    if (inst.type === 'RAM') {
      const doutOut = outputPinNetName.get(pinKey(inst.id, 'DOUT'))!;
      const memArr = reg.reserve(`${inst.id}_mem`, 'ram_mem');
      declLines.push(`reg [3:0] ${memArr} [0:15];`);
      const initMem = normalizeRamMem(inst.props?.mem);
      const initIdx = reg.reserve(`${inst.id}_i`, 'ram_i');
      if (initMem.some((v) => v !== 0)) {
        bodyLines.push('initial begin');
        for (let a = 0; a < 16; a++) {
          bodyLines.push(`  ${memArr}[${a}] = 4'h${initMem[a].toString(16).toUpperCase()};`);
        }
        bodyLines.push('end');
      } else {
        declLines.push(`integer ${initIdx};`);
        bodyLines.push('initial begin');
        bodyLines.push(`  for (${initIdx} = 0; ${initIdx} < 16; ${initIdx} = ${initIdx} + 1) ${memArr}[${initIdx}] = 4'h0;`);
        bodyLines.push('end');
      }
      const addrSig = getDriverForInput(inst.id, 'ADDR', 4).expr;
      const dinSig = getDriverForInput(inst.id, 'DIN', 4).expr;
      const weSig = getDriverForInput(inst.id, 'WE', 1).expr;
      const clkInfo = getDriverForInput(inst.id, 'CLK', 1);
      bodyLines.push(`assign ${doutOut} = ${memArr}[${addrSig}];`);
      if (clkInfo.isClockValid) {
        bodyLines.push(`always @(posedge ${clkInfo.expr}) begin`);
        bodyLines.push(`  if (${weSig}) ${memArr}[${addrSig}] <= ${dinSig};`);
        bodyLines.push('end');
      } else {
        bodyLines.push(`// Cảnh báo: RAM ${inst.id} chưa nối xung CLK hợp lệ nên chỉ hỗ trợ đọc.`);
      }
      continue;
    }

    if (inst.type === 'LED') {
      const port = outputPortByCompId.get(inst.id);
      if (port) {
        const in0 = getDriverForInput(inst.id, 'in0', 1).expr;
        bodyLines.push(`assign ${port.name} = ${in0};`);
      }
      continue;
    }

    if (inst.type === 'HEX') {
      const port = outputPortByCompId.get(inst.id);
      if (port) {
        const b3 = getDriverForInput(inst.id, 'in3', 1).expr;
        const b2 = getDriverForInput(inst.id, 'in2', 1).expr;
        const b1 = getDriverForInput(inst.id, 'in1', 1).expr;
        const b0 = getDriverForInput(inst.id, 'in0', 1).expr;
        bodyLines.push(`assign ${port.name} = {${b3}, ${b2}, ${b1}, ${b0}};`);
      }
      continue;
    }

    if (inst.type === 'SUBCIRCUIT') {
      const subId = inst.props?.subcircuitId;
      if (!subId) {
        bodyLines.push(`// Cảnh báo: IC ${inst.id} thiếu subcircuitId.`);
        continue;
      }
      if (cyclicIds.has(subId)) {
        bodyLines.push(`// Cảnh báo: Bỏ qua IC ${inst.id} (${subId}) do có vòng lặp định nghĩa IC.`);
        continue;
      }
      const plan = subPlans.get(subId);
      if (!plan) {
        bodyLines.push(`// Cảnh báo: Không tìm thấy định nghĩa IC (${subId}) cho ${inst.id}.`);
        continue;
      }
      const instName = reg.reserve(inst.props?.label?.trim() || inst.id, `u_${subId}`);
      if (plan.portOrder.length === 0) {
        bodyLines.push(`${plan.modName} ${instName} ();`);
      } else {
        const conns: string[] = [];
        for (const p of plan.portOrder) {
          if (p.dir === 'input') {
            const sig = getDriverForInput(inst.id, p.outerName, p.width).expr;
            conns.push(`.${p.verilogName}(${sig})`);
          } else {
            const sig = outputPinNetName.get(pinKey(inst.id, p.outerName)) ?? '';
            conns.push(`.${p.verilogName}(${sig})`);
          }
        }
        bodyLines.push(`${plan.modName} ${instName} ( ${conns.join(', ')} );`);
      }
    }
  }

  // Kiểm tra output port nào chưa được gán (ví dụ trong subcircuit nếu targetComp là loại khác)
  if (subPortOverride) {
    for (const p of ports) {
      if (p.dir === 'output' && !compById.has(p.compId)) {
        bodyLines.push(`assign ${p.name} = ${zeroLiteral(p.width)};`);
      }
    }
  }

  // Lắp module
  if (ports.length === 0) {
    lines.push(`module ${modName};`);
  } else {
    lines.push(`module ${modName} (`);
    ports.forEach((p, idx) => {
      const comma = idx < ports.length - 1 ? ',' : '';
      const range = p.width > 1 ? `[${p.width - 1}:0] ` : '';
      lines.push(`  ${p.dir} wire ${range}${p.name}${comma}`);
    });
    lines.push(');');
  }

  if (declLines.length > 0) {
    lines.push('  // Khai báo tín hiệu và thanh ghi nội bộ');
    for (const dl of declLines) lines.push(`  ${dl}`);
  }
  if (bodyLines.length > 0) {
    lines.push('  // Mô tả hành vi mạch');
    for (const bl of bodyLines) lines.push(`  ${bl}`);
  }
  lines.push('endmodule');
  return lines.join('\n');
}

export function exportVerilog(circuit: Circuit, options?: VerilogExportOptions): string {
  const topName = sanitizeVerilogIdent(options?.moduleName?.trim() || 'logiclab_circuit', 'logiclab_circuit');
  const modNameReg = new NameRegistry();
  modNameReg.reserve(topName, 'logiclab_circuit');

  // Thu thập thứ tự topo cho các subcircuit tham chiếu (chống vòng lặp & thiếu định nghĩa)
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const cyclicIds = new Set<string>();
  const orderedSubcircuits: Array<{ def: SubcircuitDef; subs: Record<string, SubcircuitDef> }> = [];

  const visitSub = (subId: string, activeSubs: Record<string, SubcircuitDef>) => {
    if (visited.has(subId)) return;
    if (visiting.has(subId)) {
      cyclicIds.add(subId);
      return;
    }
    const def = activeSubs[subId];
    if (!def) return;
    visiting.add(subId);
    const childSubs = def.circuit.subcircuits
      ? { ...activeSubs, ...def.circuit.subcircuits }
      : activeSubs;
    for (const c of def.circuit.components) {
      if (c.type === 'SUBCIRCUIT' && c.props?.subcircuitId) {
        visitSub(c.props.subcircuitId, childSubs);
      }
    }
    visiting.delete(subId);
    if (!cyclicIds.has(subId)) {
      visited.add(subId);
      orderedSubcircuits.push({ def, subs: childSubs });
    }
  };

  const rootSubs = circuit.subcircuits ?? {};
  for (const c of circuit.components) {
    if (c.type === 'SUBCIRCUIT' && c.props?.subcircuitId) {
      visitSub(c.props.subcircuitId, rootSubs);
    }
  }

  const subPlans = new Map<string, SubmodulePlan>();
  for (const { def } of orderedSubcircuits) {
    const modName = modNameReg.reserve(def.name || def.id, `ic_${def.id}`);
    const portReg = new NameRegistry();
    portReg.reserve(modName, 'mod');
    const inputPortsByOuterPin = new Map<string, string>();
    const outputPortsByOuterPin = new Map<string, string>();
    const portOrder: SubmodulePlan['portOrder'] = [];
    for (const ip of def.inputs) {
      const vName = portReg.reserve(ip.label || ip.name, ip.name);
      inputPortsByOuterPin.set(ip.name, vName);
      portOrder.push({ dir: 'input', outerName: ip.name, verilogName: vName, width: 1 });
    }
    for (const op of def.outputs) {
      const vName = portReg.reserve(op.label || op.name, op.name);
      outputPortsByOuterPin.set(op.name, vName);
      portOrder.push({ dir: 'output', outerName: op.name, verilogName: vName, width: 1 });
    }
    subPlans.set(def.id, {
      subDef: def,
      modName,
      inputPortsByOuterPin,
      outputPortsByOuterPin,
      portOrder,
    });
  }

  const chunks: string[] = [
    '// Mã Verilog-2001 được xuất tự động từ LogicLab',
  ];

  for (const { def, subs } of orderedSubcircuits) {
    const plan = subPlans.get(def.id)!;
    const subCircuitWithSubs: Circuit = { ...def.circuit, subcircuits: subs };
    chunks.push('');
    chunks.push(`// Mô-đun con: ${def.name}`);
    chunks.push(
      emitCircuitModule(subCircuitWithSubs, plan.modName, subPlans, cyclicIds, {
        subDef: def,
        plan,
      }),
    );
  }

  chunks.push('');
  chunks.push(`// Mô-đun chính: ${topName}`);
  chunks.push(emitCircuitModule(circuit, topName, subPlans, cyclicIds));

  return chunks.join('\n') + '\n';
}
