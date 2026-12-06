// The bridge to Electron's main process, set by the preload script (electron/preload.cjs) when the app runs as the Mac
// app built with Electron (Phase 7), as in Canvas Studio. In a browser tab it is null.
export type WindowState = { focused: boolean; full: boolean };

export type Native = {
  platform: string;
  onMenu: (cb: (action: string) => void) => () => void;
  setState: (state: { ui?: string; scheme?: string; layout?: string; finalView?: boolean }) => void;
  pathForFile: (file: File) => string;
  // the window buttons the app draws itself (src/ui/WindowLights.tsx)
  windowControl: (action: 'close' | 'minimize' | 'zoom', alt: boolean) => void;
  windowState: () => Promise<WindowState | null>;
  onWindowState: (cb: (state: WindowState) => void) => () => void;
};

export const native: Native | null = (window as any).native ?? null;

// The Electron window has no drawn title bar: <html data-native> lets the top bar and tab strip move the window
if (native) document.documentElement.dataset.native = native.platform;
