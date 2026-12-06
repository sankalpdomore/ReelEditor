// The interface's state: the app's settings (style, appearance, layout), the open tabs and the project in front, the
// playhead and what is selected. Settings are saved on the server, so they last between launches and browser tabs.
import { create } from 'zustand';
import { getProjects, getSettings, saveSettings, tool } from './api';
import { timecode } from './time';
import type { JobStatus, Paragraph, Project, ProjectSummary } from './types';

export type UiStyle = 'classic' | 'framer';
export type Scheme = 'light' | 'dark' | 'system';
export type Layout = 'wide' | 'tall' | 'focus';

type State = {
  ui: UiStyle; scheme: Scheme; layout: Layout; follow: boolean; zoom: number; chat: boolean;
  colourCode: boolean; // each clip its own colour, on the timeline and in the transcript's clip heads
  finalView: boolean; // the transcript and the timeline as the reel plays, the cuts left out (Final view, as in the Mac app)
  tabs: string[]; front: string | null;
  projects: ProjectSummary[]; home: string; userHome: string; // the projects on the list (Open a reel) and the projects folder
  opened: Record<string, number>; // when each project was last opened here, in seconds, beside the Mac app's own times
  transcribeNew: boolean; // Choose videos transcribes them (Open a reel's switch)
  chatW: number; // the chat's width, which its divider sets; the tab strip leaves room for the chat's tabs above it
  project: Project | null; paragraphs: Paragraph[]; error: string | null; busy: boolean;
  job: JobStatus | null; // what runs on the project in front: a transcription with its message, or an export
  takeWaiting: string | null; // a new take whose words are being transcribed: the edits wait until they are in
  // What Claude works on now, as the Mac app's agentFocus: its action ("Reading paragraph 3 of 10", "Auditing the
  // sound") and the span in edit seconds. The transcript lights those paragraphs and the timeline draws a band over them.
  agentFocus: AgentFocus | null;
  // The paragraphs (by n) Claude has gone through in the pass it makes: once it starts reading, the ones it has not
  // reached wait in yellow and the ones it has been through go back to plain (EditorModel.reviewed).
  reviewed: number[]; reviewStarted: boolean;
  claudeWorking: boolean; // Claude edits this reel: the edits wait, as in the Mac app
  // Claude has just finished a pass through the reel (it worked, read paragraphs, and stopped): the transcript gets a
  // green wash for a moment, the look Sankalp chose (Option B on dev/audit-looks.html, 6 Dec 2026)
  claudeDone: boolean;
  workingChat: string | null; // the chat tab Claude works from, which shows its working line
  notice: string | null; // a short note once a job ends ("Transcription done"), as the Mac app's notification
  // A simulation of transcribing or an audit runs (the dev Simulate menu): the reel shown is a copy held here, so
  // nothing is read from or written to the real file until it ends
  sim: 'transcribe' | 'audit' | null;
  justIn: string[]; // the clips whose words have just come in, which fade in
  playhead: number; playing: boolean; selected: number[]; range: [number, number] | null; settingsOpen: boolean;
  // the block selected on the timeline, whose card is open: a clip, an overlay (voice, take, sound or image), the voice or the captions
  layer: { kind: 'clip' | 'overlay' | 'voice' | 'captions'; id?: string } | null;
  load: () => Promise<void>;
  listProjects: () => Promise<void>;
  set: (patch: Partial<State>) => void;
  setSetting: (patch: Partial<Pick<State, 'ui' | 'scheme' | 'layout' | 'follow' | 'zoom' | 'chat' | 'finalView' | 'colourCode' | 'transcribeNew'>>) => void;
  open: (name: string) => Promise<void>;
  close: (name: string) => void;
  refresh: () => Promise<void>;
  run: (name: string, args?: Record<string, unknown>) => Promise<any>;
  rename: (title: string, name?: string) => Promise<void>;
  watchJob: (grace?: number) => void; // grace: keep looking this many ms for a job just started
  waitForTake: (id: string) => void;
  setFocus: (f: AgentFocus | null) => void;
};

export type AgentFocus = { action: string; start: number; end: number };

// The tools that only read, or that are allowed while a new take's words are transcribed (the edits wait then, as in
// the Mac app: Sankalp, 23 Nov 2026).
const READS = /^(get_|list_|check_|find_)|^(add_comment|edit_comment|resolve_comment|reopen_comment|transcribe|transcribe_source)$/;

