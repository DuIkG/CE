import { DEFAULT_CLOCK_HALF, resolveCompDef, type CompDef } from './components';
import type { Circuit, CompInstance, Signal, SubcircuitDef } from './types';

interface SimComp {
  inst: CompInstance;
  def: CompDef;
  inNets: number[];
  outNets: number[];
  out: Signal[];
  state: any;
  subcircuitSig?: string;
}

interface SimNet {
  value: Signal;
  conflict: boolean;
  drivers: [number, number][]; // [compIndex, outputIndex]
  readers: number[];
}

/** Số tick liên tục không ổn định (khi không có clock) trước khi báo dao động. */
export const OSCILLATION_LIMIT = 1000;

/** Độ sâu lồng ghép sub-circuit tối đa cho phép. */
export const MAX_SUBCIRCUIT_DEPTH = 16;

const pinKey = (comp: string, pin: string) => `${comp}:${pin}`;

function subcircuitFingerprint(subDef: SubcircuitDef): string {
  return JSON.stringify({
    id: subDef.id,
    inputs: subDef.inputs,
    outputs: subDef.outputs,
    components: subDef.circuit.components.map((c) => ({
      id: c.id,
      type: c.type,
      props: c.props ?? null,
    })),
    wires: subDef.circuit.wires,
  });
}

/**
 * Bộ mô phỏng hướng sự kiện. Mỗi linh kiện có độ trễ 1 tick: khi đầu vào đổi,
 * linh kiện được tính lại ở tick kế tiếp, nên tín hiệu lan dần qua từng tầng
 * và mạch có vòng phản hồi vẫn chạy được.
 */
export class Simulator {
  comps: SimComp[] = [];
  nets: SimNet[] = [];
  errors: string[] = [];
  private pinNet = new Map<string, number>();
  private index = new Map<string, number>();
  private clocks: number[] = [];
  private dirty = new Set<number>();
  tickCount = 0;
  /** Tăng mỗi khi có gì đó thay đổi, để UI biết khi nào cần vẽ lại. */
  version = 0;
  private unstableTicks = 0;

  private addError(msg: string): void {
    if (!this.errors.includes(msg)) this.errors.push(msg);
  }

