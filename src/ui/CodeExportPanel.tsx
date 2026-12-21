import { useMemo, useState } from 'react';
import { extractBooleanExpressions } from '../engine/booleanExpr';
import { exportVerilog, sanitizeVerilogIdent } from '../engine/verilogExport';
import { useCircuit } from '../store/circuitStore';
import { saveTextFile } from './fileIO';

export function CodeExportPanel() {
  const circuit = useCircuit((s) => s.circuit);
  const filePath = useCircuit((s) => s.filePath);

  const defaultModuleName = useMemo(() => {
    if (!filePath) return 'logiclab_circuit';
    const base = filePath.split(/[\\/]/).pop()?.replace(/\.logic\.json$|\.json$/i, '') || 'logiclab_circuit';
    return sanitizeVerilogIdent(base, 'logiclab_circuit');
  }, [filePath]);

  const [moduleName, setModuleName] = useState('');
  const [includeSop, setIncludeSop] = useState(true);
  const [copiedKey, setCopiedKey] = useState<'bool' | 'verilog' | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const effectiveModuleName = moduleName.trim() || defaultModuleName;

  const boolRes = useMemo(
    () => extractBooleanExpressions(circuit, { includeSop }),
    [circuit, includeSop],
  );

  const verilogCode = useMemo(
    () => exportVerilog(circuit, { moduleName: effectiveModuleName }),
    [circuit, effectiveModuleName],
  );

  const copyText = async (text: string, key: 'bool' | 'verilog') => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedKey(key);
        setTimeout(() => setCopiedKey(null), 1800);
      }
    } catch {
      // Bỏ qua nếu môi trường không cho phép clipboard
    }
  };

  const handleCopyBoolean = () => {
    if (!boolRes.ok) return;
    const text = boolRes.outputs
      .map((o) => {
        const lines = [
          `${o.label} = ${o.simplified}`,
          `  (Gốc: ${o.expr})`,
        ];
        if (o.sop !== undefined) lines.push(`  (SOP: ${o.sop})`);
        return lines.join('\n');
      })
      .join('\n');
    void copyText(text, 'bool');
  };

  const handleExportVerilog = async () => {
    const safeName = sanitizeVerilogIdent(effectiveModuleName, 'logiclab_circuit');
    const saved = await saveTextFile(verilogCode, `${safeName}.v`, [
      { name: 'Verilog-2001', extensions: ['v'] },
    ]);
    if (saved) {
      setSavedNotice(`Đã xuất: ${saved}`);
      setTimeout(() => setSavedNotice(null), 2400);
    }
  };

  return (
    <div className="code-export-panel">
      <div className="panel-toolbar">
        <div className="panel-toolbar-group">
          <label className="code-mod-label">
            Tên module:
            <input
              type="text"
              className="code-mod-input mono"
              value={moduleName}
              placeholder={defaultModuleName}
              onChange={(e) => setModuleName(e.target.value)}
            />
          </label>
          <label className="auto-scroll-toggle">
            <input
              type="checkbox"
              checked={includeSop}
              onChange={(e) => setIncludeSop(e.target.checked)}
            />
            Tính SOP (≤ 6 ngõ vào)
          </label>
        </div>
        <div className="panel-toolbar-group">
          {boolRes.ok && boolRes.outputs.length > 0 && (
            <button type="button" onClick={handleCopyBoolean}>
              {copiedKey === 'bool' ? '✓ Đã chép Boolean' : 'Sao chép Boolean'}
            </button>
          )}
          <button type="button" onClick={() => void copyText(verilogCode, 'verilog')}>
            {copiedKey === 'verilog' ? '✓ Đã chép Verilog' : 'Sao chép Verilog'}
          </button>
          <button type="button" className="primary-sm" onClick={() => void handleExportVerilog()}>
            💾 Xuất file .v
          </button>
          {savedNotice && <span className="sample-badge">{savedNotice}</span>}
        </div>
      </div>

      <div className="code-export-body">
        <section className="code-col code-bool-col">
          <h4>Biểu thức Boolean</h4>
          {!boolRes.ok ? (
            <div className="tt-banner tt-error" role="alert" style={{ margin: 0 }}>
              <div className="tt-banner-title">⚠ Không thể trích xuất biểu thức Boolean</div>
              <div>{boolRes.error}</div>
            </div>
          ) : boolRes.outputs.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              Mạch chưa có Đèn LED hoặc LED 7 đoạn để trích xuất biểu thức Boolean.
            </p>
          ) : (
            <div className="bool-list">
              {boolRes.outputs.map((o) => (
                <div key={o.compId} className="bool-card">
                  <div className="bool-row">
                    <span className="bool-out mono">{o.label}</span>
                    <span className="muted">=</span>
                    <span className="bool-expr mono">{o.simplified}</span>
                  </div>
                  {o.simplified !== o.expr && (
                    <div className="bool-sub mono muted">Gốc: {o.expr}</div>
                  )}
                  {o.sop !== undefined && (
                    <div className="bool-sub mono">
                      <span className="muted">SOP: </span>
                      <span>{o.sop}</span>
                    </div>
                  )}
                  {o.warnings.length > 0 && (
                    <div className="bool-warn">⚠ {o.warnings.join(' ')}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="code-col code-verilog-col">
          <h4>Verilog-2001</h4>
          <pre className="verilog-pre mono">{verilogCode}</pre>
        </section>
      </div>
    </div>
  );
}
