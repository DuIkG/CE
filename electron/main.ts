import { app, BrowserWindow, dialog, ipcMain, Menu, shell, type MenuItemConstructorOptions } from 'electron';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const isDev = process.argv.includes('--dev');
const DEV_URL = 'http://localhost:5173';

// Danh sách phải khớp với src/examples/index.ts
const EXAMPLES = [
  { key: 'half-adder', name: 'Bộ cộng bán phần (Half Adder)' },
  { key: 'full-adder', name: 'Bộ cộng toàn phần (Full Adder)' },
  { key: 'sr-latch', name: 'Chốt SR từ cổng NOR' },
  { key: 'counter4', name: 'Bộ đếm 4-bit (D Flip-Flop)' },
  { key: 'hex', name: 'Giải mã LED 7 đoạn' },
];

const FILTERS = [{ name: 'Mạch LogicLab', extensions: ['json'] }];

let win: BrowserWindow | null = null;

function send(action: string) {
  win?.webContents.send('menu', action);
}

function buildMenu() {
  const template: MenuItemConstructorOptions[] = [
    {
      label: 'Tệp',
      submenu: [
        { label: 'Mạch mới', accelerator: 'CmdOrCtrl+N', click: () => send('new') },
        { label: 'Mở…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
        { type: 'separator' },
        { label: 'Lưu', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
        { label: 'Lưu thành…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('saveAs') },
        { type: 'separator' },
        { label: 'Thoát', role: 'quit' },
      ],
    },
    {
      label: 'Mạch mẫu',
      submenu: EXAMPLES.map((e) => ({ label: e.name, click: () => send(`example:${e.key}`) })),
    },
    {
      label: 'Xem',
      submenu: [
        { label: 'Tải lại', role: 'reload' },
        { label: 'Công cụ nhà phát triển', role: 'toggleDevTools' },
        { type: 'separator' },
        { label: 'Phóng to', role: 'zoomIn' },
        { label: 'Thu nhỏ', role: 'zoomOut' },
        { label: 'Cỡ gốc', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'Toàn màn hình', role: 'togglefullscreen' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#12141a',
    title: 'LogicLab',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  if (isDev) win.loadURL(DEV_URL);
  else win.loadFile(path.join(__dirname, '../dist/index.html'));
  win.on('closed', () => (win = null));
}

ipcMain.handle('file:save', async (_e, args: { content: string; path: string | null; saveAs: boolean }) => {
  let p = args.path;
  if (!p || args.saveAs) {
    const r = await dialog.showSaveDialog(win!, {
      title: 'Lưu mạch',
      defaultPath: p ?? 'mach.logic.json',
      filters: FILTERS,
    });
    if (r.canceled || !r.filePath) return null;
    p = r.filePath;
  }
  await fs.writeFile(p, args.content, 'utf8');
  return p;
});

ipcMain.handle(
  'file:saveText',
  async (
    _e,
    args: { content: string; defaultPath?: string; filters?: Array<{ name: string; extensions: string[] }> },
  ) => {
    const r = await dialog.showSaveDialog(win!, {
      title: 'Xuất tệp',
      defaultPath: args.defaultPath ?? 'mach.v',
      filters: args.filters ?? [{ name: 'Verilog', extensions: ['v'] }],
    });
    if (r.canceled || !r.filePath) return null;
    await fs.writeFile(r.filePath, args.content, 'utf8');
    return r.filePath;
  },
);

ipcMain.handle('file:open', async () => {
  const r = await dialog.showOpenDialog(win!, { title: 'Mở mạch', filters: FILTERS, properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0];
  return { path: p, content: await fs.readFile(p, 'utf8') };
});

function resolveContentDir(): string {
  const devDir = path.resolve(__dirname, '../content');
  if (fsSync.existsSync(devDir)) return devDir;
  if (process.resourcesPath) {
    const resDir = path.join(process.resourcesPath, 'content');
    if (fsSync.existsSync(resDir)) return resDir;
  }
  return devDir;
}

async function readDirFiles(
  dir: string,
  ext: string,
): Promise<Array<{ fileName: string; content: string }>> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const files = entries
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(ext))
      .map((e) => e.name)
      .sort();
    const out: Array<{ fileName: string; content: string }> = [];
    for (const fileName of files) {
      try {
        const content = await fs.readFile(path.join(dir, fileName), 'utf8');
        out.push({ fileName, content });
      } catch {
        // Bỏ qua tệp không đọc được
      }
    }
    return out;
  } catch {
    return [];
  }
}

ipcMain.handle('content:load', async () => {
  const contentDir = resolveContentDir();
  const [courses, problems] = await Promise.all([
    readDirFiles(path.join(contentDir, 'courses'), '.md'),
    readDirFiles(path.join(contentDir, 'problems'), '.json'),
  ]);
  return { contentDir, courses, problems };
});

ipcMain.handle('content:openDir', async () => {
  const contentDir = resolveContentDir();
  await fs.mkdir(path.join(contentDir, 'courses'), { recursive: true });
  await fs.mkdir(path.join(contentDir, 'problems'), { recursive: true });
  await shell.openPath(contentDir);
  return contentDir;
});

ipcMain.on('set-title', (_e, title: string) => win?.setTitle(title));

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