  /** Dựng netlist từ mạch. Nếu có `prev`, giữ lại trạng thái của linh kiện cùng id. */
  load(circuit: Circuit, prev?: Simulator): void {
    const prevComps = prev ? prev.comps : undefined;
    const prevIndex = prev ? new Map(prev.index) : undefined;
    const getPrevComp = (id: string): SimComp | undefined => {
      if (!prevComps || !prevIndex) return undefined;
      const i = prevIndex.get(id);
      return i === undefined ? undefined : prevComps[i];
    };

    this.comps = [];
    this.nets = [];
    this.errors = [];
    this.pinNet.clear();
    this.index.clear();
    this.clocks = [];
    this.dirty.clear();
    this.unstableTicks = 0;
    if (prev) this.tickCount = prev.tickCount;

    // Union-find gom các chân nối với nhau thành net.
    const parent = new Map<string, string>();
    const find = (k: string): string => {
      let r = k;
      while (parent.get(r) !== r) r = parent.get(r)!;
      let c = k;
      while (parent.get(c) !== r) {
        const n = parent.get(c)!;
        parent.set(c, r);
        c = n;
      }
      return r;
    };
    const union = (a: string, b: string) => {
      if (!parent.has(a) || !parent.has(b)) return;
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent.set(ra, rb);
    };

    interface PendingComp {
      inst: CompInstance;
      def: CompDef;
      subcircuitSig?: string;
    }
    const pendingComps: PendingComp[] = [];
    const outerPins: string[] = [];

    const expand = (
      subCircuit: Circuit,
      prefix: string,
      activeSubcircuits: Record<string, SubcircuitDef>,
      stack: string[],
      depth: number,
      sigPrefix: string,
      mappedInputIds: Set<string>,
      mappedOutputIds: Set<string>,
    ) => {
      for (const inst of subCircuit.components) {
        if (inst.type === 'NOTE') continue;
        const fullId = prefix + inst.id;
        if (inst.type === 'SUBCIRCUIT') {
          const subId = inst.props?.subcircuitId;
          const subDef = subId ? activeSubcircuits[subId] : undefined;
          if (!subId || !subDef) {
            this.addError(`Không tìm thấy định nghĩa IC (${subId ?? 'không rõ'}).`);
            continue;
          }

          for (const p of [...subDef.inputs, ...subDef.outputs]) {
            const k = pinKey(fullId, p.name);
            parent.set(k, k);
            outerPins.push(k);
          }

          if (stack.includes(subId)) {
            this.addError(`Phát hiện vòng lặp lồng ghép IC (${subDef.name}).`);
            continue;
          }
          if (depth + 1 > MAX_SUBCIRCUIT_DEPTH) {
            this.addError(`Vượt quá độ sâu lồng ghép IC tối đa (${MAX_SUBCIRCUIT_DEPTH}).`);
            continue;
          }

          const childPrefix = `${fullId}/`;
          const childSubcircuits = subDef.circuit.subcircuits
            ? { ...activeSubcircuits, ...subDef.circuit.subcircuits }
            : activeSubcircuits;
          const fp = subcircuitFingerprint(subDef);
          const childSig = sigPrefix ? `${sigPrefix}>${subId}@${fp}` : `${subId}@${fp}`;
          const childMappedInputs = new Set(subDef.inputs.map((p) => p.targetCompId));
          const childMappedOutputs = new Set(subDef.outputs.map((p) => p.targetCompId));

          expand(
            subDef.circuit,
            childPrefix,
            childSubcircuits,
            [...stack, subId],
            depth + 1,
            childSig,
            childMappedInputs,
            childMappedOutputs,
          );

          for (const ip of subDef.inputs) {
            union(pinKey(fullId, ip.name), pinKey(childPrefix + ip.targetCompId, ip.targetPin));
          }
          for (const op of subDef.outputs) {
            union(pinKey(fullId, op.name), pinKey(childPrefix + op.targetCompId, op.targetPin));
          }
          continue;
        }

        const def = resolveCompDef(inst, activeSubcircuits);
        if (!def) continue;
        for (const p of [...def.inputs, ...def.outputs]) {
          const k = pinKey(fullId, p.name);
          parent.set(k, k);
        }
        if (!mappedInputIds.has(inst.id) && !mappedOutputIds.has(inst.id)) {
          const fullInst = prefix ? { ...inst, id: fullId } : inst;
          pendingComps.push({
            inst: fullInst,
            def,
            subcircuitSig: sigPrefix || undefined,
          });
        }
      }

      for (const w of subCircuit.wires) {
        union(pinKey(prefix + w.a.comp, w.a.pin), pinKey(prefix + w.b.comp, w.b.pin));
      }
    };

    expand(
      circuit,
      '',
      circuit.subcircuits ?? {},
      [],
      0,
      '',
      new Set<string>(),
      new Set<string>(),
    );

    const rootNet = new Map<string, number>();
    const netOf = (k: string): number => {
      const r = find(k);
      let n = rootNet.get(r);
      if (n === undefined) {
        n = this.nets.length;
        rootNet.set(r, n);
        this.nets.push({ value: 'X', conflict: false, drivers: [], readers: [] });
      }
      this.pinNet.set(k, n);
      return n;
    };

    for (const k of outerPins) netOf(k);

    for (const { inst, def, subcircuitSig } of pendingComps) {
      const ci = this.comps.length;
      const props = inst.props ?? {};
      const old = getPrevComp(inst.id);
      const reuse = !!old && old.inst.type === inst.type && old.subcircuitSig === subcircuitSig;
      const comp: SimComp = {
        inst,
        def,
        inNets: def.inputs.map((p) => netOf(pinKey(inst.id, p.name))),
        outNets: def.outputs.map((p) => netOf(pinKey(inst.id, p.name))),
        out: reuse ? [...old.out] : def.outputs.map(() => 'X' as Signal),
        state: reuse ? structuredClone(old.state) : def.initState(props),
        subcircuitSig,
      };
      this.comps.push(comp);
      this.index.set(inst.id, ci);
      comp.inNets.forEach((n) => this.nets[n].readers.push(ci));
      comp.outNets.forEach((n, oi) => this.nets[n].drivers.push([ci, oi]));
      if (inst.type === 'CLOCK') this.clocks.push(ci);
      this.dirty.add(ci);
    }

    for (let n = 0; n < this.nets.length; n++) this.resolveNet(n);
    this.version++;
  }

  private getComp(id: string): SimComp | undefined {
    const i = this.index.get(id);
    return i === undefined ? undefined : this.comps[i];
  }

