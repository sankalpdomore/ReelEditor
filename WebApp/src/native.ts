// The bridge to Electron's main process, set by the preload script once the app runs as the packaged Mac app (Phase 7),
// as in Canvas Studio. In a browser tab it is null.
export const native: Record<string, unknown> | null = (window as any).native ?? null;
