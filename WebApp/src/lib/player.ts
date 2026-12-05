// The reel's player in the browser: one <video> playing the kept segments one after another, so the cuts are skipped
// as the Mac app's AVFoundation composition skips them. Output time (the reel as it plays) drives everything; the
// transcript and the timeline seek through here. The audio overlays, music, captions burned in and looks are the
// export's job (the engine's AVFoundation render) and are not played here yet.
import { mediaUrl } from './api';
import { segmentAt } from './time';
import { useStore } from './store';
import type { Project, Segment } from './types';

let video: HTMLVideoElement | null = null;
let current: Segment | undefined;
let raf = 0;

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
    video.addEventListener('loadedmetadata', () => { if (video) { video.currentTime = at; if (playing) void video.play(); } }, { once: true });
  } else {
    video.currentTime = at;
  }
  useStore.setState({ playhead: out });
}

// Each frame while playing: the playhead follows the video, and at a segment's end the next one starts.
function tick() {
  const p = project();
  if (!video || !p || !current) return;
  const out = current.outStart + (video.currentTime - current.in);
  if (video.currentTime >= current.out - 0.03) {
    const i = p.segments.indexOf(current);
    const next = p.segments[i + 1];
    if (!next) { pause(); useStore.setState({ playhead: p.duration }); return; }
    place(p, next.outStart);
  } else {
    useStore.setState({ playhead: Math.max(0, out) });
  }
  if (!video.paused) raf = requestAnimationFrame(tick);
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
  cancelAnimationFrame(raf);
  useStore.setState({ playing: false });
}

export function toggle() { if (useStore.getState().playing) pause(); else play(); }

export function step(seconds: number) { pause(); seek(useStore.getState().playhead + seconds); }