  /** Tính lại giá trị một net từ các nguồn lái nó. Trả về true nếu giá trị đổi. */
  private resolveNet(n: number): boolean {
    const net = this.nets[n];
    let v: Signal = 'X';
    let conflict = false;
    if (net.drivers.length > 0) {
      v = this.comps[net.drivers[0][0]].out[net.drivers[0][1]];
      for (let i = 1; i < net.drivers.length; i++) {
        const [c, o] = net.drivers[i];
        if (this.comps[c].out[o] !== v) {
          v = 'X';
          conflict = true;
          break;
        }
      }
    }
    net.conflict = conflict;
    if (net.value !== v) {
      net.value = v;
      return true;
    }
    return false;
  }

  /** Chạy một bước mô phỏng. */
  tick(): void {
    this.tickCount++;

    for (const ci of this.clocks) {
      const c = this.comps[ci];
      const half = Math.max(1, c.inst.props?.half ?? DEFAULT_CLOCK_HALF);
      c.state.count++;
      if (c.state.count >= half) {
        c.state.count = 0;
        c.state.v = c.state.v === 1 ? 0 : 1;
        this.dirty.add(ci);
      }
    }

    const current = this.dirty;
    this.dirty = new Set();
    if (current.size === 0) return;

    // Pha 1: tính tất cả linh kiện với giá trị net cũ.
    const updates: [number, number, Signal][] = [];
    for (const ci of current) {
      const c = this.comps[ci];
      const inputs = c.inNets.map((n) => this.nets[n].value);
      const r = c.def.evaluate(inputs, c.state, c.inst.props ?? {});
      if (r.state !== undefined) c.state = r.state;
      for (let k = 0; k < r.out.length; k++) {
        if (r.out[k] !== c.out[k]) updates.push([ci, k, r.out[k]]);
      }
    }

    // Pha 2: áp dụng đầu ra mới, lan sang các linh kiện đọc net đó.
    const touched = new Set<number>();
    for (const [ci, k, v] of updates) {
      this.comps[ci].out[k] = v;
      touched.add(this.comps[ci].outNets[k]);
    }
    for (const n of touched) {
      if (this.resolveNet(n)) {
        for (const r of this.nets[n].readers) this.dirty.add(r);
      }
    }

    if (this.clocks.length === 0 && this.dirty.size > 0) this.unstableTicks++;
    else this.unstableTicks = 0;
    this.version++;
  }

  /** Mạch đã ổn định (không còn sự kiện chờ xử lý). */
  isStable(): boolean {
    return this.dirty.size === 0;
  }

  /** Mạch không có clock nhưng vẫn không ổn định suốt một thời gian dài. */
  get oscillating(): boolean {
    return this.unstableTicks > OSCILLATION_LIMIT;
  }

  runUntilStable(maxTicks = 10000): number {
    let n = 0;
    while (!this.isStable() && n < maxTicks) {
      this.tick();
      n++;
    }
    return n;
  }

  // ---------- Tương tác ----------
  private touch(ci: number) {
    this.dirty.add(ci);
    this.unstableTicks = 0;
    this.version++;
  }

  toggleSwitch(id: string): void {
    const i = this.index.get(id);
    if (i === undefined) return;
    const c = this.comps[i];
    c.state = { ...c.state, on: !c.state.on };
    this.touch(i);
  }

  setSwitch(id: string, on: boolean): void {
    const i = this.index.get(id);
    if (i === undefined) return;
    this.comps[i].state = { ...this.comps[i].state, on };
    this.touch(i);
  }

  setButton(id: string, pressed: boolean): void {
    const i = this.index.get(id);
    if (i === undefined) return;
    this.comps[i].state = { ...this.comps[i].state, pressed };
    this.touch(i);
  }

  // ---------- Đọc trạng thái ----------
  getPin(compId: string, pin: string): Signal {
    const n = this.pinNet.get(pinKey(compId, pin));
    return n === undefined ? 'X' : this.nets[n].value;
  }

  isPinConflict(compId: string, pin: string): boolean {
    const n = this.pinNet.get(pinKey(compId, pin));
    return n === undefined ? false : this.nets[n].conflict;
  }

  getState(compId: string): any {
    return this.getComp(compId)?.state;
  }

  /** Giá trị 4 bit đầu vào của HEX (null nếu có bit X). */
  getHexValue(compId: string): number | null {
    let v = 0;
    for (let b = 0; b < 4; b++) {
      const s = this.getPin(compId, `in${b}`);
      if (s === 'X') return null;
      v |= s << b;
    }
    return v;
  }
}
