import { memo } from 'react';
import {
  DEFAULT_NOTE_TEXT,
  clampBusWidth,
  clampDecoderBits,
  clampMuxSelBits,
  clampNoteFontSize,
  clampSplitterWidth,
  formatBusHex,
  resolveCompDef,
} from '../engine/components';
import type { Simulator } from '../engine/simulator';
import type { CompInstance, CompType, SubcircuitDef } from '../engine/types';
import { signalColor } from './geometry';

// Hình dạng thân cổng logic (toạ độ cục bộ, tâm ở 0,0).
const AND_BODY = 'M -20 -20 H 0 A 20 20 0 0 1 0 20 H -20 Z';
const OR_BODY = 'M -24 -20 Q -12 0 -24 20 Q 8 20 22 0 Q 8 -20 -24 -20 Z';
const XOR_EXTRA = 'M -30 -20 Q -18 0 -30 20';
const NOT_BODY = 'M -18 -16 L 14 0 L -18 16 Z';

/** Đoạn segment a..g của LED 7 đoạn. */
const SEGMENTS: Record<string, [number, number, number, number]> = {
  a: [-11, -32, 11, -32],
  b: [14, -28, 14, -4],
  c: [14, 4, 14, 28],
  d: [-11, 32, 11, 32],
  e: [-14, 4, -14, 28],
  f: [-14, -28, -14, -4],
  g: [-11, 0, 11, 0],
};
const HEX_SEGS = [
  'abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc',
  'abcdefg', 'abcdfg', 'abcefg', 'cdefg', 'adef', 'bcdeg', 'adefg', 'aefg',
];

/** Toạ độ x nơi đoạn dây chân chạm vào thân linh kiện. */
export function stubEnd(type: CompType, input: boolean, pinY = 0): number {
  if (type === 'SUBCIRCUIT') {
    return input ? -50 : 50;
  }
  if (type === 'SPLITTER' || type === 'MUX' || type === 'DECODER') {
    return input ? -30 : 30;
  }
  if (type === 'REG4') {
    return input ? -35 : 35;
  }
  if (type === 'RAM') {
    return input ? -45 : 45;
  }
  if (input) {
    if (type === 'LED') return -14;
    if (type === 'OR' || type === 'NOR') return Math.abs(pinY) >= 20 ? -24 : -18;
    if (type === 'XOR' || type === 'XNOR') return Math.abs(pinY) >= 20 ? -24 : -26;
    return type === 'DFF' || type === 'HEX' ? -30 : -20;
  }
  const ends: Partial<Record<CompType, number>> = {
    AND: 20, NAND: 28, OR: 22, NOR: 30, XOR: 22, XNOR: 30, NOT: 22, DFF: 30, CONST: 20,
  };
  return ends[type] ?? 20;
}

function truncateText(text: string, maxLen: number): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

interface Props {
  inst: CompInstance;
  sim: Simulator;
  selected: boolean;
  onBodyDown: (e: React.PointerEvent, inst: CompInstance) => void;
  onPinDown: (e: React.PointerEvent, inst: CompInstance, pin: string) => void;
  onNoteDoubleClick?: (inst: CompInstance) => void;
  /** Tăng mỗi frame để buộc vẽ lại. */
  frame: number;
  subcircuits?: Record<string, SubcircuitDef>;
}

function GateShape({ type, stroke, inputCount }: { type: CompType; stroke: string; inputCount: number }) {
  const common = { fill: 'var(--body)', stroke, strokeWidth: 2 };
  const bubble = (cx: number) => <circle cx={cx} cy={0} r={4} {...common} />;
  const maxY = ((inputCount - 1) / 2) * 20;
  const railX = type === 'AND' || type === 'NAND' ? -20 : -24;
  const rail =
    maxY > 20 ? (
      <>
        <line x1={railX} y1={-maxY} x2={railX} y2={-20} stroke={stroke} strokeWidth={2} strokeLinecap="round" />
        <line x1={railX} y1={20} x2={railX} y2={maxY} stroke={stroke} strokeWidth={2} strokeLinecap="round" />
      </>
    ) : null;

  switch (type) {
    case 'AND':
      return (<>{rail}<path d={AND_BODY} {...common} /></>);
    case 'NAND':
      return (<>{rail}<path d={AND_BODY} {...common} />{bubble(24)}</>);
    case 'OR':
      return (<>{rail}<path d={OR_BODY} {...common} /></>);
    case 'NOR':
      return (<>{rail}<path d={OR_BODY} {...common} />{bubble(26)}</>);
    case 'XOR':
      return (<>{rail}<path d={XOR_EXTRA} fill="none" stroke={stroke} strokeWidth={2} /><path d={OR_BODY} {...common} /></>);
    case 'XNOR':
      return (<>{rail}<path d={XOR_EXTRA} fill="none" stroke={stroke} strokeWidth={2} /><path d={OR_BODY} {...common} />{bubble(26)}</>);
    case 'NOT':
      return (<><path d={NOT_BODY} {...common} />{bubble(18)}</>);
    default:
      return null;
  }
}

