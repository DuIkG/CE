import { create } from 'zustand';
import {
  COMPONENTS,
  DEFAULT_CLOCK_HALF,
  clampGateInputs,
  isMultiInputGate,
  resolveCompDef,
} from '../engine/components';
import {
  emptyCircuit,
  type Circuit,
  type CompProps,
  type CompType,
  type PinRef,
  type Rotation,
  type SubcircuitDef,
  type SubcircuitPin,
} from '../engine/types';
import type { WaveformChannel } from '../engine/waveform';

export type Selection = { kind: 'comp' | 'wire'; id: string } | null;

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
  updateProps: (id: string, props: Partial<CompProps>) => void;
  rotateSelected: () => void;
  deleteSelected: () => void;
  addWire: (a: PinRef, b: PinRef) => void;
  select: (s: Selection) => void;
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
const IC_LIBRARY_STORAGE_KEY = 'logiclab.icLibrary';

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
    const props: CompProps = type === 'CLOCK' ? { half: DEFAULT_CLOCK_HALF } : {};
    const c = get().circuit;
    get().commit({ ...c, components: [...c.components, { id, type, x, y, rot: 0, props }] });
    set({ selected: { kind: 'comp', id } });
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
    set({ selected: { kind: 'comp', id } });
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

  updateProps: (id, props) => {
    const c = get().circuit;
    let updatedComp: typeof c.components[number] | undefined;
    const components = c.components.map((k) => {
      if (k.id !== id) return k;
      const nextProps: CompProps = { ...k.props, ...props };
      if (isMultiInputGate(k.type) && nextProps.inputs !== undefined) {
        nextProps.inputs = clampGateInputs(nextProps.inputs);
      }
      updatedComp = { ...k, props: nextProps };
      return updatedComp;
    });
    let wires = c.wires;
    if (updatedComp && props.inputs !== undefined) {
      const def = resolveCompDef(updatedComp, c.subcircuits);
      const validPins = new Set([...def.inputs, ...def.outputs].map((p) => p.name));
      wires = c.wires.filter(
        (w) =>
          (w.a.comp !== id || validPins.has(w.a.pin)) &&
          (w.b.comp !== id || validPins.has(w.b.pin)),
      );
    }
    get().commit({ ...c, components, wires });
    if (updatedComp && props.inputs !== undefined) {
      get().syncWaveformChannels();
    }
  },

  rotateSelected: () => {
    const { selected, circuit } = get();
    if (selected?.kind !== 'comp') return;
    get().commit({
      ...circuit,
      components: circuit.components.map((k) =>
        k.id === selected.id ? { ...k, rot: (((k.rot + 90) % 360) as Rotation) } : k,
      ),
    });
  },

  deleteSelected: () => {
    const { selected, circuit } = get();
    if (!selected) return;
    if (selected.kind === 'comp') {
      get().commit({
        ...circuit,
        components: circuit.components.filter((k) => k.id !== selected.id),
        wires: circuit.wires.filter((w) => w.a.comp !== selected.id && w.b.comp !== selected.id),
      });
      get().syncWaveformChannels();
    } else {
      get().commit({ ...circuit, wires: circuit.wires.filter((w) => w.id !== selected.id) });
    }
    set({ selected: null });
  },

  addWire: (a, b) => {
    const c = get().circuit;
    if (a.comp === b.comp && a.pin === b.pin) return;
    const same = (p: PinRef, q: PinRef) => p.comp === q.comp && p.pin === q.pin;
    if (c.wires.some((w) => (same(w.a, a) && same(w.b, b)) || (same(w.a, b) && same(w.b, a)))) return;
    // Đặt chân ra (out) ở đầu a cho dễ đọc.
    const isOut = (p: PinRef) => p.pin.startsWith('out');
    const [from, to] = !isOut(a) && isOut(b) ? [b, a] : [a, b];
    get().commit({ ...c, wires: [...c.wires, { id: newId('w'), a: from, b: to }] });
  },

  select: (s) => set({ selected: s }),

  undo: () => {
    const { past, circuit, future } = get();
    if (!past.length) return;
    set({
      circuit: past[past.length - 1],
      past: past.slice(0, -1),
      future: [circuit, ...future],
      selected: null,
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
