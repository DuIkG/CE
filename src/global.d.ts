export {};

export interface RawContentFile {
  fileName: string;
  content: string;
}

export interface LoadedContentPayload {
  contentDir: string;
  courses: RawContentFile[];
  problems: RawContentFile[];
}

declare global {
  interface Window {
    logiclab?: {
      save: (content: string, path: string | null, saveAs: boolean) => Promise<string | null>;
      saveText: (
        content: string,
        defaultPath?: string,
        filters?: Array<{ name: string; extensions: string[] }>,
      ) => Promise<string | null>;
      open: () => Promise<{ path: string; content: string } | null>;
      loadContent: () => Promise<LoadedContentPayload>;
      openContentDir: () => Promise<string>;
      onMenu: (cb: (action: string) => void) => () => void;
      setTitle: (title: string) => void;
    };
  }
}
