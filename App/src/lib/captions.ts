// Where the captions' words come from (set_caption_source, Sankalp, 7 Dec 2026), as get_project's captionSource tells it:
// auto (the voice over when the voice layers cover at least half of the reel, else every word heard), clips (the clips'
// own speech and the new takes that say it again) or voice (the voice over's words alone, one layer or all of them). The
// preview's caption line and the Captions lane show the same words the export burns in.
import type { Project, AudioOverlay } from './types';
import { isMuted } from './words';

export type CaptionSource = { mode: 'auto' | 'clips' | 'voice'; layer: string | null; follows: 'all' | 'clips' | 'voice'; layers: string[]; cover: number };

/** The voice layers: voice overs, not sound effects or new takes. */
export function voiceLayers(p: Project): AudioOverlay[] {
  return (p.audioOverlays ?? []).filter((o) => !o.sound && !o.replaces && !(o as { window?: unknown }).window);
}

/** Which words make the captions: the clips' own (main and the other videos'), and which layers' words. */
export function captionKeeps(p: Project): { clips: boolean; layer: (id: string) => boolean } {
  const src = p.captionSource;
  const voice = new Set(voiceLayers(p).map((o) => o.id));
  if (src?.follows === 'voice') return { clips: false, layer: (id) => src.layers.includes(id) };
  if (src?.follows === 'clips') return { clips: true, layer: (id) => !voice.has(id) };
  return { clips: true, layer: () => true };
}

/** The caption words in edit seconds, in time order: what is cut is left in (the caller maps to output time), muted
 *  words of the clips are left out, as the engine leaves them out. */
export function captionWords(p: Project): { w: string; s: number; e: number }[] {
  const keep = captionKeeps(p);
  const out: { w: string; s: number; e: number }[] = [];
  if (keep.clips) for (const w of p.words ?? []) if (!w.cut && !isMuted(p, w.s, w.e)) out.push(w);
  for (const w of p.extraWords ?? []) {
    const layer = /^o\d+$/.test(w.from);
    if (layer ? keep.layer(w.from) : keep.clips) out.push(w);
  }
  return out.sort((a, b) => a.s - b.s);
}

/** The source in a few words, for the Captions lane and card: Voice 1, Clips, or All (every voice heard). */
export function captionSourceLabel(p: Project): string {
  const src = p.captionSource;
  if (!src || src.follows === 'all') return 'All';
  if (src.follows === 'clips') return 'Clips';
  const names = (p.audioOverlays ?? []).filter((o) => src.layers.includes(o.id)).map((o) => o.label);
  return names.length === 1 ? names[0] : names.length ? 'Voice over' : 'No voice layer';
}
