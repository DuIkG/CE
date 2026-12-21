import type { Circuit, CompInstance, CompProps, CompType, Rotation, SubcircuitDef, WireModel } from './types';

/** Tiện ích dựng mạch bằng code (dùng cho mạch mẫu và test). */
export function circuitBuilder() {
  const components: CompInstance[] = [];
  const wires: WireModel[] = [];
  const subcircuits: Record<string, SubcircuitDef> = {};
  let hasSubcircuits = false;
  let n = 0;
  return {
    add(type: CompType, x: number, y: number, props?: CompProps, id?: string, rot: Rotation = 0): string {
      const cid = id ?? `${type.toLowerCase()}${++n}`;
      components.push({ id: cid, type, x, y, rot, props });
      return cid;
    },
    addSubcircuitDef(def: SubcircuitDef): void {
      subcircuits[def.id] = def;
      hasSubcircuits = true;
    },
    addSubcircuit(subcircuitId: string, x: number, y: number, label?: string, id?: string, rot: Rotation = 0): string {
      const cid = id ?? `subcircuit${++n}`;
      components.push({
        id: cid,
        type: 'SUBCIRCUIT',
        x,
        y,
        rot,
        props: { subcircuitId, ...(label !== undefined ? { label } : {}) },
      });
      return cid;
    },
    wire(c1: string, p1: string, c2: string, p2: string): void {
      wires.push({ id: `w${wires.length + 1}`, a: { comp: c1, pin: p1 }, b: { comp: c2, pin: p2 } });
    },
    build(): Circuit {
      return hasSubcircuits
        ? { version: 1, components: [...components], wires: [...wires], subcircuits: { ...subcircuits } }
        : { version: 1, components: [...components], wires: [...wires] };
    },
  };
}
