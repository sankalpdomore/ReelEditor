// The reel's player in the browser: one <video> playing the kept segments one after another, so the cuts are skipped
// as the Mac app's AVFoundation composition skips them. Output time (the reel as it plays) drives everything; the
// transcript and the timeline seek through here. The audio layers (voice layers and new takes) play with it, each part
// where the engine places it (its pieces, the cuts taken out), and a new take mutes the video's own sound under it
// (Sankalp, 6 Dec 2026: a recorded take was silent here), as does a muted clip or stretch (the segment's mute). Music, captions burned in and looks are the export's job.
import { mediaUrl } from './api';
import { segmentAt } from './time';
import { windowHeard } from './frames';
import { useStore } from './store';
import type { AudioOverlay, Project, Segment } from './types';

let video: HTMLVideoElement | null = null;
let current: Segment | undefined;
let raf = 0;
// One <audio> for each audio layer, by its id, kept in a hidden box so a check can find them
const voices = new Map<string, HTMLAudioElement>();
let shelf: HTMLDivElement | null = null;

// The voice layers play through Web Audio (Sankalp, 8 Dec 2026): an <audio> element's own volume stops at 100%, so a
// layer set to 1000% played no louder than 100% in the preview while the export raised it. Each layer's sound goes
// through a gain of its volume (times the voice volume, for a voice), then a limiter holding the peaks under 0 dB, as
// the export's limiter does, so it gets louder without crackling.
let ctx: AudioContext | null = null, limiter: DynamicsCompressorNode | null = null;
const gains = new Map<HTMLAudioElement, GainNode>();
function chain(a: HTMLAudioElement): GainNode | null {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -1; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.release.value = 0.1;
      limiter.connect(ctx.destination);
    }
    let g = gains.get(a);
    if (!g) { g = ctx.createGain(); ctx.createMediaElementSource(a).connect(g); g.connect(limiter!); gains.set(a, g); }
    return g;
  } catch { return null; } // no Web Audio: the element's own volume, up to 100%
}
/** A layer's volume as the export plays it: its gain, times the voice volume when it is a voice. */
function layerGain(p: Project, o: AudioOverlay): number {
  const voice = !o.sound && !o.window;
  return Math.max(0, (o.gain ?? 1) * (voice ? (p as Project & { voiceGain?: number }).voiceGain ?? 1 : 1));
}

function voiceFor(id: string, file: string): HTMLAudioElement {
  let a = voices.get(id);
  if (a && a.dataset.file === file) return a;
  a?.pause(); a?.remove();
  a = new Audio(mediaUrl(file));
  a.preload = 'auto';
  a.dataset.file = file; a.dataset.overlay = id;
  if (!shelf) { shelf = document.createElement('div'); shelf.hidden = true; shelf.className = 'overlay-audio'; document.body.appendChild(shelf); }
  shelf.appendChild(a);
  voices.set(id, a);
  return a;
}

// One muted <video> for each split screen, corner or floating window, by its overlay's id: the preview draws its picture
// on a canvas over the reel (lib/frames.ts, panels/Preview.tsx); its sound, when heard, is its <audio> above.
const pictures = new Map<string, HTMLVideoElement>();
function pictureFor(id: string, file: string): HTMLVideoElement {
  let v = pictures.get(id);
  if (v && v.dataset.file === file) return v;
  v?.pause(); v?.remove();
  v = document.createElement('video');
  v.src = mediaUrl(file); v.muted = true; v.preload = 'auto'; v.playsInline = true;
  v.dataset.file = file; v.dataset.window = id;
  if (!shelf) { shelf = document.createElement('div'); shelf.hidden = true; shelf.className = 'overlay-audio'; document.body.appendChild(shelf); }
  shelf.appendChild(v);
  pictures.set(id, v);
  return v;
}
/** The picture of a window's video, for the preview's canvas. */
export function windowPicture(id: string): HTMLVideoElement | undefined { return pictures.get(id); }
/** The <video> playing the reel's own picture. */
export function mainPicture(): HTMLVideoElement | null { return video; }

/** The audio layers at an output time: the ones under it play from where they are (kept in step within 0.2 s), the
 *  rest are quiet; the video's own sound is muted under a new take that says its words again. A window (split screen,
 *  corner or floating) keeps the sound linear (Sankalp, 7 Dec 2026): its own sound plays only when it is the one heard
 *  (sound video), the clips' own sound is muted under it for sound video, voice or none, and none silences the voice
 *  layers too. Each window's picture is kept at its place, paused or playing. */
