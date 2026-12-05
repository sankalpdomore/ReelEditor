// The interface's state: the app's settings (style, appearance, layout), the open tabs and the project in front, the
// playhead and what is selected. Settings are saved on the server, so they last between launches and browser tabs.
import { create } from 'zustand';
import { getSettings, saveSettings, tool } from './api';
import type { Paragraph, Project } from './types';

export type UiStyle = 'classic' | 'framer';
export type Scheme = 'light' | 'dark' | 'system';
export type Layout = 'wide' | 'tall' | 'focus';

type State = {
  ui: UiStyle; scheme: Scheme; layout: Layout; follow: boolean; zoom: number; chat: boolean;
  finalView: boolean; // the transcript and the timeline as the reel plays, the cuts left out (Final view, as in the Mac app)
  tabs: string[]; front: string | null;
  project: Project | null; paragraphs: Paragraph[]; error: string | null; busy: boolean;
  playhead: number; playing: boolean; selected: number[]; range: [number, number] | null; settingsOpen: boolean;
  load: () => Promise<void>;
  set: (patch: Partial<State>) => void;
  setSetting: (patch: Partial<Pick<State, 'ui' | 'scheme' | 'layout' | 'follow' | 'zoom' | 'chat' | 'finalView'>>) => void;
  open: (name: string) => Promise<void>;
  close: (name: string) => void;
  refresh: () => Promise<void>;
  run: (name: string, args?: Record<string, unknown>) => Promise<any>;
};

export const useStore = create<State>((set, get) => ({
  ui: 'classic', scheme: 'light', layout: 'wide', follow: true, zoom: 80, chat: true, finalView: false,
  tabs: [], front: null, project: null, paragraphs: [], error: null, busy: false,
  playhead: 0, playing: false, selected: [], range: null, settingsOpen: false,

  async load() {
    const s = await getSettings();
    set({ ui: s.ui ?? 'classic', scheme: s.scheme ?? 'light', layout: s.layout ?? 'wide', follow: s.follow ?? true, zoom: s.zoom ?? 80, chat: s.chat ?? true, finalView: s.finalView ?? false, tabs: s.tabs ?? [] });
    const front = s.front && (s.tabs ?? []).includes(s.front) ? s.front : null;
    if (front) await get().open(front);
  },

  set: (patch) => set(patch),

  setSetting(patch) {
    set(patch);
    void saveSettings(patch);
  },

  async open(name) {
    const tabs = get().tabs.includes(name) ? get().tabs : [...get().tabs, name];
    set({ tabs, front: name, project: null, paragraphs: [], selected: [], playhead: 0, playing: false, error: null });
    void saveSettings({ tabs, front: name });
    await get().refresh();
  },

  close(name) {
    const tabs = get().tabs.filter((t) => t !== name);
    const front = get().front === name ? (tabs[tabs.length - 1] ?? null) : get().front;
    set({ tabs });
    void saveSettings({ tabs, front });
    if (front !== get().front) { if (front) void get().open(front); else set({ front: null, project: null }); }
  },

  // Reads the project in front again, with its words and paragraphs.
  async refresh() {
    const name = get().front;
    if (!name) return;
    try {
      const [p, para] = await Promise.all([
        tool<Project>('get_project', { project: name, words: true }),
        tool<{ paragraphs: Paragraph[] }>('get_paragraphs', { project: name }).catch(() => ({ paragraphs: [] })),
      ]);
      if (get().front === name) set({ project: p, paragraphs: para.paragraphs, error: null });
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },

  // Runs an engine tool on the project in front and reads it again.
  async run(name, args = {}) {
    const project = get().front;
    if (!project) return;
    set({ busy: true });
    try {
      const r = await tool(name, { project, ...args });
      await get().refresh();
      return r;
    } catch (e) {
      set({ error: (e as Error).message });
    } finally {
      set({ busy: false });
    }
  },
}));
