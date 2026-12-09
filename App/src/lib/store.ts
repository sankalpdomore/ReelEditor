// The interface's state: the app's settings (style, appearance, layout), the open tabs and the project in front, the
// playhead and what is selected. Settings are saved on the server, so they last between launches and browser tabs.
import { create } from 'zustand';
import { getProjects, getSettings, saveSettings, tool } from './api';
import { timecode } from './time';
import type { JobStatus, Paragraph, Project, ProjectSummary } from './types';

export type UiStyle = 'classic' | 'framer';
export type Scheme = 'light' | 'dark' | 'system';
export type Layout = 'wide' | 'tall' | 'focus';
// The panels' sizes, which their dividers set: the video's width (0: its share of the window), the timeline's height and
// the chat's width. Each layout keeps its own (Sankalp, 7 Dec 2026), so sizes dragged in Wide come back in Wide after a
// time in Tall; they are saved with the other settings.
export type PaneSizes = { videoW: number; tlH: number; chatW: number };
export const PANE_DEFAULTS: PaneSizes = { videoW: 0, tlH: 300, chatW: 360 };
/** Whether a reel's video is vertical (portrait); a landscape or square one is not, as in the Mac app (EditorView.landscape). */
export function isPortrait(p: Pick<Project, 'size'>): boolean { const [w, h] = p.size ?? [0, 0]; return h > w; }
/** The layout a reel opens in: the one last picked for reels of its shape (Sankalp, 7 Dec 2026: "keep my pick"), kept
 *  for portrait and for landscape reels apart as the Mac app keeps layoutPortrait and layoutLandscape; until one is
 *  picked, a vertical reel opens in Tall and a landscape or square one in Wide. */
export function layoutFor(p: Pick<Project, 'size'>, picks: Pick<State, 'layoutPortrait' | 'layoutLandscape'>): Layout {
  return isPortrait(p) ? (picks.layoutPortrait ?? 'tall') : (picks.layoutLandscape ?? 'wide');
}

