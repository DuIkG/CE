export {};

declare global {
  interface Window {
    logiclab?: {
      save: (content: string, path: string | null, saveAs: boolean) => Promise<string | null>;
      open: () => Promise<{ path: string; content: string } | null>;
      onMenu: (cb: (action: string) => void) => () => void;
      setTitle: (title: string) => void;
    };
  }
}
