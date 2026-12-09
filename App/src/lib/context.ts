// Pointing at things for the chat (Sankalp, 6 Dec 2026: "I can just point and highlight to the chat agent"). Two ways:
// 1. What is selected goes to the server as it changes, which writes it where get_app_state reads it, as the Mac app
//    does (AppState.swift): the reel in front, the playhead, the clip under it, the words or range selected, and the
//    block selected on the timeline (a clip, a voice layer, an image, the captions). Any agent connected over MCP sees it.
// 2. Ask Claude, in the transcript's selection menu and on a layer's card, puts the selection in the message box as a
//    chip; the message is sent with each chip's words in front of it, as the Mac app sends its screenContext.
import { create } from 'zustand';
import { useStore } from './store';
import { outputToEdit, timecode } from './time';
import { overlayLength, type Paragraph, type Project } from './types';
import { selectedWords, wordsSpan } from './words';
import { clipName } from './clipName';
import { voiceLayerGroups } from './layers';

export type ChatRef = { key: string; kind: 'words' | 'range' | 'clip' | 'overlay' | 'voice' | 'captions' | 'voices' | 'pieces' | 'text' | 'quote'; label: string; text: string };

export const useAsk = create<{ refs: ChatRef[] }>(() => ({ refs: [] }));

const tc = (t: number) => timecode(t).replace(/\.\d+$/, '');
const short = (s: string, n = 40) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '...' : s);

/** The selected words as a chip: the reel's own video's by their indexes (delete_words takes them), and any of the
 *  other videos' (lib/words.ts) by their times and the clips they are in, as those are cut by time. */
export function wordsRef(p: Project, idx: number[], paragraphs: Paragraph[] = useStore.getState().paragraphs): ChatRef | null {
  const ws = selectedWords(p, paragraphs, idx), span = wordsSpan(ws);
  if (!ws.length || !span) return null;
  const text = ws.map((w) => w.w).join(' ');
  const key = `w${ws[0].id}-${ws[ws.length - 1].id}`, label = `"${short(text, 32)}"`;
  if (!ws.some((w) => w.extra)) return { key, kind: 'words', label, text: `the words ${ws[0].id} to ${ws[ws.length - 1].id} ("${text}"), ${tc(span[0])} to ${tc(span[1])} in edit time` };
  const clips = [...new Set(ws.map((w) => p.clips.find((c) => (w.s + w.e) / 2 >= c.editStart && (w.s + w.e) / 2 < c.editEnd)?.id).filter(Boolean))];
  // the voice over's words: which layer says them, and that the clip under them has its own sound
  const layers = [...new Set(ws.filter((w) => w.voice).map((w) => w.voice!))].map((id) => (p.audioOverlays ?? []).find((o) => o.id === id)).filter(Boolean);
  if (layers.length) return { key, kind: 'words', label,
    text: `the words "${text}" of the voice over ${layers.map((o) => `${o!.label} (${o!.id})`).join(' and ')}${clips.length ? `, heard over ${clips.map((c) => `${c} ("Clip ${c!.replace(/^c/, '')}")`).join(' and ')}` : ''}, ${span[0].toFixed(2)} to ${span[1].toFixed(2)} s in edit time (cut_range cuts the reel there; to silence only the voice, split the layer with split_overlay and set that part's gain to 0)` };
  return { key, kind: 'words', label,
    text: `the words "${text}"${clips.length ? ` in ${clips.map((c) => `${c} ("Clip ${c!.replace(/^c/, '')}")`).join(' and ')}` : ''}, ${span[0].toFixed(2)} to ${span[1].toFixed(2)} s in edit time (cut them by these times, with cut_range)` };
}

