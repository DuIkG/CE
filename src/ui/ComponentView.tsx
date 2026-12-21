import { memo } from 'react';
import {
  DEFAULT_NOTE_TEXT,
  clampNoteFontSize,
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
  if (input) {
    if (type === 'LED') return -14;
    if (type === 'OR' || type === 'NOR') return Math.abs(pinY) >= 20 ? -24 : -18;
    if (type === 'XOR' || type === 'XNOR') return Math.abs(pinY) >= 20 ? -24 : -26;
    return type === 'DFF' || type === 'HEX' ? -30 : -20;
  }
  const ends: Partial<Record<CompType, number>> = {
    AND: 20, NAND: 28, OR: 22, NOR: 30, XOR: 22, XNOR: 30, NOT: 22, DFF: 30,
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
          const v = sim.getPin(inst.id, p.name);
          const col = signalColor(v, sim.isPinConflict(inst.id, p.name));
          return (
            <g key={p.name}>
              <line x1={p.x} y1={p.y} x2={stubEnd(inst.type, p.x < 0, p.y)} y2={p.y} stroke={col} strokeWidth={2.5} />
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
          const v = sim.getPin(inst.id, p.name);
          return (
            <circle key={p.name} cx={p.x} cy={p.y} r={4.5} className="pin"
              fill={signalColor(v, sim.isPinConflict(inst.id, p.name))}
              onPointerDown={(e) => onPinDown(e, inst, p.name)}>
              <title>{p.label ?? p.name}: {String(v)}</title>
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
