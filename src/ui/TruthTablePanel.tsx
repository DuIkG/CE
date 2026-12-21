import { useMemo, useState } from 'react';
import type { Simulator } from '../engine/simulator';
import { generateTruthTable, type TruthTableErrorCode } from '../engine/truthTable';
import type { Signal } from '../engine/types';
import { useCircuit } from '../store/circuitStore';

function errorHint(code: TruthTableErrorCode): string | null {
  switch (code) {
    case 'NO_INPUTS':
      return 'Hãy thêm ít nhất 1 Công tắc hoặc Nút nhấn và nối dây tới mạch của bạn.';
    case 'NO_OUTPUTS':
      return 'Hãy thêm ít nhất 1 Đèn LED hoặc LED 7 đoạn để quan sát giá trị đầu ra.';
    case 'TOO_MANY_INPUTS':
      return 'Mẹo: Bạn có thể đóng gói bớt thành IC hoặc giảm số đầu vào xuống tối đa 8 để lập bảng chân trị.';
    case 'SEQUENTIAL_COMPONENT':
      return 'Gợi ý: Với mạch tuần tự có Xung Clock / D Flip-Flop, hãy mở tab “Bộ phân tích logic (Sóng)” để xem dạng sóng theo thời gian.';
    case 'SEQUENTIAL_FEEDBACK':
      return 'Gợi ý: Các mạch chốt (như Chốt SR) có trạng thái nhớ phụ thuộc lịch sử, hãy kiểm tra trực tiếp trên canvas hoặc bằng sóng tín hiệu.';
    case 'OSCILLATION':
      return 'Kiểm tra lại các vòng nối phản hồi gây dao động liên tục trong mạch.';
    case 'SUBCIRCUIT_ERROR':
      return 'Vui lòng kiểm tra các IC tuỳ chỉnh được dùng trong mạch (thiếu định nghĩa hoặc lồng ghép vòng lặp).';
  }
}

function cellClass(v: Signal | string): string {
  if (v === 1) return 'v-1';
  if (v === 0) return 'v-0';
  if (v === 'X') return 'v-X';
  return 'v-hex';
}

function escapeCsv(val: string): string {
  if (/[",\n]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

interface TruthTablePanelProps {
  sim: Simulator;
  frame: number;
}

export function TruthTablePanel({ sim, frame }: TruthTablePanelProps) {
  const circuit = useCircuit((s) => s.circuit);
  const [refreshCount, setRefreshCount] = useState(0);
  const [copied, setCopied] = useState(false);

  const result = useMemo(
    () => generateTruthTable(circuit),
    [circuit, refreshCount],
  );

  // Đọc trạng thái đầu vào hiện tại trên Simulator để tô sáng hàng tương ứng
  const liveInputVec = useMemo(() => {
    if (!result.ok) return null;
    const vec: (0 | 1)[] = [];
    for (const inp of result.inputs) {
      const v = sim.getPin(inp.compId, 'out0');
      if (v !== 0 && v !== 1) return null;
      vec.push(v);
    }
    return vec;
  }, [result, sim, frame]);

  const handleCopyCsv = async () => {
    if (!result.ok) return;
    const header = [
      ...result.inputs.map((i) => escapeCsv(i.label)),
      ...result.outputs.map((o) => escapeCsv(o.label)),
    ].join(',');
    const lines = result.rows.map((r) =>
      [...r.inputs.map(String), ...r.outputs.map((o) => escapeCsv(String(o)))].join(','),
    );
    const csv = [header, ...lines].join('\n');
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(csv);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      // Bỏ qua nếu môi trường không cho phép clipboard
    }
  };

  return (
    <div className="truth-panel">
      <div className="panel-toolbar">
        <div className="panel-toolbar-group">
          <button
            type="button"
            className="primary-sm"
            onClick={() => setRefreshCount((c) => c + 1)}
            title="Tính lại bảng chân trị từ mạch hiện tại"
          >
            ↻ Tạo bảng chân trị
          </button>
          {result.ok && (
            <button
              type="button"
              onClick={handleCopyCsv}
              title="Sao chép bảng chân trị dưới dạng CSV"
            >
              {copied ? '✓ Đã chép CSV' : 'Sao chép CSV'}
            </button>
          )}
        </div>
        <div className="panel-toolbar-group">
          {result.ok ? (
            <span className="mono muted sample-badge">
              {result.inputs.length} đầu vào · {result.outputs.length} đầu ra · {result.rows.length} hàng
            </span>
          ) : (
            <span className="mono muted sample-badge">
              {result.inputs.length} đầu vào · {result.outputs.length} đầu ra
            </span>
          )}
        </div>
      </div>

      {!result.ok ? (
        <div className="tt-banner tt-error" role="alert">
          <div className="tt-banner-title">⚠ Không thể tạo bảng chân trị tự động</div>
          <div className="tt-banner-msg">{result.message}</div>
          {errorHint(result.errorCode) && (
            <div className="tt-banner-hint">{errorHint(result.errorCode)}</div>
          )}
        </div>
      ) : (
        <>
          {result.warnings.length > 0 && (
            <div className="tt-banner tt-warn">
              {result.warnings.map((w, idx) => (
                <div key={idx}>⚠ {w}</div>
              ))}
            </div>
          )}
          <div className="tt-scroll">
            <table className="tt-table mono">
              <thead>
                <tr>
                  <th className="tt-idx">#</th>
                  {result.inputs.map((inp) => (
                    <th key={inp.compId} className="tt-in-col" title={`${inp.type === 'SWITCH' ? 'Công tắc' : 'Nút nhấn'} (${inp.compId})`}>
                      {inp.label}
                    </th>
                  ))}
                  {result.outputs.map((out, idx) => (
                    <th
                      key={out.compId}
                      className={idx === 0 ? 'tt-out-col tt-split' : 'tt-out-col'}
                      title={`${out.kind === 'LED' ? 'Đèn LED' : 'LED 7 đoạn'} (${out.compId})`}
                    >
                      {out.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row, rIdx) => {
                  const isLive =
                    liveInputVec !== null &&
                    row.inputs.every((bit, i) => liveInputVec[i] === bit);
                  return (
                    <tr
                      key={rIdx}
                      className={[
                        isLive ? 'tt-row-active' : '',
                        row.hasConflict ? 'tt-row-conflict' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      <td className="tt-idx muted">{rIdx}</td>
                      {row.inputs.map((bit, i) => (
                        <td key={i} className={`tt-in-cell ${cellClass(bit)}`}>
                          {bit}
                        </td>
                      ))}
                      {row.outputs.map((val, i) => (
                        <td
                          key={i}
                          className={`tt-out-cell ${i === 0 ? 'tt-split' : ''} ${cellClass(val)}`}
                        >
                          {String(val)}
                          {i === result.outputs.length - 1 && row.hasConflict ? ' ⚠' : ''}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