/** A block on the timeline, or a range, as a chip. */
export function layerRef(p: Project, kind: ChatRef['kind'], id?: string, range?: [number, number], ids?: string[]): ChatRef | null {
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
    // a split screen, corner or floating window (lib/frames.ts) names the tools that change it
    const wk = o.window ? (o.window.mode === 'split' ? 'split screen' : o.window.mode === 'pip' ? 'corner window (picture in picture)' : o.window.mode === 'float' ? 'floating window' : 'face window') : null;
    if (wk) return { key: `o:${o.id}`, kind, label: short(o.label || o.id, 28), text: `the ${wk} ${o.id} ("${o.label}"), ${tc(o.start)} to ${tc(o.start + overlayLength(o))} in edit time; change it with ${o.window?.mode === 'split' ? 'update_split_screen' : 'update_floating_window'} or convert_window_layout` };
    const what = o.replaces ? 'new take' : o.sound ? 'sound' : 'voice layer';
    return { key: `o:${o.id}`, kind, label: short(o.label || o.id, 28), text: `the ${what} ${o.id} ("${o.label}", overlay ${k + 1} from the left), ${tc(o.start)} to ${tc(o.start + overlayLength(o))} in edit time` };
  }
  if (kind === 'voice') return { key: 'voice', kind, label: 'Voice', text: "the reel's voice (its volume and tone)" };
  // whole voice layers, however many pieces each was split into (set_layer_volume sets a whole layer's volume)
  if (kind === 'voices') {
    const layers = voiceLayerGroups(p);
    return { key: 'voices', kind, label: layers.length === 1 ? layers[0].label : 'Voice layers', text: `the voice layers ${layers.map((l) => `${l.label} (${l.pieces.length} ${l.pieces.length === 1 ? 'piece' : 'pieces'}: ${l.pieces.map((o) => o.id).join(', ')})`).join(' and ')}; set a whole layer's volume with set_layer_volume` };
  }
  if (kind === 'pieces' && ids?.length) return { key: `p:${ids.join(',')}`, kind, label: `${ids.length} voice pieces`, text: `the voice layer pieces ${ids.join(', ')}; set their volume together with set_layer_volume ids` };
  if (kind === 'captions') return { key: 'captions', kind, label: 'Captions', text: "the reel's captions and their style" };
  // a text layer: free words over the picture on the Animation layer, not the captions or the title (lib/textLayers.ts)
  if (kind === 'text') {
    const a = (p.animations ?? []).find((x) => x.id === id);
    if (!a) return null;
    const words = (a.text ?? '').replace(/\s+/g, ' ').trim();
    return a.kind === 'text'
      ? { key: `t:${a.id}`, kind, label: `Text, ${short(words || a.id, 22)}`, text: `the text layer ${a.id} ("${words}"), ${tc(a.start)} to ${tc(a.end)} in edit time; change it with update_text_layer id ${a.id}, not the captions or the title` }
      : { key: `t:${a.id}`, kind, label: short(a.kind, 22), text: `the ${a.kind} animation ${a.id}, ${tc(a.start)} to ${tc(a.end)} in edit time; change it with update_animation id ${a.id}` };
  }
  return null;
}

/** A part of the chat selected and quoted (Sankalp, 9 Dec 2026: "I can select anything and there's a follow up button
 *  called Ask agent and this part gets quoted with context"): the words, who wrote them, and the message they are from. */
export function quoteRef(text: string, from: 'agent' | 'you' | null, whole: string | null): ChatRef {
  const words = text.replace(/\s+/g, ' ').trim(), msg = whole?.replace(/\s+/g, ' ').trim() ?? '';
  const where = from === 'agent' ? 'your earlier reply in this chat' : from === 'you' ? 'my earlier message in this chat' : 'this chat';
  const ctx = msg && msg !== words ? `, from the message that reads: "${short(msg, 600)}"` : '';
  return { key: `q:${words.slice(0, 60)}`, kind: 'quote', label: `"${short(words, 32)}"`, text: `this part of ${where}: "${words}"${ctx}` };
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
  // as the Mac app writes them: from and to in its one list of words (the reel's own video's, then the others'), with
  // their text, and here their times in edit seconds too, since the other videos' words are cut by time
  const ws = selectedWords(p, s.paragraphs, s.selected), span = wordsSpan(ws);
  if (ws.length && span) o.selectedWords = { from: ws[0].id, to: ws[ws.length - 1].id, text: ws.map((w) => w.w).join(' '), start: span[0], end: span[1], ...(ws.some((w) => w.extra) ? { otherVideos: true } : {}) };
  if (s.layer) {
    const r = layerRef(p, s.layer.kind, s.layer.id, undefined, s.layer.kind === 'pieces' ? s.layer.id?.split(',') : undefined);
    o.selectedLayer = { kind: s.layer.kind, ...(s.layer.id ? { id: s.layer.id } : {}), ...(r ? { what: r.text } : {}) };
  }
  return o;
}

/** What is on screen, in front of each message to the chat's Claude, as the Mac app sends its screenContext: the reel
 *  in front, the playhead, the clip under it and what is selected. */
export function screenContext(): string {
  const { tabs: _tabs, ...o } = appState();
  return JSON.stringify(o);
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
    || s.selected !== prev.selected || s.paragraphs !== prev.paragraphs || s.range !== prev.range || s.layer !== prev.layer) publish();
});