function syncOverlays(out: number, playing: boolean) {
  const p = project();
  if (!p) return;
  let mute = !!segmentAt(p, out)?.mute, hush = false;
  const sp = p.speed || 1;
  const live = new Set<string>(), shown = new Set<string>();
  // the playhead counts the reel before its speed (the segments' time), a piece's outStart after it (get_project): so a
  // piece starts at outStart times the speed here, and runs as long as its part of the file (Sankalp's reel at 1.2x)
  // a layer at its own speed (Sankalp, 8 Dec 2026) runs its part of the file in that much less time, and plays that much faster
  const inside = (pc: { fileIn: number; fileOut: number; outStart: number }, r: number) => out >= pc.outStart * sp && out < pc.outStart * sp + (pc.fileOut - pc.fileIn) / r;
  for (const o of p.audioOverlays ?? []) {
    const sound = o.window?.sound, r = o.speed || 1;
    for (const pc of o.pieces ?? []) {
      if (!inside(pc, r)) continue;
      if (o.replaces || sound === 'video' || sound === 'voice' || sound === 'none') mute = true;
      if (sound === 'none') hush = true;
      const want = pc.fileIn + (out - pc.outStart * sp) * r;
      if (o.window) {
        shown.add(o.id);
        const v = pictureFor(o.id, o.file);
        v.playbackRate = sp;
        if (playing) { if (v.paused || Math.abs(v.currentTime - want) > 0.25) { v.currentTime = want; if (v.paused) void v.play().catch(() => {}); } }
        else { if (!v.paused) v.pause(); if (Math.abs(v.currentTime - want) > 0.04) v.currentTime = want; }
      }
      if (!playing || !windowHeard(o)) continue;
      live.add(o.id);
      const a = voiceFor(o.id, o.file);
      const g = chain(a), level = layerGain(p, o);
      if (g) { a.volume = 1; g.gain.value = level; if (ctx?.state === 'suspended') void ctx.resume(); }
      else a.volume = Math.min(1, level);
      a.playbackRate = sp * r; // the pitch is kept (preservesPitch is on by default)
      if (a.paused || Math.abs(a.currentTime - want) > 0.2) { a.currentTime = want; if (a.paused) void a.play().catch(() => {}); }
    }
  }
  for (const [id, a] of voices) {
    if (!live.has(id) && !a.paused) a.pause();
    // sound none: the voice layers are silent too while the window shows
    const o = p.audioOverlays?.find((x) => x.id === id);
    if (o && !o.window) a.muted = hush;
  }
  for (const [id, v] of pictures) if (!shown.has(id) && !v.paused) v.pause();
  if (video) video.muted = mute;
}

function project(): Project | null { return useStore.getState().project; }

function fileOf(p: Project, g: Segment): string {
  return p.clips.find((c) => c.id === g.clip)?.file ?? p.sources.find((s) => s.id === g.source)?.file ?? p.video;
}

// Puts the video on a segment at an output time, loading its file when it is another one.
function place(p: Project, out: number) {
  if (!video) return;
  const g = segmentAt(p, out);
  if (!g) return;
  const src = mediaUrl(fileOf(p, g));
  const at = g.in + Math.max(0, Math.min(out, g.outEnd) - g.outStart);
  current = g;
  if (!video.src.endsWith(src)) {
    const playing = !video.paused;
    video.src = src;
    // a new file starts at 1x and paused while it loads: the reel's speed is set again, and it plays on (Sankalp, 8 Dec
    // 2026: playing stopped at the end of the first clip of another video)
    video.addEventListener('loadedmetadata', () => {
      if (!video) return;
      video.currentTime = at;
      video.playbackRate = p.speed || 1;
      if (playing && useStore.getState().playing) void video.play().catch(() => {});
    }, { once: true });
  } else {
    video.currentTime = at;
  }
  useStore.setState({ playhead: out });
  syncOverlays(out, !video.paused);
}

// Each frame while playing: the playhead follows the video, and at a segment's end the next one starts.
function tick() {
  const p = project();
  if (!video || !p || !current) return;
  // the next clip's file still loading: wait for it, the playhead where it is
  if (video.readyState < 2 || video.seeking) { raf = requestAnimationFrame(tick); return; }
  // ready but left paused by the switch (a play() cut off by the load): it plays on
  if (video.paused && !video.ended) void video.play().catch(() => {});
  const out = current.outStart + (video.currentTime - current.in);
  if (video.currentTime >= current.out - 0.03) {
    const i = p.segments.indexOf(current);
    const next = p.segments[i + 1];
    if (!next) { pause(); useStore.setState({ playhead: p.duration }); return; }
    place(p, next.outStart);
  } else {
    useStore.setState({ playhead: Math.max(0, out) });
    syncOverlays(Math.max(0, out), true);
  }
  // on while the reel plays, also while the next clip's file loads and the video is paused for a moment
  if (useStore.getState().playing) raf = requestAnimationFrame(tick);
}

export function attach(el: HTMLVideoElement | null) {
  video = el;
  const p = project();
  if (el && p) place(p, useStore.getState().playhead);
}

export function seek(out: number) {
  const p = project();
  if (!p) return;
  place(p, Math.max(0, Math.min(out, p.duration - 0.01)));
}

export function play() {
  const p = project();
  if (!video || !p) return;
  if (useStore.getState().playhead >= p.duration - 0.05) place(p, 0);
  if (!current) place(p, useStore.getState().playhead);
  video.playbackRate = p.speed || 1;
  void video.play();
  useStore.setState({ playing: true });
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(tick);
}

export function pause() {
  video?.pause();
  for (const a of voices.values()) a.pause();
  for (const v of pictures.values()) v.pause();
  cancelAnimationFrame(raf);
  useStore.setState({ playing: false });
}

export function toggle() { if (useStore.getState().playing) pause(); else play(); }

export function step(seconds: number) { pause(); seek(useStore.getState().playhead + seconds); }
