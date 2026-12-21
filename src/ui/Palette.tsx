import { CATEGORY_NAMES, COMPONENTS, PALETTE_ORDER, type Category } from '../engine/components';
import type { CompType } from '../engine/types';
import { useCircuit } from '../store/circuitStore';
import { PALETTE_MIME, SUBCIRCUIT_MIME } from './Canvas';

/** Icon nhỏ cho từng linh kiện trong palette. */
const ICONS: Record<string, string> = {
  SWITCH: '⏻', BUTTON: '◉', CLOCK: '⎍', CONST: '1/0',
  AND: '&', OR: '≥1', NOT: '¬', NAND: '⊼', NOR: '⊽', XOR: '⊕', XNOR: '⊙',
  MUX: '⑂', DECODER: '⑃',
  DFF: 'D', REG4: 'R4', RAM: '▤',
  LED: '●', HEX: '8',
  SPLITTER: '⑄', NOTE: '📝',
};

export function Palette({ onAdd }: { onAdd: (type: CompType, subcircuitId?: string) => void }) {
  const icLibrary = useCircuit((s) => s.icLibrary);
  const deleteSubcircuit = useCircuit((s) => s.deleteSubcircuit);
  const customIcs = Object.values(icLibrary).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));

  const cats = (Object.keys(CATEGORY_NAMES) as Category[]).map((cat) => ({
    cat,
    items: PALETTE_ORDER.filter((t) => COMPONENTS[t].category === cat),
  }));

  return (
    <aside className="palette">
      <div className="brand">
        <span className="logo">⚡</span> LogicLab
      </div>
      {cats.map(({ cat, items }) => (
        <section key={cat}>
          <h3>{CATEGORY_NAMES[cat]}</h3>
          <div className="palette-grid">
            {items.map((t) => (
              <button
                key={t}
                type="button"
                className="palette-item"
                draggable
                title={COMPONENTS[t].description + ' (kéo vào canvas hoặc nhấp để thêm)'}
                onDragStart={(e) => {
                  e.dataTransfer.setData(PALETTE_MIME, t);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => onAdd(t)}
              >
                <span className={`icon cat-${cat}`}>{ICONS[t]}</span>
                <span className="pname">{COMPONENTS[t].name}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
      <section>
        <h3>IC tuỳ chỉnh</h3>
        {customIcs.length === 0 ? (
          <p className="muted palette-empty" style={{ fontSize: 11, margin: '4px 4px 8px', lineHeight: 1.4 }}>
            Chưa có IC nào. Dùng “Đóng gói IC” để tạo.
          </p>
        ) : (
          <div className="palette-grid">
            {customIcs.map((sub) => {
              const tip = `${sub.description ? sub.description + ' — ' : ''}${sub.inputs.length} vào, ${sub.outputs.length} ra (kéo vào canvas hoặc nhấp để thêm)`;
              return (
                <div key={sub.id} className="palette-ic-wrap" style={{ position: 'relative' }}>
                  <button
                    type="button"
                    className="palette-item palette-ic"
                    style={{ width: '100%' }}
                    draggable
                    title={tip}
                    onDragStart={(e) => {
                      e.dataTransfer.setData(PALETTE_MIME, 'SUBCIRCUIT');
                      e.dataTransfer.setData(SUBCIRCUIT_MIME, sub.id);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    onClick={() => onAdd('SUBCIRCUIT', sub.id)}
                  >
                    <span className="icon cat-gate">IC</span>
                    <span className="pname">{sub.name}</span>
                  </button>
                  <button
                    type="button"
                    className="palette-ic-del"
                    title="Xoá IC khỏi thư viện"
                    aria-label={`Xoá IC ${sub.name}`}
                    style={{
                      position: 'absolute',
                      top: 2,
                      right: 2,
                      padding: '0 4px',
                      fontSize: 11,
                      lineHeight: '14px',
                      borderRadius: 4,
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteSubcircuit(sub.id);
                    }}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </aside>
  );
}
