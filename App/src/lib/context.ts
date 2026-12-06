// Pointing at things for the chat (Sankalp, 6 Dec 2026: "I can just point and highlight to the chat agent"). Two ways:
// 1. What is selected goes to the server as it changes, which writes it where get_app_state reads it, as the Mac app
//    does (AppState.swift): the reel in front, the playhead, the clip under it, the words or range selected, and the
//    block selected on the timeline (a clip, a voice layer, an image, the captions). Any agent connected over MCP sees it.
// 2. Ask Claude, in the transcript's selection menu and on a layer's card, puts the selection in the message box as a
//    chip; the message is sent with each chip's words in front of it, as the Mac app sends its screenContext.
import { create } from 'zustand';
import { useStore } from './store';
import { outputToEdit, timecode } from './time';
import { overlayLength, type Project } from './types';
import { clipName } from './clipName';

export type ChatRef = { key: string; kind: 'words' | 'range' | 'clip' | 'overlay' | 'voice' | 'captions'; label: string; text: string };

export const useAsk = create<{ refs: ChatRef[] }>(() => ({ refs: [] }));

const tc = (t: number) => timecode(t).replace(/\.\d+$/, '');
const short = (s: string, n = 40) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '...' : s);

/** The selected words (word indexes of the reel's own video) as a chip. */
export function wordsRef(p: Project, idx: number[]): ChatRef | null {
  const ws = (p.words ?? []), sorted = [...idx].sort((a, b) => a - b);
  if (!sorted.length || !ws[sorted[0]]) return null;
  const from = sorted[0], to = sorted[sorted.length - 1];
  const text = sorted.map((i) => ws[i]?.w).filter(Boolean).join(' ');
  return { key: `w${from}-${to}`, kind: 'words', label: `"${short(text, 32)}"`,
    text: `the words ${from} to ${to} ("${text}"), ${tc(ws[from].s)} to ${tc(ws[to].e)} in edit time` };
}

/** A block on the timeline, or a range, as a chip. */
export function layerRef(p: Project, kind: ChatRef['kind'], id?: string, range?: [number, number]): ChatRef | null {
  if (kind === 'range' && range) return { key: `r${range[0]}-${range[1]}`, kind, label: `${tc(range[0])} to ${tc(range[1])}`, text: `the range ${range[0].toFixed(2)} to ${range[1].toFixed(2)} s in edit time` };
  if (kind === 'clip') {
    const k = p.clips.findIndex((c) => c.id === id), c = p.clips[k];
    if (!c) return null;
    const name = clipName(c);
    // named as the transcript's clip heads and the cards name it (Clip 3 is c3), with its place as the reel plays now
    const shown = `Clip ${c.id.replace(/^c/, '')}`;
    return { key: `c:${c.id}`, kind, label: `${shown}, ${short(name, 24)}`, text: `the clip ${c.id} ("${shown}", "${name}", number ${k + 1} of ${p.clips.length} as the reel plays), ${tc(c.editStart)} to ${tc(c.editEnd)} in edit time` };
  }
  if (kind === 'overlay') {
    const list = [...(p.audioOverlays ?? [])].sort((a, b) => a.start - b.start);
    const k = list.findIndex((o) => o.id === id), o = list[k];
    if (!o) return null;
    const what = o.replaces ? 'new take' : o.sound ? 'sound' : 'voice layer';
    return { key: `o:${o.id}`, kind, label: short(o.label || o.id, 28), text: `the ${what} ${o.id} ("${o.label}", overlay ${k + 1} from the left), ${tc(o.start)} to ${tc(o.start + overlayLength(o))} in edit time` };
  }
  if (kind === 'voice') return { key: 'voice', kind, label: 'Voice', text: "the reel's voice (its volume and tone)" };
  if (kind === 'captions') return { key: 'captions', kind, label: 'Captions', text: "the reel's captions and their style" };
  return null;
}

/** Puts a chip in the message box and opens the chat. */
export function askClaude(ref: ChatRef | null) {
  if (!ref) return;
  const refs = useAsk.getState().refs.filter((r) => r.key !== ref.key);
  useAsk.setState({ refs: [...refs, ref] });
  if (!useStore.getState().chat) useStore.getState().setSetting({ chat: true });
  window.dispatchEvent(new Event('ask-claude')); // the message box takes the focus
}
export function dropRef(key: string) { useAsk.setState({ refs: useAsk.getState().refs.filter((r) => r.key !== key) }); }

/** A message with its chips in front, as it goes to Claude. */
export function withContext(text: string, refs: ChatRef[]): string {
  return refs.length ? `[Pointing at: ${refs.map((r) => r.text).join('; ')}]\n${text}` : text;
}

// ---------------------------------------------------------------------------------------------------------------------
// The state for get_app_state: sent a quarter second after it last changed, and only when it did.

function appState() {
  const s = useStore.getState(), p = s.project;
  const o: Record<string, unknown> = { tabs: s.tabs, project: s.front ?? null };
  if (!p || p.project !== s.front) return o;
  const t = outputToEdit(p, s.playhead);
  o.title = p.projectTitle;
  o.playhead = Math.round(t * 1000) / 1000;
  o.playing = s.playing;
  const c = p.clips.find((x) => t >= x.editStart && t < x.editEnd);
  if (c) o.clip = c.id;
  if (s.range) o.selection = { start: s.range[0], end: s.range[1] };
  const w = wordsRef(p, s.selected);
  if (w && s.selected.length) {
    const sorted = [...s.selected].sort((a, b) => a - b);
    o.selectedWords = { from: sorted[0], to: sorted[sorted.length - 1], text: s.selected.map((i) => p.words?.[i]?.w).join(' ') };
  }
  if (s.layer) {
    const r = layerRef(p, s.layer.kind, s.layer.id);
    o.selectedLayer = { kind: s.layer.kind, ...(s.layer.id ? { id: s.layer.id } : {}), ...(r ? { what: r.text } : {}) };
  }
  return o;
}

let last = '', timer: ReturnType<typeof setTimeout> | undefined;
function publish() {
  if (timer) return; // at most four times a second, once a second while it plays
  timer = setTimeout(() => {
    timer = undefined;
    const st = appState(), json = JSON.stringify(st);
    if (json === last) return;
    last = json;
    void fetch('/api/app-state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json }).catch(() => { last = ''; });
  }, useStore.getState().playing ? 1000 : 250);
}
useStore.subscribe((s, prev) => {
  if (s.sim) return; // a simulation shows a copy: nothing of it is the reel
  if (s.front !== prev.front || s.tabs !== prev.tabs || s.project !== prev.project || s.playhead !== prev.playhead || s.playing !== prev.playing
    || s.selected !== prev.selected || s.range !== prev.range || s.layer !== prev.layer) publish();
});
