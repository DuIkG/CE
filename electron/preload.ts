import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

contextBridge.exposeInMainWorld('logiclab', {
  save: (content: string, path: string | null, saveAs: boolean) =>
    ipcRenderer.invoke('file:save', { content, path, saveAs }),
  saveText: (
    content: string,
    defaultPath?: string,
    filters?: Array<{ name: string; extensions: string[] }>,
  ) => ipcRenderer.invoke('file:saveText', { content, defaultPath, filters }),
  open: () => ipcRenderer.invoke('file:open'),
  loadContent: () => ipcRenderer.invoke('content:load'),
  openContentDir: () => ipcRenderer.invoke('content:openDir'),
  onMenu: (cb: (action: string) => void) => {
    const h = (_e: IpcRendererEvent, action: string) => cb(action);
    ipcRenderer.on('menu', h);
    return () => ipcRenderer.removeListener('menu', h);
  },
  setTitle: (title: string) => ipcRenderer.send('set-title', title),
});