type State = {
  ui: UiStyle; scheme: Scheme; layout: Layout; follow: boolean; zoom: number; chat: boolean;
  colourCode: boolean; // each clip its own colour, on the timeline and in the transcript's clip heads
  finalView: boolean; // the transcript and the timeline as the reel plays, the cuts left out (Final view, as in the Mac app)
  tabs: string[]; front: string | null;
  projects: ProjectSummary[]; home: string; userHome: string; // the projects on the list (Open a reel) and the projects folder
  opened: Record<string, number>; // when each project was last opened here, in seconds, beside the Mac app's own times
  transcribeNew: boolean; // Choose videos transcribes them (Open a reel's switch)
  layoutPortrait: Layout | null; layoutLandscape: Layout | null; // the layout last picked for each shape of reel (layoutFor)
  panes: Partial<Record<Layout, Partial<PaneSizes>>>; // the sizes dragged in each layout; panes() reads them with the defaults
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
  sim: 'transcribe' | 'audit' | 'export' | null;
  justIn: string[]; // the clips whose words have just come in, which fade in
  playhead: number; playing: boolean; selected: number[]; range: [number, number] | null; settingsOpen: boolean;
  // the block selected on the timeline, whose card is open: a clip, an overlay (voice, take, sound or image), the voice or the captions
  layer: { kind: 'clip' | 'overlay' | 'voice' | 'captions' | 'voices' | 'pieces' | 'text'; id?: string } | null;
  load: () => Promise<void>;
  listProjects: () => Promise<void>;
  set: (patch: Partial<State>) => void;
  setSetting: (patch: Partial<Pick<State, 'ui' | 'scheme' | 'layout' | 'follow' | 'zoom' | 'chat' | 'finalView' | 'colourCode' | 'transcribeNew'>>) => void;
  setPane: (patch: Partial<PaneSizes>, reset?: boolean) => void; // in the layout shown; reset puts those keys back to the default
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

let paneSave: ReturnType<typeof setTimeout> | undefined;
// Before each layout kept its own sizes they were kept in the page, one set for all: those become each layout's start.
function oldPanes(): State['panes'] {
  const one: Partial<PaneSizes> = {};
  for (const k of ['videoW', 'tlH', 'chatW'] as const) { const v = Number(localStorage.getItem(k)); if (v) one[k] = v; }
  return { wide: one, tall: one, focus: { ...(one.chatW ? { chatW: one.chatW } : {}) } };
}

/** The panel sizes of a layout, the defaults filled in. */
export function paneSizes(panes: State['panes'], layout: Layout): PaneSizes { return { ...PANE_DEFAULTS, ...panes[layout] }; }

// The tools that only read, or that are allowed while a new take's words are transcribed (the edits wait then, as in
// the Mac app: Sankalp, 23 Nov 2026).
const READS = /^(get_|list_|check_|find_)|^(add_comment|edit_comment|resolve_comment|reopen_comment|transcribe|transcribe_source)$/;
const AFTER_EXPORT = /^(reveal_in_finder|open_project_folder)$/;

export const useStore = create<State>((set, get) => ({
  ui: 'framer', scheme: 'light', layout: 'wide', follow: true, zoom: 80, chat: true, finalView: false, colourCode: true,
  job: null, takeWaiting: new URLSearchParams(location.search).get('takeWaiting'), // ?takeWaiting=o1 shows the lock, for a look at it
  agentFocus: null, reviewed: [], reviewStarted: false, claudeWorking: false, claudeDone: false, workingChat: null, notice: null, sim: null, justIn: [],
  tabs: [], front: null, projects: [], home: '', userHome: '', opened: {}, transcribeNew: true, panes: {}, layoutPortrait: null, layoutLandscape: null, project: null, paragraphs: [], error: null, busy: false,
  playhead: 0, playing: false, selected: [], range: null, layer: null, settingsOpen: false,

  async load() {
    const s = await getSettings();
    set({ ui: s.ui ?? 'framer', scheme: s.scheme ?? 'light', layout: s.layout ?? 'wide', follow: s.follow ?? true, zoom: s.zoom ?? 80, chat: s.chat ?? true, finalView: s.finalView ?? false, colourCode: s.colourCode ?? true, opened: s.opened ?? {}, transcribeNew: s.transcribeNew ?? true, panes: s.panes ?? oldPanes(), layoutPortrait: s.layoutPortrait ?? null, layoutLandscape: s.layoutLandscape ?? null });
    // the tabs that were open, less any project no longer on the list (taken off it, or from another projects folder)
    // the server may be starting (a restart reloads this page too): wait for its list, up to 20 s, so the tabs and the
    // reel in the address are not dropped for want of it (Sankalp, 9 Dec 2026)
    for (let i = 0; i < 40; i++) {
      try { const r = await getProjects(); set({ projects: r.projects, home: r.root, userHome: r.userHome }); break; }
      catch { await new Promise((ok) => setTimeout(ok, 500)); }
    }
    const known = new Set(get().projects.map((p) => p.name));
    const tabs = ((s.tabs ?? []) as string[]).filter((t) => known.has(t));
    set({ tabs });
    // the reel in the address (/reel/<name>) wins over the one saved, so a refresh or a shared link opens it
    const fromUrl = reelInUrl();
    if (fromUrl && known.has(fromUrl) && !tabs.includes(fromUrl)) { tabs.push(fromUrl); set({ tabs: [...tabs] }); }
    const front = fromUrl && known.has(fromUrl) ? fromUrl : s.front && tabs.includes(s.front) ? s.front : null;
    if (front) await get().open(front); else showReelInUrl(null);
  },

  async listProjects() {
    try { const r = await getProjects(); set({ projects: r.projects, home: r.root, userHome: r.userHome }); } catch { /* the server is starting */ }
  },

  set: (patch) => set(patch),

  setSetting(patch) {
    // Wide or Tall picked with a reel in front is kept for reels of its shape; Distraction free is not, as in the Mac app
    const p = get().project, l = patch.layout;
    const pick = p && p.project === get().front && (l === 'wide' || l === 'tall') ? { [isPortrait(p) ? 'layoutPortrait' : 'layoutLandscape']: l } : {};
    set({ ...patch, ...pick });
    void saveSettings({ ...patch, ...pick });
  },

  setPane(patch, reset) {
    const { layout, panes } = get();
    const mine = { ...panes[layout] };
    for (const [k, v] of Object.entries(patch) as [keyof PaneSizes, number][]) { if (reset) delete mine[k]; else mine[k] = Math.round(v); }
    set({ panes: { ...panes, [layout]: mine } });
    // saved once a drag rests, not on every move
    clearTimeout(paneSave);
    paneSave = setTimeout(() => void saveSettings({ panes: get().panes }), 300);
  },

  async open(name) {
    const tabs = get().tabs.includes(name) ? get().tabs : [...get().tabs, name];
    const opened = { ...get().opened, [name]: Date.now() / 1000 };
    set({ tabs, front: name, opened, project: null, paragraphs: [], selected: [], range: null, layer: null, playhead: 0, playing: false, error: null, job: null,
      sim: null, agentFocus: null, reviewed: [], reviewStarted: false, claudeWorking: false, claudeDone: false, workingChat: null, notice: null, justIn: [] });
    void saveSettings({ tabs, front: name, opened });
    showReelInUrl(name);
    await get().refresh();
    // the layout last picked for reels of its shape (or the shape's own), each time a reel comes to the front
    const p = get().project;
    if (p && p.project === name && get().front === name) { const layout = layoutFor(p, get()); if (layout !== get().layout) { set({ layout }); void saveSettings({ layout }); } }
  },

  close(name) {
    const tabs = get().tabs.filter((t) => t !== name);
    const front = get().front === name ? (tabs[tabs.length - 1] ?? null) : get().front;
    set({ tabs });
    void saveSettings({ tabs, front });
    if (front !== get().front) { if (front) void get().open(front); else { set({ front: null, project: null }); showReelInUrl(null); } }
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
      // The words of the other videos, paragraph by paragraph: get_words gives them as lines of start, end, word and
      // where it was heard ([IMG_5323.MOV], or [o1] for a voice layer). It gives every word heard in the paragraph's time,
      // a voice layer's too, so only the video's own are its line (Sankalp, 7 Dec 2026: the voice over's words were mixed
      // into the clips' lines); a voice layer's words show under it, in its Voice over part.
      const paragraphs = await Promise.all(para.paragraphs.map(async (g) => {
        if (g.source === 'main' || g.firstWord !== undefined) return g;
        const r = await tool<{ text: string }>('get_words', { project: name, paragraph: g.n }).catch(() => ({ text: '' }));
        const extra = r.text.split('\n').map((l) => /^-\s+([\d.]+)\s+([\d.]+)\s+(.+?)(?:\s+\[(.*)\])?$/.exec(l)).filter(Boolean)
          .filter((m) => !m![4] || (g.video ? m![4] === g.video : !/^o\d+$/.test(m![4])))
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
    if ((get().claudeWorking || get().takeWaiting) && !READS.test(name)) { set({ error: lockReason(get()) }); return; }
    // while the reel exports nothing in it changes from here (Sankalp, 9 Dec 2026); showing the new MP4 still works
    if (isExporting(get()) && !READS.test(name) && !AFTER_EXPORT.test(name)) { set({ error: lockReason(get()) }); return; }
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
          // an export just started here reads as the last one, finished, until the engine marks it running: the lock
          // keeps its 0 meanwhile instead of flashing the old 100 (Sankalp, 9 Dec 2026)
          if (!was && st.state !== 'exporting' && st.kind === 'export' && get().job?.state === 'exporting' && Date.now() < graceUntil) { await new Promise((r) => setTimeout(r, 300)); continue; }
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
    if (!isWide(ids, ps.length, f, get().project?.editDuration)) {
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
/** Why the reel's edits are off just now, or null (Sankalp, 7 Dec 2026: "whenever editing is going on, every other action
 *  is disabled"): Claude's turn edits the reel, a simulation plays, or a new take's words are transcribed. Every edit
 *  control is disabled with this on hover; play, seeking, zoom, layouts, reading and selecting text and the chat stay. */
/** Whether the reel in front is being exported, from its status (get_status), whoever started it: Export here, the
 *  agent in the chat over MCP, or the Mac app. */
export const isExporting = (s: { job?: JobStatus | null }) => s.job?.state === 'exporting';

export function lockReason(s: { claudeWorking: boolean; sim: unknown; takeWaiting: string | null; job?: JobStatus | null }): string | null {
  if (isExporting(s)) return 'The reel is exporting: editing comes back when the MP4 is done';
  if (s.sim) return 'A simulation is running: press Stop, or end it from the Simulate menu, to edit again';
  if (s.claudeWorking) return 'Claude is editing this reel; press Stop to take over';
  if (s.takeWaiting) return "The new take's words are being transcribed; press Stop to edit now";
  return null;
}
/** The lock's reason, for a component: null when the edits are free. */
export const useLock = () => useStore((s) => lockReason(s));

export function readStep(n: number): number { return Math.max(16, Math.min(50, 1800 / Math.max(1, n))); }

/** The paragraphs (by n) with a part inside a span of edit time. */
export function paragraphIds(ps: Paragraph[], f: AgentFocus): number[] {
  return ps.filter((g) => g.start < f.end && g.end > f.start).map((g) => g.n);
}
/** Work over nearly the whole reel at once, such as the audit of all of it: one line at the top, not every paragraph lit. */
export function isWide(ids: number[], total: number, f?: AgentFocus | null, reel?: number): boolean {
  // a focus over most of the reel's time is wide too, so a short reel of a few clips shows the whole-reel look (7 Dec 2026)
  if (f && reel && f.end - f.start >= reel * 0.8) return true;
  return ids.length > 3 && ids.length >= total * 0.8;
}
/** "Claude is reading paragraph 3 of 10", from the action; with the span when it names no paragraph. */
export function focusLabel(f: AgentFocus, withSpan = !f.action.includes('paragraph')): string {
  const t = (x: number) => timecode(x).split('.')[0];
  const a = 'Claude is ' + f.action.charAt(0).toLowerCase() + f.action.slice(1);
  return withSpan ? `${a}, ${t(f.start)} to ${t(f.end)}` : a;
}

let watching: string | null = null;

/** The reel in front lives in the address, /reel/<name>, so a refresh opens it again with its tabs (Sankalp, 9 Dec 2026).
 *  The query (?takeWaiting and the like) is kept. */
function reelInUrl(): string | null {
  const m = location.pathname.match(/^\/reel\/([^/]+)\/?$/);
  try { return m ? decodeURIComponent(m[1]) : null; } catch { return null; }
}
// the address follows the reel in front however it changes (New / Open project sets front to null directly); before
// the first load is done it is left alone, so the reel in it can be opened
let urlReady = false;
setTimeout(() => useStore.subscribe((s, prev) => { if (urlReady && s.front !== prev.front) showReelInUrl(s.front); }));
function showReelInUrl(name: string | null) {
  urlReady = true;
  const path = name ? `/reel/${encodeURIComponent(name)}` : '/';
  if (location.pathname !== path) history.replaceState(history.state, '', path + location.search + location.hash);
}

/** Whether an audio overlay is the one being transcribed now: its words are not in, a transcription runs, and the job's
 *  message names it ("Listening to Voice 1"), or names no overlay at all. Music and effects never are. */
export function transcribingOverlay(p: Project, job: JobStatus | null, o: { label: string; words?: number; sound?: boolean }): boolean {
  if (job?.state !== 'transcribing' || o.sound || o.words) return false;
  const m = job.message ?? '';
  const named = (p.audioOverlays ?? []).filter((x) => x.label && m.includes(x.label));
  return named.length ? named.some((x) => x.label === o.label) : true;
}
let graceUntil = 0;