function ComponentViewInner({ inst, sim, selected, onBodyDown, onPinDown, onNoteDoubleClick, subcircuits }: Props) {
  const def = resolveCompDef(inst, subcircuits);
  const stroke = selected ? 'var(--accent)' : 'var(--stroke)';
  const state = sim.getState(inst.id);
  const outVal = def.outputs.length ? sim.getPin(inst.id, def.outputs[0].name) : 'X';

  let body: React.ReactNode;
  switch (inst.type) {
    case 'SWITCH': {
      const on = !!state?.on;
      body = (
        <g className="clickable">
          <rect x={-20} y={-20} width={40} height={40} rx={8} fill="var(--body)" stroke={stroke} strokeWidth={2} />
          <rect x={-12} y={-7} width={24} height={14} rx={7} fill={on ? 'var(--sig-1)' : 'var(--sig-0)'} />
          <circle cx={on ? 5 : -5} cy={0} r={5.5} fill="#fff" className="knob" />
          <text y={16} className="pin-text" textAnchor="middle">{on ? '1' : '0'}</text>
        </g>
      );
      break;
    }
    case 'BUTTON': {
      const p = !!state?.pressed;
      body = (
        <g className="clickable">
          <rect x={-20} y={-20} width={40} height={40} rx={8} fill="var(--body)" stroke={stroke} strokeWidth={2} />
          <circle r={11} fill={p ? 'var(--sig-1)' : '#3b4252'} stroke="#000" strokeOpacity={0.4} strokeWidth={p ? 1 : 3} />
        </g>
      );
      break;
    }
    case 'CLOCK': {
      const c = signalColor(outVal);
      body = (
        <g>
          <rect x={-20} y={-20} width={40} height={40} rx={6} fill="var(--body)" stroke={stroke} strokeWidth={2} />
          <path d="M -13 6 H -6 V -6 H 2 V 6 H 9 V -6 H 13" fill="none" stroke={c} strokeWidth={2.5} />
        </g>
      );
      break;
    }
    case 'CONST': {
      const v: 0 | 1 = state?.value === 1 || (state?.value === undefined && inst.props?.value === 1) ? 1 : 0;
      body = (
        <g className="clickable">
          <rect x={-20} y={-20} width={40} height={40} rx={8} fill="var(--body)" stroke={stroke} strokeWidth={2} />
          <circle r={12} fill={v === 1 ? 'rgba(61, 220, 132, 0.2)' : 'rgba(75, 84, 104, 0.25)'} stroke={v === 1 ? 'var(--sig-1)' : 'var(--sig-0)'} strokeWidth={1.5} />
          <text y={5} textAnchor="middle" fontSize={14} fontWeight={700} fill={v === 1 ? 'var(--sig-1)' : 'var(--stroke)'} className="mono">
            {v}
          </text>
        </g>
      );
      break;
    }
    case 'SPLITTER': {
      const mode = inst.props?.mode === 'merge' ? 'merge' : 'split';
      const width = clampSplitterWidth(inst.props?.width);
      const halfH = def.h / 2;
      body = (
        <g>
          <rect x={-30} y={-halfH} width={60} height={def.h} rx={5} fill="var(--body)" stroke={stroke} strokeWidth={2} />
          <text y={-4} className="comp-title" textAnchor="middle">{mode === 'split' ? 'CHIA' : 'GỘP'}</text>
          <text y={10} className="pin-text small" textAnchor="middle">{width}b</text>
          {def.inputs.map((p) => (
            <text key={p.name} x={-24} y={p.y + 3} className="pin-text small" textAnchor="start">
              {p.label ?? p.name}
            </text>
          ))}
          {def.outputs.map((p) => (
            <text key={p.name} x={24} y={p.y + 3} className="pin-text small" textAnchor="end">
              {p.label ?? p.name}
            </text>
          ))}
        </g>
      );
      break;
    }
    case 'MUX': {
      const width = clampBusWidth(inst.props?.width);
      const selBits = clampMuxSelBits(inst.props?.selBits);
      const halfH = def.h / 2;
      const trapPath = `M -30 ${-halfH} L 30 ${-halfH + 10} L 30 ${halfH - 10} L -30 ${halfH} Z`;
      body = (
        <g>
          <path d={trapPath} fill="var(--body)" stroke={stroke} strokeWidth={2} />
          <text y={-2} className="comp-title" textAnchor="middle">MUX</text>
          <text y={11} className="pin-text small" textAnchor="middle">
            {selBits === 2 ? '4→1' : '2→1'}{width > 1 ? ` ${width}b` : ''}
          </text>
          {def.inputs.map((p) => (
            <text key={p.name} x={-24} y={p.y + 3} className="pin-text small" textAnchor="start">
              {p.label ?? p.name}
            </text>
          ))}
          {def.outputs.map((p) => (
            <text key={p.name} x={24} y={p.y + 3} className="pin-text small" textAnchor="end">
              {p.label ?? p.name}
            </text>
          ))}
        </g>
      );
      break;
    }
    case 'DECODER': {
      const bits = clampDecoderBits(inst.props?.bits);
      const halfH = def.h / 2;
      body = (
        <g>
          <rect x={-30} y={-halfH} width={60} height={def.h} rx={5} fill="var(--body)" stroke={stroke} strokeWidth={2} />
          <text y={-3} className="comp-title" textAnchor="middle">DEC</text>
          <text y={10} className="pin-text small" textAnchor="middle">{bits}→{1 << bits}</text>
          {def.inputs.map((p) => (
            <text key={p.name} x={-24} y={p.y + 3} className="pin-text small" textAnchor="start">
              {p.label ?? p.name}
            </text>
          ))}
          {def.outputs.map((p) => (
            <text key={p.name} x={24} y={p.y + 3} className="pin-text small" textAnchor="end">
              {p.label ?? p.name}
            </text>
          ))}
        </g>
      );
      break;
    }
    case 'REG4': {
      const qBus = sim.getPinBus(inst.id, 'Q');
      const qHex = formatBusHex(qBus, sim.isPinConflict(inst.id, 'Q'));
      body = (
        <g>
          <rect x={-35} y={-45} width={70} height={90} rx={5} fill="var(--body)" stroke={stroke} strokeWidth={2} />
          <path d="M -35 -16 L -28 -10 L -35 -4" fill="none" stroke={stroke} strokeWidth={1.5} />
          <text x={-28} y={-27} className="pin-text small">D</text>
          <text x={-25} y={-7} className="pin-text small">CLK</text>
          <text x={-28} y={13} className="pin-text small">EN</text>
          <text x={-28} y={33} className="pin-text small">RST</text>
          <text x={28} y={3} className="pin-text small" textAnchor="end">Q</text>
          <text x={4} y={-10} className="comp-title" textAnchor="middle">REG4</text>
          <text x={4} y={14} className="mono" fontSize={10} fill="#38bdf8" textAnchor="middle">{qHex}</text>
        </g>
      );
      break;
    }
    case 'RAM': {
      const dBus = sim.getPinBus(inst.id, 'DOUT');
      const dHex = formatBusHex(dBus, sim.isPinConflict(inst.id, 'DOUT'));
      body = (
        <g>
          <rect x={-45} y={-45} width={90} height={90} rx={5} fill="var(--body)" stroke={stroke} strokeWidth={2} />
          <path d="M -45 24 L -38 30 L -45 36" fill="none" stroke={stroke} strokeWidth={1.5} />
          <text x={-38} y={-27} className="pin-text small">ADDR</text>
          <text x={-38} y={-7} className="pin-text small">DIN</text>
          <text x={-38} y={13} className="pin-text small">WE</text>
          <text x={-35} y={33} className="pin-text small">CLK</text>
          <text x={38} y={3} className="pin-text small" textAnchor="end">DOUT</text>
          <text x={6} y={-10} className="comp-title" textAnchor="middle">RAM</text>
          <text x={6} y={4} className="pin-text small" textAnchor="middle">16×4</text>
          <text x={6} y={20} className="mono" fontSize={10} fill="#38bdf8" textAnchor="middle">{dHex}</text>
        </g>
      );
      break;
    }
    case 'DFF': {
      body = (
        <g>
          <rect x={-30} y={-40} width={60} height={80} rx={4} fill="var(--body)" stroke={stroke} strokeWidth={2} />
          <text x={-24} y={-16} className="pin-text">D</text>
          <path d="M -30 12 L -22 20 L -30 28" fill="none" stroke={stroke} strokeWidth={1.5} />
          <text x={-20} y={24} className="pin-text">CLK</text>
          <text x={24} y={-16} className="pin-text" textAnchor="end">Q</text>
          <text x={24} y={24} className="pin-text" textAnchor="end">Q̄</text>
          <text y={4} className="comp-title" textAnchor="middle">D-FF</text>
        </g>
      );
      break;
    }
    case 'LED': {
      const v = sim.getPin(inst.id, 'in0');
      body = (
        <g>
          {v === 1 && <circle r={20} fill="var(--led-on)" opacity={0.35} filter="url(#glow)" />}
          <circle r={14} fill={v === 1 ? 'var(--led-on)' : v === 0 ? 'var(--led-off)' : '#2a3550'} stroke={stroke} strokeWidth={2} />
          {v === 1 && <circle cx={-4} cy={-5} r={3.5} fill="#fff" opacity={0.7} />}
        </g>
      );
      break;
    }
    case 'HEX': {
      const val = sim.getHexValue(inst.id);
      const on = val === null ? 'g' : HEX_SEGS[val];
      body = (
        <g>
          <rect x={-30} y={-45} width={60} height={90} rx={6} fill="#0b0d12" stroke={stroke} strokeWidth={2} />
          {Object.entries(SEGMENTS).map(([k, [x1, y1, x2, y2]]) => {
            const lit = on.includes(k);
            return (
              <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={5} strokeLinecap="round"
                stroke={lit ? (val === null ? 'var(--sig-x)' : 'var(--led-on)') : '#2a1a1a'}
                filter={lit && val !== null ? 'url(#glow-soft)' : undefined} />
            );
          })}
        </g>
      );
      break;
    }
    case 'SUBCIRCUIT': {
      const subId = inst.props?.subcircuitId;
      const missing = !subId || !subcircuits?.[subId];
      const chipStroke = missing ? 'var(--sig-err)' : stroke;
      const halfW = def.w / 2;
      const halfH = def.h / 2;
      body = (
        <g>
          <title>{def.name}{def.description ? ` — ${def.description}` : ''}</title>
          <rect
            x={-halfW}
            y={-halfH}
            width={def.w}
            height={def.h}
            rx={5}
            fill="var(--body)"
            stroke={chipStroke}
            strokeWidth={2}
            strokeDasharray={missing ? '4 3' : undefined}
          />
          <path
            d={`M -7 ${-halfH} A 7 7 0 0 0 7 ${-halfH}`}
            fill="var(--bg)"
            stroke={chipStroke}
            strokeWidth={1.5}
          />
          <circle cx={-halfW + 8} cy={-halfH + 8} r={2} fill={chipStroke} opacity={0.75} />
          <text y={4} className="comp-title" textAnchor="middle">
            {truncateText(def.name, 10)}
          </text>
          {def.inputs.map((p) => (
            <text
              key={p.name}
              x={-halfW + 6}
              y={p.y + 3.5}
              className="pin-text small"
              textAnchor="start"
            >
              {truncateText(p.label ?? p.name, 5)}
            </text>
          ))}
          {def.outputs.map((p) => (
            <text
              key={p.name}
              x={halfW - 6}
              y={p.y + 3.5}
              className="pin-text small"
              textAnchor="end"
            >
              {truncateText(p.label ?? p.name, 5)}
            </text>
          ))}
        </g>
      );
      break;
    }
    case 'NOTE': {
      const rawText = inst.props?.text ?? DEFAULT_NOTE_TEXT;
      const lines = rawText === '' ? [''] : rawText.split('\n');
      const fontSize = clampNoteFontSize(inst.props?.fontSize);
      const lineHeight = fontSize * 1.25;
      const startY = -((lines.length - 1) * lineHeight) / 2 + fontSize * 0.35;
      const noteStroke = selected ? 'var(--accent)' : 'rgba(255, 214, 102, 0.55)';
      body = (
        <g
          className="note-card"
          onDoubleClick={(e) => {
            e.stopPropagation();
            onNoteDoubleClick?.(inst);
          }}
        >
          <rect
            x={-def.w / 2}
            y={-def.h / 2}
            width={def.w}
            height={def.h}
            rx={6}
            fill="rgba(255, 214, 102, 0.12)"
            stroke={noteStroke}
            strokeWidth={selected ? 2 : 1.5}
            strokeDasharray="5 3"
          />
          {lines.map((line, i) => (
            <text
              key={i}
              x={0}
              y={startY + i * lineHeight}
              textAnchor="middle"
              fontSize={fontSize}
              className="note-text"
            >
              {line}
            </text>
          ))}
        </g>
      );
      break;
    }
    default:
      body = <GateShape type={inst.type} stroke={stroke} inputCount={def.inputs.length} />;
  }

  // Nhãn chân của gate/hex.
  const pins = [...def.inputs, ...def.outputs];
  const visualRot = inst.type === 'NOTE' ? 0 : inst.rot;

  return (
    <g transform={`translate(${inst.x} ${inst.y})`}>
      <g transform={`rotate(${visualRot})`}>
        {pins.map((p) => {
          const pinWidth = p.width ?? 1;
          const v = sim.getPin(inst.id, p.name);
          const conflict = sim.isPinConflict(inst.id, p.name);
          const bus = pinWidth > 1 ? sim.getPinBus(inst.id, p.name) : [v];
          const col =
            pinWidth > 1
              ? conflict
                ? 'var(--sig-err)'
                : bus.some((b) => b === 'X')
                  ? 'var(--sig-x)'
                  : '#38bdf8'
              : signalColor(v, conflict);
          return (
            <g key={p.name}>
              <line
                x1={p.x}
                y1={p.y}
                x2={stubEnd(inst.type, p.x < 0, p.y)}
                y2={p.y}
                stroke={col}
                strokeWidth={pinWidth > 1 ? 4.5 : 2.5}
              />
              {inst.type === 'HEX' && p.label && (
                <text x={-34} y={p.y - 4} className="pin-text small" textAnchor="middle">{p.label}</text>
              )}
            </g>
          );
        })}
        <g onPointerDown={(e) => onBodyDown(e, inst)} className="comp-body">
          <rect x={-def.w / 2} y={-def.h / 2} width={def.w} height={def.h} fill="transparent" />
          {body}
        </g>
        {pins.map((p) => {
          const pinWidth = p.width ?? 1;
          const v = sim.getPin(inst.id, p.name);
          const conflict = sim.isPinConflict(inst.id, p.name);
          const bus = pinWidth > 1 ? sim.getPinBus(inst.id, p.name) : [v];
          const col =
            pinWidth > 1
              ? conflict
                ? 'var(--sig-err)'
                : bus.some((b) => b === 'X')
                  ? 'var(--sig-x)'
                  : '#38bdf8'
              : signalColor(v, conflict);
          const tipVal = pinWidth > 1 ? `${formatBusHex(bus, conflict)} (${pinWidth}-bit)` : String(v);
          return (
            <circle key={p.name} cx={p.x} cy={p.y} r={pinWidth > 1 ? 5 : 4.5} className="pin"
              fill={col}
              onPointerDown={(e) => onPinDown(e, inst, p.name)}>
              <title>{p.label ?? p.name}: {tipVal}</title>
            </circle>
          );
        })}
      </g>
      {inst.props?.label && (
        <text y={-Math.max(def.w, def.h) / 2 - 10} className="comp-label" textAnchor="middle">
          {inst.props.label}
        </text>
      )}
    </g>
  );
}

export const ComponentView = memo(ComponentViewInner);
