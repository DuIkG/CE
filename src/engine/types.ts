/** Một tín hiệu logic: 0, 1 hoặc X (không xác định / thả nổi / xung đột). */
export type Signal = 0 | 1 | 'X';

export type CompType =
  | 'SWITCH'
  | 'BUTTON'
  | 'CLOCK'
  | 'AND'
  | 'OR'
  | 'NOT'
  | 'NAND'
  | 'NOR'
  | 'XOR'
  | 'XNOR'
  | 'DFF'
  | 'LED'
  | 'HEX'
  | 'NOTE'
  | 'SUBCIRCUIT';

export type Rotation = 0 | 90 | 180 | 270;

export interface CompProps {
  /** Nhãn hiển thị phía trên linh kiện. */
  label?: string;
  /** Clock: số tick cho mỗi nửa chu kỳ. */
  half?: number;
  /** Công tắc: trạng thái ban đầu. */
  on?: boolean;
  /** ID định nghĩa IC trong `circuit.subcircuits` khi `type === 'SUBCIRCUIT'`. */
  subcircuitId?: string;
  /** Số chân đầu vào cho cổng logic nhiều đầu vào (AND/OR/NAND/NOR/XOR/XNOR): 2..8, mặc định 2. */
  inputs?: number;
  /** Nội dung văn bản cho ghi chú (`NOTE`). */
  text?: string;
  /** Cỡ chữ cho ghi chú (`NOTE`): 10..28, mặc định 13. */
  fontSize?: number;
}

export interface CompInstance {
  id: string;
  type: CompType;
  x: number;
  y: number;
  rot: Rotation;
  props?: CompProps;
}

export interface PinRef {
  comp: string;
  pin: string;
}

export interface WireModel {
  id: string;
  a: PinRef;
  b: PinRef;
}

export interface SubcircuitPin {
  /** Tên chân trên vỏ IC (ví dụ 'in0', 'in1', 'out0', 'out1'). */
  name: string;
  /** Nhãn hiển thị trên thân IC (ví dụ 'A', 'B', 'S', 'C'). */
  label: string;
  /** ID linh kiện nguồn/đích bên trong sub-circuit (SWITCH/BUTTON hoặc LED). */
  targetCompId: string;
  /** Tên chân trên linh kiện bên trong ('out0' cho đầu vào, 'in0' cho đầu ra). */
  targetPin: string;
}

export interface SubcircuitDef {
  id: string;
  name: string;
  description?: string;
  /** Bản sao hoàn chỉnh của mạch bên trong IC. */
  circuit: Circuit;
  /** Chân đầu vào của IC (ánh xạ tới SWITCH/BUTTON bên trong). */
  inputs: SubcircuitPin[];
  /** Chân đầu ra của IC (ánh xạ tới LED bên trong). */
  outputs: SubcircuitPin[];
  createdAt?: number;
}

export interface Circuit {
  version: 1;
  components: CompInstance[];
  wires: WireModel[];
  /** Định nghĩa các IC tuỳ chỉnh được lưu kèm mạch (tương thích ngược: có thể vắng mặt). */
  subcircuits?: Record<string, SubcircuitDef>;
}

export const emptyCircuit = (): Circuit => ({ version: 1, components: [], wires: [] });
