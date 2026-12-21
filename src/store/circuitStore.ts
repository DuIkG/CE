import { create } from 'zustand';
import {
  COMPONENTS,
  DEFAULT_CLOCK_HALF,
  DEFAULT_NOTE_FONT_SIZE,
  DEFAULT_NOTE_TEXT,
  clampBusWidth,
  clampDecoderBits,
  clampGateInputs,
  clampMuxSelBits,
  clampNoteFontSize,
  clampSplitterWidth,
  isMultiInputGate,
  normalizeRamMem,
  resolveCompDef,
} from '../engine/components';
import {
  emptyCircuit,
  type Circuit,
  type CompInstance,
  type CompProps,
  type CompType,
  type PinRef,
  type Rotation,
  type SubcircuitDef,
  type SubcircuitPin,
  type WireModel,
} from '../engine/types';
import type { WaveformChannel } from '../engine/waveform';

export type Selection = { kind: 'comp' | 'wire'; id: string } | null;

export interface ClipboardData {
  components: CompInstance[];
  wires: WireModel[];
  subcircuits?: Record<string, SubcircuitDef>;
}

export interface CreateSubcircuitInput {
  name: string;
  description?: string;
  inputs: SubcircuitPin[];
  outputs: SubcircuitPin[];
  /** Mạch nguồn để đóng gói; mặc định lấy `useCircuit.getState().circuit`. */
  sourceCircuit?: Circuit;
}

export interface CircuitState {
  circuit: Circuit;
  selected: Selection;
  selectedCompIds: string[];
  selectedWireIds: string[];
  clipboard: ClipboardData | null;
  wireStyle: 'orthogonal' | 'bezier';
  past: Circuit[];
  future: Circuit[];
  filePath: string | null;
  modified: boolean;
  icLibrary: Record<string, SubcircuitDef>;
  waveformChannels: WaveformChannel[];

  /** Thay mạch và ghi vào lịch sử undo. */
  commit: (next: Circuit) => void;
  /** Lưu ảnh chụp hiện tại vào lịch sử (gọi trước một chuỗi thay đổi trực tiếp, ví dụ kéo). */
  snapshot: () => void;
  /** Thay mạch mà không ghi lịch sử. */
  setLive: (next: Circuit) => void;

  addComponent: (type: CompType, x: number, y: number) => string;
  addSubcircuitInstance: (subcircuitId: string, x: number, y: number) => string;
  createSubcircuit: (input: CreateSubcircuitInput) => SubcircuitDef;
  deleteSubcircuit: (id: string) => void;

  moveComponent: (id: string, x: number, y: number) => void;
  moveComponents: (moves: Array<{ id: string; x: number; y: number }>) => void;
  updateProps: (id: string, props: Partial<CompProps>) => void;
  rotateSelected: () => void;
  deleteSelected: () => void;
  addWire: (a: PinRef, b: PinRef) => void;
  select: (s: Selection) => void;
  selectMany: (compIds: string[], wireIds?: string[]) => void;
  toggleSelectComp: (id: string) => void;
  toggleSelectWire: (id: string) => void;
  copySelected: () => void;
  pasteClipboard: () => string[];
  setWireStyle: (style: 'orthogonal' | 'bezier') => void;
  undo: () => void;
  redo: () => void;
  loadCircuit: (c: Circuit, path?: string | null) => void;
  markSaved: (path: string) => void;

  addWaveformChannel: (ch: WaveformChannel) => void;
  removeWaveformChannel: (id: string) => void;
  clearWaveformChannels: () => void;
  syncWaveformChannels: () => void;
}

const MAX_HISTORY = 100;
const GRID_STEP = 10;
const IC_LIBRARY_STORAGE_KEY = 'logiclab.icLibrary';

const snapCoord = (v: number) => Math.round(v / GRID_STEP) * GRID_STEP;

function computeSelected(compIds: string[], wireIds: string[]): Selection {
  if (compIds.length === 1 && wireIds.length === 0) return { kind: 'comp', id: compIds[0] };
  if (wireIds.length === 1 && compIds.length === 0) return { kind: 'wire', id: wireIds[0] };
  return null;
}

