// The voice layers on the Voice lane as whole layers (Sankalp, 7 Dec 2026): a layer split into many pieces is still one
// layer, known by its name (every overlay with that label), so its volume is set all at once with set_layer_volume.
// Sound effects and face overlays are not voice layers. A layer's volume is its loudest piece's gain, as the engine
// takes it: set_layer_volume moves that piece to the new volume and the others in proportion, silenced pieces staying 0.
import type { AudioOverlay, Project } from './types';

export type VoiceLayerGroup = { label: string; pieces: AudioOverlay[]; volume: number };

/** Whether an overlay is a piece of a voice layer: not a sound effect and not a face overlay. */
export function isVoicePiece(o: AudioOverlay): boolean { return !o.sound && !(o as AudioOverlay & { window?: unknown }).window; }

/** The reel's voice layers, each with its pieces in the order they play, in the order the layers start. */
export function voiceLayerGroups(p: Project | null | undefined): VoiceLayerGroup[] {
  const by = new Map<string, AudioOverlay[]>();
  for (const o of [...(p?.audioOverlays ?? [])].sort((a, b) => a.start - b.start)) {
    if (!isVoicePiece(o)) continue;
    const key = o.label || o.id;
    by.set(key, [...(by.get(key) ?? []), o]);
  }
  return [...by].map(([label, pieces]) => ({ label, pieces, volume: volumeOf(pieces) }));
}

/** The volume of a set of pieces: the loudest one's gain. */
export function volumeOf(pieces: AudioOverlay[]): number { return pieces.reduce((m, o) => Math.max(m, o.gain ?? 1), 0); }