export const useStore = create<State>((set, get) => ({
  ui: 'framer', scheme: 'light', layout: 'wide', follow: true, zoom: 80, chat: true, finalView: false, colourCode: true,
  job: null, takeWaiting: new URLSearchParams(location.search).get('takeWaiting'), // ?takeWaiting=o1 shows the lock, for a look at it
  agentFocus: null, reviewed: [], reviewStarted: false, claudeWorking: false, claudeDone: false, workingChat: null, notice: null, sim: null, justIn: [],
  tabs: [], front: null, projects: [], home: '', userHome: '', opened: {}, transcribeNew: true, chatW: Number(localStorage.getItem('chatW')) || 360, project: null, paragraphs: [], error: null, busy: false,
  playhead: 0, playing: false, selected: [], range: null, layer: null, settingsOpen: false,

  async load() {
    const s = await getSettings();
    set({ ui: s.ui ?? 'framer', scheme: s.scheme ?? 'light', layout: s.layout ?? 'wide', follow: s.follow ?? true, zoom: s.zoom ?? 80, chat: s.chat ?? true, finalView: s.finalView ?? false, colourCode: s.colourCode ?? true, opened: s.opened ?? {}, transcribeNew: s.transcribeNew ?? true });
    // the tabs that were open, less any project no longer on the list (taken off it, or from another projects folder)
    await get().listProjects();
    const known = new Set(get().projects.map((p) => p.name));
    const tabs = ((s.tabs ?? []) as string[]).filter((t) => known.has(t));
    set({ tabs });
    const front = s.front && tabs.includes(s.front) ? s.front : null;
    if (front) await get().open(front);
  },

  async listProjects() {
    try { const r = await getProjects(); set({ projects: r.projects, home: r.root, userHome: r.userHome }); } catch { /* the server is starting */ }
  },

  set: (patch) => set(patch),

  setSetting(patch) {
    set(patch);
    void saveSettings(patch);
  },

  async open(name) {
    const tabs = get().tabs.includes(name) ? get().tabs : [...get().tabs, name];
    const opened = { ...get().opened, [name]: Date.now() / 1000 };
    set({ tabs, front: name, opened, project: null, paragraphs: [], selected: [], range: null, layer: null, playhead: 0, playing: false, error: null, job: null,
      sim: null, agentFocus: null, reviewed: [], reviewStarted: false, claudeWorking: false, claudeDone: false, workingChat: null, notice: null, justIn: [] });
    void saveSettings({ tabs, front: name, opened });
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
    if (!name || get().sim) return; // a simulation shows its own copy until it ends
    try {
      const [p, para] = await Promise.all([
        tool<Project>('get_project', { project: name, words: true }),
        tool<{ paragraphs: Paragraph[] }>('get_paragraphs', { project: name }).catch(() => ({ paragraphs: [] })),
      ]);
      // The words of the other videos, paragraph by paragraph: get_words gives them as lines of start, end and word.
      const paragraphs = await Promise.all(para.paragraphs.map(async (g) => {
        if (g.source === 'main' || g.firstWord !== undefined) return g;
        const r = await tool<{ text: string }>('get_words', { project: name, paragraph: g.n }).catch(() => ({ text: '' }));
        const extra = r.text.split('\n').map((l) => /^-\s+([\d.]+)\s+([\d.]+)\s+(.+?)(\s+\[.*\])?$/.exec(l)).filter(Boolean)
          .map((m) => ({ s: +m![1], e: +m![2], w: m![3] }));
        return { ...g, extra };
      }));
      if (get().front === name) { set({ project: p, paragraphs, error: null }); get().watchJob(); }
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },

  // Renames a reel by its title (rename_project): its name follows the title, so its tab and the front follow too.
  async rename(title, name) {
    const old = name ?? get().front;
    if (!old) return;
    try {
      const r = await tool<{ project: string }>('rename_project', { project: old, title });
      const tabs = get().tabs.map((t) => (t === old ? r.project : t));
      const front = get().front === old ? r.project : get().front;
      set({ tabs, front });
      void saveSettings({ tabs, front });
      await get().refresh();
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },

  // Runs an engine tool on the project in front and reads it again.
  async run(name, args = {}) {
    const project = get().front;
    if (!project) return;
    if (get().sim) { set({ error: 'A simulation is running: nothing is changed in the reel. It ends by itself, or from the Simulate menu.' }); return; }
    if (get().claudeWorking && !READS.test(name)) { set({ error: 'Claude is editing this reel: your edits wait until it is done.' }); return; }
    if (get().takeWaiting && !READS.test(name)) { set({ error: "Your edits wait while the new take's words are transcribed. Stop lets them go." }); return; }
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

  // Follows a transcription or an export on the project in front (get_status), a second apart while one runs, and reads
  // the project again when it ends, so the words come in. One watch at a time.
  watchJob(grace = 0) {
    const name = get().front;
    if (!name || get().sim) return;
    if (grace) graceUntil = Math.max(graceUntil, Date.now() + grace);
    if (watching === name) return;
    watching = name;
    void (async () => {
      let was: string | undefined, said: string | undefined;
      try {
        for (;;) {
          if (get().front !== name || get().sim) return;
          const st = await tool<JobStatus>('get_status', { project: name }).catch(() => null);
          if (!st || get().front !== name || get().sim) return;
          set({ job: st });
          const running = st.state === 'transcribing' || st.state === 'exporting';
          if (was && !running) { watching = null; await get().refresh(); return; }
          if (!running && Date.now() > graceUntil) return;
          if (running) was = st.state;
          // words come in one video at a time: read them as each lands
          if (running && st.kind === 'transcribe' && st.message !== said) { said = st.message; void get().refresh(); }
          await new Promise((r) => setTimeout(r, 1000));
        }
      } finally { if (watching === name) watching = null; }
    })();
  },

  // A new take was laid: the edits wait until its words are in, the transcription fails, the take comes off or five
  // minutes pass, as in the Mac app. Stop (takeWaiting null) lets them go at once.
  waitForTake(id) {
    set({ takeWaiting: id });
    const started = Date.now();
    const check = () => {
      const s = get();
      if (s.takeWaiting !== id) return;
      const p = s.project;
      const gone = p && !(p.audioOverlays ?? []).some((o) => o.id === id);
      const words = p?.extraWords?.some((w) => w.from === id);
      const failed = s.job?.state === 'error' && s.job.kind === 'transcribe';
      if (gone || words || failed || Date.now() - started > 300_000) { set({ takeWaiting: null }); return; }
      get().watchJob();
      setTimeout(check, 500);
    };
    check();
  },

  // What Claude works on: reading a paragraph starts a review pass, and every paragraph it has been through since is
  // marked as reviewed, unless the span is nearly the whole reel (the audit of all of it), as in EditorModel.poll.
  setFocus(f) {
    if (!f) { set({ agentFocus: null }); return; }
    const ps = get().paragraphs, ids = paragraphIds(ps, f);
    let { reviewStarted, reviewed } = get();
    if (!isWide(ids, ps.length)) {
      if (f.action.startsWith('Reading') || f.action === 'Applying trims') reviewStarted = true;
      if (reviewStarted) reviewed = [...new Set([...reviewed, ...ids])];
    }
    set({ agentFocus: f, reviewStarted, reviewed });
  },
}));

// The green wash once Claude is done: when it stops working after a pass through the reel (a stop that also ends the
// pass, as Stop simulation does, is no finish and has none).
let doneTimer: ReturnType<typeof setTimeout> | undefined;
useStore.subscribe((s, prev) => {
  if (prev.claudeWorking && !s.claudeWorking && s.reviewStarted) {
    clearTimeout(doneTimer);
    useStore.setState({ claudeDone: true });
    doneTimer = setTimeout(() => useStore.setState({ claudeDone: false }), 2400);
  }
});

/** How Claude's reading moves through a paragraph of n words (Option B, karaoke): the time each word takes to light,
 *  quicker in a long paragraph so the whole of it is read in at most 1.8 s. The transcript and the timeline band use it. */
export function readStep(n: number): number { return Math.max(16, Math.min(50, 1800 / Math.max(1, n))); }

/** The paragraphs (by n) with a part inside a span of edit time. */
export function paragraphIds(ps: Paragraph[], f: AgentFocus): number[] {
  return ps.filter((g) => g.start < f.end && g.end > f.start).map((g) => g.n);
}
/** Work over nearly the whole reel at once, such as the audit of all of it: one line at the top, not every paragraph lit. */
export function isWide(ids: number[], total: number): boolean { return ids.length > 3 && ids.length >= total * 0.8; }
/** "Claude is reading paragraph 3 of 10", from the action; with the span when it names no paragraph. */
export function focusLabel(f: AgentFocus, withSpan = !f.action.includes('paragraph')): string {
  const t = (x: number) => timecode(x).split('.')[0];
  const a = 'Claude is ' + f.action.charAt(0).toLowerCase() + f.action.slice(1);
  return withSpan ? `${a}, ${t(f.start)} to ${t(f.end)}` : a;
}

let watching: string | null = null;

/** Whether an audio overlay is the one being transcribed now: its words are not in, a transcription runs, and the job's
 *  message names it ("WhisperX is listening to Voice 1"), or names no overlay at all. Music and effects never are. */
export function transcribingOverlay(p: Project, job: JobStatus | null, o: { label: string; words?: number; sound?: boolean }): boolean {
  if (job?.state !== 'transcribing' || o.sound || o.words) return false;
  const m = job.message ?? '';
  const named = (p.audioOverlays ?? []).filter((x) => x.label && m.includes(x.label));
  return named.length ? named.some((x) => x.label === o.label) : true;
}
let graceUntil = 0;