let idCounter = 0;
const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(idCounter++).toString(36)}`;

function cloneValue<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function isValidSubcircuitDef(v: unknown): v is SubcircuitDef {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const s = v as Record<string, unknown>;
  if (typeof s.id !== 'string' || typeof s.name !== 'string') return false;
  if (!s.circuit || typeof s.circuit !== 'object' || Array.isArray(s.circuit)) return false;
  const c = s.circuit as Record<string, unknown>;
  if (!Array.isArray(c.components) || !Array.isArray(c.wires)) return false;
  if (!Array.isArray(s.inputs) || !Array.isArray(s.outputs)) return false;
  return true;
}

function loadStoredIcLibrary(): Record<string, SubcircuitDef> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(IC_LIBRARY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, SubcircuitDef> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (isValidSubcircuitDef(val)) {
        out[key] = val;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function persistIcLibrary(lib: Record<string, SubcircuitDef>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(IC_LIBRARY_STORAGE_KEY, JSON.stringify(lib));
  } catch {
    // Bỏ qua lỗi lưu trữ trong Node/Vitest hoặc khi vượt hạn mức
  }
}

/** Thu thập đệ quy một IC và mọi IC lồng nhau mà nó tham chiếu (có chống vòng lặp). */
function collectSubcircuitTree(
  rootIds: string[],
  ...sources: Array<Record<string, SubcircuitDef> | undefined>
): Record<string, SubcircuitDef> {
  const result: Record<string, SubcircuitDef> = {};
  const queue: Array<{ id: string; localSubs?: Record<string, SubcircuitDef> }> = rootIds.map((id) => ({ id }));

  while (queue.length > 0) {
    const { id, localSubs } = queue.shift()!;
    if (result[id]) continue;

    let found: SubcircuitDef | undefined = localSubs?.[id];
    if (!found) {
      for (const src of sources) {
        if (src?.[id]) {
          found = src[id];
          break;
        }
      }
    }
    if (!found) continue;

    const cloned = cloneValue(found);
    result[id] = cloned;

    for (const child of cloned.circuit.components) {
      if (child.type === 'SUBCIRCUIT' && child.props?.subcircuitId && !result[child.props.subcircuitId]) {
        queue.push({ id: child.props.subcircuitId, localSubs: cloned.circuit.subcircuits });
      }
    }
  }

  return result;
}

export const useCircuit = create<CircuitState>((set, get) => ({
  circuit: emptyCircuit(),
  selected: null,
  selectedCompIds: [],
  selectedWireIds: [],
  clipboard: null,
  wireStyle: 'orthogonal',
  past: [],
  future: [],
  filePath: null,
  modified: false,
  icLibrary: loadStoredIcLibrary(),
  waveformChannels: [],

  commit: (next) =>
    set((s) => ({
      circuit: next,
      past: [...s.past, s.circuit].slice(-MAX_HISTORY),
      future: [],
      modified: true,
    })),
  snapshot: () =>
    set((s) => ({ past: [...s.past, s.circuit].slice(-MAX_HISTORY), future: [], modified: true })),
  setLive: (next) => set({ circuit: next }),

  addComponent: (type, x, y) => {
    const id = newId(type.toLowerCase());
    const props: CompProps =
      type === 'CLOCK'
        ? { half: DEFAULT_CLOCK_HALF }
        : type === 'NOTE'
          ? { text: DEFAULT_NOTE_TEXT, fontSize: DEFAULT_NOTE_FONT_SIZE }
          : type === 'CONST'
            ? { value: 0 }
            : type === 'SPLITTER'
              ? { mode: 'split', width: 4 }
              : type === 'MUX'
                ? { width: 1, selBits: 1 }
                : type === 'DECODER'
                  ? { bits: 2, useEnable: false }
                  : type === 'RAM'
                    ? { mem: Array(16).fill(0) }
                    : {};
    const c = get().circuit;
    get().commit({ ...c, components: [...c.components, { id, type, x, y, rot: 0, props }] });
    set({ selected: { kind: 'comp', id }, selectedCompIds: [id], selectedWireIds: [] });
    return id;
  },

  addSubcircuitInstance: (subcircuitId, x, y) => {
    const { circuit, icLibrary } = get();
    const def = icLibrary[subcircuitId] ?? circuit.subcircuits?.[subcircuitId];
    if (!def) return '';

    const collected = collectSubcircuitTree([subcircuitId], icLibrary, circuit.subcircuits);
    const nextSubcircuits: Record<string, SubcircuitDef> = {
      ...(circuit.subcircuits ?? {}),
      ...collected,
    };

    const id = newId('ic');
    get().commit({
      ...circuit,
      components: [
        ...circuit.components,
        { id, type: 'SUBCIRCUIT', x, y, rot: 0, props: { subcircuitId } },
      ],
      subcircuits: nextSubcircuits,
    });
    set({ selected: { kind: 'comp', id }, selectedCompIds: [id], selectedWireIds: [] });
    return id;
  },

  createSubcircuit: (input) => {
    const { circuit, icLibrary } = get();
    const src = input.sourceCircuit ?? circuit;
    const clonedCircuit = cloneValue(src);

    const directIds = clonedCircuit.components
      .filter((c) => c.type === 'SUBCIRCUIT' && typeof c.props?.subcircuitId === 'string')
      .map((c) => c.props!.subcircuitId!);

    const transitive = collectSubcircuitTree(directIds, clonedCircuit.subcircuits, icLibrary);
    if (Object.keys(transitive).length > 0) {
      clonedCircuit.subcircuits = transitive;
    } else {
      delete clonedCircuit.subcircuits;
    }

    const id = newId('icdef');
    const subDef: SubcircuitDef = {
      id,
      name: input.name.trim(),
      ...(input.description !== undefined ? { description: input.description } : {}),
      circuit: clonedCircuit,
      inputs: cloneValue(input.inputs),
      outputs: cloneValue(input.outputs),
      createdAt: Date.now(),
    };

    const nextLibrary = { ...get().icLibrary, [id]: subDef };
    persistIcLibrary(nextLibrary);
    set({ icLibrary: nextLibrary });
    return subDef;
  },

  deleteSubcircuit: (id) => {
    const nextLibrary = { ...get().icLibrary };
    if (!(id in nextLibrary)) return;
    delete nextLibrary[id];
    persistIcLibrary(nextLibrary);
    set({ icLibrary: nextLibrary });
  },

  moveComponent: (id, x, y) => {
    const c = get().circuit;
    get().setLive({
      ...c,
      components: c.components.map((k) => (k.id === id ? { ...k, x, y } : k)),
    });
  },

  moveComponents: (moves) => {
    if (moves.length === 0) return;
    const byId = new Map(moves.map((m) => [m.id, m]));
    const c = get().circuit;
    get().setLive({
      ...c,
      components: c.components.map((k) => {
        const m = byId.get(k.id);
        return m ? { ...k, x: m.x, y: m.y } : k;
      }),
    });
  },

  updateProps: (id, props) => {
    const c = get().circuit;
    let updatedComp: typeof c.components[number] | undefined;
    const components = c.components.map((k) => {
      if (k.id !== id) return k;
      const nextProps: CompProps = { ...k.props, ...props };
      if (isMultiInputGate(k.type) && nextProps.inputs !== undefined) {
        nextProps.inputs = clampGateInputs(nextProps.inputs);
      }
      if (k.type === 'NOTE' && nextProps.fontSize !== undefined) {
        nextProps.fontSize = clampNoteFontSize(nextProps.fontSize);
      }
      if (k.type === 'CONST' && nextProps.value !== undefined) {
        nextProps.value = nextProps.value === 1 ? 1 : 0;
      }
      if (k.type === 'SPLITTER') {
        if (nextProps.mode !== undefined) {
          nextProps.mode = nextProps.mode === 'merge' ? 'merge' : 'split';
        }
        if (nextProps.width !== undefined) {
          nextProps.width = clampSplitterWidth(nextProps.width);
        }
      }
      if (k.type === 'MUX') {
        if (nextProps.width !== undefined) {
          nextProps.width = clampBusWidth(nextProps.width);
        }
        if (nextProps.selBits !== undefined) {
          nextProps.selBits = clampMuxSelBits(nextProps.selBits);
        }
      }
      if (k.type === 'DECODER') {
        if (nextProps.bits !== undefined) {
          nextProps.bits = clampDecoderBits(nextProps.bits);
        }
        if (nextProps.useEnable !== undefined) {
          nextProps.useEnable = !!nextProps.useEnable;
        }
      }
      if (k.type === 'RAM' && nextProps.mem !== undefined) {
        nextProps.mem = normalizeRamMem(nextProps.mem);
      }
      updatedComp = { ...k, props: nextProps };
      return updatedComp;
    });
    const pinShapeChanged =
      props.inputs !== undefined ||
      props.mode !== undefined ||
      props.width !== undefined ||
      props.selBits !== undefined ||
      props.bits !== undefined ||
      props.useEnable !== undefined;
    let wires = c.wires;
    if (updatedComp && pinShapeChanged) {
      const def = resolveCompDef(updatedComp, c.subcircuits);
      const validPins = new Set([...def.inputs, ...def.outputs].map((p) => p.name));
      wires = c.wires.filter(
        (w) =>
          (w.a.comp !== id || validPins.has(w.a.pin)) &&
          (w.b.comp !== id || validPins.has(w.b.pin)),
      );
    }
    get().commit({ ...c, components, wires });
    if (updatedComp && pinShapeChanged) {
      get().syncWaveformChannels();
    }
  },

  rotateSelected: () => {
    const { selectedCompIds, circuit } = get();
    if (selectedCompIds.length === 0) return;
    const compSet = new Set(selectedCompIds);
    get().commit({
      ...circuit,
      components: circuit.components.map((k) =>
        compSet.has(k.id) ? { ...k, rot: (((k.rot + 90) % 360) as Rotation) } : k,
      ),
    });
  },

  deleteSelected: () => {
    const { selectedCompIds, selectedWireIds, circuit } = get();
    if (selectedCompIds.length === 0 && selectedWireIds.length === 0) return;
    const compSet = new Set(selectedCompIds);
    const wireSet = new Set(selectedWireIds);
    get().commit({
      ...circuit,
      components: circuit.components.filter((k) => !compSet.has(k.id)),
      wires: circuit.wires.filter(
        (w) => !wireSet.has(w.id) && !compSet.has(w.a.comp) && !compSet.has(w.b.comp),
      ),
    });
    if (compSet.size > 0) {
      get().syncWaveformChannels();
    }
    set({ selected: null, selectedCompIds: [], selectedWireIds: [] });
  },

  addWire: (a, b) => {
    const c = get().circuit;
    if (a.comp === b.comp && a.pin === b.pin) return;
    const same = (p: PinRef, q: PinRef) => p.comp === q.comp && p.pin === q.pin;
    if (c.wires.some((w) => (same(w.a, a) && same(w.b, b)) || (same(w.a, b) && same(w.b, a)))) return;
    // Đặt chân ra (output) ở đầu a cho dễ đọc.
    const isOut = (p: PinRef) => {
      const comp = c.components.find((k) => k.id === p.comp);
      if (!comp) return p.pin.startsWith('out');
      return resolveCompDef(comp, c.subcircuits).outputs.some((pin) => pin.name === p.pin);
    };
    const [from, to] = !isOut(a) && isOut(b) ? [b, a] : [a, b];
    get().commit({ ...c, wires: [...c.wires, { id: newId('w'), a: from, b: to }] });
  },

  select: (s) =>
    set({
      selected: s,
      selectedCompIds: s?.kind === 'comp' ? [s.id] : [],
      selectedWireIds: s?.kind === 'wire' ? [s.id] : [],
    }),

  selectMany: (compIds, wireIds = []) => {
    const nextComps = Array.from(new Set(compIds));
    const nextWires = Array.from(new Set(wireIds));
    set({
      selectedCompIds: nextComps,
      selectedWireIds: nextWires,
      selected: computeSelected(nextComps, nextWires),
    });
  },

  toggleSelectComp: (id) =>
    set((s) => {
      const nextComps = s.selectedCompIds.includes(id)
        ? s.selectedCompIds.filter((x) => x !== id)
        : [...s.selectedCompIds, id];
      return {
        selectedCompIds: nextComps,
        selected: computeSelected(nextComps, s.selectedWireIds),
      };
    }),

  toggleSelectWire: (id) =>
    set((s) => {
      const nextWires = s.selectedWireIds.includes(id)
        ? s.selectedWireIds.filter((x) => x !== id)
        : [...s.selectedWireIds, id];
      return {
        selectedWireIds: nextWires,
        selected: computeSelected(s.selectedCompIds, nextWires),
      };
    }),

  copySelected: () => {
    const { selectedCompIds, circuit, icLibrary } = get();
    if (selectedCompIds.length === 0) return;
    const compSet = new Set(selectedCompIds);
    const components = cloneValue(circuit.components.filter((c) => compSet.has(c.id)));
    if (components.length === 0) return;
    const wires = cloneValue(
      circuit.wires.filter((w) => compSet.has(w.a.comp) && compSet.has(w.b.comp)),
    );
    const subIds = components
      .filter((c) => c.type === 'SUBCIRCUIT' && typeof c.props?.subcircuitId === 'string')
      .map((c) => c.props!.subcircuitId!);
    const subcircuits =
      subIds.length > 0 ? collectSubcircuitTree(subIds, circuit.subcircuits, icLibrary) : undefined;
    set({
      clipboard: {
        components,
        wires,
        ...(subcircuits && Object.keys(subcircuits).length > 0 ? { subcircuits } : {}),
      },
    });
  },

  pasteClipboard: () => {
    const { clipboard, circuit, icLibrary } = get();
    if (!clipboard || clipboard.components.length === 0) return [];
    const idMap = new Map<string, string>();
    const newComps: CompInstance[] = [];
    const newCompIds: string[] = [];
    for (const orig of clipboard.components) {
      const prefix = orig.type === 'SUBCIRCUIT' ? 'ic' : orig.type.toLowerCase();
      const id = newId(prefix);
      idMap.set(orig.id, id);
      newCompIds.push(id);
      newComps.push({
        ...orig,
        id,
        x: snapCoord(orig.x + 20),
        y: snapCoord(orig.y + 20),
        props: orig.props ? cloneValue(orig.props) : undefined,
      });
    }
    const newWires: WireModel[] = [];
    const newWireIds: string[] = [];
    for (const w of clipboard.wires) {
      const aComp = idMap.get(w.a.comp);
      const bComp = idMap.get(w.b.comp);
      if (!aComp || !bComp) continue;
      const wid = newId('w');
      newWireIds.push(wid);
      newWires.push({
        id: wid,
        a: { comp: aComp, pin: w.a.pin },
        b: { comp: bComp, pin: w.b.pin },
      });
    }
    const subIds = newComps
      .filter((c) => c.type === 'SUBCIRCUIT' && typeof c.props?.subcircuitId === 'string')
      .map((c) => c.props!.subcircuitId!);
    let nextSubcircuits = circuit.subcircuits;
    if (subIds.length > 0) {
      const restored = collectSubcircuitTree(
        subIds,
        clipboard.subcircuits,
        icLibrary,
        circuit.subcircuits,
      );
      if (Object.keys(restored).length > 0) {
        nextSubcircuits = { ...(circuit.subcircuits ?? {}), ...restored };
      }
    }
    const nextCircuit: Circuit = {
      ...circuit,
      components: [...circuit.components, ...newComps],
      wires: [...circuit.wires, ...newWires],
      ...(nextSubcircuits ? { subcircuits: nextSubcircuits } : {}),
    };
    get().commit(nextCircuit);
    get().selectMany(newCompIds, newWireIds);
    set({
      clipboard: {
        ...clipboard,
        components: clipboard.components.map((c) => ({
          ...c,
          x: snapCoord(c.x + 20),
          y: snapCoord(c.y + 20),
        })),
      },
    });
    return newCompIds;
  },

  setWireStyle: (style) => set({ wireStyle: style }),

  undo: () => {
    const { past, circuit, future } = get();
    if (!past.length) return;
    set({
      circuit: past[past.length - 1],
      past: past.slice(0, -1),
      future: [circuit, ...future],
      selected: null,
      selectedCompIds: [],
      selectedWireIds: [],
      modified: true,
    });
    get().syncWaveformChannels();
  },
  redo: () => {
    const { past, circuit, future } = get();
    if (!future.length) return;
    set({
      circuit: future[0],
      past: [...past, circuit],
      future: future.slice(1),
      selected: null,
      selectedCompIds: [],
      selectedWireIds: [],
      modified: true,
    });
    get().syncWaveformChannels();
  },

  loadCircuit: (c, path = null) =>
    set((s) => {
      const nextLibrary =
        c.subcircuits && Object.keys(c.subcircuits).length > 0
          ? { ...s.icLibrary, ...cloneValue(c.subcircuits) }
          : s.icLibrary;
      if (nextLibrary !== s.icLibrary) {
        persistIcLibrary(nextLibrary);
      }
      return {
        circuit: c,
        past: [],
        future: [],
        selected: null,
        selectedCompIds: [],
        selectedWireIds: [],
        filePath: path,
        modified: false,
        icLibrary: nextLibrary,
        waveformChannels: [],
      };
    }),
  markSaved: (path) => set({ filePath: path, modified: false }),

  addWaveformChannel: (ch) =>
    set((s) => {
      if (s.waveformChannels.some((existing) => existing.id === ch.id)) return s;
      return { waveformChannels: [...s.waveformChannels, { ...ch }] };
    }),
  removeWaveformChannel: (id) =>
    set((s) => ({
      waveformChannels: s.waveformChannels.filter((ch) => ch.id !== id),
    })),
  clearWaveformChannels: () => set({ waveformChannels: [] }),
  syncWaveformChannels: () =>
    set((s) => {
      const compMap = new Map(s.circuit.components.map((c) => [c.id, c]));
      const next = s.waveformChannels.filter((ch) => {
        const comp = compMap.get(ch.compId);
        if (!comp) return false;
        const def = resolveCompDef(comp, s.circuit.subcircuits);
        return [...def.inputs, ...def.outputs].some((p) => p.name === ch.pin);
      });
      return next.length === s.waveformChannels.length ? s : { waveformChannels: next };
    }),
}));

function sanitizeCircuitObject(data: any): Circuit {
  if (!data || typeof data !== 'object' || !Array.isArray(data.components) || !Array.isArray(data.wires)) {
    throw new Error('File không đúng định dạng mạch LogicLab');
  }
  const components = data.components
    .filter((c: any) => c && typeof c === 'object' && COMPONENTS[c.type as CompType])
    .map((c: any) => {
      if (isMultiInputGate(c.type as CompType) && c.props?.inputs !== undefined) {
        return { ...c, props: { ...c.props, inputs: clampGateInputs(c.props.inputs) } };
      }
      if (c.type === 'NOTE') {
        const nextProps: CompProps = {
          ...(c.props ?? {}),
          text: typeof c.props?.text === 'string' ? c.props.text : DEFAULT_NOTE_TEXT,
          fontSize: clampNoteFontSize(c.props?.fontSize),
        };
        return { ...c, props: nextProps };
      }
      if (c.type === 'CONST') {
        return {
          ...c,
          props: { ...(c.props ?? {}), value: c.props?.value === 1 ? 1 : 0 },
        };
      }
      if (c.type === 'SPLITTER') {
        return {
          ...c,
          props: {
            ...(c.props ?? {}),
            mode: c.props?.mode === 'merge' ? 'merge' : 'split',
            width: clampSplitterWidth(c.props?.width),
          },
        };
      }
      if (c.type === 'MUX') {
        return {
          ...c,
          props: {
            ...(c.props ?? {}),
            width: clampBusWidth(c.props?.width),
            selBits: clampMuxSelBits(c.props?.selBits),
          },
        };
      }
      if (c.type === 'DECODER') {
        return {
          ...c,
          props: {
            ...(c.props ?? {}),
            bits: clampDecoderBits(c.props?.bits),
            useEnable: !!c.props?.useEnable,
          },
        };
      }
      if (c.type === 'RAM' && c.props?.mem !== undefined) {
        return {
          ...c,
          props: { ...(c.props ?? {}), mem: normalizeRamMem(c.props.mem) },
        };
      }
      return c;
    });
  const result: Circuit = { version: 1, components, wires: data.wires };

  if (data.subcircuits && typeof data.subcircuits === 'object' && !Array.isArray(data.subcircuits)) {
    const validSubs: Record<string, SubcircuitDef> = {};
    for (const [key, val] of Object.entries(data.subcircuits)) {
      if (isValidSubcircuitDef(val)) {
        validSubs[key] = {
          ...val,
          circuit: sanitizeCircuitObject(val.circuit),
        };
      }
    }
    if (Object.keys(validSubs).length > 0) {
      result.subcircuits = validSubs;
    }
  }

  return result;
}

/** Kiểm tra sơ bộ một mạch đọc từ file. */
export function parseCircuit(text: string): Circuit {
  const data = JSON.parse(text);
  return sanitizeCircuitObject(data);
}
