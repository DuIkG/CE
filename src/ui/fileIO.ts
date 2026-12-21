import type { Circuit } from '../engine/types';
import { parseCircuit } from '../store/circuitStore';

/** Lưu/mở file: dùng API của Electron nếu có, nếu không thì dùng tải xuống/tải lên của trình duyệt. */
export async function saveCircuit(c: Circuit, path: string | null, saveAs = false): Promise<string | null> {
  const content = JSON.stringify(c, null, 2);
  if (window.logiclab) return window.logiclab.save(content, path, saveAs);
  const blob = new Blob([content], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'mach.logic.json';
  a.click();
  URL.revokeObjectURL(a.href);
  return 'mach.logic.json';
}

export async function saveTextFile(
  text: string,
  defaultName: string,
  filters?: Array<{ name: string; extensions: string[] }>,
): Promise<string | null> {
  if (window.logiclab?.saveText) {
    return window.logiclab.saveText(text, defaultName, filters);
  }
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = defaultName;
  a.click();
  URL.revokeObjectURL(a.href);
  return defaultName;
}

export async function openCircuit(): Promise<{ circuit: Circuit; path: string | null } | null> {
  if (window.logiclab) {
    const r = await window.logiclab.open();
    if (!r) return null;
    return { circuit: parseCircuit(r.content), path: r.path };
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      try {
        resolve({ circuit: parseCircuit(await f.text()), path: null });
      } catch (e) {
        reject(e);
      }
    };
    input.click();
  });
}
